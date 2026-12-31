// Tech deck.
// Press the middle of the board and drag to push it round: it rolls along its length, grips across it, swings
// round when you push near an end, and coasts a little when you let go. For a moment after a push the middle
// will not push again (a press there flicks instead), so a trick straight after a push is not eaten by a second
// push. A good push coasts a long way; near the edges of the page it brakes so it stays in shot, and one that
// still gets out cuts straight back to the middle.
// The quiver, along the bottom left: every deck stands on end in a row, face to you. Click one and it shoots out
// of its slot onto the floor, while the one on the floor flies back into its own slot.
// It opens on the led look, a cold street light; L cycles the others (?look=gel starts on one).
// From the floor, drag and let go while moving to flick: how fast sets the pop, sideways
// spins it over its long edge (kickflip / heelflip), up and down spins it
// flat (shove-it). Or press a tail and flick, read along the board, not the screen:
//   across the board, an arc at the tail the way it should spin: a shove-it
//   up the board and out to one side (diagonal left / right): a kickflip or a heelflip
//   round first, then up (or a low diagonal, in between the two): a varial
//   the same round-then-up, scooped hard: a tre flip (one flip, a full 360 shove)
//   straight up the board: an ollie. Tap a tail to pop it plain. While it is in the air, click the board to stomp it, like
// catching a skateboard under your foot. The stomp works from the top of the pop
// down, with the board within 45 degrees of flat and near the ground. A click
// while it is still rising is free; otherwise you get one try per flick.
// Colours and the deck art live in art.js.

// ---------- tuning ----------
const DECK_SHARE = 0.15;       // deck length as a share of the page width
const GRAVITY = 12;            // deck lengths per second squared
const VIEW_TILT = 52;          // degrees the camera leans back from straight down (0 = top-down, 90 = side-on)
const FOV = 0.62;              // camera field of view, radians
const TAIL_ZONE = 1.25;        // in deck widths from the middle: past this you are on a tail, before it on the trucks
const LEAN_TAIL = 14;          // degrees the tail dips while you hold it
const LEAN_ROLL = 22;          // degrees the board tips sideways while you angle a held tail
const TAIL_FLICK = 1.2;        // deck lengths per second: the gentler flick needed to trick from a tail
const HOLD_FULL = 0.4;         // seconds holding a tail all the way down: that is an impossible (the board wraps round the tail)
const LEAN_FULL = 38;          // degrees the tail dips when it is fully down
const POP_MIN = 2.8;           // the lowest pop, in deck lengths per second (a flip still fits in the air time)
const STOMP_PAD = 0.5;         // how far outside the board (in deck lengths) a click still counts as on it
const CATCH_TILT = 45;         // degrees off flat the board can be and still be caught
const CATCH_HEIGHT = 1.0;      // deck lengths above the ground, at most, to catch
const CATCH_EARLY = 0.6;       // deck lengths per second still rising that counts: a catch right at the top of the pop is fine
const LAND_TILT = 40;          // landings flatter than this are wheels down and count (stomped or not); steeper is a bail
const PUSH_GRIP = 16;          // how tightly the board follows a finger pushing it (per second)
const ROLL_DRAG = 0.75;        // how quickly a rolling board slows along its length (per second): low = it coasts
const SKID_DRAG = 14;          // how quickly sideways sliding dies (the wheels grip across)
const PUSH_STEER = 9;          // how quickly a pushed board swings round to roll the way you push
const TOP_SPEED = 5.5;         // deck lengths per second, the fastest a push gets it going
const PUSH_CARRY = 0.85;       // share of a push's speed the board keeps rolling with when you let go (lower = stops sooner)
const LAND_KEEP = 0.8;         // share of its roll a board keeps through a landing, so it rolls away from a trick
const EDGE_ZONE = 0.2;         // share of the page, in from each edge, where a rolling board brakes so it stays in shot
const EDGE_BRAKE = 9;          // how hard it brakes at the very edge (per second)
const PUSH_COOLDOWN = 0.8;     // seconds after letting go of a push before the middle pushes again (until then a press there flicks)
const FLY_HOME = 0.5;          // seconds the deck on the floor takes to fly back into its slot when another is picked
const FLY_OUT = 0.56;          // seconds the picked deck takes to fly out of the quiver and land on the floor
const MIN_FLICK = 2.0;         // deck lengths per second, below which a release does nothing
const SPIN_BASE = 2.75, SPIN_GAIN = 0.8;   // a sideways drag spins at base + gain x flick speed past the dead zone (a clean kickflip is a sideways flick of about 7)
const TAIL_SPIN_BASE = 6, TAIL_SPIN_GAIN = 1.2;
const SHUV_BASE = 3.6, SHUV_GAIN = 0.5;  // a tail shove spins flat at base + gain x flick speed (radians per second: a clean 180 is a flick of about 3)
const SHUV_BELOW = 32;         // tail flick angles, degrees up from straight across the board: under this it shoves...
const FLIP_ABOVE = 26;         // ...over this it flips (so in between, it does both: a varial)...
const FLIP_UNDER = 76;         // ...and past this it is going straight up the board: no flip, an ollie   // an angled tail flick spins at base + gain x flick speed (a clean kickflip is a flick of about 3)
const TRE_FLICK = 4.5;         // deck lengths per second: a scoop (round the tail, then up the board) this hard is a tre flip, softer is a varial
const TRE_CLEAN = 7, TRE_GAIN = 0.045, TRE_MAX = 1.08;   // the scoop speed that turns it exactly once, how much each unit off that under / over turns it, and the most it can turn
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
let boardModel, boardTex, bentAmp = 0;
let stillBoard, bowBoard;   // the board in two parts, the grip tape and everything else, so the grip can stay matte: one set never bows
const FLEX_K = 1000, FLEX_C = 36;  // a wooden deck: very stiff and quick, a tiny tight bend that is gone in a few frames
                                   // (K higher: quicker; C higher: fewer bounces)
const FLEX_STOMP = 16, FLEX_LAND = 32;   // how hard it is set bowing by the foot coming down, and by the wheels hitting the floor
const FLEX_MAX = 0.17;            // model units the middle dips at full bend (the model is 9.6 long)
const prev = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, flex: 0 };   // last physics step, so drawing can blend between steps
const pointer = { x: -1e4, y: -1e4, type: '' };
let pushReadyAt = 0, resetAt = -1e9, backAt = -1e9, backIx = -1, fly = null;
let press = null, streak = 0, best = +(localStorage.getItem('techdeck-best') || 0), hudCtx, acc = 0, flashTimer;
const el = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dead = (v, z) => Math.sign(v) * Math.max(0, Math.abs(v) - z);

const QUERY = new URLSearchParams(location.search), PREVIEW = QUERY.has('preview');   // ?preview: the front-page tile plays itself
const SHARE = +QUERY.get('share') || (PREVIEW ? 0.15 : QUERY.has('folio') ? (LOFI.on ? LOFI.SHARE : 0.075) : DECK_SHARE);   // in the slideshow the frame is full screen: half the usual size so there is room to fly   // ?share=0.5 for a close look
// a phone: a share of its short side, so the board is the same size either way up, and big enough to get a finger on
// (as a share of the width it sat on the 50 / 110 px floor below). Not the front-page tile, nor when ?share= is given
const PHONE_SHARE = !PREVIEW && !QUERY.has('share') && document.documentElement.classList.contains('phone') ? (QUERY.has('folio') ? 0.24 : 0.36) : 0;
const deckLength = () => PHONE_SHARE ? Math.min(screen.width, screen.height) * PHONE_SHARE : clamp(width * SHARE, PREVIEW || QUERY.has('folio') ? 50 : 110, 900);

// ---------- decks ----------
// the peeps: black decks, built from the board's texture in art.js. (The Ramp deck is out for now: { name: 'ramp' },
// with no src, brings it back.) The one on the floor is remembered, by name
const DECKS = [
  { name: 'brows', src: 'decks/peep-brows.webp', base: [140, 235, 40], wheel: [176, 38, 255], wear: { scuff: 1.0, bald: 3, edge: 0.8, ends: 0.6, scrape: 10, mark: null } },
  { name: 'tongue', src: 'decks/peep-tongue.webp', pattern: { n: 4, size: 1.0, stagger: 0.14, tilt: 0.25 }, wheel: [255, 46, 147], wear: { scuff: 2.2, bald: 9, edge: 1.6, ends: 1.4, scrape: 26, mark: [255, 46, 147] } },
  { name: 'quiff', src: 'decks/peep-quiff.webp', base: [240, 240, 236], pattern: { n: 5, size: 0.95, stagger: 0.12, tilt: 0.22 }, wheel: [57, 255, 20], wear: { scuff: 0.5, bald: 1, edge: 0.3, ends: 0.3, scrape: 4, mark: null } },
  { name: 'rainbow', src: 'decks/peep-rainbow.webp', wheel: [255, 122, 0], wear: { scuff: 1.6, bald: 5, edge: 2.2, ends: 0.9, scrape: 16, mark: [0, 229, 255] } },
  { name: 'sunny', src: 'decks/peep-sunny.webp', pattern: { n: 1, size: 2.7, stagger: 0, tilt: 0 }, wheel: [0, 229, 255], wear: { scuff: 2.8, bald: 12, edge: 1.2, ends: 2.0, scrape: 34, mark: null } },
  { name: 'chaos', src: 'decks/peep-rainbow.webp', base: [90, 175, 255], pattern: { n: 3, size: 1.25, stagger: 0.1, tilt: 0.3 }, wheel: [[57, 255, 20], [255, 46, 147], [0, 229, 255], [255, 122, 0]], wear: { scuff: 1.3, bald: 6, edge: 1.4, ends: 1.0, scrape: 20, mark: [176, 38, 255] } },
];
let deckIx = Math.max(0, DECKS.findIndex(dk => dk.name === localStorage.getItem('techdeck-deck')));
const RACK_ON = MODEL && !PREVIEW && (window.top === window || QUERY.has('folio'))   // folio: in the portfolio slideshow's frame, the quiver too
  && !document.documentElement.classList.contains('phone');   // a phone: no quiver, and so no kicker or rail either (BAG_ON)
const rackLift = DECKS.map(() => ({ y: 0, v: 0 }));
let rackHover = -1, rackCache = null;

// ---------- lighting looks ----------
// Without lamps the light is flat, from the top left (ambient + key). Lamps light the board, light a pool on the floor
// (beam: how tight it is, floor: how much of the lamp the floor gives back), and each casts its own shadow, which takes
// away that lamp's light and nothing else (so with two coloured lamps, each shadow is the other lamp's colour).
// gloss and sheen: how tight and how strong the shine on the decks is, in the lamps' own colours.
// Lamp positions are in deck lengths: x across, y up the page (negative is further away), z height
const LOOKS = {
  lofi: {                        // the reel's opening shot (lofi.js): black, with a glow round the board instead of a pool under a lamp
    floor: [12, 11, 11], ink: 'light', ambient: [178, 172, 166], shade: 0.92, gloss: 22, sheen: 0.35, halo: true,
    lamps: [{ at: [-1.3, -1.5, 3.2], color: [255, 240, 222], floor: 0, beam: 2, power: 0.8 }],
  },
  day: { floor: [191, 191, 189], ink: 'dark', ambient: [190, 190, 190], key: [96, 94, 90], shade: 0.3 },
  slate: { floor: [74, 74, 72], ink: 'light', ambient: [150, 150, 148], key: [118, 116, 112], shade: 0.45 },
  sodium: {                      // a street light: warm, from overhead, on dark tarmac
    floor: [24, 25, 30], ink: 'light', ambient: [104, 104, 118], grain: 0.12, shade: 0.8, gloss: 14, sheen: 0.4,
    lamps: [{ at: [-0.8, -1.3, 3.4], color: [255, 156, 72], floor: 0.6, beam: 5, power: 1.7 }],
  },
  led: {                         // a newer street light: cold white, a tighter pool
    floor: [26, 27, 29], ink: 'light', ambient: [104, 106, 114], grain: 0.12, shade: 0.8, gloss: 14, sheen: 0.4,
    lamps: [{ at: [0.5, -0.9, 3.8], color: [226, 234, 255], floor: 0.55, beam: 9, power: 1.4 }],
  },
  gel: {                         // coloured lamps on black: orange-red from the left, blue-violet from the right, a little
    floor: [8, 8, 10], ink: 'light', ambient: [84, 80, 92], grain: 0.06, shade: 0.9, gloss: 5, sheen: 0.9,   // green from the back
    lamps: [
      { at: [-2.9, -1.2, 2.2], color: [255, 78, 22], floor: 0.4, beam: 3, power: 2.2 },
      { at: [2.9, -1.6, 2.4], color: [84, 116, 255], floor: 0.4, beam: 3, power: 2.2 },
      { at: [0, -3.2, 2.5], color: [30, 190, 96], floor: 0.1, beam: 3, power: 1.5 },
    ],
  },
  dawn: {                        // a low sun of a pool on warm slate: pale amber in the middle, out through orange to a red rim
    floor: [80, 78, 80], ink: 'light', ambient: [130, 122, 130], grain: 0.16, shade: 0.75, gloss: 14, sheen: 0.4,
    lamps: [{
      at: [0, -2.1, 3.8], color: [255, 168, 92], beam: 6, power: 1.3,
      // the pool's colour by how much light gets there: [from, to, r, g, b], each mixed over the last
      ramp: [[0.04, 0.38, 226, 70, 56], [0.2, 0.72, 234, 102, 40], [0.5, 1.05, 232, 138, 62]],
    }],
  },
};
const LOOK_NAMES = Object.keys(LOOKS).filter(n => n !== 'lofi');   // (lofi draws the page its own way, so L does not cycle to it)
let lookName = LOFI.on ? 'lofi' : LOOKS[QUERY.get('look')] ? QUERY.get('look') : 'led', LOOK = LOOKS[lookName];
function setLook(name) {
  lookName = name; LOOK = LOOKS[name];
  const bg = `rgb(${LOOK.floor.join(',')})`, root = document.documentElement;
  root.classList.toggle('night', LOOK.ink === 'light');   // light type on the dark looks
  root.style.background = document.body.style.background = bg;
}
const lampAt = lp => { const L = deckLength(); return [lp.at[0] * L, lp.at[1] * L, lp.at[2] * L]; };
// how much of a lamp reaches a spot on the floor: 1 straight under it
function poolAt(lp, x, y) {
  const P = lampAt(lp);
  return Math.pow(P[2] / Math.hypot(P[0] - x, P[1] - y, P[2]), lp.beam);
}
// the shine on the decks (p5 leaves it switched on from one look to the next, so it is set either way)
function shine() {
  _renderer._useSpecularMaterial = false;
  if (LOOK.gloss) { specularMaterial(255); shininess(LOOK.gloss); }
}
const sheenOf = c => specularColor(...c.map(v => Math.min(255, v * LOOK.sheen)));
// light the board (or a deck in flight) where it is: nearer a lamp, more of it
function lightBoard(x, y) {
  noLights();
  shine();
  ambientLight(...LOOK.ambient);
  if (!LOOK.lamps) { directionalLight(...LOOK.key, 0.3, 0.45, -0.85); return; }
  for (const lp of LOOK.lamps) {
    const k = lp.power * Math.sqrt(poolAt(lp, x, y)), c = lp.color.map(v => v * k), P = lampAt(lp);
    if (LOOK.gloss) sheenOf(c);
    pointLight(...c, P[0], P[1], P[2]);
  }
}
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
// more 3x3 rotation bits (row-major, like rot), for the quiver and the flights in and out of it
const mul3 = (A, B) => [
  A[0] * B[0] + A[1] * B[3] + A[2] * B[6], A[0] * B[1] + A[1] * B[4] + A[2] * B[7], A[0] * B[2] + A[1] * B[5] + A[2] * B[8],
  A[3] * B[0] + A[4] * B[3] + A[5] * B[6], A[3] * B[1] + A[4] * B[4] + A[5] * B[7], A[3] * B[2] + A[4] * B[5] + A[5] * B[8],
  A[6] * B[0] + A[7] * B[3] + A[8] * B[6], A[6] * B[1] + A[7] * B[4] + A[8] * B[7], A[6] * B[2] + A[7] * B[5] + A[8] * B[8],
];
const Rx = a => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const Ry = a => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const Rz = a => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const applyRot = M => applyMatrix(M[0], M[3], M[6], 0, M[1], M[4], M[7], 0, M[2], M[5], M[8], 0, 0, 0, 0, 1);
function quat(M) {             // rotation -> unit quaternion [w, x, y, z]
  const t = M[0] + M[4] + M[8];
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); return [0.25 / s, (M[7] - M[5]) * s, (M[2] - M[6]) * s, (M[3] - M[1]) * s]; }
  if (M[0] > M[4] && M[0] > M[8]) { const s = 2 * Math.sqrt(1 + M[0] - M[4] - M[8]); return [(M[7] - M[5]) / s, 0.25 * s, (M[1] + M[3]) / s, (M[2] + M[6]) / s]; }
  if (M[4] > M[8]) { const s = 2 * Math.sqrt(1 + M[4] - M[0] - M[8]); return [(M[2] - M[6]) / s, (M[1] + M[3]) / s, 0.25 * s, (M[5] + M[7]) / s]; }
  const s = 2 * Math.sqrt(1 + M[8] - M[0] - M[4]); return [(M[3] - M[1]) / s, (M[2] + M[6]) / s, (M[5] + M[7]) / s, 0.25 * s];
}
function unquat([w, x, y, z]) {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}
// turn smoothly from one rotation to another, the short way round (t from 0 to 1)
function turnBetween(A, B, t) {
  const a = quat(A); let b = quat(B), d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map(v => -v); d = -d; }
  if (d > 0.9995) { const r = a.map((v, k) => v + (b[k] - v) * t), n = Math.hypot(...r); return unquat(r.map(v => v / n)); }
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return unquat(a.map((v, k) => wa * v + wb * b[k]));
}
const bez = (p0, p1, p2, p3, u) => { const v = 1 - u; return p0.map((_, k) => v * v * v * p0[k] + 3 * v * v * u * p1[k] + 3 * v * u * u * p2[k] + u * u * u * p3[k]); };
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

// Which of the model's faces are the grip tape: the ones drawn from the grip's patch of the texture, plus the thin edge
// that joins them up (its corners are all corners of the grip). The model also has the Ramp wordmark lying on the grip,
// between the two sets of bolts: that is left out, so the tape is plain
const GRIP_UV = { x0: 455 / 1024, x1: 905 / 1024, y0: 292 / 1024 };
function splitGrip(g) {
  const pairs = Array.isArray(g.uvs[0]), corners = new Set(), at = i => { const v = g.vertices[i]; return v.x.toFixed(4) + ',' + v.y.toFixed(4) + ',' + v.z.toFixed(4); };
  const onPatch = i => { const u = pairs ? g.uvs[i][0] : g.uvs[2 * i], v = pairs ? g.uvs[i][1] : g.uvs[2 * i + 1]; return u > GRIP_UV.x0 && u < GRIP_UV.x1 && v > GRIP_UV.y0; };
  g.faces.forEach(f => { if (f.every(onPatch)) f.forEach(i => corners.add(at(i))); });
  const onWordmark = i => { const v = g.vertices[i]; return Math.abs(v.x) < 0.5 && Math.abs(v.z) < 1.55 && v.y < -0.37; };
  const grip = [], rest = [];
  g.faces.forEach(f => { if (f.every(i => corners.has(at(i)))) grip.push(f); else if (!f.every(onWordmark)) rest.push(f); });
  return { grip, rest };
}
// a model of just these faces of another one
function partOf(g, faces, gid) {
  const out = new p5.Geometry(), pairs = Array.isArray(g.uvs[0]), ids = new Map();
  out.gid = gid;
  out.faces = faces.map(f => f.map(i => {
    if (!ids.has(i)) {
      ids.set(i, out.vertices.length);
      out.vertices.push(g.vertices[i]); out.vertexNormals.push(g.vertexNormals[i]);
      out.uvs.push(...(pairs ? g.uvs[i] : [g.uvs[2 * i], g.uvs[2 * i + 1]]));
    }
    return ids.get(i);
  }));
  return out;
}

// The deck's flat middle is a few long faces with no points along them, so they cannot bow (the bolts would
// dip through them). Cut every edge longer than `max` (along the board) in half until none is
function cutLongFaces(g, max) {
  const V = g.vertices, N = g.vertexNormals, U = g.uvs, pairs = Array.isArray(U[0]), mids = new Map();
  const mid = (a, b) => {
    const key = a < b ? a + '_' + b : b + '_' + a;
    if (!mids.has(key)) {
      mids.set(key, V.length);
      V.push(p5.Vector.lerp(V[a], V[b], 0.5)); N.push(p5.Vector.lerp(N[a], N[b], 0.5));
      if (pairs) U.push([(U[a][0] + U[b][0]) / 2, (U[a][1] + U[b][1]) / 2]);
      else U.push((U[2 * a] + U[2 * b]) / 2, (U[2 * a + 1] + U[2 * b + 1]) / 2);
    }
    return mids.get(key);
  };
  const run = (a, b) => Math.abs(V[a].z - V[b].z), out = [], todo = g.faces.slice();
  while (todo.length) {
    const [a, b, c] = todo.pop(), ab = run(a, b), bc = run(b, c), ca = run(c, a), most = Math.max(ab, bc, ca);
    if (most <= max) { out.push([a, b, c]); continue; }
    const [p, q, o] = most === ab ? [a, b, c] : most === bc ? [b, c, a] : [c, a, b], m = mid(p, q);   // the longest edge first
    todo.push([p, m, o], [m, q, o]);
  }
  g.faces = out;
}

// bow the model: the middle dips and the ends lift, while the wheels stay where they are. Only the points' positions go
// to the graphics card (re-sending the whole model, the p5 way, took long enough to drop frames on every landing)
function bendModel(f) {
  const amp = clamp(f, -1, 1.4) * FLEX_MAX, gl = drawingContext, parts = Object.values(bowBoard);
  if (Math.abs(amp - bentAmp) < 0.003) return;
  const gpu = parts.map(g => _renderer.retainedMode.geometry[g.gid]);
  if (!gpu.every(b => b && b.vertexBuffer)) return;     // not on the graphics card yet: that happens the first time the board is drawn
  parts.forEach((g, n) => {
    for (let i = 0; i < g.basePos.length; i += 3) {
      const u = g.basePos[i + 2] / (MODEL_LEN / 2);
      g.bentPos[i + 1] = g.basePos[i + 1] + amp * ((1 - u * u) - 0.556);   // +y is down
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu[n].vertexBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, g.bentPos);
  });
  bentAmp = amp;
}

// ---------- setup ----------
p5.disableFriendlyErrors = true;   // p5's argument checks cost a lot every frame
function preload() {
  if (!MODEL) return;
  boardModel = loadModel('model/fingerboard_ramp.obj');
  boardTex = loadImage('model/fingerboard_ramp_tex.png');
  DECKS.forEach(dk => { if (dk.src) dk.img = loadImage(dk.src); });
  clientImgs = ['clients-a', 'clients-b'].map(n => loadImage('stickers/' + n + '.webp'));   // the client list, as stickers
  lotImgs = Array.from({ length: 8 }, (_, i) => loadImage('lots/lot' + (i + 1) + '.webp'));   // Lots, season 1
  faceImgs = Array.from({ length: FACE_COUNT }, (_, i) => loadImage('faces/f' + String(i + 1).padStart(2, '0') + '.webp'));   // the old stickers on the floor
  if (BAG_ON) stickerImgs = STICKERS.map(n => loadImage('stickers/' + n + '.webp'));   // for the kicker and rail
}
function setup() {
  setLook(lookName);
  pixelDensity(Math.min(1.5, window.devicePixelRatio || 1));   // 1.5 is sharp enough and much lighter than 2 on retina
  if (LOFI.on) { const z = LOFI.size(); pixelDensity(z.density); createCanvas(z.w * z.p, z.h * z.p, WEBGL); }
  else createCanvas(windowWidth, windowHeight, WEBGL);
  setAttributes('antialias', true);
  noStroke();
  textureMode(NORMAL);
  makeGeometry();
  gripTex = makeGrip();
  underTex = makeUnderside();
  if (MODEL) {
    // the board as it came, for the quiver and the flights (they never bow); the one on the floor gets its long faces cut
    const parts = splitGrip(boardModel);
    stillBoard = { grip: partOf(boardModel, parts.grip, 'still-grip'), rest: partOf(boardModel, parts.rest, 'still-rest') };
    bowBoard = { grip: partOf(boardModel, parts.grip, 'bow-grip'), rest: partOf(boardModel, parts.rest, 'bow-rest') };
    for (const g of Object.values(bowBoard)) {
      cutLongFaces(g, 0.8);
      g.basePos = Float32Array.from(g.vertices.flatMap(v => [v.x, v.y, v.z]));
      g.bentPos = g.basePos.slice();
    }
    const black0 = makeBlackDeck(boardTex);
    DECKS.forEach(dk => {
      const black = dk.base ? makeBlackDeck(boardTex, dk.base) : cloneCanvas(black0);        // each deck gets its own neon wheels, black bearings and wear
      if (LOFI.on) LOFI.plastic(black);
      paintWheels(black, boardModel, dk.wheel);
      wearGrip(black, dk.wear);
      dk.tex = dk.img ? makePeepDeck(black, dk.img, black.width, -Math.PI / 2, LOFI.on ? null : dk.wear, dk.base, dk.pattern) : boardTex;
      if (RACK_ON) dk.rackTex = dk.img ? makePeepDeck(black, dk.img, 512, RACK_TURN, LOFI.on ? null : dk.wear, dk.base, dk.pattern) : boardTex;   // stood on end, for the quiver
    });
  }
  floorShader = createShader(FLOOR_VERT, FLOOR_FRAG);
  if (MODEL) { floorArt = LOFI.on && !LOFI.GRAFFITI ? createImage(8, 8) : makeFloorPeeps(Object.fromEntries(DECKS.map(dk => [dk.name, dk.img])));   // (lofi: just the stickers)
    floorStickers = makeFloorStickerLayer(faceImgs, clientImgs, lotImgs); }
  if (document.fonts) document.fonts.ready.then(() => { rackCache = null; });   // the hint can change height once its font is in
  hudCtx = el('hud').getContext('2d');
  sizeHud();
  deck.z = restHeight();
  keepPrev();
  showScore();
  bindInput();
  if (BAG_ON) showBag(); else if (el('bag')) el('bag').remove();
  window.deck = deck;   // handy for poking at in the console
}
function windowResized() {
  if (LOFI.on) { const z = LOFI.size(); pixelDensity(z.density); resizeCanvas(z.w * z.p, z.h * z.p); }
  else resizeCanvas(windowWidth, windowHeight);
  sizeHud(); rackCache = null;
}
function sizeHud() {
  const c = el('hud'), z = LOFI.size(), r = LOFI.on ? 1 / z.p : window.devicePixelRatio || 1;
  c.width = LOFI.on ? z.w : innerWidth * r; c.height = LOFI.on ? z.h : innerHeight * r;
  if (LOFI.on) { c.style.width = z.w * z.p + 'px'; c.style.height = z.h * z.p + 'px'; }
  hudCtx.setTransform(r, 0, 0, r, 0, 0);
}

// ---------- input ----------
function bindInput() {
  addEventListener('pointerdown', e => {
    if (e.button > 0 || (e.target.closest && e.target.closest('a'))) return;
    pointer.type = e.pointerType;
    const r = rackAt(e.clientX, e.clientY);
    if (r !== -1) { if (r >= 0) pickDeck(r); press = { ignore: true }; return; }   // the quiver takes its own clicks
    if (fly) { press = { ignore: true }; return; }                                   // and nothing else does while decks fly
    if (obstaclePressFirst(e)) { press = { ignore: true }; return; }                 // the bag, and dragging what is out of it
    // on the rail, or just off the kicker: a flick off a tail pops a trick out of it
    const popper = deck.grind || deck.onKick > 0 || (deck.air && deck.kick && performance.now() - deck.kick < 450) ? zoneAt(e.clientX, e.clientY) : null;
    if (popper && popper.tail) {
      press = { x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, t0: performance.now(), flipped: false, hist: [[performance.now(), e.clientX, e.clientY]],
        tail: true, end: popper.end, popOut: true, board: { x: deck.x, y: deck.y, yaw: deck.yaw, z: deck.z }, path: [[performance.now(), e.clientX, e.clientY]] };
      return;
    }
    if (deck.grind) { press = { ignore: true }; return; }
    if (deck.air) { tryCatch(e.clientX, e.clientY); press = { ignore: true }; return; }
    if (!ready()) { press = { ignore: true }; return; }
    press = { x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, t0: performance.now(), flipped: onBack(), hist: [[performance.now(), e.clientX, e.clientY]] };
    const zone = zoneAt(e.clientX, e.clientY);
    if (zone && zone.tail) {                     // a finger on a tail: it dips, and angling it left / right will kickflip
      press.tail = true; press.end = zone.end;
      press.board = { x: deck.x, y: deck.y, yaw: deck.yaw, z: deck.z }; press.path = [[performance.now(), e.clientX, e.clientY]];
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
    if (obstacleMove(e.clientX, e.clientY)) return;
    if (!press || press.ignore) return;
    const now = performance.now();
    press.cx = e.clientX; press.cy = e.clientY;
    press.hist.push([now, e.clientX, e.clientY]);
    if (press.tail) {
      if (press.path.length < 240) press.path.push([now, e.clientX, e.clientY]);
      if (deck.grab) {                           // the board tips toward the side the finger moves to, across the board
        const c0 = boardUV(press, press.x, press.y), c1 = boardUV(press, e.clientX, e.clientY);
        deck.grab.lean = clamp(-(c1[1] - c0[1]) / (0.4 * deckLength()), -1, 1);
      }
    }
    if (press.push && deck.push) {               // where the finger is on the floor, and how fast it is going
      const P = deck.push, g = unproject(e.clientX, e.clientY, deck.z), dt = Math.max(0.008, (now - P.t) / 1000);
      P.fvx += ((g[0] - P.fx) / dt - P.fvx) * 0.5; P.fvy += ((g[1] - P.fy) / dt - P.fvy) * 0.5;
      P.fx = g[0]; P.fy = g[1]; P.t = now;
    }
    while (press.hist.length > 2 && now - press.hist[0][0] > 140) press.hist.shift();
  });
  const release = e => {
    if (e && obstacleRelease(e.clientX, e.clientY)) { press = null; return; }
    const p = press; press = null;
    const held = deck.grab ? deck.grab.held || 0 : 0;
    deck.grab = null; deck.push = null;
    if (!p || p.ignore) return;
    if (p.popOut) {                             // off the rail or the kicker: a flick is a trick out, a tap an ollie out
      if (!deck.grind && deck.air && !(deck.kick && performance.now() - deck.kick < 800)) return;   // (too late: it already dropped off)
      if (deck.grind) { deck.afterGrind = deck.grind.name; deck.grind = null; deck.offRail = performance.now(); }
    }
    const now = performance.now(), h = p.hist, a = h[0], b = h[h.length - 1];
    if (p.flipped && now - p.t0 < 350 && Math.hypot(p.cx - p.x, p.cy - p.y) < 10) { bop(); return; }   // a quick tap on a board lying on its back
    if (p.push) {                               // letting go of a push: it rolls on, slower, and the middle rests a moment
      deck.vx *= PUSH_CARRY; deck.vy *= PUSH_CARRY; deck.wy *= PUSH_CARRY;
      pushReadyAt = now + PUSH_COOLDOWN * 1000;
      return;
    }
    if (now - b[0] > 70 || h.length < 2) {      // stopped before letting go: no flick (a tap on a tail pops it, held right down it is an impossible)
      if (p.flipped) { bop(); return; }
      if (p.tail) { if (held >= HOLD_FULL) flick(0, 0, 0, true, p.end, held); else if (!p.popOut || !deck.kick) ollie(p.end); }
      return;
    }
    const dt = Math.max(16, b[0] - a[0]) / 1000;
    const vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt;
    const launched = flick(vx, vy, p.tail ? TAIL_FLICK : MIN_FLICK, p.tail, p.end, held, false, p.tail ? tailSpin(p, Math.hypot(vx, vy) / deckLength()) : null);
    if (!launched && p.flipped) bop();
    else if (!launched && p.tail && (!p.popOut || !deck.kick)) ollie(p.end);
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', () => { press = null; deck.grab = null; deck.push = null; if (obDrag) obstacleRelease(-1e4, -1e4); });
  addEventListener('blur', () => { press = null; deck.grab = null; deck.push = null; });
  addEventListener('keydown', e => {
    if ((e.key === 'r' || e.key === 'R') && !fly) reset();
    if (!LOFI.on && (e.key === 'l' || e.key === 'L')) { setLook(LOOK_NAMES[(LOOK_NAMES.indexOf(lookName) + 1) % LOOK_NAMES.length]); flash(lookName, 'meh'); }
  });
}
function ready() { return !deck.air && deck.settle > 0.12 && Math.abs(deck.wr) + Math.abs(deck.wp) < 2 && Math.abs(deck.wy) < 6; }
const pushReady = () => performance.now() >= pushReadyAt;

// back to the middle, at rest: a hard cut with a quick scale push (R, or the board leaving the shot)
function reset() {
  Object.assign(deck, { grind: null, afterGrind: null, kick: 0, onKick: 0, grab: null, push: null, lR: 0, lP: 0, flex: 0, flexV: 0, x: 0, y: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, wy: 0, wp: 0, wr: 0, air: false, catch: false, tried: false, settle: 1 });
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

function flick(pxVx, pxVy, minSpeed = MIN_FLICK, fromTail = false, end = 0, held = 0, perfect = false, spin = null) {
  const d = deck, L = deckLength();
  const ax = pxVx / L, ay = pxVy / L, sp = Math.hypot(ax, ay);
  const impossible = fromTail && held >= HOLD_FULL;
  if (sp < minSpeed && !impossible) return false;
  setStance(fromTail, end);
  let vz = clamp(3.0 + 0.3 * sp, impossible ? 3.6 : 3.0, 5.4);          // deck lengths per second
  while (vz > POP_MIN && !fits(d.z, vz)) vz -= 0.1;   // never pop it off the top of the page
  vz = Math.max(vz, POP_MIN);
  // Real spin, no auto-land: the flick sets how fast it spins, the pop sets how long it is in the air, and
  // wherever it has got to when it comes down is how it lands (flat, on its side, or grip down). Same flick,
  // same result, so it can be learnt. Only the front-page preview (perfect) still snaps to whole turns.
  const dx = dead(ax, 1.2);
  let wr = clamp(Math.sign(dx) * (SPIN_BASE * Math.min(1, Math.abs(dx) / 1.5) + SPIN_GAIN * Math.abs(dx)), -16, 16);   // radians per second
  let wy = clamp(1.1 * dead(ay, 1.2), -13, 13);
  if (spin) { wr = spin.wr; wy = spin.wy; }             // off a tail: the gesture, read along the board (tailSpin)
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
  if (spin && spin.tre && !pitchTurns && !onBack()) {           // a tre scoop: flip and shove both turn about once in the air there is, however high it pops
    const turn = Math.min(TRE_MAX, 1 + TRE_GAIN * (sp - TRE_CLEAN)) * TWO_PI_;
    for (let k = 0; k < 4; k++) { rr = Math.sign(wr) * turn / air; ry = Math.sign(wy) * turn / air; air = flightTime(vz * L, rr, ry, 0); }
  }
  d.air = true; d.catch = false; d.tried = false; d.settle = 0; d.ollie = false; d.bop = false;
  d.vz = vz * L;
  d.vx = 0.7 * d.vx + clamp(pxVx * 0.012, -0.6 * L, 0.6 * L);   // a rolling board keeps most of its roll into the trick
  d.vy = 0.7 * d.vy + clamp(pxVy * 0.012, -0.6 * L, 0.6 * L);
  d.wr = rr; d.wy = ry; d.wp = rp;
  d.roll0 = d.roll; d.yaw0 = d.yaw; d.pitch0 = d.pitch; d.planRoll = 0; d.planYaw = 0; d.planPitch = pitchTurns; d.flipped = true;
  return true;
}

// a screen point in the held board's own terms: [along (toward the far end from the tail you hold), across]
function boardUV(p, px, py) {
  const B = p.board, g = unproject(px, py, B.z), rx = g[0] - B.x, ry = g[1] - B.y, cs = Math.cos(B.yaw), sn = Math.sin(B.yaw);
  return [-p.end * (rx * cs + ry * sn), -rx * sn + ry * cs];
}

// What a flick off a tail does, from the shape of the gesture on the board (not on the screen):
//   across the board (an arc at the tail): shove-it, spinning the way the tail was pushed
//   up the board and out to a side (diagonal): kickflip one side, heelflip the other
//   round then up, or a low diagonal in between: both, a varial (shove and flip turning together)
//   round then up, hard: a tre flip. flick() sets its spin from the air time, so one flip and the 360 come round together
//   straight up the board: no spin, an ollie
function tailSpin(p, sp) {
  const L = deckLength(), uv = p.path.map(q => [q[0]].concat(boardUV(p, q[1], q[2])));
  const last = uv[uv.length - 1];
  let k = uv.length - 2; while (k > 0 && last[0] - uv[k][0] < 90) k--;          // how it finished: the last 90ms
  const late = [last[1] - uv[Math.max(0, k)][1], last[2] - uv[Math.max(0, k)][2]];
  let total = 0, run = 0, m = 1;                                                 // how it started: the first 45% of the stroke
  for (let i = 1; i < uv.length; i++) total += Math.hypot(uv[i][1] - uv[i - 1][1], uv[i][2] - uv[i - 1][2]);
  for (m = 1; m < uv.length - 1; m++) { run += Math.hypot(uv[m][1] - uv[m - 1][1], uv[m][2] - uv[m - 1][2]); if (run >= 0.45 * total) break; }
  const early = [uv[m][1] - uv[0][1], uv[m][2] - uv[0][2]];
  const ang = v => Math.atan2(Math.max(0, v[0]), Math.abs(v[1]) + 1e-6) * 180 / Math.PI;   // 0 = straight across, 90 = straight up the board
  const tl = ang(late), te = ang(early);
  let shove = tl < SHUV_BELOW, flip = tl > FLIP_ABOVE && tl < FLIP_UNDER, side = Math.sign(late[1]) || 1, shoveSide = side;
  const curved = te < SHUV_BELOW && tl >= SHUV_BELOW && Math.hypot(early[0], early[1]) > 0.12 * L;   // went round across the board, then up it
  if (curved) { shove = true; flip = true; shoveSide = Math.sign(early[1]) || 1; }
  const wy = shove ? Math.sign(p.end * shoveSide) * (SHUV_BASE + SHUV_GAIN * sp) : 0;    // the tail goes the way it was pushed
  const kick = TAIL_SPIN_BASE + TAIL_SPIN_GAIN * sp;
  // the flip: off the side the finger leaves by; turning with the shove when both (a varial, not a hardflip)
  const wr = !flip ? 0 : shove ? Math.sign(wy) * kick : -side * kick;
  return { wr: clamp(wr, -16, 16), wy: clamp(wy, -13, 13), tre: curved && sp >= TRE_FLICK };
}

// the nose is the +length end of the deck. Popping the nose is a nollie; rolling tail-first when you pop is fakie
function setStance(fromTail, end) {
  const d = deck, along = d.vx * Math.cos(d.yaw) + d.vy * Math.sin(d.yaw);
  d.fakie = along < -0.25 * deckLength();
  d.nollie = fromTail && end > 0;
}
function withStance(name) {
  const d = deck, pre = (d.fakie ? 'fakie ' : '') + (d.nollie ? 'nollie' : '');
  if (name === 'ollie') return d.nollie ? pre : d.fakie ? 'fakie ollie' : 'ollie';
  return pre ? pre.trim() + ' ' + name : name;
}
const HYPE = { 3: 'nice', 5: 'sick', 8: 'gnarly', 12: 'unreal', 20: 'legend' };   // called out as the streak climbs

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
  setStance(true, end);
  d.roll = Math.round(d.roll / Math.PI) * Math.PI; d.pitch = Math.round(d.pitch / Math.PI) * Math.PI + end * 0.3; d.lR = d.lP = 0;
  d.air = true; d.catch = false; d.tried = false; d.settle = 0; d.ollie = true; d.bop = false;
  d.vz = 3.4 * L; d.vx *= 0.85; d.vy *= 0.85; d.wr = 0; d.wy = 0; d.wp = end * 1.5;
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
  const L = deckLength(), W = L / LW, M = rot(d.yaw, d.pitch, d.roll);
  const clear = d.z + lowest(M, W), nz = M[8];
  if (d.vz > CATCH_EARLY * L) { flash('too early', 'meh'); return; }   // still going up: say so, but it doesn't use up the try
  d.tried = true;
  if (nz > Math.cos(CATCH_TILT * Math.PI / 180) && clear < CATCH_HEIGHT * L) {
    d.catch = true;
    d.vz = Math.min(d.vz, -3.2 * L);    // the foot pushes it down: it plants instead of bouncing
    d.flexV += FLEX_STOMP;              // the foot comes down: the deck starts to bow
  } else {
    flash(nz <= 0 ? 'grip side down' : nz <= Math.cos(CATCH_TILT * Math.PI / 180) ? 'not flat yet' : 'mistimed', 'meh');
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
  if (d.grind) { d.flexV += (-FLEX_K * d.flex - FLEX_C * d.flexV) * dt; d.flex += d.flexV * dt; grindStep(d, dt, L, W); if (outOfShot(d, L)) reset(); return; }   // on the rail: it carries the board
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
    const tr = Math.round(d.roll / spin) * spin + (spin === Math.PI ? d.lR + (d.sR || 0) : 0), tp = Math.round(d.pitch / spin) * spin + (spin === Math.PI ? d.lP + (d.sP || 0) : 0);
    d.wr += (k * (tr - d.roll) - c * d.wr) * dt;
    d.wp += (k * (tp - d.pitch) - c * d.wp) * dt;
  };
  if (d.catch) { flatten(900, 60, TWO_PI_); d.wy *= Math.exp(-5 * dt); }
  else if (d.ollie && d.air) d.wp += (70 * (Math.round(d.pitch / Math.PI) * Math.PI - d.pitch) - 8 * d.wp) * dt;   // the pop rocks it level

  if (BAG_ON && railCatch(d, L, W)) return;                  // came down on the rail: a grind
  if (BAG_ON) railWalls(d, L, W);
  const onKick = BAG_ON && obst.kicker ? kickerStep(d, dt, L, W) : null, base = onKick ? onKick.z : 0;   // the kicker raises the floor under it
  const M = rot(d.yaw, d.pitch, d.roll), clear = d.z + lowest(M, W) - base;
  let touching = false;
  if (clear <= 0 && !(d.air && d.vz > 0)) {     // (no ground on the way up: the spin can swing a corner low)
    d.z -= clear; touching = true;
    if (d.vz < 0) {
      if (d.air) { d.air = false; d.ollie = false; landed(M[8]); }
      const hit = -d.vz;
      d.vz = hit > 0.35 * L ? hit * (d.catch ? 0.05 : 0.22) : 0;
      if (hit > 0.35 * L) { d.vx *= LAND_KEEP; d.vy *= LAND_KEEP; }   // wheels bite on a real landing, but it rolls on
      d.wr *= 0.6; d.wp *= 0.6;
      if (!d.catch && hit > 0.6 * L) { d.wr += (Math.random() - 0.5) * 5; d.wp += (Math.random() - 0.5) * 5; }
    }
  }
  if (BAG_ON && obst.kicker) kickerRide(d, onKick, 0, L, touching);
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
    else if (!d.push) edgeBrake(d, dt, L);
    d.settle = Math.abs(d.vz) < 0.2 * L ? d.settle + dt : 0;
    if (d.catch && d.settle > 0.15) d.catch = false;          // planted and still: an ordinary board again (a held tail dips)
  } else d.settle = 0;

  if (outOfShot(d, L)) reset();
}

// a rolling board heading for an edge of the page brakes as it gets close, harder the closer, so a good push
// coasts a long way but comes to rest in shot (the cut back to the middle is only for what still gets out)
function edgeBrake(d, dt, L) {
  const sp = Math.hypot(d.vx, d.vy); if (sp < 0.05 * L) return;
  const z = Math.max(restHeight(), d.z), s = project(d.x, d.y, z), h = reach(d.x, d.y, d.yaw, L, z);
  const ahead = project(d.x + d.vx / sp * 0.1 * L, d.y + d.vy / sp * 0.1 * L, z), mx = ahead[0] - s[0], my = ahead[1] - s[1];
  let pen = 0;
  const zx = EDGE_ZONE * width, zy = EDGE_ZONE * height;
  if (mx > 0) pen = Math.max(pen, 1 - (width - s[0] - h[0]) / zx); else if (mx < 0) pen = Math.max(pen, 1 - (s[0] - h[0]) / zx);
  if (my > 0) pen = Math.max(pen, 1 - (height - s[1] - h[1]) / zy); else if (my < 0) pen = Math.max(pen, 1 - (s[1] - h[1]) / zy);
  pen = clamp(pen, 0, 1); if (!pen) return;
  const f = Math.exp(-EDGE_BRAKE * pen * pen * dt); d.vx *= f; d.vy *= f;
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
  // every landing bows the board, stomped or not: the harder and flatter it comes down, the more. Grip down, it sags the other way
  d.flexV += FLEX_LAND * nz * clamp(-d.vz / (3.2 * deckLength()), 0.6, 1);
  if (d.drop) { d.drop = false; return; }                    // a new deck landing from the quiver: not a trick
  if (PREVIEW) return;
  if (d.bop) { d.bop = false; if (wheelsDown) flash('flipped back', 'good'); return; }   // not a trick: no streak either way
  const grind = d.afterGrind, kicked = d.kick; d.afterGrind = null; d.kick = 0;   // off the rail, or off the kicker
  // what it actually did in the air (no plan: the spin is real)
  const t = (d.roll - d.roll0) / TWO_PI_, startOver = Math.abs(Math.round(d.roll0 / Math.PI)) % 2 === 1;
  const nr = d.flipped ? Math.round(t * 2) / 2 : 0, ny = d.flipped ? Math.round((d.yaw - d.yaw0) / Math.PI) : 0, np = d.planPitch;
  if (!nr && !ny && !np && !grind) {                         // a plain ollie (or air off the kicker): nice, but it does not count towards the streak
    if (d.catch || wheelsDown) { const nm = kicked ? 'air' : withStance('ollie'); flash(nm, 'good'); CLIP.land(nm, kicked ? 1 : CLIP.points(0, 0, 0, d.nollie, d.fakie), !!d.catch); }
    else { flash('bail', 'bad'); CLIP.bail(); streak = 0; showScore(); }
    return;
  }
  if (d.catch || wheelsDown) {                               // stomped, or just landed wheels down: both count
    streak++;
    if (streak > best) { best = streak; localStorage.setItem('techdeck-best', best); }
    const trick = nr || ny || np ? withStance(trickName(nr, ny, np)) : '';
    const said = (grind ? grind + (trick ? ' · ' + trick + ' out' : '') : trick) + (HYPE[streak] ? ' · ' + HYPE[streak] : '');
    CLIP.land(said || trick, CLIP.points(nr, ny, np, d.nollie, d.fakie) + (grind ? 3 : 0), !!d.catch);
    if (d.catch) flash(said, 'stomp', 'Stomped');               // caught under the foot: its own big call, not a footnote
    else flash(said, 'good');
  } else {                                                   // came down on its side or grip down: say which way to adjust
    const off = startOver ? 0.5 : 0, aim = Math.max(Math.round(Math.abs(t) - off) + off, off || 1), short = Math.abs(t) < aim;   // nearest landable spin, at least one flip
    streak = 0; CLIP.bail();
    if (grind && !nr) { flash('bailed the ' + grind.split(' to ').pop(), 'bad'); showScore(); return; }
    flash(nz < -0.5 ? 'grip down · ' + (short ? 'flick harder' : 'flick softer') : 'on its side · ' + (short ? 'flick harder' : 'flick softer'), 'bad');
  }
  showScore();
}

function trickName(nr, ny, np = 0) {
  if (np) return !nr && !ny ? 'impossible' : 'impossible flip';
  if (nr % 1) return 'flip back';
  const r = Math.abs(nr), y = Math.abs(ny), kick = nr > 0, flip = kick ? 'kickflip' : 'heelflip';
  const same = Math.sign(ny) === Math.sign(nr);                    // the shove going the same way as the flip: varial / inward-style; against it: hardflip-style
  if (!r) return !y ? 'ollie' : y === 1 ? (ny > 0 ? 'pop shove-it' : 'FS pop shove-it') : y === 2 ? '360 shove-it' : y * 180 + ' shove-it';
  if (r === 1) {
    if (!y) return flip;
    if (y === 1) return kick ? (same ? 'varial kickflip' : 'hardflip') : (same ? 'varial heelflip' : 'inward heelflip');
    if (y === 2) return kick ? 'tre flip' : 'laser flip';
    return flip + ' ' + y * 180;
  }
  const mult = r === 2 ? 'double ' : r === 3 ? 'triple ' : r + 'x ';
  return mult + flip + (y ? ' ' + y * 180 : '');
}

// ---------- hud ----------
function showScore() {
  el('streak').textContent = String(streak).padStart(2, '0');
  el('best').textContent = String(best).padStart(2, '0');
}
function flash(text, kind, big) {
  const m = el('msg');
  if (big) { const b = document.createElement('b'); b.textContent = big; m.replaceChildren(b, document.createTextNode(text)); }
  else m.textContent = text;
  m.className = 'ui ' + kind; void m.offsetWidth;             // restart the pop if one is still showing
  m.className = 'ui show ' + kind;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { m.className = 'ui ' + kind; }, big ? 1800 : 1300);
}
let aimDrawn = false;
function drawAim() {
  const show = press && !press.ignore;
  if (aimDrawn) hudCtx.clearRect(0, 0, innerWidth, innerHeight);   // only touch the HUD when the aim line is up
  aimDrawn = !!show;
  if (!show) return;
  hudCtx.strokeStyle = hudCtx.fillStyle = LOOK.ink === 'light' ? 'rgba(240,238,232,0.45)' : 'rgba(12,10,8,0.35)';
  hudCtx.lineWidth = LOFI.on ? LOFI.px() : 2; hudCtx.setLineDash(LOFI.on ? [LOFI.px(), 3 * LOFI.px()] : [2, 6]); hudCtx.lineCap = 'round';
  hudCtx.beginPath(); hudCtx.moveTo(press.x, press.y);
  if (press.path) for (const q of press.path) hudCtx.lineTo(q[1], q[2]); else hudCtx.lineTo(press.cx, press.cy);   // off a tail the gesture's shape matters, so the line follows it
  hudCtx.stroke();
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

// A soft shadow: the board's outline on the floor, layered a little bigger each time. Flat looks drop one dark shadow
// down and to the right. With lamps, each lamp throws its own, away from it, down to the colour the floor would be
// without that lamp (so it takes away that lamp's light and nothing else); plus a faint dark contact shadow right under
// the board. They darken what is there (multiply), so the paint on the floor shows through. fade: below 1 for a deck flying higher than the board ever goes
function drawShadow(d, M, W, fade = 1) {
  const L = deckLength(), gl = drawingContext;
  const pts = SAMPLES.map(p => [
    d.x + W * (M[0] * p[0] + M[1] * p[1] + M[2] * p[2]),
    d.y + W * (M[3] * p[0] + M[4] * p[1] + M[5] * p[2]),
    d.z + W * (M[6] * p[0] + M[7] * p[1] + M[8] * p[2])]);
  const h = clamp((d.z + lowest(M, W)) / (1.6 * L), 0, 1);   // 0 on the ground, 1 high up
  const spread = 0.05 + 0.32 * h, strength = (LOOK.shade || 0.3) * (1 - 0.53 * h) * fade, layers = 6;
  const middle = hull => { let x = 0, y = 0; hull.forEach(p => { x += p[0]; y += p[1]; }); return [x / hull.length, y / hull.length]; };
  const soft = (hull, rgb, amount, grow = spread) => {
    const [cx, cy] = middle(hull), all = floorAt(cx, cy);
    // each layer takes its share of the way from the floor's colour here to rgb, so in the middle they add up to `amount`
    fill(...rgb.map((v, i) => 255 * Math.pow(1 - amount * (1 - Math.min(1, v / Math.max(all[i], 1))), 1 / layers)));
    for (let k = layers - 1; k >= 0; k--) {
      const s = 1 + grow * k / (layers - 1);
      beginShape();
      hull.forEach(p => vertex(cx + (p[0] - cx) * s, cy + (p[1] - cy) * s, 0.5));
      endShape(CLOSE);
    }
  };
  gl.disable(gl.DEPTH_TEST);
  blendMode(MULTIPLY);
  if (LOOK.halo) {               // lofi: one hard black shadow, thrown by the lamp
    const P = lampAt(LOOK.lamps[0]);
    const rim = [];                 // the deck's outline, finely enough to stay round
    for (let i = 0; i <= 28; i++) { const u = HL * (1 - Math.cos(Math.PI * i / 28)) - HL, w = halfWidth(u); for (const v of [-w, w]) rim.push([u, v, 0]); }
    const flat = rim.concat(SAMPLES).map(p => [0, 3, 6].map((r, i) => [d.x, d.y, d.z][i] + W * (M[r] * p[0] + M[r + 1] * p[1] + M[r + 2] * p[2])));
    const hull = convexHull(flat.map(([x, y, z]) => { const k = P[2] / Math.max(0.2 * P[2], P[2] - z); return [P[0] + (x - P[0]) * k, P[1] + (y - P[1]) * k]; })), [cx, cy] = middle(hull);
    fill(255 * Math.pow(1 - LOOK.shade * (1 - 0.35 * h) * fade, 1 / 4));
    for (let k = 3; k >= 0; k--) {   // (its edge stipples away the higher the board is)
      const s = 1 + (0.02 + 0.5 * h) * (k / 3 - 0.5);
      beginShape(); hull.forEach(p => vertex(cx + (p[0] - cx) * s, cy + (p[1] - cy) * s, 0.5)); endShape(CLOSE);
    }
  } else if (!LOOK.lamps) soft(convexHull(pts.map(([x, y, z]) => [x + SHADOW_X * z, y + SHADOW_Y * z])), [12, 10, 8], strength);
  else {
    LOOK.lamps.forEach((lp, j) => {
      const P = lampAt(lp);
      const hull = convexHull(pts.map(([x, y, z]) => { const k = P[2] / Math.max(0.2 * P[2], P[2] - z); return [P[0] + (x - P[0]) * k, P[1] + (y - P[1]) * k]; }));
      const [x, y] = middle(hull), all = floorAt(x, y), without = floorAt(x, y, j);
      const share = Math.max(...all.map((v, i) => (v - without[i]) / Math.max(v, 1)));   // a lamp that hardly reaches here hardly throws a shadow
      soft(hull, without, strength * clamp(1.8 * share, 0, 1));
    });
    soft(convexHull(pts.map(p => [p[0], p[1]])), [6, 5, 8], strength * 0.4 * clamp(1 - 6 * h, 0, 1), 0.12);
  }
  blendMode(BLEND);
  gl.enable(gl.DEPTH_TEST);
}

// ---------- the floor ----------
// a big flat quad on the ground, coloured in a shader: the floor colour, plus each lamp's pool (the first lamp can
// paint a colour ramp instead), plus a fine grain so it reads as a surface (and does not band), plus the graffiti
let floorShader, floorArt, floorStickers, faceImgs = [], clientImgs = [], lotImgs = [];
const FACE_COUNT = 46;   // faces/f01.webp ... (the sticker faces on the floor)
// the peeps sprayed on the floor (laid out in art.js). fade: how strong the paint still is; wear: how much of it has
// gone, all over, and the extra in the middle where the board rides. All 0 to 1; fade 0 takes it off
const FLOOR_PAINT = { fade: 0.56, wear: 0.36, middle: 0.14, reach: 1.5 };   // reach: how far out the middle goes, in deck lengths
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// the floor's colour at a spot, 0-255, as the shader works it out (without the grain); skip: leave that lamp out
function floorAt(x, y, skip = -1) {
  if (LOOK.halo) return LOFI.sky().rest[3];
  let c = LOOK.floor.slice();
  (LOOK.lamps || []).forEach((lp, j) => {
    if (j === skip) return;
    const p = poolAt(lp, x, y);
    if (lp.ramp) for (const [a, b, ...rgb] of lp.ramp) { const k = smoothstep(a, b, p); c = c.map((v, i) => v + (rgb[i] - v) * k); }
    else c = c.map((v, i) => v + lp.color[i] * lp.floor * p);
  });
  return c.map(v => Math.min(255, v));
}
const FLOOR_VERT = `
precision highp float;
attribute vec3 aPosition;
uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
varying vec2 vPos;
void main() {
  vPos = aPosition.xy;
  gl_Position = uProjectionMatrix * uModelViewMatrix * vec4(aPosition, 1.0);
}`;
const FLOOR_FRAG = `
precision highp float;
varying vec2 vPos;
uniform vec3 uBase;
uniform vec3 uLampPos[3];
uniform vec3 uLampCol[3];
uniform float uBeam[3];
uniform float uRampOn;
uniform vec3 uRampC[3];
uniform vec3 uRampA;
uniform vec3 uRampB;
uniform float uGrain;
uniform float uScale;
uniform sampler2D uArt;
uniform vec2 uStkSize;
uniform sampler2D uStk;   // the paper stickers: their own layer, so they wear like paper and not like paint
uniform vec2 uArtSize;
uniform vec4 uPaint;     // fade, wear, extra wear in the middle, how far out the middle goes
uniform float uHalo;      // the lofi glow: on or off
uniform float uPop;       // 0 the board at rest (purple, close), 1 up in the air (blue, wide)
uniform vec4 uGlow[3];    // what glows: x, y, and half its length along x and y, in deck lengths
uniform vec3 uGlowBy;     // how far each reaches (0: not there)
uniform vec3 uRest[4];    // the glow's colours, from the board out
uniform vec3 uAir[4];
uniform vec3 uDim;         // the light on the stickers away from the glow
uniform float uTarmac;   // how light the floor itself is: the paint gets the light the floor gets
float hash(vec2 p) { p = mod(p, 289.0); return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 ramp(vec3 a, vec3 b, vec3 c, vec3 d, float t) {
  return t < 0.33 ? mix(a, b, t / 0.33) : t < 0.66 ? mix(b, c, (t - 0.33) / 0.33) : mix(c, d, min(1.0, (t - 0.66) / 0.34));
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec3 c = uBase;
  for (int j = 0; j < 3; j++) {
    float p = pow(uLampPos[j].z / length(uLampPos[j] - vec3(vPos, 0.0)), uBeam[j]);
    if (j == 0 && uRampOn > 0.5) {
      c = mix(c, uRampC[0], smoothstep(uRampA.x, uRampB.x, p));
      c = mix(c, uRampC[1], smoothstep(uRampA.y, uRampB.y, p));
      c = mix(c, uRampC[2], smoothstep(uRampA.z, uRampB.z, p));
    } else c += uLampCol[j] * p;
  }
  float shine = 0.0;
  if (uHalo > 0.5) {
    vec2 g = vPos / uScale;
    float t = 1.0;
    for (int j = 0; j < 3; j++) {
      if (uGlowBy[j] <= 0.0) continue;
      vec2 ab = uGlow[j].zw, pa = g - uGlow[j].xy;                                     // how far from the line down the middle of it
      float d = length(pa - ab * clamp(dot(pa, ab) / max(dot(ab, ab), 1e-5), -1.0, 1.0));
      t = min(t, clamp((d - 0.1) / uGlowBy[j], 0.0, 1.0));
    }
    t = 1.0 - pow(1.0 - t, 1.35);
    c = mix(ramp(uRest[0], uRest[1], uRest[2], uRest[3], t), ramp(uAir[0], uAir[1], uAir[2], uAir[3], t), uPop);
    shine = 1.0 - t;
  }
  float fine = noise(vPos / (0.006 * uScale)), mid = noise(vPos / (0.05 * uScale));
  c *= 1.0 + uGrain * (0.7 * fine + 0.3 * mid - 0.5);
  vec3 lit = c;   // the floor with its lamps and grain, before any paint: the stickers take their light from this, so no paint shows through them
  vec2 q = vPos / uScale, uv = q / uArtSize + 0.5;
  vec4 art = texture2D(uArt, uv);
  if (uPaint.x > 0.0 && art.a > 0.004 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    // how well the paint has held on here: it goes from the high points of the tarmac first, in patches, and in long scuffs
    float held = 0.34 * fine + 0.2 * mid + 0.24 * noise(q * 7.0 + 11.0) + 0.22 * noise(q * 1.7 + 3.1);
    float scuff = noise(vec2(q.x * 0.8 + q.y * 0.2 + 40.0, (q.y - q.x * 0.25) * 22.0 + 60.0));
    float gone = uPaint.y + uPaint.z * exp(-dot(q, q) / (uPaint.w * uPaint.w)) + 0.2 * smoothstep(0.68, 0.95, scuff);
    float k = uPaint.x * smoothstep(gone - 0.17, gone + 0.19, held);
    vec3 on = uHalo > 0.5 ? mix(uDim * 0.4, vec3(0.95), shine) + c * 0.3 : c / uTarmac;
    c = c * (1.0 - art.a * k) + art.rgb * k * on;   // (the picture's colours come multiplied by its alpha)
  }
  vec2 suv = q / uStkSize + 0.5;
  vec4 stk = texture2D(uStk, suv);
  if (uPaint.x > 0.0 && stk.a > 0.004 && suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) {
    // paper holds on better than paint, but it is flat on the ground and gets scuffed, dirty and rubbed through in patches
    float held2 = 0.3 * fine + 0.3 * mid + 0.4 * noise(q * 9.0 + 5.0);
    float scuff2 = noise(vec2(q.x * 0.9 + q.y * 0.3 + 70.0, (q.y - q.x * 0.3) * 26.0 + 10.0));
    float k2 = smoothstep(0.06, 0.14, held2 - 0.16 * smoothstep(0.62, 0.9, scuff2));   // solid paper; it only goes where it has worn right through
    if (uHalo > 0.5) k2 = mix(1.0, k2, 0.35);                                           // (worn less in lofi: small holes only read as noise)
    float dirt = 0.78 + 0.22 * noise(q * 5.0 + 21.0);                                   // dulled by the street, not shiny
    c = c * (1.0 - stk.a * k2) + stk.rgb * k2 * dirt * (uHalo > 0.5 ? mix(uDim, vec3(1.12), smoothstep(0.0, 0.7, shine)) : lit / uTarmac);
  }
  if (uHalo < 0.5) c += (hash(gl_FragCoord.xy) - 0.5) / 128.0;
  gl_FragColor = vec4(c, 1.0);
}`;
function drawFloor(D) {
  const S = floorShader, lamps = LOOK.lamps || [], ramp = lamps[0] && lamps[0].ramp, pos = [], col = [], beam = [], gl = drawingContext;
  for (let j = 0; j < 3; j++) {
    const lp = lamps[j];
    if (!lp) { pos.push(0, 0, 1); col.push(0, 0, 0); beam.push(1); continue; }
    pos.push(...lampAt(lp)); beam.push(lp.beam);
    col.push(...(lp.ramp ? [0, 0, 0] : lp.color.map(v => v / 255 * lp.floor)));
  }
  shader(S);
  S.setUniform('uBase', LOOK.floor.map(v => v / 255));
  S.setUniform('uLampPos', pos); S.setUniform('uLampCol', col); S.setUniform('uBeam', beam);
  S.setUniform('uRampOn', ramp ? 1 : 0);
  if (ramp) {
    S.setUniform('uRampC', ramp.flatMap(r => r.slice(2).map(v => v / 255)));
    S.setUniform('uRampA', ramp.map(r => r[0])); S.setUniform('uRampB', ramp.map(r => r[1]));
  }
  S.setUniform('uHalo', LOOK.halo ? 1 : 0);
  if (LOOK.halo) {
    const g = LOFI.glowing(), sky = LOFI.sky(), col3 = cs => cs.flat().map(v => v / 255);
    S.setUniform('uPop', g.pop); S.setUniform('uGlow', g.at); S.setUniform('uGlowBy', g.by);
    S.setUniform('uRest', col3(sky.rest)); S.setUniform('uAir', col3(sky.air)); S.setUniform('uDim', col3([sky.dim]));
  }
  S.setUniform('uGrain', LOOK.grain || 0); S.setUniform('uScale', deckLength());
  S.setUniform('uPaint', floorArt ? [FLOOR_PAINT.fade, FLOOR_PAINT.wear, FLOOR_PAINT.middle, FLOOR_PAINT.reach] : [0, 0, 0, 1]);
  if (floorArt) { S.setUniform('uArt', floorArt); S.setUniform('uStk', floorStickers); }
  S.setUniform('uArtSize', [FLOOR_ART.w, FLOOR_ART.h]); S.setUniform('uStkSize', [STICK_ART.w, STICK_ART.h]); S.setUniform('uTarmac', LOOK.lamps ? 0.55 : LOOK.floor[0] / 255 / 0.85);
  gl.disable(gl.DEPTH_TEST);
  beginShape(TRIANGLE_STRIP);
  vertex(-4 * D, -3 * D, 0); vertex(4 * D, -3 * D, 0); vertex(-4 * D, 1.5 * D, 0); vertex(4 * D, 1.5 * D, 0);
  endShape();
  gl.enable(gl.DEPTH_TEST);
  resetShader();
  mip(floorArt); mip(floorStickers);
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

// ---------- the quiver, bottom left ----------
// every deck stands on end in a row, leaning back a little with its peep to you. The one on the floor leaves a gap
// (its slot mark goes solid). Click another and it shoots straight up out of its slot, arcs over with a
// kickflip and lands where the old one was, while the old one pops up off the floor and drops back into its own slot
const RACK_LEAN = 0.28;        // radians the decks lean back, so the kicked nose and tail read in 3D
const RACK_TURN = 0;           // which way up the peep goes on a deck in the quiver (see makePeepDeck)
const SLOT_HEIGHT = 1.6;       // for the flights, a slot is a spot in the world this many deck lengths up, on the ray through it
const FLY_ARC = 1.3, FLY_DROP = 0.2;   // deck lengths: how high over its spot the new deck comes down from, and where the real physics takes over
const CAM = Rx(-VIEW_TILT * Math.PI / 180);   // the camera's axes (right, down the page, toward you) as they sit in the world
const PAGE_UP = [0, -Math.cos(VIEW_TILT * Math.PI / 180), Math.sin(VIEW_TILT * Math.PI / 180)];   // up the page, in the world
const RACK_FACE = Math.PI - 0.35;   // how far round its length a deck stands: the peep side to you, turned a touch so the wheels and edge show
const RACK_ROT = mul3(mul3(Rz(-Math.PI / 2), Ry(RACK_LEAN)), Rx(RACK_FACE));

function rackLayout() {
  if (rackCache && rackCache.w === width && rackCache.h === height) return rackCache;
  const small = width < 720, left = small ? 22 : 36, gap = 0.44;   // gap: from one deck to the next, in deck lengths
  const hint = el('hint').getBoundingClientRect(), room = (hint.left - 16 - left) / (DECKS.length * gap);   // how long a deck can be and clear the hint text
  let len = LOFI.on ? clamp(Math.min(height * 0.2, width * 0.2), 64, 200) : clamp(Math.min(height * 0.15, width * 0.2), 64, 140), bottom = height - (small ? 26 : LOFI.on && QUERY.has('folio') ? 88 : 36);   // (in the folio: clear of its tab bar)
  if (room >= 80) len = Math.min(len, room);
  else bottom = Math.min(bottom, hint.top - 24);                  // a narrow page: the row stands above the hint text
  rackCache = { w: width, h: height, len, pitch: gap * len, left, bottom, cy: bottom - len / 2 };
  return rackCache;
}
const slotX = (R, i) => R.left + R.pitch * (i + 0.5);
// which deck a screen point is on: its index, -2 for the empty slot, -1 off the quiver
function rackAt(px, py) {
  if (!RACK_ON) return -1;
  const R = rackLayout(), i = Math.floor((px - R.left) / R.pitch);
  if (i < 0 || i >= DECKS.length || py < R.bottom - R.len - 14 || py > R.bottom + 16) return -1;
  return i === deckIx ? -2 : i;
}

// a slot as a pose in the world, for the flights: on the ray through it, SLOT_HEIGHT up, as big as the deck looks there
// (s: share of the floor deck's size) and turned the way it stands in the quiver
function slotPose(i, lift = 0) {
  const R = rackLayout(), L = deckLength(), D = (height / 2) / Math.tan(FOV / 2), tl = VIEW_TILT * Math.PI / 180, sn = Math.sin(tl), cs = Math.cos(tl);
  const a = slotX(R, i) - width / 2, b = R.cy + lift - height / 2, H = Math.min(SLOT_HEIGHT * L, 0.7 * D * cs);
  const k = (D * cs - H) / (b * sn + D * cs);                     // how far along the ray (in focal lengths) it is H up
  return { p: [k * a, D * sn + k * (b * cs - D * sn), H], s: R.len * k / L, M: mul3(CAM, RACK_ROT) };
}

function pickDeck(i) {
  if (fly || i === deckIx) return;
  const now = performance.now(), d = deck, L = deckLength();
  let x = d.x, y = d.y, yaw = d.yaw;                              // the new deck lands where the old one is (or in the middle, if that is near an edge)
  const s = project(x, y, restHeight());
  if (s[0] < 0.1 * width || s[0] > 0.9 * width || s[1] < 0.1 * height || s[1] > 0.9 * height) { x = 0; y = 0; yaw = 0; }
  fly = {
    t0: now,
    home: { ix: deckIx, p: [d.x, d.y, d.z], M: rot(d.yaw, d.pitch, d.roll), swapped: false },
    next: { ix: i, from: slotPose(i, rackLift[i].y), to: [x, y, restHeight() + FLY_DROP * L], yaw, swapped: false },
  };
  // the physics waits, out of sight and at rest, where the new deck will land
  Object.assign(d, { grind: null, afterGrind: null, kick: 0, onKick: 0, grab: null, push: null, lR: 0, lP: 0, flex: 0, flexV: 0, x, y, z: restHeight(), vx: 0, vy: 0, vz: 0, yaw, pitch: 0, roll: 0, wy: 0, wp: 0, wr: 0, air: false, catch: false, tried: false, settle: 1 });
  keepPrev();
  backIx = deckIx; backAt = now + FLY_HOME * 1000;                // the old deck cuts into its slot when it gets there
  deckIx = i;
  localStorage.setItem('techdeck-deck', DECKS[i].name);
}
// the new deck reaches the floor: the real physics lands it, like a stomp (the board bows)
function landFlight(now) {
  const f = fly;
  if (!f.landed && now - f.t0 >= FLY_OUT * 1000) {
    const n = f.next, L = deckLength();
    Object.assign(deck, { x: n.to[0], y: n.to[1], z: n.to[2], vx: 0, vy: 0, vz: -3 * FLY_ARC * L / FLY_OUT, yaw: n.yaw, pitch: 0, roll: 0, wy: 0, wp: 0, wr: 0, air: true, catch: true, tried: true, drop: true, ollie: false, bop: false, settle: 0 });
    keepPrev();
    f.landed = true;
  }
  if (f.landed && now - f.t0 >= FLY_HOME * 1000) fly = null;
}
// the decks in the air right now: where, which way round, how big, and which texture. The quiver's peep reads along the
// deck and the floor's across it, so the texture changes over once that side is turned away from you
function flyers(now) {
  const f = fly, L = deckLength(), sn = PAGE_UP[2], cs = -PAGE_UP[1], out = [];
  const away = M => M[5] * sn + M[8] * cs > 0;                    // is the grip side facing you?
  const h = f.home, u1 = (now - f.t0) / (FLY_HOME * 1000);
  if (u1 < 1) {                                                   // home: up off the floor, over, and down into its slot from above
    const e = 1 - Math.pow(1 - u1, 2.2), end = slotPose(h.ix);
    const over = end.p.map((v, k) => v + PAGE_UP[k] * 1.5 * end.s * L);
    const p = bez(h.p, [h.p[0] - 1.3 * L, h.p[1], h.p[2] + 1.5 * L], over, end.p, e);   // (bowing left, and the new one right, so they pass)
    const M = mul3(turnBetween(h.M, end.M, e), Rx(-TWO_PI_ * e));
    if (!h.swapped && u1 > 0.12 && away(M)) h.swapped = true;
    out.push({ p, M, s: 1 + (end.s - 1) * e, tex: h.swapped ? DECKS[h.ix].rackTex : DECKS[h.ix].tex });
  }
  const n = f.next, u2 = (now - f.t0) / (FLY_OUT * 1000);
  if (u2 < 1) {                                                   // out: straight up out of the slot, over, and down onto the floor
    const a = n.from, up = a.p.map((v, k) => v + PAGE_UP[k] * 1.8 * a.s * L);
    const p = bez(a.p, up, [n.to[0] + 0.9 * L, n.to[1], n.to[2] + FLY_ARC * L], n.to, u2);
    const M = mul3(turnBetween(a.M, rot(n.yaw, 0, 0), u2), Rx(TWO_PI_ * u2));
    if (!n.swapped && u2 > 0.12 && away(M)) n.swapped = true;
    out.push({ p, M, s: a.s + (1 - a.s) * (1 - Math.pow(1 - Math.min(1, u2 / 0.6), 2)), tex: n.swapped ? DECKS[n.ix].tex : DECKS[n.ix].rackTex });
  }
  return out;
}
// the Blender board, from deck axes (length x, width y, up z, L px long): the wheels sit where the physics wheels do
function boardModelAt(L, tex, board = stillBoard) {
  const W = L / LW, sc = L / MODEL_LEN;
  translate(0, 0, -0.37 * W + MODEL_WHEEL_Y * sc);
  scale(sc);
  applyMatrix(0, -1, 0, 0,  0, 0, -1, 0,  1, 0, 0, 0,  0, 0, 0, 1);   // model axes -> deck axes: length (z) -> x, width (x) -> -y, up (-y) -> z
  texture(tex); model(board.rest);
  _renderer._useSpecularMaterial = false;   // grip tape does not shine: it stays black whatever the light
  model(board.grip);
}
// the quiver's light, for the deck at (x, y): the look's own, brought round to the front so the decks read (they are
// small, and mostly black). Lamps that stand left and right on the floor go below and above a deck on end, so their
// colours run along it just as they do along the board
function lightRack(x, y, len) {
  noLights();
  shine();
  if (!LOOK.lamps) { ambientLight(...LOOK.ambient); directionalLight(...LOOK.key, 0.3, 0.45, -0.85); return; }
  ambientLight(...LOOK.ambient.map(v => Math.min(255, v * 1.2 + 40)));
  for (const lp of LOOK.lamps) {
    const c = lp.color.map(v => v * 0.5 * lp.power);
    if (LOOK.gloss) sheenOf(c.map(v => v * 0.6));
    pointLight(...c, x - 0.7 * len, y - clamp(lp.at[0] / 2.5, -1, 1) * 1.3 * len, 0.9 * len);
  }
}
// The decks in the quiver stand still, so each is drawn in 3D once and kept as a picture (and again when the look or the
// page size changes): there is no need to draw them all every frame. They go 3D again to fly
let rackPics = [], rackKey = '';
function rackView() {
  ortho(-width / 2, width / 2, -height / 2, height / 2, 0, 4 * height);   // flat, in screen pixels
  camera(0, 0, height, 0, 0, 0, 0, 1, 0);
}
function bakeRack() {
  const R = rackLayout(), key = [lookName, LOFI.on && LOFI.sky().from, width, height, R.len, R.left, R.bottom].join();
  if (key === rackKey) return;
  rackKey = key;
  noStroke();
  DECKS.forEach(dk => mip(dk.rackTex));
  for (let pass = 0; pass < 2; pass++) {
    clear();
    rackView();
    for (let i = 0; i < DECKS.length; i++) {
      const x = slotX(R, i) - width / 2, y = R.cy - height / 2;
      lightRack(x, y, R.len);
      push();
      translate(x, y, 0);
      applyRot(RACK_ROT);
      if (!pass) { boardModelAt(R.len, DECKS[i].tex); mip(DECKS[i].tex); }   // (get the floor's textures loaded too, so a first swap does not hitch)
      else boardModelAt(R.len, DECKS[i].rackTex);
      pop();
    }
  }
  const k = pixelDensity(), w = Math.round(R.pitch * k), h = Math.round(1.16 * R.len * k);
  rackPics = DECKS.map((dk, i) => {
    const old = rackPics[i], pic = old && old.width === w && old.height === h ? old : createImage(w, h), c = pic.drawingContext;
    c.clearRect(0, 0, w, h);
    const cut = to => to.drawImage(drawingContext.canvas, Math.round(slotX(R, i) * k - w / 2), Math.round(R.cy * k - h / 2), w, h, 0, 0, w, h);
    if (LOFI.on) {                 // a line round each deck, one big pixel wide, in the glow's colour: the black ones stand out from a dark floor
      const m = scratch(w, h), mx = m.getContext('2d');
      cut(mx); mx.globalCompositeOperation = 'source-in'; mx.fillStyle = `rgb(${LOFI.sky().rest[1].join(',')})`; mx.fillRect(0, 0, w, h);
      for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) c.drawImage(m, dx, dy);
    }
    cut(c);
    pic.setModified(true);
    return pic;
  });
}
function drawRack(dt) {
  const R = rackLayout(), gl = drawingContext, now = performance.now(), ink = LOOK.ink === 'light' ? 238 : 12, k = pixelDensity();
  gl.clear(gl.DEPTH_BUFFER_BIT);                 // always in front of the board on the floor
  rackView();
  noLights();
  for (let i = 0; i < DECKS.length; i++) {       // a mark under each slot; the empty one's is solid
    fill(ink, ink, ink, i === deckIx ? 230 : 60);
    rect(slotX(R, i) - 8 - width / 2, R.bottom + 10 - height / 2, 16, 2);
  }
  for (let i = 0; i < DECKS.length; i++) {
    const lf = rackLift[i], target = i === rackHover ? -10 : 0;   // hover: it lifts out of its slot, with a little spring
    lf.v += (320 * (target - lf.y) - 22 * lf.v) * dt; lf.y += lf.v * dt;
    if (i === deckIx || (i === backIx && now < backAt)) continue; // out on the floor, or on its way back
    const pic = rackPics[i], s = i === backIx ? cutScale(backAt) : 1, w = pic.width / k * s, h = pic.height / k * s;
    image(pic, slotX(R, i) - w / 2 - width / 2, R.cy + lf.y - h / 2 - height / 2, w, h);
  }
}

// mipmaps for each texture, once it is on the GPU
const mipped = new Set();
function mip(img) { if (img && !mipped.has(img)) { smooth(img); mipped.add(img); } }

let lastCursor = '';
const STEP = 1 / 240;
function draw() {
  if (PREVIEW) autoplay();
  if (fly) landFlight(performance.now());
  const frameDt = Math.min(deltaTime, 50) / 1000;
  acc += frameDt;
  while (acc >= STEP) { step(STEP); acc -= STEP; }

  const L = deckLength(), W = L / LW, a = acc / STEP;
  const d = {};   // where to draw it: between the last two physics steps, so motion stays smooth at any frame rate
  for (const k in prev) d[k] = prev[k] + (deck[k] - prev[k]) * a;
  CLIP.tick(d, L);
  const M = rot(d.yaw, d.pitch, d.roll);
  const overRack = rackAt(pointer.x, pointer.y);
  rackHover = pointer.type === 'mouse' && !fly ? overRack : -1;
  if (!PREVIEW && (pointer.moved || deck.air || fly || frameCount % 6 === 0)) {   // the hand cursor: test the board only when something changed
    pointer.moved = false;
    let cur = '';
    const overOb = BAG_ON && !obDrag ? obstacleAt(pointer.x, pointer.y) : null;
    if (fly) cur = '';
    else if (obDrag) cur = 'grabbing';
    else if (overRack !== -1) cur = overRack >= 0 ? 'pointer' : '';
    else if (deck.grind) { const z = zoneAt(pointer.x, pointer.y); cur = z && z.tail ? 'pointer' : ''; }
    else if (deck.air) cur = !deck.tried && overBoard(pointer.x, pointer.y) ? 'pointer' : '';
    else if (deck.push) cur = 'grabbing';
    else if (ready()) { const z = zoneAt(pointer.x, pointer.y); if (z) cur = z.tail ? 'pointer' : pushReady() ? 'grab' : ''; }
    if (!cur && overOb && !deck.air) cur = 'grab';
    if (cur !== lastCursor) { document.documentElement.style.cursor = cur; lastCursor = cur; }
  }
  if (LOFI.on) LOFI.track(d, L, frameDt);
  if (RACK_ON) bakeRack();
  clear();
  background(LOOK.floor);

  const fov = FOV, D = (height / 2) / Math.tan(fov / 2), tilt = VIEW_TILT * Math.PI / 180;
  perspective(fov, width / height, D * 0.1, D * 10);
  camera(0, D * Math.sin(tilt), D * Math.cos(tilt), 0, 0, 0, 0, 1, 0);

  noLights();
  noStroke();
  if (LOOK.lamps || floorArt) drawFloor(D);
  const onFloor = !fly || fly.landed, flying = fly ? flyers(performance.now()) : [];
  if (onFloor) drawShadow(d, M, W);
  for (const f of flying) drawShadow({ x: f.p[0], y: f.p[1], z: f.p[2] }, f.M, W * f.s, clamp(1.8 - f.p[2] / L, 0, 1));
  if (BAG_ON) { keepObstaclesInShot(); drawObstacles(); }

  if (MODEL) {                // (the board's colour and shading are baked into its texture)
    if (onFloor) {
      bendModel(d.flex);
      lightBoard(d.x, d.y);
      push();
      translate(d.x, d.y, d.z);
      applyRot(M);
      scale(cutScale(resetAt));   // the scale push after a cut back to the middle
      boardModelAt(L, DECKS[deckIx].tex, bowBoard);
      pop();
    }
    for (const f of flying) {
      lightBoard(f.p[0], f.p[1]);
      push();
      translate(...f.p);
      applyRot(f.M);
      boardModelAt(L * f.s, f.tex);
      pop();
    }
    mip(DECKS[deckIx].tex);
    if (RACK_ON) drawRack(frameDt);
    drawAim();
    if (LOFI.on) LOFI.paint(drawingContext.canvas);
    return;
  }

  ambientLight(138); directionalLight(172, 170, 164, 0.3, 0.45, -0.85);
  push();
  translate(d.x, d.y, d.z);
  applyRot(M);
  scale(W * cutScale(resetAt));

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
