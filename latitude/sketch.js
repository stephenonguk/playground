// Latitude: a sphere made only of stacked latitude rings, white on black with a heat-map glow.
// Hover over it and the rings pull tight into the sphere; move off and they loosen, drift and warp.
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

// ---- loose: how far each ring wanders when you move off (all scale with how loose it is)
const LOOSE = {
  tilt: 20,       // degrees a ring tips away from the others
  drift: 0.07,    // how far its centre wanders
  size: 0.09,     // how much it swells or shrinks
  squash: 0.1,    // how oval it goes
  wave: 0.03,     // ripples in its own plane, as a share of its radius
  warp: 0.06,     // bends out of its plane, like a crisp
  speed: num('speed', 1),
};
// pulling tight is quick with a little overshoot, starting from the ring nearest the cursor;
// letting go springs them out almost as fast (Stephen: "react quicker, a bit slow on the cursor off")
const TIGHTEN = { hz: 1.9, damping: 0.42, stagger: 0.018 };
const LOOSEN = { hz: 1.2, damping: 0.6, spread: 0.1 };

// ---- vectors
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

// each ring wanders its own way
let seed = 7;
const rand = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rings = Array.from({ length: RINGS }, () => ({
  phase: Array.from({ length: 10 }, () => rand() * Math.PI * 2),
  lobes: [2 + Math.floor(rand() * 2), 2 + Math.floor(rand() * 2)],
  pace: 0.75 + rand() * 0.5,
  loose: 1, vel: 0, target: 1, next: 1, wait: 0,
}));

// one ring's shape, written into the uniform block at offset o
function ringShape(k, t, out, o) {
  const g = rings[k], p = g.phase, L = g.loose, s = t * g.pace;
  const lat = Math.PI * (k + 1) / (RINGS + 1) - Math.PI / 2;
  let r = Math.cos(lat);

  // tip the ring's plane
  const psi = p[0] + 0.13 * s;
  const hinge = add(mul(AXIS1, Math.cos(psi)), mul(AXIS2, Math.sin(psi)));
  const tip = L * rad(LOOSE.tilt) * (0.55 + 0.45 * Math.sin(0.31 * s + p[1]));
  const n = turn(POLE, hinge, tip), e1 = turn(AXIS1, hinge, tip);

  // drift, swell and squash
  const d = LOOSE.drift * L;
  const C = add(mul(POLE, Math.sin(lat)), [d * Math.sin(0.23 * s + p[2]), d * Math.sin(0.19 * s + p[3]), d * Math.sin(0.27 * s + p[4])]);
  r *= 1 + L * LOOSE.size * Math.sin(0.21 * s + p[5]);
  const sq = L * LOOSE.squash * Math.sin(0.17 * s + p[6]);
  const chi = p[7] + 0.11 * s;
  const f1 = turn(e1, n, chi), f2 = cross(n, f1);
  const U = mul(f1, r * (1 + sq)), V = mul(f2, r * (1 - sq));

  // its outline on screen: an ellipse, put into its own axes
  const pp = U[0] * U[0] + U[1] * U[1], qq = U[0] * V[0] + U[1] * V[1], ss = V[0] * V[0] + V[1] * V[1];
  const half = (pp + ss) / 2, disc = Math.sqrt(Math.max(0, half * half - (pp * ss - qq * qq)));
  const l1 = half + disc, l2 = Math.max(0, half - disc);
  let w1 = Math.abs(qq) > 1e-12 ? [l1 - ss, qq] : (pp >= ss ? [1, 0] : [0, 1]);
  const wl = Math.hypot(w1[0], w1[1]);
  w1 = [w1[0] / wl, w1[1] / wl];
  const w2 = [-w1[1], w1[0]];
  const a = Math.sqrt(l1), b = Math.sqrt(l2);
  const r1 = a > 1e-9 ? [(U[0] * w1[0] + V[0] * w1[1]) / a, (U[1] * w1[0] + V[1] * w1[1]) / a] : [1, 0];
  const r2 = b > 1e-6 ? [(U[0] * w2[0] + V[0] * w2[1]) / b, (U[1] * w2[0] + V[1] * w2[1]) / b] : [-r1[1], r1[0]];

  out.set([
    C[0], C[1], a, b,
    r1[0], r1[1], r2[0], r2[1],
    w1[0], w1[1], w2[0], w2[1],
    U[0], U[1], U[2], C[2],
    V[0], V[1], V[2], 0,
    n[0], n[1], L * LOOSE.wave * r, L * LOOSE.warp * r,
    g.lobes[0], p[8] + 0.9 * s, g.lobes[1], p[9] - 0.6 * s,
  ], o);
}

// ---- tight or loose
let tight = false;
let pointer = null;           // css px, while the mouse is in the window
let touching = false, focused = false;

function sphereRadiusCss() { return Math.min(width, height) / FIT; }
function overSphere() {
  if (!pointer) return false;
  return Math.hypot(pointer[0] - width / 2, pointer[1] - height / 2) < sphereRadiusCss() * 1.08;
}

function setTight(on) {
  if (on === tight) return;
  tight = on;
  // the ring nearest the cursor goes first
  let from = (RINGS - 1) / 2;
  if (on && pointer) {
    const y = Math.max(-1, Math.min(1, (height / 2 - pointer[1]) / sphereRadiusCss() / Math.cos(rad(LOOK_DOWN))));
    from = (Math.asin(y) + Math.PI / 2) / (Math.PI / (RINGS + 1)) - 1;
  }
  rings.forEach((g, k) => {
    g.next = on ? 0 : 1;
    g.wait = on ? Math.abs(k - from) * TIGHTEN.stagger : Math.random() * LOOSEN.spread;
    if (calm.matches) { g.loose = g.target = g.next; g.vel = 0; g.wait = 0; }
  });
  wake();
}

function want() {
  if (PREVIEW) return;
  setTight(focused || touching || overSphere());
}

function listen() {
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') { pointer = [e.clientX, e.clientY]; want(); } });
  document.documentElement.addEventListener('pointerleave', () => { pointer = null; want(); });
  addEventListener('blur', () => { pointer = null; touching = false; want(); });
  canvasEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      pointer = [e.clientX, e.clientY];
      touching = overSphere();
      want();
    }
  });
  const letGo = (e) => { if (e.pointerType === 'touch') { touching = false; pointer = null; want(); } };
  addEventListener('pointerup', letGo);
  addEventListener('pointercancel', letGo);
  canvasEl.addEventListener('focus', () => { focused = true; want(); });
  canvasEl.addEventListener('blur', () => { focused = false; want(); });
}

// ---- springs
function stepRings(dt) {
  let moving = false;
  const steps = 4, h = dt / steps;
  for (const g of rings) {
    if (g.wait > 0) { g.wait -= dt; moving = true; continue; }
    g.target = g.next;
    const s = g.target === 0 ? TIGHTEN : LOOSEN;
    const w = 2 * Math.PI * s.hz;
    for (let i = 0; i < steps; i++) {
      g.vel += (-w * w * (g.loose - g.target) - 2 * s.damping * w * g.vel) * h;
      g.loose += g.vel * h;
    }
    if (Math.abs(g.loose - g.target) < 1e-4 && Math.abs(g.vel) < 1e-4) { g.loose = g.target; g.vel = 0; }
    else moving = true;
  }
  return moving;
}

// ---- drawing
let scene, post, buffer, canvasEl;
let clock = 0, last = 0;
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
  canvasEl.setAttribute('aria-label', 'A sphere of glowing white latitude rings. Hover over it to pull the rings tight.');
  fitToChip();
  if (PREVIEW) {
    let on = false;
    setInterval(() => { if (!document.hidden) setTight(on = !on); }, 3200);
  } else listen();
}

function wake() { if (!isLooping()) loop(); }

function draw() {
  if (!scene) return;
  const now = performance.now();
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
  last = now;
  if (!calm.matches) clock += dt * LOOSE.speed;
  stepRings(dt);
  render();
  // hold still only when nothing moves at all: reduced motion and settled
  if (calm.matches && rings.every((g) => g.loose === g.target && g.wait <= 0)) noLoop();
}

function render() {
  for (let k = 0; k < RINGS; k++) ringShape(k, clock, block, k * 28);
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
