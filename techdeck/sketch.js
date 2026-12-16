// Tech deck.
// Press the middle of the board and drag to push it round: it rolls along its length, grips across it, swings
// round when you push near an end, and coasts a little when you let go. For a moment after a push the middle
// will not push again (a press there flicks instead), so a trick straight after a push is not eaten by a second
// push. A board that rolls out of shot cuts straight back to the middle.
// The rack, bottom left: every deck, spinning slowly. Click one to swap it in for the one on the floor.
// From the floor, drag and let go while moving to flick: how fast sets the pop, sideways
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
const LAND_TILT = 40;          // landings flatter than this are wheels down and count (stomped or not); steeper is a bail
const PUSH_GRIP = 16;          // how tightly the board follows a finger pushing it (per second)
const ROLL_DRAG = 1.7;         // how quickly a rolling board slows along its length (per second): low = it coasts
const SKID_DRAG = 14;          // how quickly sideways sliding dies (the wheels grip across)
const PUSH_STEER = 9;          // how quickly a pushed board swings round to roll the way you push
const TOP_SPEED = 5.5;         // deck lengths per second, the fastest a push gets it going
const PUSH_CARRY = 0.55;       // share of a push's speed the board keeps rolling with when you let go (lower = stops sooner)
const PUSH_COOLDOWN = 0.8;     // seconds after letting go of a push before the middle pushes again (until then a press there flicks)
const RACK_SPIN = 7;           // seconds for a deck in the rack to turn once
const MIN_FLICK = 2.0;         // deck lengths per second, below which a release does nothing
const SPIN_BASE = 2.75, SPIN_GAIN = 0.8;   // a sideways drag spins at base + gain x flick speed past the dead zone (a clean kickflip is a sideways flick of about 7)
const TAIL_SPIN_BASE = 6, TAIL_SPIN_GAIN = 1.2;   // an angled tail flick spins at base + gain x flick speed (a clean kickflip is a flick of about 3)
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
let boardModel, boardTex, baseY, bentGid = 0, bentAmp = 0;
const FLOOR = [191, 191, 189];   // flat floor grey (about 25%)
const FLEX_K = 900, FLEX_C = 26;   // the deck's bend springs back: about 5 swings a second, dying out in a quarter of a second
const FLEX_MAX = 0.5;              // model units the middle dips at full bend (the model is 9.6 long)
const prev = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, flex: 0 };   // last physics step, so drawing can blend between steps
const pointer = { x: -1e4, y: -1e4, type: '' };
let pushReadyAt = 0, resetAt = -1e9, swapAt = -1e9, backAt = -1e9, backIx = -1;
let press = null, streak = 0, best = +(localStorage.getItem('techdeck-best') || 0), hudCtx, acc = 0, flashTimer;
const el = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dead = (v, z) => Math.sign(v) * Math.max(0, Math.abs(v) - z);

const QUERY = new URLSearchParams(location.search), PREVIEW = QUERY.has('preview');   // ?preview: the front-page tile plays itself
const SHARE = +QUERY.get('share') || (PREVIEW ? 0.3 : DECK_SHARE);   // ?share=0.5 for a close look
const deckLength = () => clamp(width * SHARE, 110, 900);

// ---------- decks ----------
// the Ramp deck, then the peeps (black decks, built from the Ramp texture in art.js). The one on the floor is remembered
const DECKS = [
  { name: 'ramp' },
  { name: 'brows', src: 'decks/peep-brows.webp' },
  { name: 'tongue', src: 'decks/peep-tongue.webp' },
  { name: 'quiff', src: 'decks/peep-quiff.webp' },
  { name: 'rainbow', src: 'decks/peep-rainbow.webp' },
  { name: 'sunny', src: 'decks/peep-sunny.webp' },
];
let deckIx = clamp(Math.floor(+localStorage.getItem('techdeck-deck')) || 0, 0, DECKS.length - 1);
const RACK_ON = MODEL && !PREVIEW && window.top === window;
const rackLift = DECKS.map(() => ({ y: 0, v: 0 }));
let rackHover = -1, rackCache = null;
// a hard cut, then a quick scale push back up to full size: held frames at 24 fps, not a tween
const CUT_PUSH = [0.85, 0.9, 0.94, 0.97, 0.99];
function cutScale(t0) {
  const f = Math.floor((performance.now() - t0) / (1000 / 24));
  return f >= 0 && f < CUT_PUSH.length ? CUT_PUSH[f] : 1;
}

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
let restL = -1, restZ = 0;
const restHeight = () => { const L = deckLength(); if (L !== restL) { restL = L; restZ = -lowest(rot(0, 0, 0), L / LW); } return restZ; };   // (cached: it only changes with the page size)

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
  const amp = Math.round(clamp(f, -0.6, 1.4) * FLEX_MAX * 60) / 60;   // coarse steps: each change re-uploads the model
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
p5.disableFriendlyErrors = true;   // p5's argument checks cost a lot every frame
function preload() {
  if (!MODEL) return;
  boardModel = loadModel('model/fingerboard_ramp.obj');
  boardTex = loadImage('model/fingerboard_ramp_tex.png');
  DECKS.forEach(dk => { if (dk.src) dk.img = loadImage(dk.src); });
}
function setup() {
  pixelDensity(Math.min(1.5, window.devicePixelRatio || 1));   // 1.5 is sharp enough and much lighter than 2 on retina
  createCanvas(windowWidth, windowHeight, WEBGL);
  setAttributes('antialias', true);
  noStroke();
  textureMode(NORMAL);
  makeGeometry();
  gripTex = makeGrip();
  underTex = makeUnderside();
  if (MODEL) DECKS.forEach(dk => { dk.tex = dk.img ? makePeepDeck(boardTex, dk.img) : boardTex; });
  if (document.fonts) document.fonts.ready.then(() => { rackCache = null; });   // the hint can change height once its font is in
  hudCtx = el('hud').getContext('2d');
  sizeHud();
  deck.z = restHeight();
  keepPrev();
  showScore();
  bindInput();
  window.deck = deck;   // handy for poking at in the console
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); sizeHud(); rackCache = null; }
function sizeHud() {
  const c = el('hud'), r = window.devicePixelRatio || 1;
  c.width = innerWidth * r; c.height = innerHeight * r;
  hudCtx.setTransform(r, 0, 0, r, 0, 0);
}

// ---------- input ----------
function bindInput() {
  addEventListener('pointerdown', e => {
    if (e.button > 0 || (e.target.closest && e.target.closest('a'))) return;
    pointer.type = e.pointerType;
    const r = rackAt(e.clientX, e.clientY);
    if (r !== -1) { if (r >= 0) pickDeck(r); press = { ignore: true }; return; }   // the rack takes its own clicks
    if (deck.air) { tryCatch(e.clientX, e.clientY); press = { ignore: true }; return; }
    if (!ready()) { press = { ignore: true }; return; }
    press = { x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, t0: performance.now(), flipped: onBack(), hist: [[performance.now(), e.clientX, e.clientY]] };
    const zone = zoneAt(e.clientX, e.clientY);
    if (zone && zone.tail) {                     // a finger on a tail: it dips, and angling it left / right will kickflip
      press.tail = true; press.end = zone.end;
      deck.grab = { tail: zone.end, lean: 0, held: 0 };
    } else if (zone && pushReady()) {            // a finger on the middle: it pins there and pushes the board round
      // (just after a push it does not: the press is a flick, as if from the floor)
      const d = deck, rx = zone.g[0] - d.x, ry = zone.g[1] - d.y, cs = Math.cos(d.yaw), sn = Math.sin(d.yaw);
      press.push = true;
      deck.push = { ou: rx * cs + ry * sn, ov: -rx * sn + ry * cs, fx: zone.g[0], fy: zone.g[1], fvx: 0, fvy: 0, t: performance.now() };
    }
  });
  addEventListener('pointermove', e => {
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.moved = true; pointer.type = e.pointerType;
    if (!press || press.ignore) return;
    const now = performance.now();
    press.cx = e.clientX; press.cy = e.clientY;
    press.hist.push([now, e.clientX, e.clientY]);
    if (press.tail && deck.grab) deck.grab.lean = clamp((e.clientX - press.x) / (0.7 * deckLength()), -1, 1);
    if (press.push && deck.push) {               // where the finger is on the floor, and how fast it is going
      const P = deck.push, g = unproject(e.clientX, e.clientY, deck.z), dt = Math.max(0.008, (now - P.t) / 1000);
      P.fvx += ((g[0] - P.fx) / dt - P.fvx) * 0.5; P.fvy += ((g[1] - P.fy) / dt - P.fvy) * 0.5;
      P.fx = g[0]; P.fy = g[1]; P.t = now;
    }
    while (press.hist.length > 2 && now - press.hist[0][0] > 140) press.hist.shift();
  });
  const release = () => {
    const p = press; press = null;
    const held = deck.grab ? deck.grab.held || 0 : 0;
    deck.grab = null; deck.push = null;
    if (!p || p.ignore) return;
    const now = performance.now(), h = p.hist, a = h[0], b = h[h.length - 1];
    if (p.flipped && now - p.t0 < 350 && Math.hypot(p.cx - p.x, p.cy - p.y) < 10) { bop(); return; }   // a quick tap on a board lying on its back
    if (p.push) {                               // letting go of a push: it rolls on, slower, and the middle rests a moment
      deck.vx *= PUSH_CARRY; deck.vy *= PUSH_CARRY; deck.wy *= PUSH_CARRY;
      pushReadyAt = now + PUSH_COOLDOWN * 1000;
      return;
    }
    if (now - b[0] > 70 || h.length < 2) {      // stopped before letting go: no flick (a tap on a tail pops it, held right down it is an impossible)
      if (p.flipped) { bop(); return; }
      if (p.tail) { if (held >= HOLD_FULL) flick(0, 0, 0, true, p.end, held); else ollie(p.end); }
      return;
    }
    const dt = Math.max(16, b[0] - a[0]) / 1000;
    const launched = flick((b[1] - a[1]) / dt, (b[2] - a[2]) / dt, p.tail ? TAIL_FLICK : MIN_FLICK, p.tail, p.end, held);
    if (!launched && p.flipped) bop();
    else if (!launched && p.tail) ollie(p.end);
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', () => { press = null; deck.grab = null; deck.push = null; });
  addEventListener('blur', () => { press = null; deck.grab = null; deck.push = null; });
  addEventListener('keydown', e => { if (e.key === 'r' || e.key === 'R') reset(); });
}
function ready() { return !deck.air && deck.settle > 0.12 && Math.abs(deck.wr) + Math.abs(deck.wp) < 2 && Math.abs(deck.wy) < 6; }
const pushReady = () => performance.now() >= pushReadyAt;

// back to the middle, at rest: a hard cut with a quick scale push (R, or the board leaving the shot)
function reset() {
  Object.assign(deck, { grab: null, push: null, lR: 0, lP: 0, flex: 0, flexV: 0, x: 0, y: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, wy: 0, wp: 0, wr: 0, air: false, catch: false, tried: false, settle: 1 });
  deck.z = restHeight();
  keepPrev();
  if (press) press = { ignore: true };   // a finger still down lets go of it
  resetAt = performance.now();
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

function flick(pxVx, pxVy, minSpeed = MIN_FLICK, fromTail = false, end = 0, held = 0, perfect = false) {
  const d = deck, L = deckLength();
  const ax = pxVx / L, ay = pxVy / L, sp = Math.hypot(ax, ay);
  const impossible = fromTail && held >= HOLD_FULL;
  if (sp < minSpeed && !impossible) return false;
  let vz = clamp(3.0 + 0.3 * sp, impossible ? 3.6 : 3.0, 5.4);          // deck lengths per second
  while (vz > POP_MIN && !fits(d.z, vz)) vz -= 0.1;   // never pop it off the top of the page
  vz = Math.max(vz, POP_MIN);
  // Real spin, no auto-land: the flick sets how fast it spins, the pop sets how long it is in the air, and
  // wherever it has got to when it comes down is how it lands (flat, on its side, or grip down). Same flick,
  // same result, so it can be learnt. Only the front-page preview (perfect) still snaps to whole turns.
  const dx = dead(ax, 1.2);
  let wr = clamp(Math.sign(dx) * (SPIN_BASE * Math.min(1, Math.abs(dx) / 1.5) + SPIN_GAIN * Math.abs(dx)), -16, 16);   // radians per second
  const wy = clamp(1.1 * (fromTail ? VARIAL_GAIN : 1) * dead(ay, 1.2), -13, 13);
  if (fromTail && Math.abs(ax) > KICK_ANGLE * sp) {                         // angled off a tail: the kick spins it, harder flick = more spin
    const kick = TAIL_SPIN_BASE + TAIL_SPIN_GAIN * sp;
    if (Math.abs(wr) < kick) wr = Math.sign(ax) * kick;
  }
  const pitchTurns = impossible ? end : 0;           // fully down on the tail: the board wraps round it (kept as a set move)
  let air = 2 * vz / GRAVITY, rr = wr, ry = wy, rp = 0;
  if (perfect) {                                     // the preview: snap to whole turns, fitted to the flight
    const over = Math.abs(Math.round(d.roll / Math.PI)) % 2 === 1;
    const raw = wr * air / TWO_PI_, turns = over ? Math.sign(raw) * (Math.floor(Math.abs(raw)) + 0.5) : Math.round(raw) || Math.sign(raw);
    for (let k = 0; k < 4; k++) { rr = turns * TWO_PI_ / air; ry = Math.round(wy * air / Math.PI) * Math.PI / air; air = flightTime(vz * L, rr, ry, 0); }
  } else if (pitchTurns) {
    for (let k = 0; k < 4; k++) { rp = pitchTurns * TWO_PI_ / air; air = flightTime(vz * L, rr, ry, rp); }
  }
  d.roll = Math.round(d.roll / Math.PI) * Math.PI; d.pitch = Math.round(d.pitch / Math.PI) * Math.PI; d.lR = d.lP = 0;   // drop the lean
  d.air = true; d.catch = false; d.tried = false; d.settle = 0; d.ollie = false; d.bop = false;
  d.vz = vz * L;
  d.vx = 0.7 * d.vx + clamp(pxVx * 0.012, -0.6 * L, 0.6 * L);   // a rolling board keeps most of its roll into the trick
  d.vy = 0.7 * d.vy + clamp(pxVy * 0.012, -0.6 * L, 0.6 * L);
  d.wr = rr; d.wy = ry; d.wp = rp;
  d.roll0 = d.roll; d.yaw0 = d.yaw; d.pitch0 = d.pitch; d.planRoll = 0; d.planYaw = 0; d.planPitch = pitchTurns; d.flipped = true;
  return true;
}

const onBack = () => Math.abs(Math.round(deck.roll / Math.PI)) % 2 === 1;

// a bop on a board lying on its back: it hops and turns over to land wheels down again
function bop() {
  const d = deck, L = deckLength(), vz = 2.6;
  d.roll = Math.round(d.roll / Math.PI) * Math.PI; d.pitch = Math.round(d.pitch / Math.PI) * Math.PI; d.lR = d.lP = 0;
  let air = 2 * vz / GRAVITY, rr = 0;
  for (let k = 0; k < 4; k++) { rr = Math.PI / air; air = flightTime(vz * L, rr, 0, 0); }
  d.air = true; d.catch = false; d.tried = true; d.settle = 0; d.ollie = false; d.bop = true;
  d.vz = vz * L; d.vx *= 0.4; d.vy *= 0.4; d.wr = rr; d.wy = 0; d.wp = 0;
  d.roll0 = d.roll; d.yaw0 = d.yaw; d.pitch0 = d.pitch; d.planRoll = 0; d.planYaw = 0; d.planPitch = 0; d.flipped = false;
}

// tap a tail: that end slaps down and the board pops straight up, rocking level again
function ollie(end) {
  const d = deck, L = deckLength();
  d.roll = Math.round(d.roll / Math.PI) * Math.PI; d.pitch = Math.round(d.pitch / Math.PI) * Math.PI + end * 0.3; d.lR = d.lP = 0;
  d.air = true; d.catch = false; d.tried = false; d.settle = 0; d.ollie = true; d.bop = false;
  d.vz = 3.4 * L; d.vx *= 0.4; d.vy *= 0.4; d.wr = 0; d.wy = 0; d.wp = end * 1.5;
  d.roll0 = d.roll; d.yaw0 = d.yaw; d.planRoll = 0; d.planYaw = 0; d.planPitch = 0; d.flipped = false;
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

// what a finger on the resting board is on: a tail (which end) or the middle (push), or null off the board
function zoneAt(px, py) {
  if (!overBoard(px, py, 0.1)) return null;
  const d = deck, W = deckLength() / LW, g = unproject(px, py, d.z);
  const ru = (g[0] - d.x) * Math.cos(d.yaw) + (g[1] - d.y) * Math.sin(d.yaw);
  return Math.abs(ru) > TAIL_ZONE * W ? { tail: true, end: Math.sign(ru) } : { tail: false, g };
}

// stomp: a click on the board while it is in the air (no point given = the preview playing itself)
function tryCatch(px, py) {
  const d = deck; if (!d.air || d.tried) return;
  if (px !== undefined && !overBoard(px, py)) return;   // missed the board: nothing happens, try again
  d.tried = true;
  const L = deckLength(), W = L / LW, M = rot(d.yaw, d.pitch, d.roll);
  const clear = d.z + lowest(M, W), nz = M[8];
  if (d.vz < 0 && nz > Math.cos(CATCH_TILT * Math.PI / 180) && clear < CATCH_HEIGHT * L) {
    d.catch = true;
    d.vz = Math.min(d.vz, -3.2 * L);    // the foot pushes it down: it plants instead of bouncing
    d.flexV += 26;                      // the foot comes down: the deck starts to bow
  } else {
    flash(nz <= 0 ? 'grip side down' : nz <= Math.cos(CATCH_TILT * Math.PI / 180) ? 'not flat yet' : d.vz >= 0 ? 'too early' : 'mistimed', 'meh');
  }
}

// ---------- physics ----------
// a finger pinned on the middle of the board: the spot under it is pulled after the finger. Along the board that
// just rolls it; across, the wheels resist, so the sideways pull mostly swings the board round (more the further
// your finger is from the middle), like pushing a real fingerboard about
function pushBoard(d, dt, L, W, cs, sn, flipped) {
  const P = d.push, fade = Math.exp(-10 * dt);
  P.fvx *= fade; P.fvy *= fade;                                    // a finger that stops, stops pushing
  const px = d.x + P.ou * cs - P.ov * sn, py = d.y + P.ou * sn + P.ov * cs;   // the pinned spot, now
  let wx = P.fvx + (P.fx - px) * PUSH_GRIP, wy = P.fvy + (P.fy - py) * PUSH_GRIP;   // where it wants to go
  const sp = Math.hypot(wx, wy), top = TOP_SPEED * L;
  if (sp > top) { wx *= top / sp; wy *= top / sp; }
  const along = wx * cs + wy * sn, across = -wx * sn + wy * cs;
  if (flipped < 0) { d.vx = wx; d.vy = wy; return; }               // grip down: it just slides where it is pushed
  const lever = P.ou, c = 0.35 * L;                                // a push at the middle skids it; at an end it swings round
  // it swings round to roll the way you push (like a caster), plus the extra leverage of pushing near an end
  const toward = along >= 0 ? Math.atan2(across, along) : Math.atan2(-across, -along);
  const spin = PUSH_STEER * toward * Math.min(1, sp / L) + across * lever / (lever * lever + c * c);
  const skid = across * 0.25 * (c * c) / (lever * lever + c * c);
  d.vx = along * cs - skid * sn; d.vy = along * sn + skid * cs;
  d.wy = clamp(spin, -14, 14);
}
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
    if (flipped < 0) {                           // grip down: no wheels, it just scrubs to a stop
      const f = Math.exp(-10 * dt); d.vx *= f; d.vy *= f; d.wy *= Math.exp(-10 * dt);
    } else {                                     // on its wheels: rolls freely along its length, grips across it
      const vl = d.vx * cs + d.vy * sn, vt = -d.vx * sn + d.vy * cs;
      const nl = vl * Math.exp(-ROLL_DRAG * dt), nt = vt * Math.exp(-SKID_DRAG * dt);
      d.vx = nl * cs - nt * sn; d.vy = nl * sn + nt * cs;
      d.wy *= Math.exp(-6 * dt);
    }
    if (d.push && !d.air) pushBoard(d, dt, L, W, cs, sn, flipped);
    d.settle = Math.abs(d.vz) < 0.2 * L ? d.settle + dt : 0;
  } else d.settle = 0;

  if (outOfShot(d, L)) reset();
}

// out of shot: once the whole board is off the page (or it has stopped with its middle off it), cut it back to the
// middle. Worked out on the screen, at the board's own height, so a board up in the air near an edge still counts as in
// how far the board reaches on the screen from its middle, at this spot (it is smaller further up the page)
function reach(x, y, yaw, L, z) {
  const c = Math.cos(yaw) * 0.5 * L, s = Math.sin(yaw) * 0.5 * L, a = project(x + c, y + s, z), b = project(x - c, y - s, z);
  const m = project(x, y, z), w = 0.12 * L * Math.abs(project(x + L, y, z)[0] - m[0]) / L;   // plus the board's width
  return [Math.abs(a[0] - b[0]) / 2 + w, Math.abs(a[1] - b[1]) / 2 + w];
}
function outOfShot(d, L) {
  const z = Math.max(restHeight(), d.z), s = project(d.x, d.y, z), h = reach(d.x, d.y, d.yaw, L, z);
  const gone = s[0] - h[0] > width || s[0] + h[0] < 0 || s[1] - h[1] > height || s[1] + h[1] < 0;
  const parked = !d.air && !d.push && Math.hypot(d.vx, d.vy) < 0.05 * L && (s[0] < 0 || s[0] > width || s[1] < 0 || s[1] > height);
  return gone || parked;
}

function landed(nz) {
  const d = deck, wheelsDown = nz > Math.cos(LAND_TILT * Math.PI / 180);
  if (d.catch) d.flexV += 40;                                // planted: the board bows once more
  if (PREVIEW) return;
  if (d.bop) { d.bop = false; if (wheelsDown) flash('flipped back', 'good'); return; }   // not a trick: no streak either way
  // what it actually did in the air (no plan: the spin is real)
  const t = (d.roll - d.roll0) / TWO_PI_, startOver = Math.abs(Math.round(d.roll0 / Math.PI)) % 2 === 1;
  const nr = d.flipped ? Math.round(t * 2) / 2 : 0, ny = d.flipped ? Math.round((d.yaw - d.yaw0) / Math.PI) : 0, np = d.planPitch;
  if (!nr && !ny && !np) {                                   // a plain ollie: nice, but it does not count towards the streak
    if (d.catch || wheelsDown) flash('ollie', 'good');
    else { flash('bail', 'bad'); streak = 0; showScore(); }
    return;
  }
  if (d.catch || wheelsDown) {                               // stomped, or just landed wheels down: both count
    streak++;
    if (streak > best) { best = streak; localStorage.setItem('techdeck-best', best); }
    flash(trickName(nr, ny, np) + (d.catch ? ' · clean' : ''), 'good');
  } else {                                                   // came down on its side or grip down: say which way to adjust
    const off = startOver ? 0.5 : 0, aim = Math.max(Math.round(Math.abs(t) - off) + off, off || 1), short = Math.abs(t) < aim;   // nearest landable spin, at least one flip
    streak = 0;
    flash(nz < -0.5 ? 'grip down · ' + (short ? 'flick harder' : 'flick softer') : 'on its side · ' + (short ? 'flick harder' : 'flick softer'), 'bad');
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
let aimDrawn = false;
function drawAim() {
  const show = press && !press.ignore;
  if (aimDrawn) hudCtx.clearRect(0, 0, innerWidth, innerHeight);   // only touch the HUD when the aim line is up
  aimDrawn = !!show;
  if (!show) return;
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
  const spread = 0.05 + 0.32 * h, strength = 0.3 - 0.16 * h, layers = 6;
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
    if (ready() && millis() > nextTrick) { flick(5 * L * (Math.random() < 0.5 ? 1 : -1), -0.3 * L, MIN_FLICK, false, 0, 0, true); nextTrick = millis() + 1800; }
    return;
  }
  const M = rot(d.yaw, d.pitch, d.roll), clear = d.z + lowest(M, L / LW);
  if (d.vz < 0 && M[8] > Math.cos(14 * Math.PI / 180) && clear < 0.45 * L) tryCatch();   // (no pointer: the preview stomps for itself)
}

// ---------- the deck rack, bottom left ----------
// every deck lies in a column, like a wall rack, spinning slowly round its length. The one on the floor leaves a gap
// (its peg goes dark); click another to swap it in, and the one on the floor goes back in its slot
function rackLayout() {
  if (rackCache && rackCache.w === width && rackCache.h === height) return rackCache;
  const small = width < 720, len = clamp(Math.min(height * 0.12, width * 0.16), 56, 118), pitch = 1.8 * len / LW;
  const left = small ? 26 : 40;
  let bottom = height - (small ? 24 : 32);
  const hint = el('hint').getBoundingClientRect();
  if (left + len > hint.left - 16) bottom = Math.min(bottom, hint.top - 18);   // a narrow page: sit above the hint text
  rackCache = { w: width, h: height, len, pitch, left, bottom, top: bottom - DECKS.length * pitch, cx: left + len / 2 };
  return rackCache;
}
const slotY = (R, i) => R.top + R.pitch * (i + 0.5);
// which deck a screen point is on: its index, -2 for the empty slot, -1 off the rack
function rackAt(px, py) {
  if (!RACK_ON) return -1;
  const R = rackLayout(), i = Math.floor((py - R.top) / R.pitch);
  if (i < 0 || i >= DECKS.length || px < R.left - 18 || px > R.left + R.len + 18) return -1;
  return i === deckIx ? -2 : i;
}
function pickDeck(i) {
  backIx = deckIx; backAt = performance.now();   // the deck on the floor cuts back into its slot
  deckIx = i; swapAt = performance.now();        // and the new one cuts in on the floor
  localStorage.setItem('techdeck-deck', i);
}
// the Blender board, from deck axes (length x, width y, up z, L px long): the wheels sit where the physics wheels do
function boardModelAt(L, tex) {
  const W = L / LW, sc = L / MODEL_LEN;
  translate(0, 0, -0.37 * W + MODEL_WHEEL_Y * sc);
  scale(sc);
  applyMatrix(0, -1, 0, 0,  0, 0, -1, 0,  1, 0, 0, 0,  0, 0, 0, 1);   // model axes -> deck axes: length (z) -> x, width (x) -> -y, up (-y) -> z
  texture(tex); model(boardModel);
}
function drawRack(dt) {
  const R = rackLayout(), gl = drawingContext, t = millis() / 1000;
  gl.clear(gl.DEPTH_BUFFER_BIT);                 // always in front of the board on the floor
  ortho(-width / 2, width / 2, -height / 2, height / 2, 0, 4 * height);   // flat, in screen pixels
  camera(0, 0, height, 0, 0, 0, 0, 1, 0);
  noLights();
  for (let i = 0; i < DECKS.length; i++) {       // a peg beside each slot; the empty slot's is solid
    fill(12, 10, 8, i === deckIx ? 230 : 55);
    rect(R.left - 16 - width / 2, slotY(R, i) - 7 - height / 2, 2, 14);
  }
  ambientLight(190); directionalLight(96, 94, 90, 0.3, 0.45, -0.85);
  for (let i = 0; i < DECKS.length; i++) {
    const lf = rackLift[i], target = i === rackHover ? 10 : 0;   // hover: it slides out of the rack, with a little spring
    lf.v += (320 * (target - lf.y) - 22 * lf.v) * dt; lf.y += lf.v * dt;
    if (i === deckIx) continue;                  // out on the floor
    push();
    translate(R.cx + lf.y - width / 2, slotY(R, i) - height / 2, 0);
    if (i === backIx) scale(cutScale(backAt));
    rotateY(0.3);                                // turned a touch, so the kicked nose and tail read in 3D
    rotateX(t * TWO_PI_ / RACK_SPIN + i * 1.15); // spinning slowly round its length, each one a little behind the last
    boardModelAt(R.len, DECKS[i].tex);
    pop();
  }
  DECKS.forEach(dk => mip(dk.tex));
}

// mipmaps for each texture, once it is on the GPU
const mipped = new Set();
function mip(img) { if (img && !mipped.has(img)) { smooth(img); mipped.add(img); } }

let lastCursor = '';
const STEP = 1 / 240;
function draw() {
  if (PREVIEW) autoplay();
  const frameDt = Math.min(deltaTime, 50) / 1000;
  acc += frameDt;
  while (acc >= STEP) { step(STEP); acc -= STEP; }

  const L = deckLength(), W = L / LW, a = acc / STEP;
  const d = {};   // where to draw it: between the last two physics steps, so motion stays smooth at any frame rate
  for (const k in prev) d[k] = prev[k] + (deck[k] - prev[k]) * a;
  const M = rot(d.yaw, d.pitch, d.roll);
  const overRack = rackAt(pointer.x, pointer.y);
  rackHover = pointer.type === 'mouse' ? overRack : -1;
  if (!PREVIEW && (pointer.moved || deck.air || frameCount % 6 === 0)) {   // the hand cursor: test the board only when something changed
    pointer.moved = false;
    let cur = '';
    if (overRack !== -1) cur = overRack >= 0 ? 'pointer' : '';
    else if (deck.air) cur = !deck.tried && overBoard(pointer.x, pointer.y) ? 'pointer' : '';
    else if (deck.push) cur = 'grabbing';
    else if (ready()) { const z = zoneAt(pointer.x, pointer.y); if (z) cur = z.tail ? 'pointer' : pushReady() ? 'grab' : ''; }
    if (cur !== lastCursor) { document.documentElement.style.cursor = cur; lastCursor = cur; }
  }
  clear();
  background(FLOOR);   // the floor is just the background: a flat grey surface

  const fov = FOV, D = (height / 2) / Math.tan(fov / 2), tilt = VIEW_TILT * Math.PI / 180;
  perspective(fov, width / height, D * 0.1, D * 10);
  camera(0, D * Math.sin(tilt), D * Math.cos(tilt), 0, 0, 0, 0, 1, 0);

  noLights();
  noStroke();
  drawShadow(d, M, W, L);

  if (MODEL) { ambientLight(190); directionalLight(96, 94, 90, 0.3, 0.45, -0.85); }   // (the colour and shading are baked into the texture)
  else { ambientLight(138); directionalLight(172, 170, 164, 0.3, 0.45, -0.85); }

  push();
  translate(d.x, d.y, d.z);
  applyMatrix(M[0], M[3], M[6], 0, M[1], M[4], M[7], 0, M[2], M[5], M[8], 0, 0, 0, 0, 1);
  scale(Math.min(cutScale(resetAt), cutScale(swapAt)));   // the scale push after a cut (a reset, or a new deck)
  if (MODEL) {
    bendModel(d.flex);
    const tex = DECKS[deckIx].tex;
    boardModelAt(L, tex);
    pop();
    mip(tex);
    if (RACK_ON) drawRack(frameDt);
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

  mip(gripTex); mip(underTex);
  drawAim();
}
