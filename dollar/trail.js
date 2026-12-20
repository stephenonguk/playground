// Dollar Trail: drag the $ round the page and it leaves a soft gradient trail behind it.
// The trail starts the $'s own lime, goes pale yellow as it ages, blurs out and fades into the background.
// Grab the $ to drag it; press anywhere else and it comes to the pointer, then follows. Let go and it drifts on,
// easing to a stop (no bounce). The faster you drag, the more the trail streams back along the line you dragged
// and fans out from the middle, and it never fades evenly: streaks differ, patches linger, old trail wisps.
// Plain WebGL2, three passes a frame:
//   1. the $ is a signed distance field (built once from Inter ExtraBold), so its soft edge stays clean at any size
//   2. the trail lives in a pair of float textures (amount, freshness, and a velocity it streams along): each frame
//      the last one is carried along its velocity, blurred a touch and faded, then the $ is swept from where it was
//      to where it is now and stamped in (so the strokes of the $ streak), handing the trail its push
//   3. composite: background, trail coloured by age, the $ on top
// Try ?size= ?soft= ?life= ?heat= ?spread= ?back= ?fan= ?drift=  (?preview is the front-page tile, which plays itself)

const params = new URLSearchParams(location.search);
const PREVIEW = params.has('preview');
const num = (k, d) => (params.has(k) && isFinite(+params.get(k)) ? +params.get(k) : d);

// ---- the look (colours picked from Stephen's frame)
const LOOK = {
  bg: '#F0EFE5',                // Ramp surface gray
  glyph: '#E7F256',            // the $
  fresh: '#E9F45C',            // the trail right behind it
  old: '#F2FA7E',              // the trail as it ages (paler and lighter), before it fades out
  size: num('size', 0.46),     // the $'s height, as a share of the window's short side
  soft: num('soft', 0.012),    // its soft edge, as a share of its height
  font: '800 100px "Inter Dollar"',
};

// ---- the trail
const TRAIL = {
  scale: num('res', 0.6),      // trail texture pixels per CSS pixel (it's soft, so it needn't be full size)
  life: num('life', 0.28),     // seconds for the trail to fade to about a third
  heat: num('heat', 0.12),     // seconds for it to go from lime to pale
  sharp: 0.7,                  // blur added each frame to fresh trail (trail pixels, at 60 fps)...
  spread: num('spread', 5.5),  // ...and to old trail, so the further back, the faster it melts
  still: 6,                    // CSS px a second: slower than this and the $ leaves nothing
  full: 90,                    // CSS px a second for a full-strength trail
  fade: 0.0015,                // a little taken off every frame so it always fades right out
  // splay: the trail is handed a velocity where it's laid down, and streams along it, slowing
  back: num('back', 0.35),     // it streams back along the drag at this share of the $'s speed...
  fan: num('fan', 0.3),        // ...and fans out from the middle of the $ at this share (the top half up, the bottom down)
  carry: 0.32,                 // seconds for that stream to slow to about a third
  stretch: 0.5,                // and its blur stretches along the stream
  // variation, so it's never one even smear
  streaks: 0.45,               // how much the streaks across the $ differ in strength
  linger: 0.4,                 // how much some patches outlast others
  wisp: num('wisp', 45),       // old trail drifts on a slow turbulence (trail px a second)
};

const FOLLOW = num('follow', 32);   // how quickly the $ catches the pointer (per second; no overshoot)
const DRIFT = num('drift', 0.3);    // let go and it carries on, slowing to about a third every this many seconds

const note = document.getElementById('note');
const fail = (msg) => { note.textContent = msg; note.hidden = false; };

const canvas = document.createElement('canvas');
canvas.setAttribute('aria-label', 'A lime dollar sign you can drag. It leaves a soft yellow trail that fans out the faster you go, and drifts on when you let go.');
document.body.prepend(canvas);
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false });

if (!gl) {
  fail('This needs WebGL2.');
} else {
  start().catch((e) => { console.error(e); fail('Something went wrong drawing the $.'); });
}

// ------------------------------------------------------------------------------------------------
// the $ as a signed distance field

const SDF_SIZE = 512;   // texture size
const INK = 360;        // the $'s ink height inside it, leaving room round the edge for the soft falloff

async function loadFont() {
  try {
    const face = new FontFace('Inter Dollar', 'url(../fonts/InterVariable-latin.woff2) format("woff2")', { weight: '100 900' });
    document.fonts.add(await face.load());
  } catch (e) {
    console.warn('Inter did not load, using a system bold', e);
    LOOK.font = '800 100px "Helvetica Neue", Arial, sans-serif';
  }
}

// Felzenszwalb & Huttenlocher's 1D squared distance transform (the same one tiny-sdf uses)
const BIG = 1e20;
function edt1d(grid, offset, stride, n, f, v, z) {
  for (let q = 0; q < n; q++) f[q] = grid[offset + q * stride];
  v[0] = 0; z[0] = -BIG; z[1] = BIG;
  for (let q = 1, k = 0, s = 0; q < n; q++) {
    do {
      const r = v[k];
      s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    k++; v[k] = q; z[k] = s; z[k + 1] = BIG;
  }
  for (let q = 0, k = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    grid[offset + q * stride] = f[r] + (q - r) * (q - r);
  }
}
function edt(grid, w, h) {
  const n = Math.max(w, h);
  const f = new Float64Array(n), v = new Uint16Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) edt1d(grid, x, w, h, f, v, z);
  for (let y = 0; y < h; y++) edt1d(grid, y * w, 1, w, f, v, z);
}

function buildDollar() {
  const G = SDF_SIZE;
  const c = document.createElement('canvas');
  c.width = c.height = G;
  const ctx = c.getContext('2d', { willReadFrequently: true });

  // size the font so the ink (not the em box) is INK px tall
  ctx.font = LOOK.font;
  let m = ctx.measureText('$');
  const px = 100 * INK / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
  ctx.font = LOOK.font.replace('100px', px.toFixed(2) + 'px');
  m = ctx.measureText('$');
  const inkW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const inkH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  // put the middle of the ink in the middle of the texture
  const x = G / 2 - inkW / 2 + m.actualBoundingBoxLeft;
  const y = G / 2 - inkH / 2 + m.actualBoundingBoxAscent;
  ctx.fillStyle = '#fff';
  ctx.fillText('$', x, y);

  const a = ctx.getImageData(0, 0, G, G).data;
  const outer = new Float64Array(G * G), inner = new Float64Array(G * G);
  for (let i = 0; i < G * G; i++) {
    const t = a[i * 4 + 3] / 255;
    if (t >= 1) { outer[i] = 0; inner[i] = BIG; }
    else if (t <= 0) { outer[i] = BIG; inner[i] = 0; }
    else { const d = 0.5 - t; outer[i] = d > 0 ? d * d : 0; inner[i] = d < 0 ? d * d : 0; }
  }
  edt(outer, G, G);
  edt(inner, G, G);
  // signed distance in heights of the $ (positive outside)
  const sd = new Float32Array(G * G);
  for (let i = 0; i < G * G; i++) sd[i] = (Math.sqrt(outer[i]) - Math.sqrt(inner[i])) / inkH;
  return { sd, aspect: inkW / inkH, scale: inkH / G };   // scale: the $'s height in texture units
}

// ------------------------------------------------------------------------------------------------
// shaders

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

// shared: distance to the $ (in its heights) from a point given relative to its middle, in pixels
const GLYPH = `
uniform sampler2D uGlyph;
uniform float uScale;          // the $'s height in texture units
float dollar(vec2 p, float h) {
  vec2 q = p / h;
  vec2 uv = vec2(0.5) + vec2(q.x, -q.y) * uScale;
  if (any(lessThan(uv, vec2(0.002))) || any(greaterThan(uv, vec2(0.998)))) return 1.0;
  return texture(uGlyph, uv).r;
}`;

const TRAIL_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uPrev;
uniform vec2 uRes;            // trail texture size
uniform vec2 uA, uB;          // the $'s middle last frame and now (trail pixels, y up)
uniform vec2 uVel;            // the $'s velocity (trail pixels a second, y up)
uniform float uH;             // the $'s height (trail pixels)
uniform float uDt, uTime, uSeed, uFlow;
uniform float uInkKeep, uHeatKeep, uVelKeep, uSharp, uSpread, uFade, uStamp, uSoft;
uniform float uBack, uFan, uStretch, uStreaks, uLinger, uWisp;
uniform vec2 uTurn;           // the blur's pattern is turned a random way each frame, so it never shows a grid
${GLYPH}
out vec4 o;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// a swirling flow with no sources or sinks, for the wisps
vec2 curl(vec2 p) {
  const float e = 0.35;
  return vec2(noise(p + vec2(0.0, e)) - noise(p - vec2(0.0, e)), noise(p - vec2(e, 0.0)) - noise(p + vec2(e, 0.0))) / (2.0 * e);
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 t = 1.0 / uRes;

  // the trail streams along the velocity it was given (and old trail wisps on a slow swirl)
  vec4 here = texture(uPrev, px * t);
  vec2 v = here.ba * uFlow;
  v += curl(px * 0.016 + vec2(uTime * 0.12, uSeed)) * uWisp * (1.0 - here.g) * step(0.002, here.r);
  vec2 uv = (px - v * uDt) * t;

  // blur what's there: hardly at all while it's fresh, more as it ages,
  // so the trail is crisp right behind the $ and melts away further back
  // (age is judged by the freshest trail within reach, so fresh edges don't get pulled out by their empty neighbours)
  vec2 ta = uTurn * uSpread * t, tb = vec2(-uTurn.y, uTurn.x) * uSpread * t;
  float fresh = max(texture(uPrev, uv).g, max(max(texture(uPrev, uv + ta).g, texture(uPrev, uv - ta).g),
                                              max(texture(uPrev, uv + tb).g, texture(uPrev, uv - tb).g)));
  float age = 1.0 - fresh;
  float r = mix(uSharp, uSpread, age * age);
  // the middle and eight taps round an ellipse: round while it's still, stretched along the stream while it streams
  float sp = length(v);
  vec2 dir = normalize(mix(uTurn, sp > 1.0 ? v / sp : uTurn, smoothstep(20.0, 200.0, sp)) + vec2(1e-5));
  vec2 a = dir * (r + uStretch * sp * uDt) * t, b = vec2(-dir.y, dir.x) * r * t;
  vec2 e = (a + b) * 0.7071, f = (a - b) * 0.7071;
  vec4 c = texture(uPrev, uv) * 0.2
    + (texture(uPrev, uv + a) + texture(uPrev, uv - a) + texture(uPrev, uv + b) + texture(uPrev, uv - b)
     + texture(uPrev, uv + e) + texture(uPrev, uv - e) + texture(uPrev, uv + f) + texture(uPrev, uv - f)) * 0.1;

  // fade, but not evenly: some patches outlast others
  float lasts = 1.0 + uLinger * (2.0 * noise(px * 0.011 + vec2(uSeed * 3.1, uTime * 0.25)) - 1.0);
  float ink = max(c.r * pow(uInkKeep, 1.0 / lasts) - uFade, 0.0);   // r: how much trail (its opacity)
  float heat = max(c.g * uHeatKeep - uFade, 0.0);                    // g: how fresh it is (its colour)
  vec2 vel = c.ba * uVelKeep * uFlow;                                // ba: the velocity it streams along

  // sweep the $ from where it was to where it is, so its strokes streak
  if (uStamp > 0.0) {
    vec2 ab = uB - uA;
    float len = length(ab);
    float k = clamp(dot(px - uA, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    if (length(px - uA - ab * k) < uH * 0.7) {
      int n = int(clamp(ceil(len / 1.25), 1.0, 128.0));
      // each point on the sweep is a moment of this frame: the earlier it is, the more it has already faded,
      // so the trail grades smoothly instead of in a band per frame
      float li = log(max(uInkKeep, 1e-4)), lh = log(max(uHeatKeep, 1e-4));
      float mi = 0.0, mh = 0.0;
      for (int i = 1; i <= 128; i++) {
        if (i > n) break;
        float g = float(i) / float(n);
        float cover = smoothstep(uSoft, -uSoft, dollar(px - mix(uA, uB, g), uH));
        mi = max(mi, cover * exp((1.0 - g) * li));
        mh = max(mh, cover * exp((1.0 - g) * lh));
      }
      // across the line of the drag (-0.5 to 0.5 over the $): streaks of different strength, and the fan
      vec2 along = len > 1e-3 ? ab / len : (length(uVel) > 1e-3 ? normalize(uVel) : vec2(1.0, 0.0));
      vec2 side = vec2(-along.y, along.x);
      float across = dot(px - uB, side) / uH;
      float streak = 1.0 - uStreaks * noise(vec2(across * 11.0, uSeed * 7.0 + uTime * 0.35));
      ink = max(ink, mi * uStamp * streak);
      heat = max(heat, mh * uStamp * mix(1.0, streak, 0.5));
      // where it's laid down, hand it its push: back along the drag, and out from the middle
      float speed = length(uVel);
      vec2 push = -uVel * uBack + side * clamp(across * 2.0, -1.0, 1.0) * speed * uFan;
      vel = mix(vel, push * uFlow, clamp(mi * uStamp, 0.0, 1.0));
    }
  }
  o = vec4(ink, heat, vel);
}`;

const SHOW_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTrail;
uniform vec2 uRes;            // canvas size (device pixels)
uniform vec2 uPos;            // the $'s middle (device pixels, y up)
uniform float uH, uSoft;
uniform vec3 uBg, uDollar, uFresh, uOld;
uniform int uDebug;
${GLYPH}
out vec4 o;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 px = gl_FragCoord.xy;
  vec4 t = texture(uTrail, px / uRes);
  // opacity holds up while there's plenty of trail, then falls away softly
  float a = smoothstep(0.0, 0.9, t.r);
  vec3 trail = mix(uOld, uFresh, smoothstep(0.05, 0.95, t.g));
  vec3 col = mix(uBg, trail, a);
  float m = smoothstep(uSoft, -uSoft, dollar(px - uPos, uH));
  col = mix(col, uDollar, m);
  // dither (triangular, two levels wide): lime to pale is only a few steps per channel, so without it the fade bands
  col += (ign(px) + ign(px.yx + vec2(37.0, 11.0)) - 1.0) / 255.0;
  if (uDebug == 1) col = vec3(t.r, t.g, m * 0.5);   // ?debug=1: the trail as it's stored (red: amount, green: freshness)
  if (uDebug == 2) col = vec3(0.5 + t.ba / 400.0, m * 0.5);   // ?debug=2: the velocity it streams along
  o = vec4(col, 1.0);
}`;

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(frag) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name;
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// ------------------------------------------------------------------------------------------------

async function start() {
  await loadFont();
  const glyph = buildDollar();

  const floatOK = !!gl.getExtension('EXT_color_buffer_float');
  const FMT = floatOK ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const glyphTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, glyphTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, SDF_SIZE, SDF_SIZE, 0, gl.RED, gl.FLOAT, glyph.sd);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const trailProg = program(TRAIL_FRAG);
  const showProg = program(SHOW_FRAG);

  // two trail textures, read one and write the other, then swap
  let trail = [], simW = 0, simH = 0;
  function makeTrail(w, h) {
    trail.forEach((t) => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); });
    trail = [0, 1].map(() => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, FMT[0], w, h, 0, FMT[1], FMT[2], null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { tex, fb };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    simW = w; simH = h;
  }

  // ---- size
  let W = 0, H = 0, dpr = 1;
  const pos = { x: 0, y: 0 }, target = { x: 0, y: 0 }, last = { x: 0, y: 0 };
  function resize() {
    const w = innerWidth, h = innerHeight;
    const fx = W ? pos.x / W : 0.5, fy = H ? pos.y / H : 0.5;
    W = w; H = h;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    makeTrail(Math.max(2, Math.round(w * TRAIL.scale)), Math.max(2, Math.round(h * TRAIL.scale)));
    pos.x = target.x = last.x = fx * w;
    pos.y = target.y = last.y = fy * h;
  }
  resize();
  addEventListener('resize', resize);
  const dollarH = () => LOOK.size * Math.min(W, H);   // CSS px

  // ---- dragging
  let held = null, grab = { x: 0, y: 0 }, seed = Math.random() * 100;
  const vel = { x: 0, y: 0 };    // the $'s velocity (CSS px a second), smoothed: it carries on with this when let go
  const onDollar = (x, y) => {
    const h = dollarH();
    return Math.abs(x - pos.x) < h * (glyph.aspect / 2 + 0.06) && Math.abs(y - pos.y) < h * 0.56;
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (PREVIEW) return;
    held = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    seed = Math.random() * 100;   // a new pattern of streaks for each drag
    // grabbed by the $: keep hold where it was picked up; anywhere else: it comes to the pointer
    if (onDollar(e.clientX, e.clientY)) grab = { x: pos.x - e.clientX, y: pos.y - e.clientY };
    else grab = { x: 0, y: 0 };
    target.x = e.clientX + grab.x;
    target.y = e.clientY + grab.y;
    canvas.classList.add('held');
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId === held) {
      target.x = e.clientX + grab.x;
      target.y = e.clientY + grab.y;
    } else if (!PREVIEW && e.pointerType === 'mouse') {
      canvas.classList.toggle('over', onDollar(e.clientX, e.clientY));
    }
  });
  const letGo = (e) => {
    if (e.pointerId !== held) return;
    held = null;
    canvas.classList.remove('held');
  };
  canvas.addEventListener('pointerup', letGo);
  canvas.addEventListener('pointercancel', letGo);

  // ---- the front-page tile plays itself: the $ wanders a figure of eight, speeding up and easing off
  let wander = 0;
  function autoplay(dt, time) {
    const pace = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(time * 1.1), 2);
    wander += dt * 1.5 * pace;
    const s = Math.min(W, H);   // sized to the short side, so it stays in the square tile
    target.x = W / 2 + s * 0.3 * Math.sin(wander);
    target.y = H / 2 + s * 0.2 * Math.sin(wander * 2);
  }

  // ---- frame
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const bg = rgb(LOOK.bg), dol = rgb(LOOK.glyph), fresh = rgb(LOOK.fresh), old = rgb(LOOK.old);
  let then = performance.now(), read = 0;

  let paused = false, clock = 0;
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - then) / 1000));
    then = now;
    if (!paused) tick(dt);
    requestAnimationFrame(frame);
  }

  function tick(dt) {
    clock += dt;
    if (PREVIEW) autoplay(dt, clock);

    last.x = pos.x; last.y = pos.y;
    if (held !== null || PREVIEW) {
      // held: follow the pointer (no overshoot), and keep track of how fast it's going
      const k = 1 - Math.exp(-FOLLOW * dt);
      pos.x += (target.x - pos.x) * k;
      pos.y += (target.y - pos.y) * k;
      const j = 1 - Math.exp(-dt / 0.05);
      vel.x += ((pos.x - last.x) / dt - vel.x) * j;
      vel.y += ((pos.y - last.y) / dt - vel.y) * j;
      const most = 2600, sp = Math.hypot(vel.x, vel.y);
      if (sp > most) { vel.x *= most / sp; vel.y *= most / sp; }
    } else {
      // let go: drift on, slowing smoothly to a stop; it stops at the edges of the window rather than bouncing
      pos.x += vel.x * dt;
      pos.y += vel.y * dt;
      const slow = Math.exp(-dt / DRIFT);
      vel.x *= slow;
      vel.y *= slow;
      const h0 = dollarH(), mx = h0 * glyph.aspect * 0.5, my = h0 * 0.5;
      if (pos.x < mx || pos.x > W - mx) { pos.x = Math.min(W - mx, Math.max(mx, pos.x)); vel.x = 0; }
      if (pos.y < my || pos.y > H - my) { pos.y = Math.min(H - my, Math.max(my, pos.y)); vel.y = 0; }
      if (Math.hypot(vel.x, vel.y) < 3) vel.x = vel.y = 0;
      target.x = pos.x;
      target.y = pos.y;
    }
    const speed = Math.hypot(pos.x - last.x, pos.y - last.y) / dt;   // CSS px a second
    const stamp = smooth(TRAIL.still, TRAIL.full, speed);
    const h = dollarH();

    // 1. the trail
    const src = trail[read], dst = trail[1 - read];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, simW, simH);
    gl.useProgram(trailProg.p);
    let u = trailProg.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, glyphTex);
    gl.uniform1i(u.uPrev, 0);
    gl.uniform1i(u.uGlyph, 1);
    gl.uniform1f(u.uScale, glyph.scale);
    gl.uniform2f(u.uRes, simW, simH);
    const sx = simW / W, sy = simH / H;
    gl.uniform2f(u.uA, last.x * sx, (H - last.y) * sy);
    gl.uniform2f(u.uB, pos.x * sx, (H - pos.y) * sy);
    gl.uniform1f(u.uH, h * sy);
    gl.uniform2f(u.uVel, (pos.x - last.x) / dt * sx, -(pos.y - last.y) / dt * sy);
    gl.uniform1f(u.uDt, dt);
    gl.uniform1f(u.uTime, clock);
    gl.uniform1f(u.uSeed, seed);
    gl.uniform1f(u.uFlow, floatOK ? 1 : 0);   // (8-bit textures can't hold a velocity: no stream then)
    gl.uniform1f(u.uVelKeep, Math.exp(-dt / TRAIL.carry));
    gl.uniform1f(u.uBack, TRAIL.back);
    gl.uniform1f(u.uFan, TRAIL.fan);
    gl.uniform1f(u.uStretch, TRAIL.stretch);
    gl.uniform1f(u.uStreaks, TRAIL.streaks);
    gl.uniform1f(u.uLinger, TRAIL.linger);
    gl.uniform1f(u.uWisp, TRAIL.wisp * TRAIL.scale / 0.6);
    gl.uniform1f(u.uInkKeep, Math.exp(-dt / TRAIL.life));
    gl.uniform1f(u.uHeatKeep, Math.exp(-dt / TRAIL.heat));
    const step = Math.sqrt(dt * 60) * (TRAIL.scale / 0.6);
    const spin = Math.random() * Math.PI;
    gl.uniform1f(u.uSharp, TRAIL.sharp * step);
    gl.uniform1f(u.uSpread, TRAIL.spread * step);
    gl.uniform2f(u.uTurn, Math.cos(spin), Math.sin(spin));
    gl.uniform1f(u.uFade, TRAIL.fade * dt * 60);
    gl.uniform1f(u.uStamp, stamp);
    gl.uniform1f(u.uSoft, LOOK.soft);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    read = 1 - read;

    // 2. on screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(showProg.p);
    u = showProg.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(u.uTrail, 0);
    gl.uniform1i(u.uGlyph, 1);
    gl.uniform1f(u.uScale, glyph.scale);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform2f(u.uPos, pos.x * dpr, (H - pos.y) * dpr);
    gl.uniform1f(u.uH, h * dpr);
    gl.uniform1f(u.uSoft, LOOK.soft);
    gl.uniform3fv(u.uBg, bg);
    gl.uniform3fv(u.uDollar, dol);
    gl.uniform3fv(u.uFresh, fresh);
    gl.uniform3fv(u.uOld, old);
    gl.uniform1i(u.uDebug, num('debug', 0));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  requestAnimationFrame(frame);

  // for checking frames by hand (the preview pane throttles animation): dollar.pause(), then moveTo() and tick(1 / 60)
  window.dollar = {
    pos, target, vel, tick,
    moveTo(x, y) { target.x = x; target.y = y; },
    hold(on = true) { held = on ? -1 : null; },
    pause(on = true) { paused = on; },
  };
}
