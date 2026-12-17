// Live glass icon. The cursor carries the light; click the icon and it spins into the next one.
// The look is in shader.js and the objects are in objects.js. Motion is all here.

// ---- the click spin: a flip round the vertical axis (Y in After Effects), clockwise seen from above.
// Eases are After Effects influence, in percent
const SPIN = {
  seconds: 1.0,        // the whole move, overshoot included (try ?spin=1.4 in the address)
  outShare: 0.64,      // how much of that is the spin itself; the rest is coming back from the overshoot
  overshoot: 16,       // degrees past the full turn
  go: [25, 100],       // ease in, ease out: start to overshoot
  settle: [55, 75],    // ease in, ease out: overshoot back to rest
  swap: [150, 210],    // the outline changes between these angles, centred on the 180 mark
};

// ---- cursor
const LAMP_REST = [-6, 8.5];   // where the light sits when there is no cursor (x, height)
const LAMP_DEPTH = 11;         // how far behind the glass it is
const TILT = [9, 6];           // degrees it leans toward the cursor, across and up
const DRAG = 0.35;             // degrees per pixel when you drag it
const SPRING = { hz: 1.7, damping: 0.72 };
// a little bounce as the cursor lands on the icon: how high the first hop goes, as a percent of the icon's
// height, how many bounces a second, and how fast they die away (try ?bob=10)
const BOB = { height: 6, hz: 2.1, damping: 0.26 };
// the light is a narrow beam until the cursor is on the icon, then it opens up and fills the room
const BEAM = {
  rest: 3.0,           // radius of the resting beam; the icon is about 2.2 (try ?beam=2.5)
  open: 11,            // radius as it finishes opening
  spill: 0.2,          // how much light still reaches outside the resting beam (try ?spill=0.4)
};

// ---- look
let SCALE = 0.5;               // icon size: 1 fills the frame like the Blender hero (try ?scale=0.7)
let HEAT = 0.4;                // how hot the lights are: 1 is hottest, 0 is softest (try ?heat=0.7)
let COLOUR = 1.4;              // how rich the colours are: 1 is as lit (try ?colour=1.6)

let ROUND = 15;                // how rounded it is, in percent: 0 is a hard edge, 100 is a full pebble (try ?round=30)

const HOVER = 0.6, THICK = 0.95;
const BEVEL = 0.40, PUFF = 0.34;   // edge radius and how domed the faces are, both at 100 percent
const SHEEN = 0.20;                // the reflections on top always curve at least this much
const GRID = 256, FIELD = 5.8;

const params = new URLSearchParams(location.search);
if (+params.get('spin')) SPIN.seconds = +params.get('spin');
if (params.has('over')) SPIN.overshoot = +params.get('over');
if (+params.get('scale')) SCALE = +params.get('scale');
if (params.has('bob')) BOB.height = +params.get('bob');
if (+params.get('beam')) BEAM.rest = +params.get('beam');
if (params.has('spill')) BEAM.spill = +params.get('spill');
if (params.has('round')) ROUND = +params.get('round');
if (params.has('heat')) HEAT = +params.get('heat');
if (params.has('colour')) COLOUR = +params.get('colour');
const PREVIEW = params.has('preview');   // ?preview: the front-page tile, which plays itself
if (PREVIEW && !params.has('scale')) SCALE = 0.85;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const SHUT = PREVIEW || matchMedia('(hover: none)').matches ? 1 : 0;   // nothing to hover with, so leave the light open
const rad = (d) => d * Math.PI / 180;

// ---- eases
// influence in and out, as After Effects draws it: both ends arrive at a standstill
function influence([inPct, outPct]) {
  const x1 = inPct / 100, x2 = 1 - outPct / 100;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 30; i++) {
      const at = 3 * x1 * t * (1 - t) * (1 - t) + 3 * x2 * t * t * (1 - t) + t * t * t;
      if (at < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return t * t * (3 - 2 * t);
  };
}
const goEase = influence(SPIN.go), settleEase = influence(SPIN.settle);

// angle of the spin at a time in seconds, starting from a0 (0 unless clicks overlap)
function spinAngle(t, a0) {
  const split = SPIN.seconds * SPIN.outShare, peak = 360 + SPIN.overshoot;
  if (t < split) return a0 + (peak - a0) * goEase(t / split);
  return peak - SPIN.overshoot * settleEase((t - split) / (SPIN.seconds - split));
}

// ---- objects
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
function stops(list, n = 16) {
  const c = list.map(rgb), out = [];
  for (let i = 0; i < n; i++) {
    const f = (i / (n - 1)) * (c.length - 1), k = Math.min(c.length - 2, Math.floor(f));
    for (let j = 0; j < 3; j++) out.push(c[k][j] + (c[k + 1][j] - c[k][j]) * (f - k));
  }
  return out;
}

// for every grid point: distance to the outline in scene units (inside is negative), then pillow height
function shapeMap(segments) {
  const out = new Float32Array(GRID * GRID * 2), BLOCK = 8, cell = (2 * FIELD) / GRID;
  const at = (i) => ((i + 0.5) / GRID * 2 - 1) * FIELD;
  const gap = (x, y, s) => {
    const ex = s[2] - s[0], ey = s[3] - s[1], wx = x - s[0], wy = y - s[1];
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))), dx = wx - ex * t, dy = wy - ey * t;
    return Math.sqrt(dx * dx + dy * dy);
  };
  // where the outline crosses each row, to tell inside from outside
  const crossings = Array.from({ length: GRID }, (_, row) => {
    const y = at(row);
    return segments.filter((s) => s[1] > y !== s[3] > y).map(([ax, ay, bx, by]) => ((bx - ax) * (y - ay)) / (by - ay) + ax);
  });
  // work in small blocks, each looking only at the bits of outline that could be nearest to it
  for (let r0 = 0; r0 < GRID; r0 += BLOCK) {
    for (let c0 = 0; c0 < GRID; c0 += BLOCK) {
      const mid = (BLOCK - 1) / 2, x0 = at(c0 + mid), y0 = at(r0 + mid);
      const far = segments.map((s) => gap(x0, y0, s)), limit = Math.min(...far) + BLOCK * cell * 1.42;
      const close = segments.filter((_, i) => far[i] <= limit);
      for (let row = r0; row < r0 + BLOCK; row++) {
        for (let col = c0; col < c0 + BLOCK; col++) {
          const x = at(col), y = at(row);
          let best = 1e9, inside = false;
          for (const s of close) best = Math.min(best, gap(x, y, s));
          for (const c of crossings[row]) if (x < c) inside = !inside;
          out[(row * GRID + col) * 2] = inside ? -best : best;
        }
      }
    }
  }
  inflate(out);
  return out;
}

// blow the outline up like a balloon pinned round its edge: smooth everywhere, no ridges
function inflate(map) {
  const cell = (2 * FIELD) / GRID, h = new Float32Array(GRID * GRID);
  const inside = Int32Array.from(h.keys()).filter((n) => map[n * 2] < 0);
  for (let pass = 0; pass < 420; pass++) {
    for (let i = 0, n; i < inside.length; i++) n = inside[i], h[n] += 1.965 * ((h[n - 1] + h[n + 1] + h[n - GRID] + h[n + GRID] + cell * cell) / 4 - h[n]);
  }
  const top_ = Math.sqrt(h.reduce((a, b) => Math.max(a, b), 0));
  for (let n = 0; n < h.length; n++) map[n * 2 + 1] = h[n] / top_;
}

// the slow part, the shape map, is made on a background thread so nothing stutters. An icon that is needed
// before its map is back makes its own
const SEGMENTS = new Map();
function need(look) {
  if (!look.field) look.field = shapeMap(SEGMENTS.get(look.name));
  return look;
}
function bakeRest() {
  const code = `const GRID = ${GRID}, FIELD = ${FIELD}; ${inflate} ${shapeMap}
    onmessage = (e) => { const map = shapeMap(e.data[1]); postMessage([e.data[0], map], [map.buffer]); };`;
  const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  worker.onmessage = (e) => { const look = looks.find((l) => l.name === e.data[0]); look.field = look.field || e.data[1]; };
  for (const l of looks) if (!l.field) worker.postMessage([l.name, SEGMENTS.get(l.name)]);
}

function build(o) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', o.path);
  const long = path.getTotalLength(), n = 640, step = long / n;
  const raw = Array.from({ length: n + 1 }, (_, i) => path.getPointAtLength(i * step));
  const xs = raw.map((p) => p.x), ys = raw.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const s = o.size / Math.max(x1 - x0, y1 - y0);
  const pts = raw.map((p) => [(p.x - (x0 + x1) / 2) * s, ((y0 + y1) / 2 - p.y) * s]);
  const segments = [];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], d = Math.hypot(bx - ax, by - ay);
    if (d > 1e-6 && d < step * s * 1.5) segments.push([ax, ay, bx, by]);  // skip jumps between sub-paths
  }
  const a = rad(o.fade), reach = Math.max(...pts.map(([x, y]) => Math.abs(x * Math.cos(a) + y * Math.sin(a))));
  const l = rad(o.lean), ups = pts.map(([x, y]) => -x * Math.sin(l) + y * Math.cos(l));
  const lowest = Math.min(...ups), middle = (lowest + Math.max(...ups)) / 2;
  SEGMENTS.set(o.name, segments);
  return {
    name: o.name, field: null,
    glass: stops(o.glass), shadow: stops(o.shadow), deep: rgb(o.deep), lamp: rgb(o.lamp), wash: rgb(o.wash),
    rim: o.rim ? o.rim.flatMap(rgb) : null,
    rimOwn: o.rim ? 1 : 0,
    fleck: rgb(o.fleck), flecks: o.flecks, frost: o.frost, dense: o.dense,
    lean: o.lean, turn: o.turn, fade: o.fade, reach, middle: middle * SCALE, height: (HOVER - lowest) * SCALE,
  };
}

// mix two colours by hue, so amber travels to blue through pink and violet instead of through grey
function toLch(r, g, b) {
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b),
    s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.6300 * b);
  const A = 1.978 * l - 2.4286 * m + 0.4506 * s, B = 0.0259 * l + 0.7828 * m - 0.8087 * s;
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, Math.hypot(A, B), Math.atan2(B, A)];
}
function mixHue(p, q, i, u, out) {
  const [l0, c0, h0] = toLch(p[i], p[i + 1], p[i + 2]), [l1, c1, h1] = toLch(q[i], q[i + 1], q[i + 2]);
  let turn = h1 - h0;                             // hues run from -180 to 180, so opposite sides meet at pink (0)
  if (h0 * h1 > 0 || Math.abs(turn) > 4.2) turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  // a near-grey has no hue of its own, so it borrows the other colour's
  const w = c0 + c1 > 1e-4 ? (u * c1) / ((1 - u) * c0 + u * c1) : u;
  const L = l0 + (l1 - l0) * u, C = c0 + (c1 - c0) * u, h = h0 + turn * w, A = C * Math.cos(h), B = C * Math.sin(h);
  const l = (L + 0.3963 * A + 0.2158 * B) ** 3, m = (L - 0.1056 * A - 0.0639 * B) ** 3, s = (L - 0.0895 * A - 1.2915 * B) ** 3;
  out[i] = Math.max(0, 4.0767 * l - 3.3077 * m + 0.2310 * s);
  out[i + 1] = Math.max(0, -1.2684 * l + 2.6098 * m - 0.3413 * s);
  out[i + 2] = Math.max(0, -0.0042 * l - 0.7034 * m + 1.7076 * s);
}

// a mix of two looks: `c` for colour and surface, `s` for the outline
function between(a, b, c, s) {
  const out = {};
  for (const k of Object.keys(b)) {
    const u = k === 'field' ? s : c, p = a[k], q = b[k];
    if (k === 'name') out[k] = q;
    else if (u <= 0) out[k] = p;
    else if (u >= 1) out[k] = q;
    else if (typeof q === 'number') out[k] = p + (q - p) * u;
    else {
      out[k] = k === 'field' ? new Float32Array(q.length) : new Array(q.length);
      if (k === 'field') for (let i = 0; i < q.length; i++) out[k][i] = p[i] + (q[i] - p[i]) * u;
      else for (let i = 0; i < q.length; i += 3) mixHue(p, q, i, u, out[k]);
    }
  }
  return out;
}

// ---- state
let looks = [], current = 0, now, program, fieldTexture, uploaded, dirty = true;
let spin = null, queued = false;             // spin: { from, a0, t }
let frozen = null;                           // seek() pins the spin at one moment, for checking frames
const body = { lampX: LAMP_REST[0], lampZ: LAMP_REST[1], turn: 0, tip: 0, open: SHUT, lift: 0 };
const speed = { lampX: 0, lampZ: 0, turn: 0, tip: 0, open: 0, lift: 0 };
const goal = { lampX: LAMP_REST[0], lampZ: LAMP_REST[1], turn: 0, tip: 0, open: SHUT, lift: 0 };
let view, canvasEl, press = null, last = 0;
let cursor_ = null, landed = false;          // where the cursor is (null when it has left), and whether it is on the icon

function startSpin() {
  const next = (current + 1) % looks.length;
  if (calm.matches) { current = next; now = need(looks[current]); dirty = true; redraw(); return; }
  const a0 = spin ? spinAngle(spin.t, spin.a0) - 360 : 0;
  need(looks[next]);
  spin = { from: now, a0, t: 0 };
  current = next;
  wake();
}

function clickIcon() {
  // a click mid-spin waits for the top of the overshoot, where it is standing still
  if (spin && spin.t < SPIN.seconds * SPIN.outShare) queued = true;
  else startSpin();
}

function stepSpin(dt) {
  if (!spin) return 0;
  spin.t = frozen === null ? spin.t + dt : frozen;
  const split = SPIN.seconds * SPIN.outShare;
  if (queued && spin.t >= split) {
    queued = false;
    spin.t = split;
    now = looks[current];
    startSpin();
    return spin.a0;
  }
  const angle = spinAngle(spin.t, spin.a0);
  const [s0, s1] = SPIN.swap, done = (a, b) => Math.max(0, Math.min(1, (angle - a) / (b - a)));
  const swap = done(s0, s1);
  now = between(spin.from, looks[current], done(spin.a0, 360), swap * swap * (3 - 2 * swap));
  if (spin.t >= SPIN.seconds) { spin = null; now = looks[current]; lightUp(); return 0; }
  return angle;
}

function stepSprings(dt) {
  let moving = false;
  for (let left = dt; left > 1e-6; left -= 1 / 240) {
    const h = Math.min(left, 1 / 240);
    for (const k in body) {
      const { hz, damping } = k === 'lift' ? BOB : SPRING, w = 2 * Math.PI * hz;
      speed[k] += (w * w * (goal[k] - body[k]) - 2 * damping * w * speed[k]) * h;
      body[k] += speed[k] * h;
    }
  }
  for (const k in body) {
    if (Math.abs(goal[k] - body[k]) > 0.004 || Math.abs(speed[k]) > 0.01) moving = true;
    else { body[k] = goal[k]; speed[k] = 0; }
  }
  return moving;
}

// ---- camera, matched to the Blender hero
function setView() {
  const aspect = width / height;
  const tall = Math.max(13.5 / 60, 0.155 * SCALE / aspect);
  const aim = [1.2 * SCALE, -1.5 * SCALE, 6.0431 * SCALE * 0.94], eye = [aim[0] + 10.05, aim[1] - 36.75, aim[2] + 7.2];
  const b = [0, 1, 2].map((i) => eye[i] - aim[i]), bl = Math.hypot(...b);
  const back = b.map((v) => v / bl), rl = Math.hypot(back[0], back[1]);
  const right = [-back[1] / rl, back[0] / rl, 0];
  const up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
  view = { eye, right, up, back, tan: [tall * aspect, tall] };
}

function rayAt(px, py) {
  const u = (px / width * 2 - 1) * view.tan[0], v = (1 - py / height * 2) * view.tan[1];
  return [0, 1, 2].map((i) => view.right[i] * u + view.up[i] * v - view.back[i]);
}

// object axes in the world, as columns: turn (with the spin) x tip x lean
function axes(spun) {
  const a = rad(now.turn + body.turn - spun), b = rad(body.tip), c = rad(now.lean);
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return [
    ca * cc - sa * sb * sc, sa * cc + ca * sb * sc, -cb * sc,
    -sa * cb, ca * cb, sb,
    ca * sc + sa * sb * cc, sa * sc - ca * sb * cc, cb * cc,
  ];
}

function overIcon(px, py) {
  const m = axes(0), d = rayAt(px, py), o = [view.eye[0], view.eye[1], view.eye[2] - now.height].map((v) => v / SCALE);
  const local = (v, c) => v[0] * m[c * 3] + v[1] * m[c * 3 + 1] + v[2] * m[c * 3 + 2];
  const t = -local(o, 1) / local(d, 1);
  const x = local(o, 0) + local(d, 0) * t, z = local(o, 2) + local(d, 2) * t;
  const col = Math.floor((x / FIELD * 0.5 + 0.5) * GRID), row = Math.floor((z / FIELD * 0.5 + 0.5) * GRID);
  return col >= 0 && row >= 0 && col < GRID && row < GRID && looks[current].field[(row * GRID + col) * 2] < 0.25 / SCALE;
}

// ---- pointer
// the light opens while the icon is hovered, held, spinning under the cursor, or focused from the keyboard
function lightUp() {
  const held = press && press.on, keyed = canvasEl.matches(':focus-visible');
  const over = cursor_ && (overIcon(...cursor_) || (spin && goal.open === 1));
  goal.open = held || keyed || over ? 1 : SHUT;
  if (over && !landed && !held && !spin && !calm.matches) hop();
  landed = !!over;
}

// push it upward just hard enough for the first hop to reach BOB.height; the spring does the rest
function hop() {
  const d = BOB.damping, root = Math.sqrt(1 - d * d), reach = Math.exp(-d / root * Math.acos(d));
  speed.lift = (2 * Math.PI * BOB.hz * BOB.height / 100 * 8.4 * SCALE) / reach;
}

function aimAt(px, py) {
  cursor_ = [px, py];
  lightUp();
  const d = rayAt(px, py), t = (LAMP_DEPTH - view.eye[1]) / d[1];
  goal.lampX = Math.max(-17, Math.min(17, view.eye[0] + d[0] * t));
  goal.lampZ = Math.max(3, Math.min(15, view.eye[2] + d[2] * t));
  if (!press || !press.on) {
    goal.turn = (px / width * 2 - 1) * TILT[0];
    goal.tip = (py / height * 2 - 1) * TILT[1];
  }
  wake();
}

function release() {
  cursor_ = null;
  lightUp();
  goal.lampX = LAMP_REST[0];
  goal.lampZ = LAMP_REST[1];
  goal.turn = goal.tip = 0;
  wake();
}

function wake() { if (!isLooping()) { last = 0; loop(); } }

function listen() {
  const at = (e) => { const r = canvasEl.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvasEl.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    if (press && press.on) {
      press.far = Math.max(press.far, Math.hypot(x - press.x, y - press.y));
      if (press.far > 6) {
        goal.turn = press.turn + (x - press.x) * DRAG;
        goal.tip = Math.max(-50, Math.min(50, press.tip + (y - press.y) * DRAG));
        canvasEl.style.cursor = 'grabbing';
      }
    } else canvasEl.style.cursor = overIcon(x, y) ? 'pointer' : 'default';
    aimAt(x, y);
  });
  canvasEl.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e);
    press = { x, y, far: 0, on: overIcon(x, y), turn: body.turn, tip: body.tip };
    if (press.on) canvasEl.setPointerCapture(e.pointerId);
    aimAt(x, y);
  });
  const up = (e) => {
    const tap = press && press.on && press.far <= 6 && e.type === 'pointerup';
    press = null;
    if (e.pointerType === 'mouse' && e.type === 'pointerup') aimAt(...at(e)); else release();
    if (tap) clickIcon();
  };
  canvasEl.addEventListener('pointerup', up);
  canvasEl.addEventListener('pointercancel', up);
  canvasEl.addEventListener('pointerleave', () => { if (!press) release(); });
  for (const e of ['focus', 'blur']) canvasEl.addEventListener(e, () => { lightUp(); wake(); });
  canvasEl.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); clickIcon(); }
  });
}

// ---- drawing
function uploadField(gl) {
  gl.activeTexture(gl.TEXTURE7);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, fieldTexture);
  if (uploaded === now.field) return;
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, GRID, GRID, 1, gl.RG, gl.FLOAT, now.field);
  uploaded = now.field;
}

function setup() {
  createCanvas(windowWidth, windowHeight, WEBGL);
  setAttributes({ antialias: false, alpha: false });
  pixelDensity(PREVIEW ? 1 : Math.min(window.devicePixelRatio || 1, 3));
  const gl = drawingContext;
  canvasEl = gl.canvas;
  if (!(window.WebGL2RenderingContext && gl instanceof WebGL2RenderingContext)) {
    const note = document.getElementById('note');
    note.textContent = 'This needs WebGL 2, which this browser has turned off.';
    note.hidden = false;
    noLoop();
    return;
  }
  looks = OBJECTS.map(build);
  // the first icon hovers just off the floor; the rest line their centres up with it
  for (const l of looks) l.height = looks[0].height + looks[0].middle - l.middle;
  for (const l of looks) if (!l.rim) l.rim = (looks.find((x) => x.rim) || { rim: new Array(48).fill(0) }).rim;
  current = Math.max(0, OBJECTS.findIndex((o) => o.name === params.get('icon')));
  now = need(looks[current]);
  bakeRest();

  fieldTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE7);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, fieldTexture);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RG16F, GRID, GRID, 1);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
  gl.activeTexture(gl.TEXTURE0);

  program = createShader(VERT, FRAG);
  noStroke();
  setView();
  canvasEl.tabIndex = 0;
  canvasEl.setAttribute('role', 'button');
  canvasEl.setAttribute('aria-label', 'Glass icon. Press to change it.');
  fitToChip();
  if (PREVIEW) setInterval(() => { if (!document.hidden && !calm.matches) clickIcon(); }, 3200);
  else listen();
}

function draw() {
  if (!program) return;
  const dt = last ? Math.min(0.1, (performance.now() - last) / 1000) : 1 / 60;
  last = performance.now();
  const angle = stepSpin(frozen === null ? dt : 0);
  const moving = stepSprings(dt);
  render(angle);
  if (!moving && (!spin || frozen !== null)) {
    noLoop();
  }
}

// full screen resolution, unless this graphics chip truly can't keep up: time real frames once, at the start
function fitToChip() {
  const gl = drawingContext, px = new Uint8Array(4);
  const cost = () => {
    const t0 = performance.now();
    render(0);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return performance.now() - t0;
  };
  cost();                                                    // the first one includes compiling the shader
  let ms = Math.min(cost(), cost(), cost());
  while (ms > 14 && pixelDensity() > 1) {
    pixelDensity(Math.max(1, pixelDensity() * 0.8));
    cost();
    ms = Math.min(cost(), cost());
  }
}

function render(angle) {
  const gl = drawingContext, l = now;
  shader(program);
  const set = (k, v) => program.setUniform(k, v);
  uploadField(gl);
  gl.useProgram(program._glProgram);
  gl.uniform1i(gl.getUniformLocation(program._glProgram, 'uShape'), 7);
  gl.activeTexture(gl.TEXTURE0);
  const a = rad(l.fade);
  set('uRes', [gl.drawingBufferWidth, gl.drawingBufferHeight]);
  set('uTan', view.tan);
  set('uCam', view.eye);
  set('uCamRot', [...view.right, ...view.up, ...view.back]);
  set('uField', FIELD);
  set('uTurn', axes(angle));
  set('uAt', [0, 0, l.height + body.lift]);
  set('uScale', SCALE);
  set('uHeat', HEAT);
  set('uColour', COLOUR);
  set('uHalf', THICK / 2);
  set('uBevel', Math.max(0.02, BEVEL * ROUND / 100));
  set('uPuff', PUFF * ROUND / 100);
  set('uSheen', SHEEN);
  set('uFade', [Math.cos(a), Math.sin(a), l.reach]);
  set('uLamp', [body.lampX, LAMP_DEPTH, body.lampZ]);
  set('uLampTint', l.lamp);
  set('uBeam', [BEAM.rest * (BEAM.open / BEAM.rest) ** body.open, BEAM.spill + (1 - BEAM.spill) * body.open, l.height * 1.2]);
  set('uWashTint', l.wash);
  set('uGlass', l.glass);
  set('uShadow', l.shadow);
  set('uDeep', l.deep);
  set('uRim', l.rim);
  set('uRimOwn', l.rimOwn);
  set('uFrost', l.frost);
  set('uDense', l.dense);
  set('uFlecks', l.flecks);
  set('uFleck', l.fleck);
  quad(-1, -1, 1, -1, 1, 1, -1, 1);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  setView();
  wake();
}

// hold the spin at one moment, in seconds: seek(0.2). seek() lets go
function seek(t) {
  if (t === undefined) { frozen = null; spin = null; now = looks[current]; } else {
    if (!spin) { spin = { from: need(looks[current]), a0: 0, t }; current = (current + 1) % looks.length; need(looks[current]); }
    frozen = t;
  }
  redraw();
}
