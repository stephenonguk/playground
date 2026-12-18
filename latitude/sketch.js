// Latitude: a sphere made only of stacked latitude rings, white on black with a heat-map glow.
// Move across it and the stack works like an accordion: the rings nearest the cursor are carried along,
// the rest follow through their neighbours, so it spreads on one side and bunches on the other, then
// springs back. Sideways, the stack bends and the rings tip to follow it.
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
  push: num('push', 9),         // how hard a moving cursor shoves the rings level with it
  reach: 0.42,                  // how far up and down the stack that shove is felt (units)
  hz: num('hz', 1.6),           // how fast a ring springs back
  damping: num('damping', 0.3), // low, so it wobbles a few times before it settles
  couple: num('couple', 1.2),   // how strongly each ring drags its neighbours, against its own spring
  lean: num('lean', 0.45),      // how far the rings tip to follow the stack where it bends sideways
  most: 0.4,                    // the furthest a ring goes, approached softly (units)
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

// where a ring is drawn: its offset, eased off softly so a hard flick can't throw it away
function shown(g) {
  const m = Math.hypot(g.x, g.y), most = ACCORDION.most;
  const s = m > 1e-9 ? most * Math.tanh(m / most) / m : 1;
  return [g.x * s, g.y * s];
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

// the front-page tile swipes a pretend cursor through it: down, across, up, back
const SWIPES = [[0.15, 1.6, 0.15, -1.6], [-1.6, -0.1, 1.6, 0.25], [-0.2, -1.6, -0.2, 1.6], [1.6, 0.3, -1.6, -0.2]];
function previewCursor(t) {
  const n = Math.floor(t / 2.6), f = (t % 2.6) / 0.8;
  if (f > 1) return null;
  const [x0, y0, x1, y1] = SWIPES[n % SWIPES.length];
  const e = f * f * (3 - 2 * f);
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

// ---- springs: each ring is held to its place and to its neighbours, and the moving cursor shoves the ones
// level with it, harder the nearer it is to the sphere
function stepRings(dt, cursor) {
  const A = ACCORDION, w = 2 * Math.PI * A.hz, w2 = w * w;
  const shove = rings.map((g, k) => {
    if (!cursor) return 0;
    const off = Math.hypot(cursor[0], cursor[1]);
    const near = Math.max(0, Math.min(1, (1.7 - off) / 0.65));
    const dy = (cursor[1] - restY(k) - g.y) / A.reach;
    return A.push * near * near * (3 - 2 * near) * Math.exp(-dy * dy);
  });
  const steps = 8, h = dt / steps;
  for (let i = 0; i < steps; i++) {
    rings.forEach((g, k) => {
      const lo = rings[k - 1] || g, hi = rings[k + 1] || g;
      g.vx += (-w2 * g.x + w2 * A.couple * (lo.x + hi.x - 2 * g.x) - 2 * A.damping * w * g.vx + shove[k] * speed[0]) * h;
      g.vy += (-w2 * g.y + w2 * A.couple * (lo.y + hi.y - 2 * g.y) - 2 * A.damping * w * g.vy + shove[k] * speed[1]) * h;
    });
    for (const g of rings) { g.x += g.vx * h; g.y += g.vy * h; }
  }
}

// ---- drawing
let scene, post, buffer, canvasEl;
let last = 0;
const block = new Float32Array(24 * 7 * 4);
const bottomColour = linear(BOTTOM), topColour = linear(TOP), fringe = linear(GLOW.fringe);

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
  canvasEl.setAttribute('aria-label', 'A sphere of glowing white latitude rings. Move across it, or press the arrow keys, and the stack bunches and spreads like an accordion.');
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
