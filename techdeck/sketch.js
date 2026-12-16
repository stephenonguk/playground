// Tech deck.
// Drag and let go while moving to flick: how fast sets the pop, sideways
// spins it over its long edge (kickflip / heelflip), up and down spins it
// flat (shove-it). Or press a tail and angle your finger left or right: the
// tail pops and the board kickflips (one way) or heelflips (the other). Tap a
// tail to pop it plain. While it is in the air, click the board to stomp it, like
// catching a skateboard under your foot. The stomp only works when the board is
// nearly flat, on its way down and close to the ground, and you only get one
// try per flick.
// Colours and the deck art live in art.js.

// ---------- tuning ----------
const DECK_SHARE = 0.15;       // deck length as a share of the page width
const GRAVITY = 12;            // deck lengths per second squared
const VIEW_TILT = 52;          // degrees the camera leans back from straight down (0 = top-down, 90 = side-on)
const FOV = 0.62;              // camera field of view, radians
const TAIL_ZONE = 1.25;        // in deck widths from the middle: past this you are on a tail, before it on the trucks
const LEAN_TAIL = 14;          // degrees the tail dips while you hold it
const LEAN_ROLL = 22;          // degrees the board tips sideways while you angle a held tail
const KICK_ANGLE = 0.55;       // a tail flick this far off the board's length (as sideways share of the flick) is a kickflip
const TAIL_FLICK = 1.2;
const HOLD_FULL = 0.4;         // seconds holding a tail all the way down: that is an impossible (the board wraps round the tail)
const LEAN_FULL = 38;          // degrees the tail dips when it is fully down
const VARIAL_GAIN = 2.0;       // from a tail, how much more the cursor's up / down spin counts (a diagonal flick = varial)        // deck lengths per second: the gentler flick needed to trick from a tail
const POP_MIN = 2.8;           // the lowest pop, in deck lengths per second (a flip still fits in the air time)
const STOMP_PAD = 0.3;         // how far outside the board (in deck lengths) a click still counts as on it
const CATCH_TILT = 30;         // degrees off flat the board can be and still be caught
const CATCH_HEIGHT = 0.6;      // deck lengths above the ground, at most, to catch
const LAND_TILT = 40;          // uncaught landings flatter than this are "sketchy", not a bail
const MIN_FLICK = 2.0;         // deck lengths per second, below which a release does nothing
const SLOP = 0.05;             // how far (in turns) a flip can come up short or long
const SHADOW_X = 0.2, SHADOW_Y = 0.3;   // which way, and how far, shadows fall per unit of height

// ---------- deck shape, in deck widths (the deck is 1 wide, LW long) ----------
const LW = 3.55, HL = LW / 2, T = 0.075;
const TWO_PI_ = Math.PI * 2;
const TRUCK_U = 1.1, WHEEL_V = 0.46, WHEEL_R = 0.2, WHEEL_Z = -0.17;

// half the width of the deck at length u (rounded nose and tail)
function halfWidth(u) {
  const R = 0.62, a = Math.abs(u) - (HL - R);
  if (a <= 0) return 0.5;
  return 0.5 * Math.pow(Math.max(0, 1 - Math.pow(a / R, 2.6)), 1 / 2.6);
}
// kicked nose and tail, plus a touch of concave across the board
function surface(u, v) {
  const a = Math.abs(u) - (HL - 1.05);
  return (a > 0 ? 0.3 * Math.pow(a / 1.05, 1.8) : 0) + 0.03 * Math.pow(2 * v, 2);
}

// ---------- state ----------
const deck = {
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
  yaw: 0, pitch: 0, roll: 0, wy: 0, wp: 0, wr: 0,
  air: false, catch: false, tried: false, settle: 1, grab: null, lR: 0, lP: 0, ollie: false,
  roll0: 0, yaw0: 0, planRoll: 0, planYaw: 0, planPitch: 0, flex: 0, flexV: 0,
};
let gripTex, underTex, topGeom, bottomGeom, sideGeom, SAMPLES;
// the Blender fingerboard (?classic brings back the procedural one). Its length runs along z, up is -y, and the
// wheels bottom out at y = +0.915, in a model that is 9.628 long
const MODEL = !new URLSearchParams(location.search).has('classic');
const MODEL_LEN = 9.628, MODEL_WHEEL_Y = 0.915;
let boardModel, boardTex, floorTex, baseY, bentGid = 0, bentAmp = 0;
const FLOOR_UNITS = 100;   // the floor render covers 100 model units (a board is 9.6 long)
const FLEX_K = 900, FLEX_C = 26;   // the deck's bend springs back: about 5 swings a second, dying out in a quarter of a second
const FLEX_MAX = 0.5;              // model units the middle dips at full bend (the model is 9.6 long)
const prev = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, flex: 0 };   // last physics step, so drawing can blend between steps
const pointer = { x: -1e4, y: -1e4 };
let press = null, streak = 0, best = +(localStorage.getItem('techdeck-best') || 0), hudCtx, acc = 0, flashTimer;
const el = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dead = (v, z) => Math.sign(v) * Math.max(0, Math.abs(v) - z);

const QUERY = new URLSearchParams(location.search), PREVIEW = QUERY.has('preview');   // ?preview: the front-page tile plays itself
const SHARE = +QUERY.get('share') || (PREVIEW ? 0.3 : DECK_SHARE);   // ?share=0.5 for a close look
const deckLength = () => clamp(width * SHARE, 110, 900);

// yaw, pitch, roll -> 3x3 matrix (row-major): Rz * Ry * Rx
function rot(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  return [
    cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr,
    sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr,
    -sp, cp * sr, cp * cr,
  ];
}
// how far below the deck's middle its lowest point sits, in pixels (negative)
function lowest(M, W) {
  let low = Infinity;
  for (let i = 0; i < SAMPLES.length; i++) {
    const p = SAMPLES[i], z = M[6] * p[0] + M[7] * p[1] + M[8] * p[2];
    if (z < low) low = z;
  }
  return low * W;
}
const restHeight = () => -lowest(rot(0, 0, 0), deckLength() / LW);

// ---------- geometry ----------
function makeGeometry() {
  const NA = 96, NB = 12, N1 = NB + 1;
  const V = (x, y, z) => createVector(x, y, z);
  const norm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return V(x / l, y / l, z / l); };
  const slope = (u, v) => {
    const e = 0.002;
    return [(surface(u + e, v) - surface(u - e, v)) / (2 * e), (surface(u, v + e) - surface(u, v - e)) / (2 * e)];
  };
  const grid = (dz, flip) => {
    const g = new p5.Geometry();
    for (let i = 0; i <= NA; i++) {
      const u = -HL + 2 * HL * i / NA, hw = halfWidth(u);
      for (let j = 0; j <= NB; j++) {
        const v = -hw + 2 * hw * j / NB, [su, sv] = slope(u, v);
        g.vertices.push(V(u, v, surface(u, v) + dz));
        g.vertexNormals.push(flip ? norm(su, sv, -1) : norm(-su, -sv, 1));
        g.uvs.push((u + HL) / LW, flip ? 0.5 - v : v + 0.5);
      }
    }
    for (let i = 0; i < NA; i++) {
      for (let j = 0; j < NB; j++) {
        const a = i * N1 + j, b = a + 1, c = a + N1, d = c + 1;
        g.faces.push([a, c, b], [b, c, d]);
      }
    }
    return g;
  };
  topGeom = grid(T / 2, false); topGeom.gid = 'deck-top';
  bottomGeom = grid(-T / 2, true); bottomGeom.gid = 'deck-bottom';

  // the edge of the board
  sideGeom = new p5.Geometry();
  const ring = [];
  for (let i = 0; i <= NA; i++) ring.push([-HL + 2 * HL * i / NA, -1]);
  for (let i = NA; i >= 0; i--) ring.push([-HL + 2 * HL * i / NA, 1]);
  ring.forEach(([u, s]) => {
    const e = 0.002, g = (halfWidth(u + e) - halfWidth(u - e)) / (2 * e), v = s * halfWidth(u);
    const n = norm(-s * g, s, 0);
    sideGeom.vertices.push(V(u, v, surface(u, v) + T / 2), V(u, v, surface(u, v) - T / 2));
    sideGeom.vertexNormals.push(n, n);
    sideGeom.uvs.push(0, 0, 0, 0);
  });
  for (let i = 0; i < ring.length; i++) {
    const a = i * 2, b = ((i + 1) % ring.length) * 2;
    sideGeom.faces.push([a, a + 1, b], [b, a + 1, b + 1]);
  }
  sideGeom.gid = 'deck-side';

  // points used for the shadow and for finding the lowest point
  SAMPLES = [];
  for (let i = 0; i <= 48; i++) {
    const u = -HL + 2 * HL * i / 48;
    for (const s of [-1, 1]) {
      const v = s * halfWidth(u);
      SAMPLES.push([u, v, surface(u, v) + T / 2], [u, v, surface(u, v) - T / 2]);
    }
  }
  for (const cu of [-TRUCK_U, TRUCK_U]) for (const cv of [-WHEEL_V, WHEEL_V]) for (const side of [-0.1, 0.1]) {
    for (let k = 0; k < 10; k++) {
      const a = k / 10 * TWO_PI_;
      SAMPLES.push([cu + WHEEL_R * Math.cos(a), cv + side, WHEEL_Z + WHEEL_R * Math.sin(a)]);
    }
  }
}

// mipmaps and a little anisotropy, so the grip grain does not shimmer when the board spins
function smooth(img) {
  try {
    const gl = drawingContext, tx = _renderer.getTexture(img);
    tx.bindTexture();
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    tx.unbindTexture();
  } catch (e) { /* plain filtering is fine */ }
}

// bow the model: the middle dips and the ends lift, while the wheels stay where they are
function bendModel(f) {
  const amp = Math.round(clamp(f, -0.6, 1.4) * FLEX_MAX * 200) / 200;
  if (amp === bentAmp) return;
  const v = boardModel.vertices;
  if (!baseY) baseY = Float32Array.from(v, p => p.y);
  for (let i = 0; i < v.length; i++) {
    const u = v[i].z / (MODEL_LEN / 2);
    v[i].y = baseY[i] + amp * ((1 - u * u) - 0.556);   // +y is down
  }
  freeGeometry(boardModel);
  boardModel.gid = 'board-bend-' + (++bentGid);
  bentAmp = amp;
}

// ---------- setup ----------
function preload() {
  floorTex = loadImage('model/floor.jpg');
  if (!MODEL) return;
  boardModel = loadModel('model/fingerboard_lite.obj');
  boardTex = loadImage('model/fingerboard_lite_tex.png');
}
function setup() {
  pixelDensity(Math.min(2, window.devicePixelRatio || 1));
  createCanvas(windowWidth, windowHeight, WEBGL);
  setAttributes('antialias', true);
  noStroke();
  textureMode(NORMAL);
  makeGeometry();
  gripTex = makeGrip();
  underTex = makeUnderside();
  hudCtx = el('hud').getContext('2d');
  sizeHud();
  deck.z = restHeight();
  keepPrev();
  showScore();
  bindInput();
  window.deck = deck;   // handy for poking at in the console
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); sizeHud(); }
function sizeHud() {
  const c = el('hud'), r = window.devicePixelRatio || 1;
  c.width = innerWidth * r; c.height = innerHeight * r;
  hudCtx.setTransform(r, 0, 0, r, 0, 0);
}

// ---------- input ----------
function bindInput() {
  addEventListener('pointerdown', e => {
    if (e.button > 0 || (e.target.closest && e.target.closest('a'))) return;
    if (deck.air) { tryCatch(e.clientX, e.clientY); press = { ignore: true }; return; }
    if (!ready()) { press = { ignore: true }; return; }
    press = { x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, hist: [[performance.now(), e.clientX, e.clientY]] };
    const zone = zoneAt(e.clientX, e.clientY);
    if (zone) {                                  // a finger on a tail: it dips, and angling it left / right will kickflip
      press.tail = true; press.end = zone.end;
      deck.grab = { tail: zone.end, lean: 0, held: 0 };
    }
  });
  addEventListener('pointermove', e => {
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (!press || press.ignore) return;
    const now = performance.now();
    press.cx = e.clientX; press.cy = e.clientY;
    press.hist.push([now, e.clientX, e.clientY]);
    if (press.tail && deck.grab) deck.grab.lean = clamp((e.clientX - press.x) / (0.7 * deckLength()), -1, 1);
    while (press.hist.length > 2 && now - press.hist[0][0] > 140) press.hist.shift();
  });
  const release = () => {
    const p = press; press = null;
    const held = deck.grab ? deck.grab.held || 0 : 0;
    deck.grab = null;
    if (!p || p.ignore) return;
    const now = performance.now(), h = p.hist, a = h[0], b = h[h.length - 1];
    if (now - b[0] > 70 || h.length < 2) {      // stopped before letting go: no flick (a tap on a tail pops it, held right down it is an impossible)
      if (p.tail) { if (held >= HOLD_FULL) flick(0, 0, 0, true, p.end, held); else ollie(p.end); }
      return;
    }
    const dt = Math.max(16, b[0] - a[0]) / 1000;
    const launched = flick((b[1] - a[1]) / dt, (b[2] - a[2]) / dt, p.tail ? TAIL_FLICK : MIN_FLICK, p.tail, p.end, held);
    if (!launched && p.tail) ollie(p.end);
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', () => { press = null; deck.grab = null; });
  addEventListener('blur', () => { press = null; deck.grab = null; });
  addEventListener('keydown', e => { if (e.key === 'r' || e.key === 'R') reset(); });
}
function ready() { return !deck.air && deck.settle > 0.12 && Math.abs(deck.wr) + Math.abs(deck.wp) < 2 && Math.abs(deck.wy) < 6; }

function reset() {
  Object.assign(deck, { grab: null, lR: 0, lP: 0, flex: 0, flexV: 0, x: 0, y: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, wy: 0, wp: 0, wr: 0, air: false, catch: false, tried: false, settle: 1 });
  deck.z = restHeight();
  keepPrev();
}
function keepPrev() { for (const k in prev) prev[k] = deck[k]; }

// how long a launch takes to come back down, counting how the spin lifts the lowest point
function flightTime(vz, rr, ry, rp = 0) {
  const d = deck, L = deckLength(), W = L / LW, dt = 1 / 240;
  let z = d.z, v = vz, roll = d.roll, yaw = d.yaw, pitch = d.pitch, t = 0;
  while (t < 3) {
    v -= GRAVITY * L * dt; z += v * dt; roll += rr * dt; yaw += ry * dt; pitch += rp * dt; t += dt;
    if (v < 0 && z + lowest(rot(yaw, pitch, roll), W) <= 0) return t;
  }
  return t;
}

function flick(pxVx, pxVy, minSpeed = MIN_FLICK, fromTail = false, end = 0, held = 0) {
  const d = deck, L = deckLength();
  const ax = pxVx / L, ay = pxVy / L, sp = Math.hypot(ax, ay);
  const impossible = fromTail && held >= HOLD_FULL;
  if (sp < minSpeed && !impossible) return false;
  let vz = clamp(3.0 + 0.3 * sp, impossible ? 3.6 : 3.0, 5.4);          // deck lengths per second
  while (vz > POP_MIN && !fits(d.z, vz)) vz -= 0.1;   // never pop it off the top of the page
  vz = Math.max(vz, POP_MIN);
  // spins snap to whole turns so the board comes back round flat. A board that
  // starts upside down needs a half turn extra to come back the right way up.
  const raw = clamp(1.3 * dead(ax, 1.2), -16, 16) * 2 * vz / GRAVITY / TWO_PI_;
  const over = Math.abs(Math.round(d.roll / Math.PI)) % 2 === 1;
  let turns = over ? (Math.abs(raw) >= 0.3 ? Math.sign(raw) * (Math.floor(Math.abs(raw)) + 0.5) : 0) : Math.round(raw);
  const rawYaw = clamp(1.1 * (fromTail ? VARIAL_GAIN : 1) * dead(ay, 1.2), -13, 13) * 2 * vz / GRAVITY / Math.PI;
  const halves = Math.round(rawYaw);
  if (fromTail && turns === 0 && Math.abs(ax) > KICK_ANGLE * sp) turns = Math.sign(ax) * (over ? 0.5 : 1);   // angled off a tail: always at least a kickflip / heelflip
  const slop = Math.round(turns) === turns && turns ? (Math.random() * 2 - 1) * SLOP * Math.sign(turns) : 0;
  const pitchTurns = impossible ? end : 0;           // fully down on the tail: the board wraps round it
  let air = 2 * vz / GRAVITY, rr = 0, ry = 0, rp = 0;
  for (let k = 0; k < 4; k++) {                      // the spin changes the flight time, which changes the spin
    rr = (turns + slop) * TWO_PI_ / air; ry = halves * Math.PI / air; rp = pitchTurns * TWO_PI_ / air;
    air = flightTime(vz * L, rr, ry, rp);
  }
  d.roll = Math.round(d.roll / Math.PI) * Math.PI; d.pitch = Math.round(d.pitch / Math.PI) * Math.PI; d.lR = d.lP = 0;   // drop the lean
  d.air = true; d.catch = false; d.tried = false; d.settle = 0; d.ollie = false;
  d.vz = vz * L;
  d.vx = clamp(pxVx * 0.012, -0.6 * L, 0.6 * L);
  d.vy = clamp(pxVy * 0.012, -0.6 * L, 0.6 * L);
  d.wr = (turns + slop) * TWO_PI_ / air; d.wy = halves * Math.PI / air; d.wp = pitchTurns * TWO_PI_ / air;
  d.roll0 = d.roll; d.yaw0 = d.yaw; d.planRoll = turns; d.planYaw = halves; d.planPitch = pitchTurns;
  return true;
}

// tap a tail: that end slaps down and the board pops straight up, rocking level again
function ollie(end) {
  const d = deck, L = deckLength();
  d.roll = Math.round(d.roll / Math.PI) * Math.PI; d.pitch = Math.round(d.pitch / Math.PI) * Math.PI + end * 0.3; d.lR = d.lP = 0;
  d.air = true; d.catch = false; d.tried = false; d.settle = 0; d.ollie = true;
  d.vz = 3.4 * L; d.vx *= 0.4; d.vy *= 0.4; d.wr = 0; d.wy = 0; d.wp = end * 1.5;
  d.roll0 = d.roll; d.yaw0 = d.yaw; d.planRoll = 0; d.planYaw = 0; d.planPitch = 0;
}

// the other way: where on the ground (at height z) is a screen point?
function unproject(px, py, z) {
  const D = (height / 2) / Math.tan(FOV / 2), t = VIEW_TILT * Math.PI / 180, sn = Math.sin(t), cs = Math.cos(t);
  const k = (height / 2 - py) / D;
  const depth = (D - z / cs) / (1 - (sn / cs) * k), up = k * depth;
  return [(px - width / 2) * depth / D, (z * sn - up) / cs];
}

// does a pop at this speed, from here, keep the whole board on the page?
function fits(z0, vz) {
  const L = deckLength(), peak = z0 + (vz * L) ** 2 / (2 * GRAVITY * L);
  return project(deck.x, deck.y, peak + 0.45 * L)[1] >= Math.max(24, height * 0.06);
}
// the highest the board may rest on the page, so even the smallest pop stays in view
function topLimit() {
  const L = deckLength(), peak = restHeight() + (POP_MIN * L) ** 2 / (2 * GRAVITY * L), floor = Math.max(24, height * 0.06);
  let lo = -height, hi = height;                      // project() rises as y falls, so search for where it crosses the floor
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (project(0, mid, peak + 0.45 * L)[1] >= floor) hi = mid; else lo = mid;
  }
  return hi;
}

// where the board is on the screen: a point in the world, seen from the camera
function project(x, y, z) {
  const D = (height / 2) / Math.tan(FOV / 2), t = VIEW_TILT * Math.PI / 180, sn = Math.sin(t), cs = Math.cos(t);
  const vy = y - D * sn, vz = z - D * cs;
  const depth = -(vy * sn + vz * cs), up = -vy * cs + vz * sn;
  return [width / 2 + D * x / depth, height / 2 - D * up / depth];
}
// is a screen point on the board? (a little generous, it is spinning and quick)
function overBoard(px, py, pad = STOMP_PAD) {
  const d = deck, L = deckLength(), W = L / LW, M = rot(d.yaw, d.pitch, d.roll);
  const hull = convexHull(SAMPLES.map(p => project(
    d.x + W * (M[0] * p[0] + M[1] * p[1] + M[2] * p[2]),
    d.y + W * (M[3] * p[0] + M[4] * p[1] + M[5] * p[2]),
    d.z + W * (M[6] * p[0] + M[7] * p[1] + M[8] * p[2]))));
  let area = 0;
  for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const side = Math.sign(area) || 1;
  let inside = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    inside = Math.min(inside, side * ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / len);
  }
  return inside >= -pad * L;
}

// is a finger on one of the tails of the resting board (which end), or not
function zoneAt(px, py) {
  if (!overBoard(px, py, 0.1)) return null;
  const d = deck, W = deckLength() / LW, g = unproject(px, py, d.z);
  const ru = (g[0] - d.x) * Math.cos(d.yaw) + (g[1] - d.y) * Math.sin(d.yaw);
  return Math.abs(ru) > TAIL_ZONE * W ? { tail: true, end: Math.sign(ru) } : null;
}

// stomp: a click on the board while it is in the air (no point given = the preview playing itself)
function tryCatch(px, py) {
  const d = deck; if (!d.air || d.tried) return;
  if (px !== undefined && !overBoard(px, py)) { pulse(px, py, 'miss'); return; }   // missed the board: nothing happens, try again
  d.tried = true;
  const at = px !== undefined ? [px, py] : project(d.x, d.y, d.z);
  const L = deckLength(), W = L / LW, M = rot(d.yaw, d.pitch, d.roll);
  const clear = d.z + lowest(M, W), nz = M[8];
  if (d.vz < 0 && nz > Math.cos(CATCH_TILT * Math.PI / 180) && clear < CATCH_HEIGHT * L) {
    d.catch = true;
    d.vz = Math.min(d.vz, -3.2 * L);    // the foot pushes it down: it plants instead of bouncing
    pulse(at[0], at[1], 'hit');
    d.flexV += 26;                      // the foot comes down: the deck starts to bow
  } else {
    flash(nz <= 0 ? 'grip side down' : nz <= Math.cos(CATCH_TILT * Math.PI / 180) ? 'not flat yet' : d.vz >= 0 ? 'too early' : 'mistimed', 'meh');
    pulse(at[0], at[1], 'late');
  }
}

// ---------- physics ----------
function step(dt) {
  keepPrev();
  const d = deck, L = deckLength(), W = L / LW, g = GRAVITY * L;
  d.vz -= g * dt;
  d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
  d.yaw += d.wy * dt; d.pitch += d.wp * dt; d.roll += d.wr * dt;
  d.flexV += (-FLEX_K * d.flex - FLEX_C * d.flexV) * dt; d.flex += d.flexV * dt;   // the stomp bends the deck, then it springs back

  // a finger held on a tail: that end dips, and angling the finger tips the board sideways
  const cs = Math.cos(d.yaw), sn = Math.sin(d.yaw), flipped = Math.abs(Math.round(d.roll / Math.PI)) % 2 === 1 ? -1 : 1;
  let leanR = 0, leanP = 0;
  if (d.grab && !d.air) {
    d.grab.held += dt;
    leanP = d.grab.tail * (LEAN_TAIL + (LEAN_FULL - LEAN_TAIL) * clamp(d.grab.held / HOLD_FULL, 0, 1)) * Math.PI / 180;   // the longer you hold, the further down it goes
    leanR = d.grab.lean * LEAN_ROLL * Math.PI / 180 * flipped;
  }
  d.lR += (leanR - d.lR) * Math.min(1, 18 * dt);
  d.lP += (leanP - d.lP) * Math.min(1, 18 * dt);

  const flatten = (k, c, spin) => {
    const tr = Math.round(d.roll / spin) * spin + (spin === Math.PI ? d.lR : 0), tp = Math.round(d.pitch / spin) * spin + (spin === Math.PI ? d.lP : 0);
    d.wr += (k * (tr - d.roll) - c * d.wr) * dt;
    d.wp += (k * (tp - d.pitch) - c * d.wp) * dt;
  };
  if (d.catch) { flatten(900, 60, TWO_PI_); d.wy *= Math.exp(-5 * dt); }
  else if (d.ollie && d.air) d.wp += (70 * (Math.round(d.pitch / Math.PI) * Math.PI - d.pitch) - 8 * d.wp) * dt;   // the pop rocks it level

  const M = rot(d.yaw, d.pitch, d.roll), clear = d.z + lowest(M, W);
  let touching = false;
  if (clear <= 0 && !(d.air && d.vz > 0)) {     // (no ground on the way up: the spin can swing a corner low)
    d.z -= clear; touching = true;
    if (d.vz < 0) {
      if (d.air) { d.air = false; d.ollie = false; landed(M[8]); }
      const hit = -d.vz;
      d.vz = hit > 0.35 * L ? hit * (d.catch ? 0.05 : 0.22) : 0;
      if (hit > 0.35 * L) { d.vx *= 0.35; d.vy *= 0.35; }   // wheels bite on a real landing, no sliding
      d.wr *= 0.6; d.wp *= 0.6;
      if (!d.catch && hit > 0.6 * L) { d.wr += (Math.random() - 0.5) * 5; d.wp += (Math.random() - 0.5) * 5; }
    }
  }
  if (!d.catch && !d.air && clear < 0.28 * W) flatten(340, 38, Math.PI);   // a board on the ground settles flat, either way up (no rocking)
  if (touching) {
    const f = Math.exp(-18 * dt);
    d.vx *= f; d.vy *= f; d.wy *= Math.exp(-10 * dt);
    d.settle = Math.abs(d.vz) < 0.2 * L ? d.settle + dt : 0;
  } else d.settle = 0;

  // keep it on the page (a wall only bounces it when it is moving into the wall)
  // the edges of what you can see, on the floor: nearer the camera the page is narrower in the world
  const rest = restHeight(), my = Math.min(height / 2 - 0.8 * L, unproject(width / 2, height, rest)[1] - 0.75 * L);
  const mx = Math.max(0, unproject(width, project(0, clamp(d.y, -height, my), rest)[1], rest)[0] - 0.65 * L);
  const top = Math.max(-my, topLimit());
  if (d.x > mx) { d.x = mx; if (d.vx > 0) d.vx *= -0.3; }
  if (d.x < -mx) { d.x = -mx; if (d.vx < 0) d.vx *= -0.3; }
  if (d.y > my) { d.y = my; if (d.vy > 0) d.vy *= -0.3; }
  if (d.y < top) { d.y = top; if (d.vy < 0) d.vy *= -0.3; }
}

function landed(nz) {
  const d = deck;
  if (d.catch) { groundPulse(d.x, d.y); d.flexV += 40; }   // planted: the board bows once more and a ring spreads over the floor
  if (PREVIEW) return;
  if (!d.planRoll && !d.planYaw && !d.planPitch) {          // a plain ollie: nice, but it does not count towards the streak
    flash(d.catch ? 'ollie' : 'ollie · sloppy', d.catch ? 'good' : 'meh');
    return;
  }
  if (d.catch) {
    streak++;
    if (streak > best) { best = streak; localStorage.setItem('techdeck-best', best); }
    flash(trickName(d.planRoll, d.planYaw, d.planPitch) + ' · clean', 'good');
  } else if (nz > Math.cos(LAND_TILT * Math.PI / 180)) {
    flash('sketchy', 'meh');
  } else {
    streak = 0;
    flash('bail', 'bad');
  }
  showScore();
}

function trickName(nr, ny, np = 0) {
  if (np) return !nr && !ny ? 'impossible' : 'impossible flip';
  if (nr % 1) return 'flip back';
  const r = Math.abs(nr), y = Math.abs(ny), flip = nr > 0 ? 'kickflip' : 'heelflip';
  if (!r) return !y ? 'ollie' : y === 1 ? 'shove-it' : y === 2 ? '360 shove-it' : y * 180 + ' shove-it';
  if (r === 1) return !y ? flip : y === 1 ? 'varial ' + flip : y === 2 ? (nr > 0 ? 'tre flip' : 'laser flip') : flip + ' ' + y * 180;
  if (r === 2) return 'double ' + flip + (y ? ' ' + y * 180 : '');
  return r + 'x ' + flip;
}

// ---------- hud ----------
function showScore() {
  el('streak').textContent = String(streak).padStart(2, '0');
  el('best').textContent = String(best).padStart(2, '0');
}
function flash(text, kind) {
  const m = el('msg');
  m.textContent = text; m.className = 'ui show ' + kind;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { m.className = 'ui ' + kind; }, 1300);
}
// a ring where you clicked: solar = stomped, grey = too early / late, faint = missed the board
const pulses = [];
function pulse(x, y, kind) { pulses.push({ x, y, kind, t: performance.now() }); }
const groundPulses = [];
function groundPulse(x, y) { groundPulses.push({ x, y, t: performance.now() }); }
// the ring on the floor under the board when a stomp plants: one thin ring that spreads and fades (drawn in the scene, so the board sits on top of it)
function drawFloorRings(L) {
  const now = performance.now(), gl = drawingContext;
  gl.disable(gl.DEPTH_TEST);
  fill(228, 242, 34);   // Solar
  for (let i = groundPulses.length - 1; i >= 0; i--) {
    const p = groundPulses[i], k = (now - p.t) / 520;
    if (k >= 1) { groundPulses.splice(i, 1); continue; }
    const e = 1 - Math.pow(1 - k, 3), r = L * (0.32 + 0.38 * e), w = L * 0.03 * (1 - k) + 1;
    fill(228, 242, 34, 235 * (1 - k) * (1 - k));
    beginShape(TRIANGLE_STRIP);
    for (let a = 0; a <= 64; a++) {
      const t = a / 64 * TWO_PI_, c = Math.cos(t), s2 = Math.sin(t);
      vertex(p.x + (r - w) * c, p.y + (r - w) * s2, 0.5); vertex(p.x + (r + w) * c, p.y + (r + w) * s2, 0.5);
    }
    endShape();
  }
  gl.enable(gl.DEPTH_TEST);
}
function drawPulses() {
  const now = performance.now(), c = hudCtx;
  for (let i = pulses.length - 1; i >= 0; i--) {
    const p = pulses[i], k = (now - p.t) / (p.kind === 'hit' ? 520 : 380);
    if (k >= 1) { pulses.splice(i, 1); continue; }
    const e = 1 - Math.pow(1 - k, 3), L = deckLength();
    const r = L * (p.kind === 'hit' ? 0.12 + 0.5 * e : p.kind === 'miss' ? 0.06 + 0.18 * e : 0.1 + 0.28 * e);
    c.save();
    c.globalAlpha = 1 - k;
    if (p.kind === 'hit') {
      c.fillStyle = SOLAR; c.globalAlpha = 0.55 * (1 - k);
      c.beginPath(); c.arc(p.x, p.y, r * 0.8, 0, TWO_PI_); c.fill();   // a flash under the ring
      c.globalAlpha = 1 - k;
      c.strokeStyle = INK; c.lineWidth = 5 * (1 - k) + 1; c.beginPath(); c.arc(p.x, p.y, r, 0, TWO_PI_); c.stroke();
      c.strokeStyle = SOLAR; c.lineWidth = 2.5 * (1 - k) + 0.5; c.beginPath(); c.arc(p.x, p.y, r, 0, TWO_PI_); c.stroke();
    } else {
      c.strokeStyle = p.kind === 'miss' ? 'rgba(12,10,8,0.3)' : 'rgba(12,10,8,0.55)';
      c.lineWidth = p.kind === 'miss' ? 1.5 : 2.5; c.beginPath(); c.arc(p.x, p.y, r, 0, TWO_PI_); c.stroke();
    }
    c.restore();
  }
}
function drawAim() {
  hudCtx.clearRect(0, 0, innerWidth, innerHeight);
  drawPulses();
  if (!press || press.ignore) return;
  hudCtx.strokeStyle = 'rgba(12,10,8,0.35)'; hudCtx.fillStyle = 'rgba(12,10,8,0.35)';
  hudCtx.lineWidth = 2; hudCtx.setLineDash([2, 6]); hudCtx.lineCap = 'round';
  hudCtx.beginPath(); hudCtx.moveTo(press.x, press.y); hudCtx.lineTo(press.cx, press.cy); hudCtx.stroke();
  hudCtx.setLineDash([]);
  hudCtx.beginPath(); hudCtx.arc(press.x, press.y, 4, 0, TWO_PI_); hudCtx.fill();
}

// ---------- drawing ----------
function convexHull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  lo.pop(); hi.pop();
  return lo.concat(hi);
}

function drawShadow(d, M, W, L) {
  const pts = SAMPLES.map(p => {
    const x = d.x + W * (M[0] * p[0] + M[1] * p[1] + M[2] * p[2]);
    const y = d.y + W * (M[3] * p[0] + M[4] * p[1] + M[5] * p[2]);
    const z = d.z + W * (M[6] * p[0] + M[7] * p[1] + M[8] * p[2]);
    return [x + SHADOW_X * z, y + SHADOW_Y * z];
  });
  const hull = convexHull(pts);
  let cx = 0, cy = 0;
  hull.forEach(p => { cx += p[0]; cy += p[1]; });
  cx /= hull.length; cy /= hull.length;

  const h = clamp((d.z + lowest(M, W)) / (1.6 * L), 0, 1);   // 0 on the ground, 1 high up
  const spread = 0.05 + 0.32 * h, strength = 0.3 - 0.16 * h, layers = 10;
  const each = 1 - Math.pow(1 - strength, 1 / layers);       // so the middle adds up to `strength`
  const gl = drawingContext;
  gl.disable(gl.DEPTH_TEST);
  fill(12, 10, 8, each * 255);
  for (let k = layers - 1; k >= 0; k--) {
    const s = 1 + spread * k / (layers - 1);
    beginShape();
    hull.forEach(p => vertex(cx + (p[0] - cx) * s, cy + (p[1] - cy) * s, 0.5));
    endShape(CLOSE);
  }
  gl.enable(gl.DEPTH_TEST);
}

// the front-page tile: a kickflip every couple of seconds, caught on the way down
let nextTrick = 1200;
function autoplay() {
  const d = deck, L = deckLength();
  if (!d.air) {
    if (ready() && millis() > nextTrick) { flick(5 * L * (Math.random() < 0.5 ? 1 : -1), -0.3 * L); nextTrick = millis() + 1800; }
    return;
  }
  const M = rot(d.yaw, d.pitch, d.roll), clear = d.z + lowest(M, L / LW);
  if (d.vz < 0 && M[8] > Math.cos(14 * Math.PI / 180) && clear < 0.45 * L) tryCatch();   // (no pointer: the preview stomps for itself)
}

let mipped = false;
const STEP = 1 / 240;
function draw() {
  if (PREVIEW) autoplay();
  acc += Math.min(deltaTime, 50) / 1000;
  while (acc >= STEP) { step(STEP); acc -= STEP; }

  const L = deckLength(), W = L / LW, a = acc / STEP;
  const d = {};   // where to draw it: between the last two physics steps, so motion stays smooth at any frame rate
  for (const k in prev) d[k] = prev[k] + (deck[k] - prev[k]) * a;
  const M = rot(d.yaw, d.pitch, d.roll);
  let cur = '';
  if (!PREVIEW) {
    if (deck.air) cur = !deck.tried && overBoard(pointer.x, pointer.y) ? 'pointer' : '';
    else if (ready()) { const z = zoneAt(pointer.x, pointer.y); if (z) cur = 'pointer'; }
  }
  document.documentElement.style.cursor = cur;
  clear();
  background(187, 186, 181);   // the floor's average colour, so the far edge of the floor fades into it

  const fov = FOV, D = (height / 2) / Math.tan(fov / 2), tilt = VIEW_TILT * Math.PI / 180;
  perspective(fov, width / height, D * 0.1, D * 10);
  camera(0, D * Math.sin(tilt), D * Math.cos(tilt), 0, 0, 0, 0, 1, 0);

  noLights();
  noStroke();
  push(); texture(floorTex); plane(FLOOR_UNITS * L / MODEL_LEN, FLOOR_UNITS * L / MODEL_LEN); pop();   // the floor from the Blender file
  drawShadow(d, M, W, L);
  drawFloorRings(L);

  if (MODEL) { ambientLight(190); directionalLight(96, 94, 90, 0.3, 0.45, -0.85); }   // (the colour and shading are baked into the texture)
  else { ambientLight(138); directionalLight(172, 170, 164, 0.3, 0.45, -0.85); }

  push();
  translate(d.x, d.y, d.z);
  applyMatrix(M[0], M[3], M[6], 0, M[1], M[4], M[7], 0, M[2], M[5], M[8], 0, 0, 0, 0, 1);
  if (MODEL) {
    // model axes -> deck axes: length (z) -> x, width (x) -> -y, up (-y) -> z, and the wheels sit where the physics wheels do
    const sc = L / MODEL_LEN;
    translate(0, 0, -0.37 * W + MODEL_WHEEL_Y * sc);
    scale(sc);
    applyMatrix(0, -1, 0, 0,  0, 0, -1, 0,  1, 0, 0, 0,  0, 0, 0, 1);
    bendModel(d.flex);
    texture(boardTex); model(boardModel);
    pop();
    if (!mipped) { smooth(boardTex); smooth(floorTex); mipped = true; }
    drawAim();
    return;
  }
  scale(W);

  texture(gripTex); model(topGeom);
  texture(underTex); model(bottomGeom);
  fill(214, 184, 140); model(sideGeom);

  // trucks and wheels
  for (const cu of [-TRUCK_U, TRUCK_U]) {
    push(); translate(cu, 0, -0.058); fill(120, 117, 112); box(0.42, 0.34, 0.04); pop();
    push(); translate(cu, 0, WHEEL_Z + 0.03); fill(186, 183, 176); box(0.16, 0.92, 0.1); pop();
    for (const cv of [-WHEEL_V, WHEEL_V]) {
      push(); translate(cu, cv, WHEEL_Z); fill(246, 244, 238); cylinder(WHEEL_R, 0.2, 40, 1);
      fill(160, 157, 150); cylinder(0.1, 0.212, 28, 1); pop();
    }
  }
  pop();

  if (!mipped) { smooth(gripTex); smooth(underTex); smooth(floorTex); mipped = true; }
  drawAim();
}
