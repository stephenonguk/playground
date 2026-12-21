// Latitude: a sphere made of stacked latitude rings (and, if you like, longitude lines), white on black with a
// heat-map glow. The longitude lines bend with the rings: each point on one moves as the rings at its latitude do.
// Move across it and the stack works like an accordion: push down (or up) and the rings level with the
// cursor are carried along, shoving the ones ahead so the stack bunches that way and spreads behind, and it
// stays like that while the cursor is on the sphere; sideways, the rings around it follow it across, so the
// stack bends after the cursor.
// Move off and the rings go home one after another, outward from where it left. It moves fluidly but never
// bounces: every ring glides after where it's being pushed (critically damped), and each one hears about a push
// a moment after the ring before it, outward from the cursor, so the moves overlap down the stack. Left alone,
// a slow ripple runs up the stack, so it's never quite still. Rings always level.
// While it moves, a sunset (pink at the top through to yellow at the bottom) flows through the rings, carried up
// or down with them, and drains back to white as they settle.
// The panel (controls.js) sets the number of rings, the gradient and the rotation, through window.latitude.
// The look is in shader.js. Motion is all here.

const params = new URLSearchParams(location.search);
const PREVIEW = params.has('preview');   // ?preview: the front-page tile, which plays itself
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const rad = (d) => d * Math.PI / 180;
const num = (k, d) => (params.has(k) && isFinite(+params.get(k)) ? +params.get(k) : d);

// ---- the sphere (same as the Blender build)
let MAX_RINGS = 48;            // the most rings (fewer if this graphics chip hasn't room for them: see setup)
const clampRings = (n) => Math.round(Math.min(MAX_RINGS, Math.max(2, n)));
let RINGS = clampRings(num('rings', 16));   // try ?rings=21 (or the panel)
const THICK = 0.014;          // tube diameter at stroke 1; the sphere's radius is 1
const clampStroke = (v) => Math.min(4, Math.max(0.25, v));
const MAX_LON = 24;            // longitude lines go in pairs (each pair is one great circle through the poles)
const clampLon = (n) => Math.min(MAX_LON, Math.max(0, 2 * Math.round(n / 2)));
const LINE = {
  stroke: clampStroke(num('stroke', 1)),   // the stroke width, as a multiple of the Blender tube
  lon: Math.max(2, clampLon(num('lon', 12))),   // how many longitude lines (12: one every 30°, like a globe)
  latOn: params.get('latitude') !== 'off',      // ?latitude=off hides the rings (they still move: the lines bend with them)
  lonOn: params.get('longitude') !== 'off',     // ?longitude=off hides the longitude lines
};
// the rotation: tilt is how far the top leans toward you (the Blender camera looked down 17°), rotation turns it
// round the vertical, and spin keeps turning it (degrees a second). Rings are circles, so turning it round its
// own pole would change nothing: these are the turns you can see
const VIEW = {
  tilt: Math.min(75, Math.max(-75, num('tilt', 17))),
  turn: num('turn', 0),
  spin: num('spin', 0),
};
const FIT = 2.5;              // units across the short side of the window (the render: 2.5 across 1600 px)
const BOTTOM = '#FFFFFF';     // ring colours, bottom ring to top (was hot pink #FF1F8F to warm orange #FF7A45)
const TOP = '#FFFFFF';

// ---- the heat glow, in pixels of the 1600 px Blender render (640 px to a unit); it scales with the sphere
const REF = 640;
const GLOW = {
  blurs: [[4, 0.75], [12, 0.55], [40, 0.12]],   // blur size, weight
  sigma: num('sigma', 0.45),   // a blur's gaussian size, as a share of its Blender size (matched by eye)
  spray: 6,                    // how far glow pixels scatter
  boost: 1.3,                  // more = denser grain further out
  strength: num('glow', 0.55), // try ?glow=0.8
  split: [3, -1.2],            // red moves this way, blue the other
  grain: 0.003,
  fringe: '#5570FF',
};

// ---- the accordion: fluid, never bouncy. The cursor moves where each ring is headed; the ring glides after it
// (a critically damped follow: it eases in and settles, no overshoot), and rings further from the cursor hear
// about it a little later, so the moves overlap down the stack. The rings stay level
const ACCORDION = {
  carry: num('carry', 0.72),    // up and down: the rings level with the cursor are pushed this share of its travel (they slip)
  slide: num('slide', 0.6),     // sideways: the rings level with the cursor follow it across at this share of where it is
  bend: num('bend', 0.7),       // how far up and down the stack that's felt (units): wider than the push, so the stack bends
  gap: num('gap', 0.032),       // how close two rings can bunch (units; the tube is 0.014 thick)
  end: num('end', 0.16),        // how far the end rings can be pushed past their places (units)
  reach: num('reach', 0.42),    // how far up and down the stack the cursor is felt (units)
  hz: num('hz', 1.0),           // how quickly a ring catches up with where it's pushed (lower = slower, more glide)
  stagger: num('stagger', 0.025), // seconds between one ring moving and the next, outward from the cursor
  lean: num('lean', 0),         // rings stay level (the springy version tipped them: try ?lean=0.45)
  most: 0.85,                   // the furthest a ring can go sideways (units)
};

// ---- left alone, a slow ripple runs up the stack (and a slower sway across), so it's never quite still
const AMBIENT = {
  amount: num('ambient', 1),    // ?ambient=0 turns it off
  lift: 0.022,                  // up and down (units; neighbouring rings sit about 0.18 apart at the middle)
  sway: 0.014,                  // side to side
  period: 4.2,                  // seconds for one ripple
  swayPeriod: 6.7,
  wave: 0.45,                   // radians between neighbouring rings: the ripple travels up the stack
  busy: 0.3,                    // how much of it carries on while you're pushing the stack
  fade: 0.8,                    // seconds to ease in or out
};

// ---- the sunset that flows through the rings while the stack moves
const SUNSET = {
  ramp: ['#FF1F8F', '#FF4F6A', '#FF8E3C', '#FFD447'],   // top to bottom: hot pink (the Blender pass's), coral, orange, yellow
  period: 4,                    // units from pink to yellow and back (the sphere is 2 tall: pink top, yellow bottom)
  full: num('full', 0.6),       // how fast the rings have to move, on average, for the full colour (units a second)
  rise: 0.1,                    // seconds to colour up
  fade: num('fade', 1.2),       // seconds to drain back to white once it's still
  carry: 1.0,                   // the gradient moves with the rings: pushing down flows it down
  drift: 0.6,                   // and keeps flowing that way while it's coloured (units a second)
  least: num('tint', 0),        // ?tint=1 keeps it coloured, for tuning
  mode: ['moving', 'always', 'off'].includes(params.get('sun')) ? params.get('sun') : 'moving',   // when it shows
};
if (/^([0-9a-f]{6},){3}[0-9a-f]{6}$/i.test(params.get('ramp') || '')) SUNSET.ramp = params.get('ramp').split(',').map((h) => '#' + h);

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => mul(a, 1 / Math.hypot(...a));
// turn v round the unit axis k by angle a
const turn = (v, k, a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
};
const linear = (hex) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

// the pole (top of the stack) and the stack's own frame on screen. All the motion happens in that frame: y along the
// stack (as it appears on screen), x across it, so pushing and bending still run along the stack however it's turned
let POLE, AXIS1, AXIS2, SPAN = 1, ALONG = [0, 1], ACROSS = [1, 0];
function orient() {
  const t = rad(VIEW.tilt), r = rad(VIEW.turn);
  POLE = [Math.sin(t) * Math.sin(r), Math.cos(t), Math.sin(t) * Math.cos(r)];   // top tipped toward you, then turned
  AXIS1 = unit(cross([0, 0, 1], POLE));
  AXIS2 = cross(POLE, AXIS1);
  SPAN = Math.hypot(POLE[0], POLE[1]);                       // how tall the stack looks, per unit of sphere
  ALONG = [POLE[0] / SPAN, POLE[1] / SPAN];
  ACROSS = [ALONG[1], -ALONG[0]];
}
orient();
const toStack = (v) => [v[0] * ACROSS[0] + v[1] * ACROSS[1], v[0] * ALONG[0] + v[1] * ALONG[1]];
const toScreen = (v) => [v[0] * ACROSS[0] + v[1] * ALONG[0], v[0] * ACROSS[1] + v[1] * ALONG[1]];

const Z = [0, 0, 1];
let STEP = Math.PI / (RINGS + 1);                            // latitude between rings
const latOf = (k) => STEP * (k + 1) - Math.PI / 2;
const restY = (k) => SPAN * Math.sin(latOf(k));              // a ring's place along the stack at rest

// each ring's offset (units, in the stack's frame) and how fast it's moving
let rings = Array.from({ length: RINGS }, () => ({ x: 0, y: 0, vx: 0, vy: 0 }));

// where a ring is drawn (keepOrder holds it inside its stops)
function shown(g) {
  return [g.x, g.y];
}

// one ring's shape, written into the uniform block at offset o
function ringShape(k, out, o) {
  const lat = latOf(k), r = Math.cos(lat);
  const [ox, oy] = toScreen(shown(rings[k]));
  // tip it to stay square to the stack where the stack bends sideways
  const a = Math.max(0, k - 1), b = Math.min(RINGS - 1, k + 1);
  const across = shown(rings[b])[0] - shown(rings[a])[0];
  const tip = -Math.max(-0.4, Math.min(0.4, Math.atan(ACCORDION.lean * across / ((b - a) * STEP))));
  const n = turn(POLE, Z, tip), e1 = turn(AXIS1, Z, tip);
  const C = add(mul(POLE, Math.sin(lat)), [ox, oy, 0]);
  const U = mul(e1, r), V = mul(cross(n, e1), r);

  ellipseInto(C, U, V, out, o);
}

// a circle in 3D (centre C, point = C + U cos + V sin) as its ellipse on screen, written into a uniform block:
// centre and semi-axes, the ellipse's own axes, how its angle maps back to the circle's, then U and V themselves
function ellipseInto(C, U, V, out, o) {
  const pp = U[0] * U[0] + U[1] * U[1], qq = U[0] * V[0] + U[1] * V[1], ss = V[0] * V[0] + V[1] * V[1];
  const half = (pp + ss) / 2, disc = Math.sqrt(Math.max(0, half * half - (pp * ss - qq * qq)));
  const l1 = half + disc, l2 = Math.max(0, half - disc);
  let w1 = Math.abs(qq) > 1e-12 ? [l1 - ss, qq] : (pp >= ss ? [1, 0] : [0, 1]);
  const wl = Math.hypot(w1[0], w1[1]);
  w1 = [w1[0] / wl, w1[1] / wl];
  const w2 = [-w1[1], w1[0]];
  const ea = Math.sqrt(l1), eb = Math.sqrt(l2);
  const r1 = ea > 1e-9 ? [(U[0] * w1[0] + V[0] * w1[1]) / ea, (U[1] * w1[0] + V[1] * w1[1]) / ea] : [1, 0];
  const r2 = eb > 1e-6 ? [(U[0] * w2[0] + V[0] * w2[1]) / eb, (U[1] * w2[0] + V[1] * w2[1]) / eb] : [-r1[1], r1[0]];

  out.set([
    C[0], C[1], ea, eb,
    r1[0], r1[1], r2[0], r2[1],
    w1[0], w1[1], w2[0], w2[1],
    U[0], U[1], U[2], C[2],
    V[0], V[1], V[2], 0,
  ], o);
}

// longitude pair g: the great circle through the poles at longitude g * 180° / pairs, at rest (the shader bends it)
function greatShape(g, pairs, out, o) {
  const phi = Math.PI * g / pairs;
  const E = add(mul(AXIS1, Math.cos(phi)), mul(AXIS2, Math.sin(phi)));   // same angle as round the rings
  ellipseInto([0, 0, 0], E, POLE, out, o);
}

// ---- the cursor
let pointer = null;           // css px, while the mouse is in the window or a finger is down
let grab = null;              // while the button is down: where it went down (units), so the rings under it are held and pulled
let before = null;            // where the cursor was last frame (units)
const speed = [0, 0];         // how fast it's moving (units a second), smoothed

const perUnitCss = () => Math.min(width, height) / FIT;
function cursorUnits() {
  if (!pointer) return null;
  return [(pointer[0] - width / 2) / perUnitCss(), (height / 2 - pointer[1]) / perUnitCss()];
}

// the front-page tile plays a pretend cursor: in from the top, push down, hold, leave; across; then up from below
const SWIPES = [[0.1, 1.5, 0.1, -0.55, 1.0], [-1.6, -0.1, 1.6, 0.25, 0], [-0.15, -1.5, -0.15, 0.55, 1.0]];
function previewCursor(t) {
  const n = Math.floor(t / 3), f = (t % 3) / 0.75;
  const [x0, y0, x1, y1, stay] = SWIPES[n % SWIPES.length];
  if (f > 1 + stay / 0.75) return null;
  const e = Math.min(1, f) ** 2 * (3 - 2 * Math.min(1, f));
  return [x0 + (x1 - x0) * e, y0 + (y1 - y0) * e];
}

function listen() {
  // (not while it's over the panel: dragging a slider shouldn't push the rings)
  const at = (e) => { pointer = e.target.closest && e.target.closest('.panel') ? null : [e.clientX, e.clientY]; };
  addEventListener('pointermove', at);
  addEventListener('pointerdown', (e) => { at(e); grab = pointer ? cursorUnits() : null; });
  const let_go = () => { grab = null; };
  addEventListener('pointerup', let_go);
  addEventListener('pointercancel', let_go);
  const lift = (e) => { if (e.pointerType !== 'mouse') pointer = null; };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  document.documentElement.addEventListener('pointerleave', () => { pointer = null; });
  addEventListener('blur', () => { pointer = null; });
  // arrow keys jog the middle of the stack that way; it glides straight back
  const KEYS = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  canvasEl.addEventListener('keydown', (e) => {
    const dir = KEYS[e.key];
    if (!dir || calm.matches) return;
    e.preventDefault();
    const [jx, jy] = toStack(dir);
    rings.forEach((g, k) => {
      const w = 0.2 * Math.exp(-((restY(k) / ACCORDION.reach) ** 2));
      g.x += jx * w;
      g.y += jy * w;
      g.vx = g.vy = 0;
    });
    keepOrder();
  });
}

// ---- the motion. Each ring has a plan (where the cursor has pushed it) and follows its plan as it was a moment
// ago: the ring nearest the cursor straight away, each ring further off one stagger later. While the cursor is on
// the sphere, moving up or down pushes the plan of the rings level with it, shoving the ones ahead so the stack
// bunches that way, and it stays like that while the cursor is on; sideways, those rings are planned toward the
// cursor's side. Once it lets go, every plan goes home, and the delays send the rings off one after another,
// outward from where it was
let dragEase = 0, clock = 0, wasOn = false, focus = (RINGS - 1) / 2, calmness = 1;
let plan = Array.from({ length: RINGS }, () => ({ x: 0, y: 0 }));
let push = [0, 0];             // the cursor's speed in the stack's frame (units a second)
const history = [];            // the plans, frame by frame, for the delayed rings to read

// which ring (as a fraction) is level with a height on screen
const ringAt = (y) => {
  const lat = Math.asin(Math.max(-1, Math.min(1, y / SPAN)));
  return Math.max(0, Math.min(RINGS - 1, (lat + Math.PI / 2) / STEP - 1));
};

// the plan for ring k as it was `ago` seconds back
function planned(k, ago) {
  const t = clock - ago;
  for (let i = history.length - 1; i > 0; i--) {
    const b = history[i], a = history[i - 1];
    if (a.t <= t) {
      const f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
      return [a.x[k] + (b.x[k] - a.x[k]) * f, a.y[k] + (b.y[k] - a.y[k]) * f];
    }
  }
  const h = history[0];
  return h ? [h.x[k], h.y[k]] : [0, 0];
}

function stepRings(dt, cursor) {
  const A = ACCORDION, M = AMBIENT;
  clock += dt;
  const off = cursor ? Math.hypot(cursor[0], cursor[1]) : 9;
  // full strength on the sphere, easing to 55% well off it, but never to nothing: far left / right / up / down still moves it
  const near = 0.55 + 0.45 * Math.max(0, Math.min(1, (1.7 - off) / 0.65));
  const on = !!cursor;
  if (on) focus += (ringAt(cursor[1]) - focus) * (1 - Math.exp(-dt * 12));
  wasOn = on;

  // the plan
  const nearness = near * near * (3 - 2 * near);
  const side = cursor ? Math.max(-1.6, Math.min(1.6, cursor[0])) * A.slide : 0;
  const cy = cursor ? Math.max(-SPAN, Math.min(SPAN, cursor[1])) : 0;   // past the top or bottom, it still acts on the end rings
  plan.forEach((p, k) => {
    if (on && grab) {
      // dragging: the rings around where you grabbed come with you, as far as you pull
      // a wide, smooth hold (the whole stack leans after your hand), and the pull eases off the further you go
      // instead of running out at a hard stop, so it stretches like fabric rather than snapping
      // falls off with distance from where you grabbed: the end rings barely feel a pull on the middle
      const w = Math.exp(-(((grab[1] - restY(k)) / (A.reach * 1.6)) ** 2));
      const soft = (d, m) => m * Math.tanh(d / m);
      p.x = soft((cursor[0] - grab[0]) * w, A.most * 0.9);
      p.y = soft((cursor[1] - grab[1]) * w, 0.7);
    } else if (on) {
      const dy = (cy - restY(k) - p.y) / A.reach;
      const pull = nearness * Math.exp(-dy * dy);
      p.y += pull * A.carry * push[1] * dt;
      const dx = (cy - restY(k) - p.y) / A.bend;
      p.x = nearness * Math.exp(-dx * dx) * side;
    } else {
      p.x = 0;
      p.y = 0;
    }
  });
  orderPlan();
  history.push({ t: clock, x: plan.map((p) => p.x), y: plan.map((p) => p.y) });
  const keep = clock - (RINGS * A.stagger * 2.3 + 0.2);
  while (history.length > 2 && history[1].t < keep) history.shift();

  // the ripple: full when it's left alone, mostly settled while it's being pushed
  calmness += ((on ? M.busy : 1) - calmness) * (1 - Math.exp(-dt / M.fade));
  const amb = M.amount * calmness;

  // each ring glides after its (delayed) plan: critically damped, so it eases in and never overshoots
  // dragging: a touch slower and more staggered, so the pull rolls down the stack
  dragEase += ((grab ? 1 : 0) - dragEase) * (1 - Math.exp(-dt * 6));
  const w = 2 * Math.PI * A.hz * (1 - 0.35 * dragEase);
  const goal = rings.map((g, k) => {
    const [x, y] = planned(k, A.stagger * (1 + 1.2 * dragEase) * Math.abs(k - focus));
    const ph = 2 * Math.PI * clock / M.period - k * M.wave;
    const sw = 2 * Math.PI * clock / M.swayPeriod - k * M.wave * 0.6;
    return [x + amb * M.sway * Math.sin(sw), y + amb * M.lift * Math.sin(ph)];
  });
  const steps = 8, h = dt / steps;
  for (let i = 0; i < steps; i++) {
    rings.forEach((g, k) => {
      g.vx += (w * w * (goal[k][0] - g.x) - 2 * w * g.vx) * h;
      g.vy += (w * w * (goal[k][1] - g.y) - 2 * w * g.vy) * h;
      g.x += g.vx * h;
      g.y += g.vy * h;
    });
    keepOrder();
  }
}

// the plan bunches but never passes, and the end rings only go so far past their places, so pushing down
// piles the stack up at the bottom (and pushing up, at the top)
// how close two rings can bunch: the set gap, or less if the rings already sit closer than that at rest
// (lots of rings, or tipped right over), so they're never shoved apart just sitting there
const gapNow = () => Math.min(ACCORDION.gap, 0.85 * (restY(1) - restY(0)));

function orderPlan() {
  const A = ACCORDION, top = RINGS - 1, gap = gapNow();
  for (let it = 0; it < 3; it++) {
    for (let k = 1; k < RINGS; k++) {
      const a = plan[k - 1], b = plan[k];
      const over = restY(k - 1) + a.y + gap - (restY(k) + b.y);
      if (over > 0) { a.y -= over / 2; b.y += over / 2; }
    }
    plan[0].y = Math.max(plan[0].y, -A.end);
    plan[top].y = Math.min(plan[top].y, A.end);
  }
}

// the rings themselves never pass each other either (they follow their plans a little apart in time)
function keepOrder() {
  const A = ACCORDION, gap = gapNow();
  for (let k = 1; k < RINGS; k++) {
    const a = rings[k - 1], b = rings[k];
    const over = restY(k - 1) + a.y + gap * 0.6 - (restY(k) + b.y);
    if (over > 0) {
      a.y -= over / 2;
      b.y += over / 2;
      if (a.vy > b.vy) a.vy = b.vy = (a.vy + b.vy) / 2;
    }
  }
  for (const g of rings) {     // sideways stops
    if (Math.abs(g.x) > A.most) { g.x = Math.sign(g.x) * A.most; g.vx = 0; }
  }
}

// ---- the sunset: coloured by how fast the rings are moving, and carried up or down with them
let tint = 0, flow = 0, flowDir = -1;

function stepSunset(dt) {
  const S = SUNSET;
  let moving = 0, vy = 0;
  for (const g of rings) { moving += Math.hypot(g.vx, g.vy); vy += g.vy; }
  moving /= RINGS;
  vy /= RINGS;
  const want = Math.min(1, Math.max(0, moving - 0.06) / S.full);   // (the ambient ripple alone stays white)
  tint += (want - tint) * (1 - Math.exp(-dt / (want > tint ? S.rise : S.fade)));
  if (Math.abs(vy) > 0.05) flowDir = Math.sign(vy);
  flow += (vy * S.carry + flowDir * S.drift * tint) * dt;
  // as the colour drains, slide back to the plain sunset (pink top, yellow bottom), so the next push starts there
  const home = Math.round(flow / S.period) * S.period;
  flow += (home - flow) * (1 - Math.exp(-dt * 2 * (1 - tint)));
  flow %= S.period;
}

// ---- drawing
let scene, post, buffer, canvasEl;
let last = 0;
let block = new Float32Array(MAX_RINGS * 5 * 4);   // five vec4s a ring
const greats = new Float32Array(MAX_LON / 2 * 5 * 4);   // and five a longitude pair
let shifts = new Float32Array(MAX_RINGS * 2);           // how far each ring has moved from its place at rest
const MAX_PICKS = 16;                                   // rings the longitude lines' outline goes through
const samples = new Float32Array((2 * MAX_PICKS + 3) * 4);
const bottomColour = linear(BOTTOM), topColour = linear(TOP), fringe = linear(GLOW.fringe);
const toRamp = (list) => list.flatMap((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));   // sRGB
let ramp = toRamp(SUNSET.ramp);

function setup() {
  createCanvas(windowWidth, windowHeight, WEBGL);
  setAttributes({ antialias: false, alpha: false });
  pixelDensity(PREVIEW ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  const gl = drawingContext;
  canvasEl = gl.canvas;
  if (!(window.WebGL2RenderingContext && gl instanceof WebGL2RenderingContext)) {
    const note = document.getElementById('note');
    note.textContent = 'This needs WebGL 2, which this browser has turned off.';
    note.hidden = false;
    noLoop();
    return;
  }
  // as many rings as the chip has room for (five vec4s each, plus room for the rest of the uniforms)
  // (five vec4s a ring, and one more for its shift)
  const room = Math.floor((gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) - 40 - MAX_LON / 2 * 5 - (2 * MAX_PICKS + 3)) / 6);
  if (room < MAX_RINGS) {
    MAX_RINGS = Math.max(16, room);
    block = new Float32Array(MAX_RINGS * 5 * 4);
    shifts = new Float32Array(MAX_RINGS * 2);
    if (RINGS > MAX_RINGS) window.latitude.setRings(MAX_RINGS);
  }
  scene = createShader(VERT, SCENE.replace(/#define MAX_RINGS \d+/, '#define MAX_RINGS ' + MAX_RINGS)
    .replace(/#define MAX_GREAT \d+/, '#define MAX_GREAT ' + MAX_LON / 2));
  post = createShader(VERT, POST);
  buffer = createFramebuffer({ antialias: false, depth: false });
  noStroke();
  canvasEl.tabIndex = 0;
  canvasEl.setAttribute('role', 'img');
  canvasEl.setAttribute('aria-label', 'A sphere of glowing white latitude rings and longitude lines. It ripples gently on its own. Push down or up across it and the stack bunches like an accordion and stays until you move off, then the rings glide home one after another; a pink to yellow sunset flows through it while it moves. The arrow keys jog it too.');
  fitToChip();
  if (!PREVIEW) listen();
}

function wake() { if (!isLooping()) loop(); }

function draw() {
  if (!scene) return;
  const now = performance.now();
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
  last = now;
  if (calm.matches) {          // reduced motion: the sphere sits still, grain and all
    render();
    noLoop();
    return;
  }
  const cursor = PREVIEW ? previewCursor(now / 1000) : cursorUnits();
  const raw = cursor && before ? [(cursor[0] - before[0]) / dt, (cursor[1] - before[1]) / dt] : [0, 0];
  before = cursor;
  const m = Math.hypot(raw[0], raw[1]);
  if (m > 12) { raw[0] *= 12 / m; raw[1] *= 12 / m; }
  const ease = 1 - Math.exp(-dt * 30);
  speed[0] += (raw[0] - speed[0]) * ease;
  speed[1] += (raw[1] - speed[1]) * ease;
  if (VIEW.spin) { VIEW.turn = ((VIEW.turn + VIEW.spin * dt + 180) % 360 + 360) % 360 - 180; orient(); }
  push = toStack(speed);
  stepRings(dt, cursor && toStack(cursor));
  stepSunset(dt);
  render();
}

function render() {
  for (let k = 0; k < RINGS; k++) ringShape(k, block, k * 20);
  const pairs = LINE.lon / 2;
  for (let g = 0; g < pairs; g++) greatShape(g, pairs, greats, g * 20);
  const d = pixelDensity(), w = width * d, h = height * d;
  const perUnit = Math.min(w, h) / FIT, scale = perUnit / REF;
  const frame = calm.matches ? 0 : Math.floor(performance.now() / 1000 * 24);   // grain moves at 24 fps
  const cell = Math.max(1, Math.round(scale));

  buffer.begin();
  blendMode(REPLACE);        // write every pixel fresh: the ring layer has see-through gaps
  shader(scene);
  const set = (k, v) => scene.setUniform(k, v);
  set('uRing', block);
  set('uRings', RINGS);
  set('uGreat', greats);
  set('uGreats', LINE.lonOn ? LINE.lon / 2 : 0);
  set('uShowRings', LINE.latOn ? 1 : 0);
  // each ring's shift from its place at rest, for the longitude lines to follow, and how far apart those are (a
  // line can't be further than that from where the first guess puts it, so the shader skips it beyond that)
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let k = 0; k < RINGS; k++) {
    const sx = block[k * 20] - POLE[0] * Math.sin(latOf(k)), sy = block[k * 20 + 1] - POLE[1] * Math.sin(latOf(k));
    shifts[k * 2] = sx; shifts[k * 2 + 1] = sy;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  set('uShift', shifts);
  set('uBend', Math.hypot(x1 - x0, y1 - y0) + 0.02);
  // the longitude lines' outline, the same for every line but turned: through the south pole, up the front
  // through (up to 16 of) the rings, over the north pole and back down round the far side
  const picks = Math.min(RINGS, MAX_PICKS), lats = [-Math.PI / 2], shs = [[shifts[0], shifts[1]]];
  for (let i = 0; i < picks; i++) {
    const k = Math.round(i * (RINGS - 1) / (picks - 1));
    lats.push(latOf(k)); shs.push([shifts[k * 2], shifts[k * 2 + 1]]);
  }
  lats.push(Math.PI / 2); shs.push([shifts[(RINGS - 1) * 2], shifts[(RINGS - 1) * 2 + 1]]);
  let n = 0;
  const put = (t, [sx, sy]) => { samples.set([Math.cos(t), Math.sin(t), sx, sy], n * 4); n++; };
  lats.forEach((lat, j) => put(lat, shs[j]));
  for (let j = lats.length - 2; j >= 0; j--) put(Math.PI - lats[j], shs[j]);
  set('uSample', samples);
  set('uSamples', n);
  set('uPoleAt', picks + 1);
  set('uPickScale', (picks - 1) / (RINGS - 1));
  // a point on a longitude line sits off its latitude's ring centre, along the stack, by at most this (the tilt
  // shows the circle's width that way), plus the glow's reach
  const dir = [POLE[0] / Math.hypot(POLE[0], POLE[1]), POLE[1] / Math.hypot(POLE[0], POLE[1])];
  const lean = Math.hypot(AXIS1[0] * dir[0] + AXIS1[1] * dir[1], AXIS2[0] * dir[0] + AXIS2[1] * dir[1]);
  const rho = THICK * LINE.stroke / 2, sigma = GLOW.blurs[2][0] * GLOW.sigma / REF;
  set('uLean', lean + 3.5 * sigma + 2 * rho + 2 * GLOW.spray / REF + 0.02);
  set('uStep', STEP);
  set('uPoleXY', [POLE[0], POLE[1]]);
  set('uCenter', [w / 2, h / 2]);
  set('uPx', perUnit);
  set('uRho', THICK * LINE.stroke / 2);
  set('uSigma', GLOW.blurs.map(([s]) => s * GLOW.sigma / REF));
  set('uWeight', GLOW.blurs.map(([, k]) => k));
  set('uSpray', GLOW.spray / REF);
  set('uBoost', GLOW.boost);
  set('uStrength', GLOW.strength);
  set('uFringe', fringe);
  set('uBottom', bottomColour);
  set('uTop', topColour);
  set('uCell', cell);
  set('uFrame', frame % 100000);
  set('uDebug', num('debug', 0));
  set('uSun', SUNSET.mode === 'off' ? 0 : SUNSET.mode === 'always' ? 1 : Math.max(tint, SUNSET.least));
  set('uFlow', flow);
  set('uPeriod', SUNSET.period);
  set('uRamp', ramp);
  quad(-1, -1, 1, -1, 1, 1, -1, 1);
  buffer.end();

  blendMode(REPLACE);
  shader(post);
  post.setUniform('uScene', buffer);
  post.setUniform('uRes', [w, h]);
  post.setUniform('uSplit', GLOW.split.map((v) => v * scale));
  post.setUniform('uGrain', GLOW.grain);
  post.setUniform('uCell', cell);
  post.setUniform('uFrame', frame % 100000);
  quad(-1, -1, 1, -1, 1, 1, -1, 1);
}

// full screen resolution, unless this graphics chip truly can't keep up: time real frames once, at the start
// (the same check as the glass page; frame-to-frame timing is no good, as hidden tabs are slowed down)
function fitToChip() {
  const gl = drawingContext, px = new Uint8Array(4);
  const cost = () => {
    const t0 = performance.now();
    render();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return performance.now() - t0;
  };
  cost();                                                    // the first one includes compiling the shaders
  let ms = Math.min(cost(), cost(), cost());
  while (ms > 14 && pixelDensity() > 1) {
    pixelDensity(Math.max(1, pixelDensity() * 0.8));
    cost();
    ms = Math.min(cost(), cost());
  }
  return ms;
}

// ---- for the panel (controls.js)
function redrawIfStill() { if (scene && !isLooping()) redraw(); }
window.latitude = {
  VIEW, SUNSET, LINE,
  get MAX_RINGS() { return MAX_RINGS; },
  get rings() { return RINGS; },
  setStroke(v) { LINE.stroke = clampStroke(v); redrawIfStill(); },
  setLongitude(n) { LINE.lon = Math.max(2, clampLon(n)); redrawIfStill(); },
  setShow({ lat, lon } = {}) {
    if (lat !== undefined) LINE.latOn = !!lat;
    if (lon !== undefined) LINE.lonOn = !!lon;
    redrawIfStill();
  },
  MAX_LON,
  setRings(n) {
    n = clampRings(n);
    if (n === RINGS) return;
    RINGS = n;
    STEP = Math.PI / (RINGS + 1);
    rings = Array.from({ length: RINGS }, () => ({ x: 0, y: 0, vx: 0, vy: 0 }));
    plan = Array.from({ length: RINGS }, () => ({ x: 0, y: 0 }));
    history.length = 0;
    focus = (RINGS - 1) / 2;
    redrawIfStill();
  },
  setView(v) {
    if ('tilt' in v) VIEW.tilt = Math.min(75, Math.max(-75, v.tilt));
    if ('turn' in v) VIEW.turn = v.turn;
    if ('spin' in v) VIEW.spin = v.spin;
    orient();
    redrawIfStill();
  },
  setRamp(list) { SUNSET.ramp = list.slice(); ramp = toRamp(list); redrawIfStill(); },
  setSun(mode) { SUNSET.mode = mode; redrawIfStill(); },
};

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  wake();
}
