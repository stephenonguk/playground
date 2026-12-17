// Glass on a white sweep, one pass, ported from build_glass_arrow_hero.py.
// World units and axes are Blender's: x right, y away from the camera, z up.
const VERT = `#version 300 es
in vec3 aPosition;
void main() { gl_Position = vec4(aPosition.xy, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2DArray;
out vec4 outColour;

uniform vec2 uRes;          // canvas, device px
uniform vec2 uTan;          // tangent of half the view angle, across and up
uniform vec3 uCam;
uniform mat3 uCamRot;
uniform sampler2DArray uShape;  // r: distance to the outline, in units, inside is negative. g: pillow height
uniform float uField;       // half-width of that map
uniform mat3 uTurn;         // object to world
uniform vec3 uAt;           // object centre
uniform float uScale;       // object size in the scene
uniform float uColour;      // richness of the whole scene, 1 = as lit
uniform float uHeat;        // 1 = lights as hot as the Blender hero, 0 = softest
uniform float uHalf;        // half the glass thickness
uniform float uBevel;
uniform float uPuff;        // how domed the faces are
uniform float uSheen;       // how domed they look to the reflections on top
uniform vec3 uFade;         // which way the colour runs (x, z), and half its length
uniform vec3 uLamp;         // the light behind the glass
uniform vec3 uLampTint;
uniform vec3 uBeam;         // how wide the light's beam is, how much spills outside it, and its height on the wall
uniform vec3 uWashTint;
uniform vec3 uGlass[16];    // bottom to top, linear
uniform vec3 uShadow[16];
uniform vec3 uDeep;
uniform vec3 uRim[16];      // rim colours clockwise from the right, for objects that set them
uniform float uRimOwn;      // 0 = rim made from the glass colour, 1 = use uRim
uniform float uDense;       // how deep the glass colour goes
uniform float uFrost;
uniform float uFlecks;
uniform vec3 uFleck;

const float PI = 3.14159265;
const float LAMP_R = 1.7, LAMP_I = 6000.0 / (4.0 * PI), POOL_I = 24000.0 / (4.0 * PI);
const vec3 WASH_AT = vec3(12.0, 10.0, 5.0);
const float WASH_R = 3.0, WASH_I = 2600.0 / (4.0 * PI);
const float MATTE = 0.9 / PI;

float shape(vec2 p) {
  vec2 q = clamp(p, -uField * 0.99, uField * 0.99);
  return texture(uShape, vec3(q / uField * 0.5 + 0.5, 0.0)).r + length(p - q);
}

// the outline pushed out to a slab with a rounded edge
float glassAt(vec3 p) {
  vec2 w = vec2(shape(p.xz) + uBevel, abs(p.y) - uHalf + uBevel);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - uBevel;
}

vec2 shapeAndPillow(vec2 p) {
  vec2 q = clamp(p, -uField * 0.99, uField * 0.99);
  return texture(uShape, vec3(q / uField * 0.5 + 0.5, 0.0)).rg + vec2(length(p - q), 0.0);
}

vec3 normalAt(vec3 p) {
  const vec2 e = vec2(0.08, 0.0);
  vec4 gx = vec4(shapeAndPillow(p.xz + e.xy), shapeAndPillow(p.xz - e.xy));
  vec4 gy = vec4(shapeAndPillow(p.xz + e.yx), shapeAndPillow(p.xz - e.yx));
  vec2 g = vec2(gx.x - gx.z, gy.x - gy.z);
  vec2 puff = vec2(gx.y - gx.w, gy.y - gy.w) / (2.0 * e.x);
  g /= max(length(g), 0.02);
  vec2 w = max(vec2(shape(p.xz) + uBevel, abs(p.y) - uHalf + uBevel), 0.0);
  if (w.x + w.y < 1e-5) w = vec2(0.0, 1.0);
  w = normalize(w);
  // the faces puff out like a pillow, so they bend light like a lens and roll into the bevel with no crease
  vec2 side = g * w.x - puff * uPuff * w.y;
  return normalize(vec3(side.x, sign(p.y) * w.y, side.y));
}

vec3 ramp(vec3 stops[16], float h) {
  float f = clamp(h, 0.0, 1.0) * 15.0;
  int i = int(min(f, 14.0));
  return mix(stops[i], stops[i + 1], f - float(i));
}

float along(vec2 p) { return dot(p, uFade.xy) / uFade.z * 0.5 + 0.5; }

// ---- the coloured shadow: how much of a round light reaches P past the glass, and in what colour
const vec2 SPREAD[4] = vec2[4](vec2(0.46, 0.2), vec2(-0.2, 0.46), vec2(-0.46, -0.2), vec2(0.2, -0.46));

vec3 through(vec3 P, vec3 lamp, float radius, int taps) {
  vec3 o = (P - uAt) * uTurn / uScale, d = (lamp - P) * uTurn / uScale;
  radius /= uScale;
  // the stretch of the ray that is near the object, across and up
  float B = uField * 0.9;
  vec2 iv = 1.0 / (d.xz + vec2(equal(d.xz, vec2(0.0))) * 1e-5), e1 = (-B - o.xz) * iv, e2 = (B - o.xz) * iv;
  vec2 lo = min(e1, e2), hi = max(e1, e2);
  float t0 = max(max(lo.x, lo.y), 0.0), t1 = min(min(hi.x, hi.y), 1.0);
  if (t0 >= t1) return vec3(1.0);
  // how squarely that stretch meets the slab. Side-on the glass is thin, so a wide light gets round it
  float y0 = o.y + d.y * t0, y1 = o.y + d.y * t1;
  float gap = max(min(y0, y1) - uHalf, -uHalf - max(y0, y1));
  float dy = abs(d.y) < 1e-4 ? 1e-4 : d.y;
  float a = clamp((-uHalf * 0.8 - o.y) / dy, t0, t1), b = clamp((uHalf * 0.8 - o.y) / dy, t0, t1);
  float wide = radius * (a + b) * 0.5 + 0.03;
  float meets = smoothstep(wide, -min(wide, uHalf * 1.5), gap);
  if (meets <= 0.0) return vec3(1.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < taps; i++) {
    float cover = 0.0, inside = 0.0;
    vec2 spot = vec2(0.0);
    for (int k = 0; k < 4; k++) {
      float t = mix(a, b, float(k) / 3.0);
      float soft = radius * t + 0.03;              // size of the light's cone here
      vec2 at = (o + d * t).xz + (taps > 1 ? SPREAD[i] * soft * 1.1 : vec2(0.0));
      float s = shape(at), w = soft * (taps > 1 ? 0.75 : 1.0);
      float c = smoothstep(w, -w, s);
      if (c > cover) { cover = c; spot = at; inside = smoothstep(0.0, -0.25, s); }
    }
    vec3 tint = ramp(uShadow, along(spot)) * mix(0.72, 1.0, inside);
    sum += mix(vec3(1.0), tint, cover * meets);
  }
  return sum / float(taps);
}

// the lamp's beam. On the floor it is a soft shaft from the lamp, through the icon, to where the shadow lands;
// on the wall it is a soft round halo right behind the icon, drifting a little with the lamp
float beam(vec3 P, vec3 axis) {
  vec3 q = P - uLamp;
  float shaft = length(q - axis * dot(q, axis));
  vec2 eye = uAt.xy - uCam.xy;
  float middle = mix(uAt.x + eye.x / eye.y * 15.0, uLamp.x, 0.12);
  float halo = length(P.xz - vec2(middle, uBeam.z)) * 0.74;
  vec2 lit = smoothstep(uBeam.x * 2.1, uBeam.x * 0.2, vec2(shaft, halo));
  float wall = smoothstep(1.0, 12.0, P.y);
  return mix(uBeam.y, 1.0, 1.0 - (1.0 - lit.x * (1.0 - wall)) * (1.0 - lit.y * wall));
}

// ---- light on the white sweep
vec3 matte(vec3 P, vec3 N, int taps) {
  vec3 l = uLamp - P;
  float r2 = dot(l, l), r = sqrt(r2);
  // the spot that makes the pool on the floor is aimed past the glass, along its shadow
  vec3 aim = vec3(uLamp.xy + (uAt.xy - uLamp.xy) * 1.87, 0.0);
  const float edge = 0.857167;                    // cos 31 degrees
  vec3 axis = normalize(aim - uLamp);
  float shaft = beam(P, axis);
  float spot = smoothstep(0.0, 1.0, (dot(-l / r, axis) - edge) / ((1.0 - edge) * 0.9));
  // right next to a light its falloff levels out, so the wall glows instead of burning; far away nothing changes
  float calm = (1.0 - uHeat) * 46.0;
  vec3 lit = uLampTint * (LAMP_I + POOL_I * spot * 0.9) * max(dot(l, N), 0.0) / ((r2 + calm) * r) * shaft;
  if (taps > 0) lit *= through(P, uLamp, LAMP_R, taps);

  vec3 w = WASH_AT - P;
  float w2 = dot(w, w);
  vec3 washed = uWashTint * WASH_I * max(dot(w, N), 0.0) / ((w2 + calm) * sqrt(w2));
  if (taps > 1) washed *= through(P, WASH_AT, WASH_R, 1);

  // bounce light, fitted to the Blender set
  vec3 c = P - vec3(uLamp.x + 2.0, 8.0, 1.0);
  vec3 bounce = vec3(0.075) + 0.10 * uLampTint + 0.035 * uWashTint
    + uLampTint * 0.26 * shaft * exp(-dot(c * c, vec3(0.011, 0.03, 0.03)));
  return (lit + washed) * MATTE + bounce;
}

vec3 sky(vec3 d) { return mix(vec3(0.18, 0.17, 0.16), vec3(1.0), clamp((d.z - 0.35) / 0.4, 0.0, 1.0)); }

// floor, curve, wall
bool sweep(vec3 o, vec3 d, out vec3 P, out vec3 N) {
  if (d.z < 0.0) {
    P = o - d * (o.z / d.z);
    if (P.y < -40.0) return false;
    if (P.y <= 8.0) { N = vec3(0.0, 0.0, 1.0); return true; }
  }
  if (d.y <= 0.0) return false;
  vec2 c = o.yz - vec2(8.0, 7.0), v = d.yz;
  float a = dot(v, v), b = dot(c, v), q = b * b - a * (dot(c, c) - 49.0);
  if (q > 0.0) {
    P = o + d * ((-b + sqrt(q)) / a);
    if (P.z < 7.0 && P.y > 8.0) { N = vec3(0.0, 8.0 - P.y, 7.0 - P.z) / 7.0; return true; }
  }
  P = o + d * ((15.0 - o.y) / d.y);
  N = vec3(0.0, -1.0, 0.0);
  return P.z < 40.0;
}

vec3 room(vec3 o, vec3 d, int taps) {
  vec3 P, N;
  return sweep(o, d, P, N) ? matte(P, N, taps) : sky(d);
}

// ---- frost and flecks, on the flat faces
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 71.7)); }

// value noise and its slope
vec3 bumps(vec2 p) {
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
}

// how well a pattern with this many cells per unit can be seen at this pixel size
float seen(float perUnit, float px) { return clamp(1.0 / (perUnit * px) * 0.6 - 0.35, 0.0, 1.0); }

// soft ripples, like poured glass, and a little fine frost on top
vec2 rippleSlope(vec2 p) { return bumps(p * 0.9 + 2.0).yz * 0.034 + bumps(p * 2.3 + 8.0).yz * 0.012; }
vec2 frostSlope(vec2 p, float px) {
  return (bumps(p * 9.0).yz * 0.030 + bumps(p * 26.0 + 11.0).yz * 0.042 * seen(26.0, px) + bumps(p * 52.0 + 17.0).yz * 0.05 * seen(52.0, px)) * uFrost;
}

float flecks(vec2 p, float px) {
  // short curly streaks: the borders of warped cells, kept only in patches
  vec2 q = (p + (vec2(bumps(p * 7.0).x, bumps(p * 7.0 + 31.0).x) - 0.5) * 0.24) * 8.0;
  vec2 i = floor(q), f = q - i, near = vec2(0.0);
  float best = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(x, y), r = c + hash2(i + c) - f;
    float d = dot(r, r);
    if (d < best) { best = d; near = r; }
  }
  float border = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(x, y), r = c + hash2(i + c) - f;
    if (dot(r - near, r - near) > 1e-4) border = min(border, dot(0.5 * (near + r), normalize(r - near)));
  }
  float wide = max(0.06, px * 8.0);
  float streak = smoothstep(wide, wide * 0.4, border) * 0.06 / wide;
  streak *= smoothstep(0.66, 0.74, bumps(p * 18.0 + 3.0).x * 0.7 + bumps(p * 36.0).x * 0.3);
  // loose chips, each its own size, angle and ragged edge
  float chip = 0.0;
  vec2 k = p * 5.0 + (vec2(bumps(p * 22.0).x, bumps(p * 22.0 + 13.0).x) - 0.5) * 0.28, kc = floor(k);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = kc + vec2(x, y);
    float pick = hash(c + 3.0);
    if (pick > 0.36 * uFlecks) continue;
    vec2 r = k - c - hash2(c + 20.0);
    float a = hash(c + 55.0) * 6.2832, size = mix(0.05, 0.30, pow(hash(c + 77.0), 3.5));
    r = vec2(cos(a) * r.x + sin(a) * r.y, (cos(a) * r.y - sin(a) * r.x) * mix(1.2, 3.2, hash(c + 91.0)));
    chip = max(chip, smoothstep(size, size * 0.55, length(r)) * mix(0.6, 1.0, hash(c + 33.0)));
  }
  streak = max(streak, chip);
  // and single bright specks
  vec2 g = p * 60.0, cell = floor(g);
  float pick = hash(cell + 9.0);
  float speck = step(1.0 - 0.045 * uFlecks, pick) * hash(cell + 41.0) * smoothstep(0.5, 0.2, length(fract(g) - 0.5));
  return max(streak, speck * mix(0.08, 1.0, seen(60.0, px)));
}

// ---- the rim: a stroke of deep glass whose colour runs round the outline
vec3 rimColour(vec3 p, vec3 n) {
  vec3 c = pow(ramp(uGlass, along(p.xz)), vec3(3.2));
  float toward = dot(p, vec3(-0.85, 0.0, -0.5));
  c = mix(c, uDeep, smoothstep(1.4, 3.4, toward));
  c *= 1.0 - smoothstep(0.55, 0.9, -n.x) * smoothstep(2.2, 3.0, toward);
  float a = fract(-atan(p.z, p.x) / (2.0 * PI)) * 16.0;
  int i = int(a);
  return mix(c, mix(uRim[i % 16], uRim[(i + 1) % 16], fract(a)), uRimOwn);
}

float schlick(float f0, float c) { return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }

vec3 glint(vec3 P, vec3 N, vec3 V, float rough) {
  vec3 l = uLamp - P;
  float d2 = dot(l, l), d = sqrt(d2);
  l /= d;
  vec3 h = normalize(l + V);
  float a = rough * rough + LAMP_R / (2.0 * d), nh = max(dot(N, h), 0.0), nl = max(dot(N, l), 0.0);
  float k = nh * nh * (a * a - 1.0) + 1.0;
  return uLampTint * (LAMP_I + POOL_I) / d2 * a * a / (PI * k * k) * 0.25 * nl / max(dot(N, V), 0.2) * schlick(0.03, dot(h, V));
}

// a studio window on the camera's side. You never see it, only its reflection sliding over the glass
float pane(vec2 a, vec2 at, vec2 size, float soft) {
  vec2 k = abs(a - at) - size + 0.06;
  return smoothstep(soft, -soft, length(max(k, 0.0)) + min(max(k.x, k.y), 0.0) - 0.06);
}
vec3 studio(vec3 o, vec3 d) {
  vec3 c = room(o, d, 0);
  if (d.y > 0.0) return c;
  vec2 a = vec2(atan(d.x, -d.y), atan(d.z, length(d.xy)));
  a.x += a.y * 0.25;
  float glow = pane(a, vec2(-0.86, 0.16), vec2(0.15, 0.19), 0.03) + 0.7 * pane(a, vec2(-0.635, 0.16), vec2(0.045, 0.19), 0.02);
  c += mix(vec3(1.0), uLampTint, 0.4) * 6.5 * glow * smoothstep(-0.25, 0.35, a.y);
  c += uWashTint * 2.6 * pane(a, vec2(0.75, 0.05), vec2(0.16, 0.5), 0.12);          // a tinted one on the right
  return c;
}

const float IOR = 1.58;

// walk from inside the glass to where the ray leaves it
float leave(vec3 q, vec3 d, int most) {
  float t = 0.0, was = 0.0;
  for (int i = 0; i < most; i++) {
    float s = -glassAt(q + d * t);
    if (s < 0.003 && s < was) break;            // only when heading out, not while skimming the way in
    was = s;
    t += max(s * 0.96, 0.010);
  }
  // land exactly on the surface: a tight edge turns small misses into speckle
  for (int i = 0; i < 2; i++) t -= glassAt(q + d * t);
  return t;
}

vec3 glass(vec3 p, vec3 view, float px) {       // p and view in object space
  vec3 n = normalAt(p), V = uTurn * -view, P = uTurn * p * uScale + uAt;
  float face = smoothstep(0.80, 0.97, abs(n.y));
  vec2 ripple = rippleSlope(p.xz) * face, frost = frostSlope(p.xz, px) * face * smoothstep(0.35, 1.3, -shape(p.xz));   // clear round the edge, where it would only speckle

  // in: bend, then cross the glass
  vec3 bent = normalize(n - vec3(ripple.x + frost.x, 0.0, ripple.y + frost.y));
  vec3 d = refract(view, bent, 1.0 / IOR), q = p - n * 0.02;
  float run = leave(q, d, 30);
  q += d * run;
  vec3 m = -normalAt(q);
  // out: bend again, or bounce off the inside once and try the next wall
  vec3 outG = refract(d, m, IOR);
  if (dot(outG, outG) < 0.5) {
    d = reflect(d, m);
    q += m * 0.02;
    float more = leave(q, d, 18);
    q += d * more;
    run += more;
    m = -normalAt(q);
    outG = refract(d, m, IOR);
    if (dot(outG, outG) < 0.5) outG = reflect(d, m);
  }
  vec3 O = uTurn * q * uScale + uAt, G = uTurn * outG;
  vec3 light = room(O, G, 1);
  // red and blue bend by different amounts, which only shows where the glass curves
  float curved = max(1.0 - abs(m.y), 1.0 - abs(n.y));
  if (curved > 0.004) {
    vec3 oR = refract(d, m, IOR - 0.035), oB = refract(d, m, IOR + 0.045);
    if (dot(oR, oR) > 0.5) light.r = room(O, uTurn * oR, 0).r;
    if (dot(oB, oB) > 0.5) light.b = room(O, uTurn * oB, 0).b;
  }
  // the lamp itself, gathered by the curves
  vec3 L = normalize(uLamp - O);
  float toward = max(dot(G, L), 0.0);
  light += uLampTint * (1.6 * pow(toward, 14.0) + 7.0 * pow(toward, 220.0) * smoothstep(0.004, 0.10, curved));
  float most = max(light.r, max(light.g, light.b));
  if (most > 1.2) light *= (1.2 + 0.8 * (1.0 - exp((1.2 - most) / 0.8))) / most;
  most = min(most, 1.0);

  // colour deepens with the distance travelled; the longest paths, round the edge, go to the rim colours
  float deep = run / (2.0 * uHalf);
  vec3 tint = ramp(uGlass, along(mix(p.xz, q.xz, 0.5)));
  vec3 body = light * pow(tint, vec3(uDense * (0.45 + 0.55 * min(deep, 4.0))));
  vec3 rim = rimColour(q, vec3(m.x, 0.0, m.z));
  body = mix(body, rim * (0.55 + 0.9 * light), 0.72 * smoothstep(1.5, 4.5, deep));

  // flecks sit inside the glass, part way down, and are only as bright as the light reaching them
  if (face > 0.0) {
    vec3 at = p + refract(view, n, 1.0 / IOR) * uHalf * 0.8;
    float f = flecks(at.xz, px) * face * smoothstep(0.05, 0.35, -shape(at.xz));
    body = mix(body, uFleck * mix(0.30, 1.0, most * most), clamp(f * 0.6 * min(uFlecks, 1.5), 0.0, 1.0));
  }

  // a polished surface on top, smooth even where the glass below is frosted
  // (the shine keeps a gentle curve of its own, so the window still slides across a flat face)
  const vec2 e = vec2(0.10, 0.0);
  vec2 curve = vec2(shapeAndPillow(p.xz + e.xy).y - shapeAndPillow(p.xz - e.xy).y, shapeAndPillow(p.xz + e.yx).y - shapeAndPillow(p.xz - e.yx).y) / (2.0 * e.x);
  curve = curve * max(uSheen - uPuff, 0.0) * face + ripple * 0.05;
  vec3 coat = uTurn * normalize(n - vec3(curve.x, 0.0, curve.y));
  float shine = schlick(0.045, dot(coat, V));
  return body * (1.0 - shine) + shine * min(studio(P, reflect(-V, coat)), vec3(6.0)) + glint(P, coat, V, 0.22);
}

// bright light keeps its colour as it rolls off, and only the very hottest part drifts to white
vec3 film(vec3 c) {
  c = max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uColour), 0.0);
  float m = max(c.r, max(c.g, c.b)), knee = 0.62;
  if (m <= knee) return c;
  float n = knee + (1.0 - knee) * (1.0 - exp(-(m - knee) / (1.0 - knee) * 0.72));
  return mix(c * n / m, vec3(n), 0.30 * (1.0 - exp(-(m - knee) * 0.45)));
}

// the glass along one ray: colour, and how much of the pixel it covers
vec4 trace(vec3 d, float pix) {
  vec3 o = (uCam - uAt) * uTurn / uScale, v = d * uTurn;
  // the box round the glass, then walk in to the surface
  vec3 box = vec3(uField * 0.97, uHalf + 0.01, uField * 0.97);
  vec3 iv = 1.0 / (v + vec3(equal(v, vec3(0.0))) * 1e-6), t1 = (-box - o) * iv, t2 = (box - o) * iv;
  vec3 lo = min(t1, t2), hi = max(t1, t2);
  float t = max(max(lo.x, lo.y), lo.z), end = min(min(hi.x, hi.y), hi.z);
  if (t >= end) return vec4(0.0);
  float close = 1e3, at = t;
  bool hit = false;
  for (int i = 0; i < 72 && t < end; i++) {
    float s = glassAt(o + v * t);
    float k = s / (t * pix);
    if (k < close) { close = k; at = t; }
    if (s < 0.0015) { hit = true; break; }
    t += max(s * 0.85, 0.002);
  }
  float cover = hit ? 1.0 : clamp(1.0 - close, 0.0, 1.0);   // a soft step along the outline
  return cover > 0.0 ? vec4(film(glass(o + v * at, v, at * pix)), cover) : vec4(0.0);
}

const vec2 CORNERS[4] = vec2[4](vec2(0.125, 0.375), vec2(-0.375, 0.125), vec2(-0.125, -0.375), vec2(0.375, -0.125));

void main() {
  vec2 uv = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec3 c = film(room(uCam, normalize(uCamRot * vec3(uv * uTan, -1.0)), 4));

  // four rays per pixel through the glass: that is what makes the edges, rim and flecks crisp
  float pix = 2.0 * uTan.y / uRes.y;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 at = uv + CORNERS[i] * 2.0 / uRes;
    vec4 g = trace(normalize(uCamRot * vec3(at * uTan, -1.0)), pix * 0.5);
    sum += mix(c, g.rgb, g.a);
  }
  c = clamp(sum * 0.25, 0.0, 1.0);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;                 // hides banding in the soft gradients
  outColour = vec4(c, 1.0);
}`;
