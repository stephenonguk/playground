// Latitude: a sphere made only of stacked latitude rings, white on black with a heat-map glow.
// Move across it and the stack works like an accordion: push down (or up) and the rings level with the
// cursor are carried along, shoving the ones ahead so the stack bunches that way and spreads behind, and it
// stays like that while the cursor is on the sphere. Move off and it springs back. Sideways, the stack
// bends like a slinky and the rings tip to follow it, then spring straight back.
// While it moves, a sunset (pink at the top through to yellow at the bottom) flows through the rings, carried up
// or down with them, and drains back to white as they settle.
// The look is in shader.js. Motion is all here.

const params = new URLSearchParams(location.search);
const PREVIEW = params.has('preview');   // ?preview: the front-page tile, which plays itself
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const rad = (d) => d * Math.PI / 180;
const num = (k, d) => (params.has(k) && isFinite(+params.get(k)) ? +params.get(k) : d);

// ---- the sphere (same as the Blender build)
const RINGS = Math.round(Math.min(24, Math.max(2, num('rings', 16))));   // try ?rings=21
const THICK = 0.014;          // tube diameter; the sphere's radius is 1
const LOOK_DOWN = 17;         // degrees the camera looks down on it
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

// ---- the accordion
const ACCORDION = {
  push: num('push', 9),         // sideways: how hard a moving cursor shoves the rings level with it
  grab: num('grab', 6),         // up and down: how firmly the cursor carries the rings level with it (they slip)
  friction: 4,                  // up and down while the cursor is on the sphere: stops the rings where it leaves them
  gap: num('gap', 0.036),       // how close two rings can bunch (units; the tube is 0.014 thick)
  end: 0.1,                     // how far the end rings can be pushed past their places (units)
  reach: 0.42,                  // how far up and down the stack that shove is felt (units)
  hz: num('hz', 1.6),           // how fast a ring springs back
  damping: num('damping', 0.3), // low, so it wobbles a few times before it settles
  couple: num('couple', 1.2),   // how strongly each ring drags its neighbours, against its own spring
  lean: num('lean', 0.45),      // how far the rings tip to follow the stack where it bends sideways
  most: 0.4,                    // the furthest a ring goes sideways, approached softly (units)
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
};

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

const POLE = [0, Math.cos(rad(LOOK_DOWN)), Math.sin(rad(LOOK_DOWN))];   // top tipped toward you
const AXIS1 = unit(cross([0, 0, 1], POLE));
const AXIS2 = cross(POLE, AXIS1);

const Z = [0, 0, 1];
const STEP = Math.PI / (RINGS + 1);                          // latitude between rings
const latOf = (k) => STEP * (k + 1) - Math.PI / 2;
const restY = (k) => POLE[1] * Math.sin(latOf(k));           // a ring's height on screen at rest

// each ring's offset on screen (units) and how fast it's moving
const rings = Array.from({ length: RINGS }, () => ({ x: 0, y: 0, vx: 0, vy: 0 }));

// where a ring is drawn: sideways it's eased off softly, so a hard flick can't throw it away
// (up and down the stack itself keeps it in: rings can't pass each other or go far past the ends)
function shown(g) {
  const most = ACCORDION.most;
  return [most * Math.tanh(g.x / most), g.y];
}

// one ring's shape, written into the uniform block at offset o
function ringShape(k, out, o) {
  const lat = latOf(k), r = Math.cos(lat);
  const [ox, oy] = shown(rings[k]);
  // tip it to stay square to the stack where the stack bends sideways
  const a = Math.max(0, k - 1), b = Math.min(RINGS - 1, k + 1);
  const across = shown(rings[b])[0] - shown(rings[a])[0];
  const tip = -Math.max(-0.4, Math.min(0.4, Math.atan(ACCORDION.lean * across / ((b - a) * STEP))));
  const n = turn(POLE, Z, tip), e1 = turn(AXIS1, Z, tip);
  const C = add(mul(POLE, Math.sin(lat)), [ox, oy, 0]);
  const U = mul(e1, r), V = mul(cross(n, e1), r);

  // its outline on screen: an ellipse, put into its own axes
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
    0, 0, 0, 0,
    0, 0, 0, 0,
  ], o);
}

// ---- the cursor
let pointer = null;           // css px, while the mouse is in the window or a finger is down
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
  addEventListener('pointermove', (e) => { pointer = [e.clientX, e.clientY]; });
  addEventListener('pointerdown', (e) => { pointer = [e.clientX, e.clientY]; });
  const lift = (e) => { if (e.pointerType !== 'mouse') pointer = null; };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  document.documentElement.addEventListener('pointerleave', () => { pointer = null; });
  addEventListener('blur', () => { pointer = null; });
  // arrow keys give it a shove through the middle
  const KEYS = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  canvasEl.addEventListener('keydown', (e) => {
    const dir = KEYS[e.key];
    if (!dir || calm.matches) return;
    e.preventDefault();
    rings.forEach((g, k) => {
      const w = 1.4 * Math.exp(-((restY(k) / ACCORDION.reach) ** 2));
      g.vx += dir[0] * w;
      g.vy += dir[1] * w;
    });
  });
}

// ---- springs. Sideways each ring is held to its place and its neighbours, and the moving cursor shoves the
// ones level with it. Up and down the cursor carries them; while it's on the sphere nothing pulls them back,
// so the stack stays as it's left, and once it's off they spring home
let hold = 0;                 // 1 while the cursor is on the sphere

function stepRings(dt, cursor) {
  const A = ACCORDION, w = 2 * Math.PI * A.hz, w2 = w * w;
  const off = cursor ? Math.hypot(cursor[0], cursor[1]) : 9;
  const near = Math.max(0, Math.min(1, (1.7 - off) / 0.65));
  const reachOf = (k, g) => {
    const dy = (cursor[1] - restY(k) - g.y) / A.reach;
    return near * near * (3 - 2 * near) * Math.exp(-dy * dy);
  };
  const feel = rings.map((g, k) => (cursor ? reachOf(k, g) : 0));
  // all the way on in a tenth of a second (any spring left over would creep the stack back), off in 0.15 s
  hold = off < 1.25 ? Math.min(1, hold + dt / 0.1) : Math.max(0, hold - dt / 0.15);
  const free = (1 - hold) ** 2;
  const steps = 8, h = dt / steps;
  for (let i = 0; i < steps; i++) {
    rings.forEach((g, k) => {
      const lo = rings[k - 1] || g, hi = rings[k + 1] || g;
      const pull = cursor ? reachOf(k, g) : 0;
      g.vx += (-w2 * g.x + w2 * A.couple * (lo.x + hi.x - 2 * g.x) - 2 * A.damping * w * g.vx + A.push * feel[k] * speed[0]) * h;
      g.vy += (free * (-w2 * g.y + w2 * A.couple * (lo.y + hi.y - 2 * g.y) - 2 * A.damping * w * g.vy)
        - hold * A.friction * g.vy + A.grab * pull * (speed[1] - g.vy)) * h;
    });
    for (const g of rings) { g.x += g.vx * h; g.y += g.vy * h; }
    keepOrder();
  }
}

// rings bunch but never pass each other, and the end rings only go a little past their places, so pushing
// down piles the stack up at the bottom (and pushing up, at the top)
function keepOrder() {
  const A = ACCORDION, top = RINGS - 1;
  for (let it = 0; it < 3; it++) {
    for (let k = 1; k < RINGS; k++) {
      const a = rings[k - 1], b = rings[k];
      const over = restY(k - 1) + a.y + A.gap - (restY(k) + b.y);
      if (over > 0) {
        a.y -= over / 2;
        b.y += over / 2;
        if (a.vy > b.vy) a.vy = b.vy = (a.vy + b.vy) / 2;
      }
    }
    if (rings[0].y < -A.end) { rings[0].y = -A.end; rings[0].vy = Math.max(0, rings[0].vy); }
    if (rings[top].y > A.end) { rings[top].y = A.end; rings[top].vy = Math.min(0, rings[top].vy); }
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
  const want = Math.min(1, moving / S.full);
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
const block = new Float32Array(24 * 7 * 4);
const bottomColour = linear(BOTTOM), topColour = linear(TOP), fringe = linear(GLOW.fringe);
const ramp = SUNSET.ramp.flatMap((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));   // sRGB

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
  scene = createShader(VERT, SCENE);
  post = createShader(VERT, POST);
  buffer = createFramebuffer({ antialias: false, depth: false });
  noStroke();
  canvasEl.tabIndex = 0;
  canvasEl.setAttribute('role', 'img');
  canvasEl.setAttribute('aria-label', 'A sphere of glowing white latitude rings. Push down or up across it and the stack bunches like an accordion and stays until you move off, and a pink to yellow sunset flows through it while it moves; the arrow keys shove it too.');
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
  stepRings(dt, cursor);
  stepSunset(dt);
  render();
}

function render() {
  for (let k = 0; k < RINGS; k++) ringShape(k, block, k * 28);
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
  set('uCenter', [w / 2, h / 2]);
  set('uPx', perUnit);
  set('uRho', THICK / 2);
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
  set('uSun', Math.max(tint, SUNSET.least));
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

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  wake();
}
