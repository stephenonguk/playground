// Latitude: the look, in two passes, ported from build_latitude_sphere.py
// (Stephen_Playground/Latitude_Sphere). Orthographic, view space: x right, y up,
// z toward you. The sphere has radius 1.
//
// Each ring is a 3D ellipse (a perfect circle when the sphere is tight), so on
// screen it is an exact 2D ellipse. The shader finds the nearest point on it for
// every pixel, then:
//   pass 1 (SCENE): draws the rings as lit tubes, and the heat glow round them:
//     the Blender compositor's three blurs, worked out from the distance to each
//     ring instead of blurred, scattered by per-pixel noise (the spray), coloured
//     blue fringe -> ring colour -> white hot and dithered into grain.
//   pass 2 (POST): the red / blue split and the faint background grain.
// While the stack moves, the white gives way to a sunset (pink at the top through to yellow at the bottom)
// that flows up or down through the rings and their glow; it drains back to white as they settle.
const VERT = `#version 300 es
in vec3 aPosition;
void main() { gl_Position = vec4(aPosition.xy, 0.0, 1.0); }`;

const COMMON = `
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}`;

const SCENE = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColour;

#define MAX_RINGS 24   // (sketch.js swaps in what this graphics chip has room for)
// per ring, five vec4s:
//  0 centre on screen, semi-axes a, b
//  1 the ellipse's own axes on screen: r1, r2
//  2 how its angle maps back to the ring's angle: w1, w2
//  3 U (3D), centre depth       4 V (3D)       ring point = centre + U cos + V sin
uniform vec4 uRing[MAX_RINGS * 5];
uniform int uRings;
uniform vec2 uCenter;      // device px
uniform float uPx;         // device px per unit
uniform float uRho;        // tube radius, units
uniform vec3 uSigma;       // the three glow blurs, units
uniform vec3 uWeight;
uniform float uSpray;      // units
uniform float uBoost;      // more = denser grain further out
uniform float uStrength;
uniform vec3 uFringe;      // linear
uniform vec3 uBottom;      // ring colours, linear
uniform vec3 uTop;
uniform float uCell;       // grain size, device px
uniform float uFrame;
uniform int uDebug;        // ?debug=1 heat field, 2 rings alone
uniform float uSun;        // 0 white .. 1 the full sunset, while the stack moves (not uTint: p5 sets that one itself)
uniform float uFlow;       // how far the sunset has flowed up (+) or down (-), units
uniform float uPeriod;     // units from pink to yellow and back
uniform vec3 uRamp[4];     // the sunset, top to bottom: pink, coral, orange, yellow (sRGB)
${COMMON}

// the sunset at height y on screen: pink at the top through to yellow at the bottom, then back to pink,
// so it can keep flowing without a seam
vec3 sunset(float y) {
  float u = fract((1.0 - y + uFlow) / uPeriod);
  float s = (1.0 - abs(u * 2.0 - 1.0)) * 3.0;
  vec3 c = s < 1.0 ? mix(uRamp[0], uRamp[1], s)
         : s < 2.0 ? mix(uRamp[1], uRamp[2], s - 1.0)
                   : mix(uRamp[2], uRamp[3], s - 2.0);
  return toLinear(c);
}

// nearest point on an ellipse with semi-axes ab, centred at the origin (0xfaded's three-step method)
vec2 nearestOnEllipse(vec2 p, vec2 ab) {
  vec2 pa = abs(p);
  vec2 t = vec2(0.70710678);
  for (int i = 0; i < 3; i++) {
    vec2 xy = ab * t;
    vec2 e = vec2((ab.x * ab.x - ab.y * ab.y) * t.x * t.x * t.x / ab.x,
                  (ab.y * ab.y - ab.x * ab.x) * t.y * t.y * t.y / ab.y);
    vec2 r = xy - e, q = pa - e;
    t = clamp((q * length(r) / max(length(q), 1e-9) + e) / ab, 0.0, 1.0);
    t /= max(length(t), 1e-9);
  }
  return ab * t * vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
}

float erfApprox(float x) {
  float x2 = x * x;
  return sign(x) * sqrt(1.0 - exp(-x2 * (1.2732395 + 0.147 * x2) / (1.0 + 0.147 * x2)));
}

// a line of width w blurred by a gaussian of size s, at distance d from its centre
float lineBlur(float d, float w, float s) {
  float k = 0.70710678 / s;
  return 0.5 * (erfApprox((d + 0.5 * w) * k) - erfApprox((d - 0.5 * w) * k));
}

// signed distance (units, outside positive) from P to ring k's centre line.
// cs: cos and sin of the ring angle there. n2: the outward normal on screen.
float ringSD(int k, vec2 P, out vec2 cs, out vec2 n2) {
  int i = k * 5;
  vec4 A = uRing[i], B = uRing[i + 1], C = uRing[i + 2], D = uRing[i + 3];
  vec2 ab = max(A.zw, vec2(0.002));
  vec2 d = P - A.xy;
  vec2 q = vec2(dot(d, B.xy), dot(d, B.zw));
  vec2 e = nearestOnEllipse(q, ab);
  vec2 cp = e / ab;
  cs = cp.x * C.xy + cp.y * C.zw;
  vec2 g = e / (ab * ab);
  g /= max(length(g), 1e-9);
  n2 = g.x * B.xy + g.y * B.zw;
  vec2 qa = q / ab;
  float sd = length(q - e) * (dot(qa, qa) < 1.0 ? -1.0 : 1.0);
  return sd;
}

// a cheap floor under ringSD's distance, to skip rings too far away to matter: a point on the ellipse's
// own shape scaled by rn is at least |rn - 1| times the short semi-axis from it
float ringFloor(int k, vec2 P) {
  int i = k * 5;
  vec4 A = uRing[i], B = uRing[i + 1];
  vec2 ab = max(A.zw, vec2(0.002));
  vec2 d = P - A.xy;
  vec2 q = vec2(dot(d, B.xy), dot(d, B.zw));
  return abs(length(q / ab) - 1.0) * min(ab.x, ab.y);
}

vec3 ringColour(int k) {
  return mix(uBottom, uTop, uRings > 1 ? float(k) / float(uRings - 1) : 0.0);
}

// the Blender lights, seen from the camera: warm-white key up left in front, cool rim behind right, soft fill low right
const vec3 KEY = vec3(-0.511, 0.443, 0.737);
const vec3 RIM = vec3(0.690, 0.545, -0.474);
const vec3 FILL = vec3(0.608, -0.440, 0.660);

vec3 light(vec3 N, vec3 L, vec3 E, vec3 base) {
  float nl = max((dot(N, L) + 0.35) / 1.35, 0.0);      // wraps round, like Blender's big area lights
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float nh = max(dot(N, H), 0.0);
  float spec = 0.25 * pow(nh, 40.0) + 0.35 * pow(nh, 300.0);
  return E * nl * (base * 0.32 + spec);
}

vec3 shade(vec3 N, vec3 base) {
  vec3 c = base * 0.24;                                   // its own faint glow, plus the dark room
  c += light(N, normalize(KEY), vec3(1.9), base);
  c += light(N, normalize(RIM), vec3(2.2, 2.35, 2.6), base);
  c += light(N, normalize(FILL), vec3(0.45), base);
  return c;
}

void main() {
  float px = 1.0 / uPx;
  vec2 P = (gl_FragCoord.xy - uCenter) * px;
  vec3 sun = uSun > 0.0 ? sunset(P.y) : vec3(1.0);

  // ---- the rings, front two kept, so crossings stay smooth
  float z1 = -1e9, z2 = -1e9, a1 = 0.0, a2 = 0.0;
  vec3 c1 = vec3(0.0), c2 = vec3(0.0);
  for (int k = 0; k < MAX_RINGS; k++) {
    if (k >= uRings) break;
    if (ringFloor(k, P) > uRho + px) continue;
    vec2 cs, n2;
    float sd = ringSD(k, P, cs, n2);
    float cov = clamp((uRho - abs(sd)) / px + 0.5, 0.0, 1.0);
    if (cov <= 0.0) continue;
    int i = k * 5;
    vec3 U = uRing[i + 3].xyz, V = uRing[i + 4].xyz;
    vec3 T = V * cs.x - U * cs.y;
    T = length(T) > 1e-6 ? normalize(T) : vec3(1.0, 0.0, 0.0);
    vec3 side = vec3(T.y, -T.x, 0.0);
    float sl = length(side);
    side = sl > 1e-5 ? side / sl : vec3(n2, 0.0);
    if (dot(side.xy, n2) * sd < 0.0) side = -side;
    float s = min(abs(sd) / uRho, 1.0);
    vec3 face = vec3(0.0, 0.0, 1.0) - T * T.z;
    face = length(face) > 1e-5 ? normalize(face) : vec3(0.0, 0.0, 1.0);
    float up = sqrt(max(1.0 - s * s, 0.0));
    vec3 N = normalize(side * s + face * up);
    float z = uRing[i + 3].w + U.z * cs.x + V.z * cs.y + uRho * up * face.z;
    vec3 col = shade(N, mix(ringColour(k), sun, uSun));
    if (z > z1) { z2 = z1; c2 = c1; a2 = a1; z1 = z; c1 = col; a1 = cov; }
    else if (z > z2) { z2 = z; c2 = col; a2 = cov; }
  }
  float mask = a1 + (1.0 - a1) * a2;
  vec3 rings = c1 * a1 + (1.0 - a1) * c2 * a2;

  // ---- heat glow, read at a randomly scattered spot (the spray)
  uvec3 h = pcg3d(uvec3(uvec2(gl_FragCoord.xy / uCell), uint(uFrame)));
  vec3 rnd = vec3(h) * (1.0 / 4294967295.0);
  vec2 Pj = P + (rnd.xy - 0.5) * 2.0 * uSpray;
  vec3 sunJ = uSun > 0.0 ? sunset(Pj.y) : vec3(1.0);
  float w = 2.0 * uRho, heat = 0.0, lw = 0.0;
  vec3 lc = vec3(0.0);
  float reach = 3.5 * uSigma.z + w;
  for (int k = 0; k < MAX_RINGS; k++) {
    if (k >= uRings) break;
    if (ringFloor(k, Pj) > reach) continue;
    vec2 cs, n2;
    float d = abs(ringSD(k, Pj, cs, n2));
    float g1 = lineBlur(d, w, uSigma.y);
    float g2 = w * 0.39894 / uSigma.z * exp(-0.5 * d * d / (uSigma.z * uSigma.z));
    float g0 = d < uSigma.x * 4.0 + w ? lineBlur(d, w, uSigma.x) : 0.0;
    heat += uWeight.x * g0 + uWeight.y * g1 + uWeight.z * g2;
    lc += ringColour(k) * g1;
    lw += g1;
  }
  vec3 local = mix(lw > 1e-6 ? lc / lw : uTop, sunJ, uSun);
  float t = min(heat, 1.0);
  // in the sunset, the fringe leans violet and the white-hot core keeps more of the colour
  vec3 fringe = mix(uFringe, vec3(0.254, 0.047, 1.0), 0.6 * uSun);
  vec3 cool = mix(fringe, local, smoothstep(0.02, 0.26, t));
  vec3 hot = mix(local, vec3(1.0), 0.7 * (1.0 - 0.65 * uSun));
  vec3 halo = mix(cool, hot, smoothstep(0.6, 1.0, t));
  float lit = t * uBoost > rnd.z ? 1.0 : 0.0;
  float amt = (lit * 0.8 + t * 0.45) * (1.0 - 0.85 * mask) * uStrength;

  outColour = vec4(toSrgb(rings + halo * amt), mask);
  if (uDebug == 1) outColour = vec4(vec3(t), 0.0);
  if (uDebug == 2) outColour = vec4(toSrgb(rings), mask);
}`;

const POST = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColour;
uniform sampler2D uScene;
uniform vec2 uRes;         // device px
uniform vec2 uSplit;       // red moves this way, blue the other, device px
uniform float uGrain;      // linear
uniform float uCell;
uniform float uFrame;
${COMMON}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 o = uSplit / uRes;
  vec4 mid = texture(uScene, uv);
  float r = texture(uScene, uv - o).r;
  float b = texture(uScene, uv + o).b;
  vec3 lin = toLinear(vec3(r, mid.g, b));
  uvec3 h = pcg3d(uvec3(uvec2(gl_FragCoord.xy / uCell), uint(uFrame) + 977u));
  float n = float(h.x) * (1.0 / 4294967295.0);
  lin += max((n - 0.5) * 2.0 * uGrain, 0.0) * (1.0 - mid.a);
  outColour = vec4(toSrgb(lin), 1.0);
}`;
