// Spiky: a blue clay ball with eyes and a big nose. He starts asleep with only the nose
// out. Every tap fires a random set of spikes and wakes him a bit more, and it keeps going:
// once every set is out, each tap pulls one back in and fires it again. R puts him back to
// sleep. Awake, he leans and looks after the cursor. Every tap also sends him spinning off to
// another spot on the page, nearer or further away, so you have to chase him.
// Plain WebGL2: one mesh (ball + eyes + spikes), spikes slide out of the ball
// in the vertex shader, one shadow map for the soft clay shadows.
(function () {
  'use strict';

  var q = new URLSearchParams(location.search);
  function num(name, def) { var v = parseFloat(q.get(name)); return isFinite(v) ? v : def; }
  var PREVIEW = q.has('preview');

  var P = {
    spikes: num('spikes', PREVIEW ? 300 : 500),   // directions tried (the face stays clear)
    sets: Math.max(2, Math.min(24, Math.round(num('sets', 24)))),   // taps until the screen is full
    fast: num('fast', 10),        // tuck-in speed, 1/s
    shoot: num('shoot', 0.3),     // how long a set takes to shoot out, s
    easeIn: num('in', 100),       // ease in, After Effects influence
    curve: num('curve', 0.68),    // how much the eyelids curve (0.5 was the first pass, 1.0 was too much)
    bob: num('bob', 1),           // how much he bobs and bounces on a tap
    chase: num('chase', 1),       // 0 keeps him in the middle
    dash: num('dash', 0.8),       // how long he takes to get to his next spot, s
    dashIn: num('din', 20),       // ease in and out of the dash, After Effects influence
    dashOut: num('dout', 90),
    deep: num('deep', 0.28),      // how often he goes right off into the distance, 0..1
    spin: num('spin', 1.05),      // how long the turn on the way takes, s
    time: num('time', 1),         // stretch the pop timing
    lag: num('lag', 0.03),        // the trailing spikes run this far behind, s
    tilt: num('tilt', 0.22),      // how far he leans after the cursor, radians
    soft: num('soft', PREVIEW ? 1.3 : 2.6),       // shadow softness, texels
    seed: num('seed', Math.floor(Math.random() * 100000))   // a new arrangement of spikes every load; ?seed=7 pins one
  };

  var canvas = document.getElementById('c');
  var gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) {
    var note = document.getElementById('note');
    note.hidden = false;
    note.textContent = 'This one needs WebGL2.';
    return;
  }

  // ---------- small maths ----------
  var rs = P.seed * 9301 + 49297;
  function rnd() { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; }
  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function sstep(a, b, x) { var t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function lookAt(eye, at, up) {
    var z = norm([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]);
    var x = norm(cross(up, z));
    var y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  }
  function persp(tx, ty, n, f) {
    return new Float32Array([1 / tx, 0, 0, 0, 0, 1 / ty, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
  }
  function ortho(s, n, f) {
    return new Float32Array([1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, 2 / (n - f), 0, 0, 0, (f + n) / (n - f), 1]);
  }
  function rotYX(yaw, pitch) {
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // Rx(pitch) * Ry(yaw)
    return new Float32Array([cy, sp * sy, -cp * sy, 0, 0, cp, sp, 0, sy, -sp * cy, cp * cy, 0, 0, 0, 0, 1]);
  }

  // ---------- the face ----------
  var FACE = norm([-0.10, 0.20, 1]);
  var FRIGHT = norm(cross([0, 1, 0], FACE));
  var FUP = cross(FACE, FRIGHT);
  function face(r, u, f) { // a direction in the face's own right / up / forward
    return norm([FRIGHT[0] * r + FUP[0] * u + FACE[0] * f, FRIGHT[1] * r + FUP[1] * u + FACE[1] * f, FRIGHT[2] * r + FUP[2] * u + FACE[2] * f]);
  }
  // the stem: a fat cone that leaves the lower face and sweeps left and forward.
  // The eyes are not stuck in the ball; they rest on top of the stem and lean
  // back against the ball, so the stem slides out underneath them.
  var STEM = { from: face(0.16, -0.16, 1), dir: face(-0.80, 0.10, 0.59), L: 4.6, tip: 0.05, base: 0.105 };
  function stemAt(r) { // point on the stem's axis; r = 1 is where it leaves the ball
    return [STEM.from[0] + STEM.dir[0] * (r - 1), STEM.from[1] + STEM.dir[1] * (r - 1), STEM.from[2] + STEM.dir[2] * (r - 1)];
  }
  function seatEye(r, radius, sink) {
    // tangent to the stem at r (on its upper side) and resting on the ball
    var A = stemAt(r), D = STEM.dir;
    var U = norm([FUP[0] - D[0] * dot(FUP, D), FUP[1] - D[1] * dot(FUP, D), FUP[2] - D[2] * dot(FUP, D)]);
    var B = cross(D, U);
    var rho = radius + STEM.base - 0.012, want = 1 + radius - sink, best = null, err = 1e9;
    for (var a = -1.57; a <= 1.57; a += 0.002) {
      var c = [A[0] + (U[0] * Math.cos(a) + B[0] * Math.sin(a)) * rho, A[1] + (U[1] * Math.cos(a) + B[1] * Math.sin(a)) * rho, A[2] + (U[2] * Math.cos(a) + B[2] * Math.sin(a)) * rho];
      var e = Math.abs(Math.hypot(c[0], c[1], c[2]) - want);
      if (e < err) { err = e; best = c; }
    }
    return { c: best, r: radius, err: err };
  }
  var EYES = [seatEye(num('eyeL', 1.6), 0.35, 0.05), seatEye(num('eyeR', 1.06), 0.385, 0.06)];
  var GAZE = [[-0.30, 0.02, 1], [-0.16, 0.0, 1]];

  // ---------- mesh ----------
  var STRIDE = 16; // lat3 dir3 nrm3 misc4 loc3
  var verts = [], idx = [], vcount = 0;
  function push(lat, dir, nrm, d, L, r1, r2, lx, ly, mat) {
    verts.push(lat[0], lat[1], lat[2], dir[0], dir[1], dir[2], nrm[0], nrm[1], nrm[2], d, L, r1, r2, lx, ly, mat);
    return vcount++;
  }

  function addSphere(c, r, mat, seg, rows) {
    var base = vcount;
    for (var j = 0; j <= rows; j++) {
      var ph = Math.PI * j / rows;
      for (var i = 0; i <= seg; i++) {
        var th = 2 * Math.PI * i / seg;
        var n = [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)];
        push([c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r], [0, 0, 0], n, 0, 0, 0, 0, 0, 0, mat);
      }
    }
    for (j = 0; j < rows; j++) for (i = 0; i < seg; i++) {
      var a = base + j * (seg + 1) + i, b = a + seg + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  var RING = 10, ROW = 0.1;
  function addSpike(dir, L, o) {
    o = o || {};
    var RN = o.ring || RING;
    var up = Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    var X0 = norm(cross(up, dir)), Y0 = cross(dir, X0);
    var roll = rnd() * Math.PI;
    var cr = Math.cos(roll), sr = Math.sin(roll);
    var X = [X0[0] * cr + Y0[0] * sr, X0[1] * cr + Y0[1] * sr, X0[2] * cr + Y0[2] * sr];
    var Y = cross(dir, X);

    // every spike is a plain rounded stroke: a round section with one smooth taper from a
    // rounded tip to a thicker base. No flat bars, no steps.
    if (!o.taper) {
      var f = o.fat || 1, tipR = (0.02 + rnd() * 0.022) * f;
      o = { rod: true, taper: [tipR, tipR + (0.02 + rnd() * 0.07) * f], from: o.from, early: o.early, set: o.set, ring: o.ring };
    }
    var rod = o.rod !== undefined ? o.rod : rnd() < 0.3;
    var aTip, aBase, thick, pw;
    if (rod) { aTip = 0.022 + rnd() * 0.014; aBase = aTip + (rnd() < 0.6 ? 0.012 + rnd() * 0.02 : 0); thick = 1; pw = 1; }
    else { aTip = 0.03 + rnd() * 0.03; aBase = 0.075 + rnd() * 0.085; thick = 0.036 + rnd() * 0.02; pw = 0.5; }
    if (o.fat) { aTip *= o.fat; aBase *= o.fat; if (!rod) thick *= Math.sqrt(o.fat); }
    var nSteps = aBase > aTip ? 1 + Math.floor(rnd() * (rod ? 1.5 : 3)) : 0;
    var steps = [], left = aBase - aTip;
    for (var s = 0; s < nSteps; s++) {
      var share = s === nSteps - 1 ? left : left * (0.3 + rnd() * 0.4);
      left -= share;
      steps.push({ d: L * (0.12 + 0.75 * (s + rnd() * 0.8) / nSteps), amt: share, side: rod ? 0 : (rnd() < 0.5 ? -1 : 1), e: 0.035 + rnd() * 0.03 });
    }
    if (o.taper) {
      // one long soft step = a smooth cone
      aTip = o.taper[0];
      steps = [{ d: L * 0.5, amt: o.taper[1] - o.taper[0], side: 0, e: L * 0.45 }];
    }
    var cap = aTip * 1.6;
    var r1 = rnd(), r2 = rnd();
    if (o.early) { r1 = 0; r2 = 0; }
    // a spike that does not point straight out of the centre: its axis still
    // crosses the surface at distance 1, through the point o.from
    var O = o.from ? [o.from[0] - dir[0], o.from[1] - dir[1], o.from[2] - dir[2]] : [0, 0, 0];

    var ds = [];
    for (var k = 0; k < 6; k++) ds.push(cap * (1 - Math.cos(k / 6 * Math.PI / 2)));
    for (var d = cap; d < L + 0.5; d += ROW) ds.push(d);

    var local = [];
    for (var j = 0; j < ds.length; j++) {
      d = ds[j];
      var a = aTip, c = 0;
      for (s = 0; s < steps.length; s++) {
        var t = sstep(steps[s].d - steps[s].e, steps[s].d + steps[s].e, d) * steps[s].amt;
        a += t; c += t * steps[s].side;
      }
      var b = rod ? a : Math.min(thick, a);
      var sc = d < cap ? Math.sqrt(Math.max(0, 1 - Math.pow(1 - d / cap, 2))) : 1;
      for (var i = 0; i < RN; i++) {
        var th = 2 * Math.PI * (i + 0.5) / RN, co = Math.cos(th), si = Math.sin(th);
        var x = (c + a * Math.sign(co) * Math.pow(Math.abs(co), pw)) * sc;
        var y = b * Math.sign(si) * Math.pow(Math.abs(si), pw) * sc;
        local.push([x, y, -d, c * sc]);
      }
    }
    var base = vcount;
    for (j = 0; j < ds.length; j++) for (i = 0; i < RN; i++) {
      var p = local[j * RN + i];
      var n;
      if (j === 0) n = [0, 0, 1];
      else {
        var pa = local[j * RN + (i + 1) % RN], pb = local[j * RN + (i + RN - 1) % RN];
        var pc = local[Math.min(ds.length - 1, j + 1) * RN + i], pd = local[(j - 1) * RN + i];
        n = norm(cross([pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]], [pc[0] - pd[0], pc[1] - pd[1], pc[2] - pd[2]]));
        if (n[0] * (p[0] - p[3]) + n[1] * p[1] < 0) n = [-n[0], -n[1], -n[2]];
      }
      var lat = [O[0] + X[0] * p[0] + Y[0] * p[1], O[1] + X[1] * p[0] + Y[1] * p[1], O[2] + X[2] * p[0] + Y[2] * p[1]];
      var N = [X[0] * n[0] + Y[0] * n[1] + dir[0] * n[2], X[1] * n[0] + Y[1] * n[1] + dir[1] * n[2], X[2] * n[0] + Y[2] * n[1] + dir[2] * n[2]];
      push(lat, dir, N, ds[j], L, (o.set || 0) + Math.min(r1, 0.999), r2, p[0] + r1 * 31, p[1] + r2 * 17, 0);
    }
    for (j = 0; j < ds.length - 1; j++) for (i = 0; i < RN; i++) {
      var v0 = base + j * RN + i, v1 = base + j * RN + (i + 1) % RN, v2 = v0 + RN, v3 = v1 + RN;
      idx.push(v0, v2, v1, v1, v2, v3);
    }
  }

  addSphere([0, 0, 0], 1, 0, 96, 64);
  addSphere(EYES[0].c, EYES[0].r, 1, 48, 32);
  addSphere(EYES[1].c, EYES[1].r, 2, 48, 32);

  var CAM = 7.5, LENS = CAM - 2.2, spikeCount = 0;
  var FRAMED = !PREVIEW && window.top !== window;   // on the Play tab of the main site
  addSpike(STEM.dir, STEM.L, { rod: true, taper: [STEM.tip, STEM.base], from: STEM.from, early: true, set: 0, ring: 28 });
  // nothing else may grow through the eyes or the stem
  function clear(dir, L) {
    for (var t = 1; t <= 1 + L; t += 0.05) {
      var p = [dir[0] * t, dir[1] * t, dir[2] * t];
      for (var e = 0; e < 2; e++) {
        if (Math.hypot(p[0] - EYES[e].c[0], p[1] - EYES[e].c[1], p[2] - EYES[e].c[2]) < EYES[e].r + 0.13) return false;
      }
    }
    for (var r = 0.8; r <= 1 + STEM.L; r += 0.05) {
      var A = stemAt(r), along = Math.min(1 + L, Math.max(0.9, dot(A, dir)));
      if (Math.hypot(A[0] - dir[0] * along, A[1] - dir[1] * along, A[2] - dir[2] * along) < 0.27) return false;
    }
    return true;
  }
  function tryFace(d, L, o) { if (clear(d, L)) { addSpike(d, L, o); spikeCount++; } }
  // the little stub and its neighbours on the lower face
  tryFace(face(-0.10, -0.62, 1), 0.42, { rod: true, taper: [0.034, 0.04], set: 1 + 0 % (P.sets - 1) });
  tryFace(face(0.46, -0.60, 1), 3.4, { rod: true, taper: [0.035, 0.07], set: 1 + 1 % (P.sets - 1) });
  tryFace(face(-0.50, -0.55, 1), 3.8, { set: 1 + 2 % (P.sets - 1) });
  tryFace(face(0.12, -0.90, 1), 3.6, { set: 1 + 3 % (P.sets - 1) });
  spikeCount++;

  var golden = Math.PI * (3 - Math.sqrt(5)), deal = [];
  for (var i = 0; i < P.spikes; i++) {
    var y = 1 - 2 * (i + 0.5) / P.spikes;
    var rr = Math.sqrt(1 - y * y), th = i * golden;
    var dir = norm([Math.cos(th) * rr + (rnd() - 0.5) * 0.16, y + (rnd() - 0.5) * 0.16, Math.sin(th) * rr + (rnd() - 0.5) * 0.16]);
    var L = 3.2 + 5.0 * Math.pow(rnd(), 1.3);
    if (dir[2] > 0) L = Math.min(L, (CAM - 2.2) / dir[2] - 1);   // never into the lens
    if (!clear(dir, L)) continue;
    // deal the spikes out to the sets like cards, each round in a shuffled order,
    // so every set is spread all over him
    if (!deal.length) {
      // set 0 is his nose and nothing else, so the spikes are dealt from set 1 up
      for (var k = 1; k < P.sets; k++) deal.push(k);
      for (k = deal.length - 1; k > 0; k--) { var sw = Math.floor(rnd() * (k + 1)), tmp = deal[k]; deal[k] = deal[sw]; deal[sw] = tmp; }
    }
    var st = deal.pop();
    // later sets are fatter, so the last taps close the gaps and fill the screen
    addSpike(dir, L, { set: st, fat: 1 + 0.8 * st / P.sets });
    spikeCount++;
  }

  // ---------- shaders ----------
  var VS = `#version 300 es
  layout(location=0) in vec3 aLat;
  layout(location=1) in vec3 aDir;
  layout(location=2) in vec3 aNrm;
  layout(location=3) in vec4 aMisc;
  layout(location=4) in vec3 aLoc;
  uniform mat4 uModel, uViewProj, uLight;
  uniform vec2 uGrow[24];
  uniform float uGrown, uLens;
  out vec3 vNrm, vObj, vTex;
  out vec4 vSh;
  out float vMat, vAO;
  void main() {
    float d = aMisc.x, L = aMisc.y;
    float isSpike = step(0.001, L);
    vec2 gs = uGrow[int(clamp(floor(aMisc.z), 0.0, 23.0))];
    float g = mix(gs.x, gs.y, fract(aMisc.z));
    g = pow(clamp(g, 0.0, 1.4), mix(0.8, 1.5, aMisc.w));
    float len = L * g;
    // he turns and comes close, so a spike that points at the camera stops short of the lens
    float toCam = (mat3(uModel) * aDir).z;
    if (toCam > 0.02) len = min(len, max(0.0, (uLens - uModel[3].z) / toCam - 1.0));
    float emerge = smoothstep(0.0, 0.25, len);
    // a spike that is not out yet sits well under the skin, so its tip never pokes through
    float r = (1.0 + len - d - 0.2 * (1.0 - emerge)) * isSpike;
    float h = r - 1.0;
    vec3 latN = aNrm - aDir * dot(aNrm, aDir);
    float ll = length(latN);
    latN = ll > 0.001 ? latN / ll : vec3(0.0);
    float inside = mix(1.0, smoothstep(0.35, 0.7, r), isSpike);
    // the fillet goes by the real height above the skin, so a spike that leaves at an angle
    // (his nose) still flares and melds into the ball all the way round
    vec3 p0 = aDir * max(r, 0.35) + aLat * inside;
    float fl = exp(-max(length(p0) - 1.0, 0.0) / 0.16) * emerge * isSpike;
    vec3 p = p0 + latN * 0.09 * fl * inside;
    vec3 n = normalize(mix(aNrm, normalize(p0), fl * 0.85 * isSpike));
    vec4 w = uModel * vec4(p, 1.0);
    vec3 wn = mat3(uModel) * n;
    vNrm = wn;
    vObj = p;
    vTex = mix(p, vec3(aLoc.xy, d), isSpike);
    vMat = aLoc.z;
    float grown = uGrown;
    float aoBall = aLoc.z > 0.5 ? 1.0 - 0.05 * grown : 1.0 - 0.26 * grown;
    // a spike starts at exactly the ball's shade where it leaves the skin, so there is no dark collar
    float aoSpike = mix(1.0 - 0.26 * grown, 1.0, smoothstep(0.0, 1.3, length(p0) - 1.0));
    vAO = mix(aoBall, aoSpike, isSpike);
    vSh = uLight * vec4(w.xyz + wn * 0.035, 1.0);
    gl_Position = uViewProj * w;
  }`;

  var FS_DEPTH = `#version 300 es
  precision mediump float;
  void main() {}`;

  var FS = `#version 300 es
  precision highp float;
  precision highp sampler2DShadow;
  in vec3 vNrm, vObj, vTex;
  in vec4 vSh;
  in float vMat, vAO;
  uniform sampler2DShadow uShadow;
  uniform vec3 uKey;
  uniform vec4 uEye[2];
  uniform vec3 uPupil[2];
  uniform vec2 uLid;
  uniform float uCurve;
  uniform vec3 uUp, uRight;
  uniform float uSoft, uTexel;
  out vec4 o;

  float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float clay(vec3 p) {
    return vnoise(p * 55.0) * 0.6 + vnoise(p * 130.0) * 0.4;
  }

  void main() {
    vec3 n = normalize(vNrm);

    // clay grain: tiny bumps that also speckle the colour
    float c0 = clay(vTex);
    vec3 e = vec3(0.004, 0.0, 0.0);
    vec3 grad = vec3(clay(vTex + e.xyy), clay(vTex + e.yxy), clay(vTex + e.yyx)) - c0;
    n = normalize(n - grad * 0.9);

    vec3 albedo = vec3(0.060, 0.115, 0.86);
    float white = 0.0;
    if (vMat > 0.5) {
      int k = vMat > 1.5 ? 1 : 0;
      vec3 en = normalize(vObj - uEye[k].xyz);
      float pd = dot(en, normalize(uPupil[k]));
      float pupil = smoothstep(0.868, 0.882, pd);
      albedo = mix(vec3(0.95), vec3(0.006), pupil);
      white = 1.0;
      // eyelids, the same clay as him: shut they meet on a soft sleepy curve, and they part as he wakes
      float open = k == 1 ? uLid.y : uLid.x;
      float ex = dot(en, uRight), ey = dot(en, uUp);
      // shut, the lids meet on a deep sleepy curve; as they part the top lid arches over
      // and the bottom one keeps cupping the eye
      float e2 = ex * ex;
      float lap = 0.03 * (1.0 - smoothstep(0.0, 0.2, open));   // shut lids overlap, so no white shows through
      // the lids hinge at the corners of the eye: shut, they meet on a line that dips in the middle;
      // opening, the top lid lifts in the middle first and arches over the pupil, corners staying low
      // shut, the line is a soft even arc: the power rounds it so the sides do not run straight like a V
      float mid = pow(max(1.0 - e2, 0.0), mix(0.75, 1.0, smoothstep(0.0, 0.3, open)));
      float cornerT = 0.02 + 0.9 * smoothstep(0.55, 1.0, open);
      float cornerB = mix(0.02, -1.5, smoothstep(0.0, 0.3, open));
      float top = cornerT + (mix(-0.57, 2.2, open) - cornerT) * mid - lap;
      float bot = cornerB + (mix(-0.57, -3.0, open) - cornerB) * mid + lap;
      float lid = max(smoothstep(-0.012, 0.012, ey - top), smoothstep(-0.012, 0.012, bot - ey));
      // one crease where the lids meet; the bottom lid only gets its own line once they have parted
      float shutK = 1.0 - smoothstep(0.0, 0.12, open);   // the shut line is darker and a touch heavier than an open lid's edge
      float edge = max(1.0 - smoothstep(0.014 * shutK, 0.04 + 0.012 * shutK, abs(ey - top)), (1.0 - smoothstep(0.0, 0.04, abs(ey - bot))) * smoothstep(0.0, 0.05, top - bot));
      albedo = mix(albedo, vec3(0.060, 0.115, 0.86), lid);
      albedo *= 1.0 - mix(0.6, 0.94, shutK) * edge * lid;
      white = 1.0 - lid;
    }
    albedo *= 0.93 + 0.14 * c0;

    // soft shadow
    vec3 sc = vSh.xyz / vSh.w * 0.5 + 0.5;
    float ang = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float sh = 0.0;
    for (int i = 0; i < 16; i++) {
      float fi = float(i);
      float rad = sqrt((fi + 0.5) / 16.0) * uSoft * uTexel;
      float a = fi * 2.39996 + ang;
      sh += texture(uShadow, vec3(sc.xy + vec2(cos(a), sin(a)) * rad, sc.z - 0.0006));
    }
    sh /= 16.0;

    float ndl = dot(n, uKey);
    float key = smoothstep(-0.25, 1.0, ndl) * sh;
    float sky = 0.5 + 0.5 * n.y;
    float front = 0.5 + 0.5 * n.z;
    vec3 fill = mix(vec3(0.14, 0.16, 0.30), vec3(0.34, 0.37, 0.48), sky) * (0.65 + 0.35 * front);
    vec3 col = albedo * (vec3(1.18, 1.14, 1.08) * key + fill * mix(vAO, 1.0, 0.15)) * mix(vAO, 1.0, 0.45);
    col = mix(col, albedo * (0.55 + 0.75 * key) * vec3(0.97, 0.98, 1.04), white);

    col = pow(max(col, 0.0), vec3(1.0 / 2.2));
    col += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
    o = vec4(col, 1.0);
  }`;

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var name = gl.getActiveUniform(p, i).name.replace('[0]', '');
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p: p, u: u };
  }
  var main = program(VS, FS), depth = program(VS, FS_DEPTH);

  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 4, 9], [4, 3, 13]].forEach(function (a) {
    gl.enableVertexAttribArray(a[0]);
    gl.vertexAttribPointer(a[0], a[1], gl.FLOAT, false, STRIDE * 4, a[2] * 4);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
  var indexCount = idx.length;
  verts = idx = null;

  // shadow map
  var SM = Math.min(PREVIEW ? 2048 : 4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  var shadowTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SM, SM);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  var shadowFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  var KEY = norm([-0.35, 0.62, 0.70]);
  function lightAt(c) { // the shadow map travels with him
    return mul(ortho(10.2, 1, 45), lookAt([c[0] + KEY[0] * 22, c[1] + KEY[1] * 22, c[2] + KEY[2] * 22], c, [0, 1, 0]));
  }

  // ---------- state ----------
  var W = 1, H = 1, dpr = 1;
  var S = {
    px: 0, py: 0, has: false,   // pointer, css px from the centre
    sets: [], next: 0, taps: 0,
    lid: [0, 0], awake: 0, flinch: 9, blinkAt: 4, blink: 9,
    lx: 0, ly: 0,               // smoothed look, -1..1
    paused: false, forced: null, t: 0
  };

  function resize() {
    dpr = PREVIEW ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    var w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }
  var TAN = 0.444; // half field of view on the short side
  function fov() { var asp = W / H; return asp >= 1 ? [TAN * asp, TAN] : [TAN, TAN / asp]; }

  // ---------- the chase ----------
  // A spot is where he is on the page (-1..1 each way) and how far from the camera.
  var HOME = { x: 0, y: 0, d: CAM };
  var D = { p: [0, 0, 0], a: [0, 0, 0], c: [0, 0, 0], to: HOME, t: 99, yaw: 0, y0: 0, y1: 0, rest: 0, roll: 0, vr: 0, lean: 0 };
  function place(s) { var f = fov(); return [s.x * f[0] * s.d, s.y * f[1] * s.d, CAM - s.d]; }
  function spotOf(p) { var f = fov(), d = CAM - p[2]; return { x: p[0] / (f[0] * d), y: p[1] / (f[1] * d), d: d }; }
  function ballPx(d) { return Math.min(W, H) / 2 / (TAN * d); }   // his radius on screen
  // Things that sit on top of him: he can be caught anywhere he lands, never under a button.
  // On the Play tab that is the title bar, the nav and the two arrows; on his own page, Back.
  function blocked(x, y) {
    if (!FRAMED) return !PREVIEW && x < 190 && y < 120;
    var side = Math.min(x, W - x);
    if (W > 720 && W - x < 100 && y > H * 0.68) return true;   // the contact icons, which stack up the right side in a narrower window
    return W > 720 ? side < 160 && y > H * 0.33 && y < H * 0.5 : side < 115 && y > H * 0.66 && y < H * 0.84;
  }
  function nextSpot() {
    // anywhere on the page, but always a real move: well away from here, and clearly nearer or further.
    // Now and then he goes right off into the distance, a speck, and from there he comes back close.
    var now = spotOf(D.p), near = 5, far = Math.max(8.5, Math.min(20, Math.min(W, H) / 2 / (TAN * 30)));
    var best = null, top = -1, half = Math.min(W, H) / 2;
    var wasDeep = now.d > far * 1.3;
    D.since = wasDeep ? 0 : (D.since || 0) + 1;
    if (wasDeep) far = near * 1.8;
    else if (P.deep > 0 && S.taps > 2 && (Math.random() < P.deep || D.since > 1.6 / P.deep)) { near = far * 1.8; far = Math.max(near * 1.5, Math.min(100, half / (TAN * 8))); }
    for (var i = 0; i < 60; i++) {
      var d = near * Math.pow(far / near, Math.random()), r = ballPx(d) * 1.65 + 20;   // his eyes stick out past the ball
      var edge = Math.min(ballPx(d), 40) + 8, t = Math.max(r, FRAMED ? (W > 720 ? 72 : 110) + edge : 0), b = H - Math.max(r, FRAMED ? 72 + edge : 0);
      if (t > b) t = b = (t + b) / 2;
      var px = W / 2 + (Math.random() * 2 - 1) * Math.max(0, W / 2 - r), py = t + Math.random() * (b - t);
      if (blocked(px, py)) continue;
      var s = { x: px / W * 2 - 1, y: 1 - py / H * 2, d: d };
      var move = Math.hypot((s.x - now.x) * W / 2, (s.y - now.y) * H / 2) / half, depth = Math.abs(Math.log(d / now.d));
      var score = Math.min(move, 0.75) / 0.75 + Math.min(depth, 0.5) / 0.5;
      if (score > top) { top = score; best = s; }
      if (score >= 2) break;
    }
    return best;
  }
  function go(s, turn) {
    var from = spotOf(D.p), way = s.x >= from.x ? 1 : -1;
    D.a = D.p.slice(); D.to = s; D.t = 0;
    // he swings out on a curve rather than sliding along a straight line
    var bx = (s.y - from.y) * 0.3, by = -(s.x - from.x) * 0.3, flip = Math.random() < 0.5 ? -1 : 1;
    if (!turn) flip = 0;
    D.c = place({
      x: Math.max(-0.85, Math.min(0.85, (from.x + s.x) / 2 + bx * flip)),
      y: Math.max(-0.85, Math.min(0.85, (from.y + s.y) / 2 + by * flip)),
      d: Math.sqrt(from.d * s.d)
    });
    // a full turn on the way, rolling the way he is going, and he lands facing a slightly different way
    var T = Math.PI * 2;
    D.y0 = D.yaw;
    if (turn) {
      D.rest = (Math.random() - 0.5) * 1.1;
      D.y1 = way > 0 ? D.rest + T * Math.ceil((D.y0 + T * 0.75 - D.rest) / T) : D.rest + T * Math.floor((D.y0 - T * 0.75 - D.rest) / T);
      D.lean = (Math.random() - 0.5) * 0.5; D.vr -= way * 4;
    } else {
      D.rest = 0; D.lean = 0;
      D.y1 = T * Math.round(D.y0 / T);
    }
  }
  function travel(dt) {
    D.t += dt;
    var e = bezier(P.dashIn / 100, 0, 1 - P.dashOut / 100, 1, Math.min(1, D.t / P.dash)), b = place(D.to), f = 1 - e;
    for (var i = 0; i < 3; i++) D.p[i] = D.a[i] * f * f + D.c[i] * 2 * f * e + b[i] * e * e;
    D.yaw = D.y0 + (D.y1 - D.y0) * bezier(P.dashIn / 100, 0, 0.2, 1, Math.min(1, D.t / P.spin));
  }
  function toPx(p) { var s = spotOf(p); return [(1 + s.x) * W / 2, (1 - s.y) * H / 2]; }
  // is this point on him? The ball, his eyes and his nose count; the spikes do not, or you could never miss.
  function hit(x, y, touch) {
    var r = ballPx(CAM - D.p[2]), pad = touch ? 16 : 6, c = toPx([D.p[0], D.p[1] + B.y, D.p[2]]);
    // far off he is a speck, so there is always a fair-sized area to hit
    if (Math.hypot(x - c[0], y - c[1]) < Math.max(r * 1.08 + pad, touch ? 44 : 28)) return true;
    if (!D.m) return false;
    function at(o, rad) {
      var m = D.m, w = [m[0] * o[0] + m[4] * o[1] + m[8] * o[2] + m[12], m[1] * o[0] + m[5] * o[1] + m[9] * o[2] + m[13], m[2] * o[0] + m[6] * o[1] + m[10] * o[2] + m[14]];
      if (w[2] > CAM - 1) return false;
      var q = toPx(w);
      return Math.hypot(x - q[0], y - q[1]) < rad * ballPx(CAM - w[2]) + pad;
    }
    for (var e = 0; e < 2; e++) if (at(EYES[e].c, EYES[e].r)) return true;
    var tz = D.m[2] * STEM.dir[0] + D.m[6] * STEM.dir[1] + D.m[10] * STEM.dir[2];
    var len = tz > 0.02 ? Math.min(STEM.L, Math.max(0, (LENS - D.p[2]) / tz - 1)) : STEM.L;
    for (var k = 0; k <= len; k += 0.08) if (at(stemAt(1 + k), STEM.base)) return true;
    return false;
  }

  for (var si = 0; si < P.sets; si++) S.sets.push({ on: si === 0, t: 9, from: [0, 0], fast: si ? 0 : 1, slow: si ? 0 : 1, again: false, rate: 1 });   // set 0, his nose, is out from the start and stays out
  function tap() {
    // which set fires is random: one that is still in if there is one, otherwise any that is out
    // (not the one that just fired). Each burst also gets its own speed.
    var off = [], on = [];
    S.sets.forEach(function (x, i) { if (i === 0) return; if (!x.on) off.push(i); else if (i !== S.last) on.push(i); });
    var pool = off.length ? off : on.length ? on : [1];
    S.last = pool[Math.floor(Math.random() * pool.length)];
    var s = S.sets[S.last];
    s.rate = 0.8 + Math.random() * 0.5;
    s.again = s.on;            // already out: it is pulled in first, then fired again
    s.on = true; s.t = 0; s.from = [s.fast, s.slow];
    S.taps++;
    if (S.taps > WAKE.length - 1) S.flinch = 0;   // once he is awake, a tap makes him wince
    // the tap knocks him: he dips and squashes, then bobs back on two springs
    var kick = 0.75 + Math.random() * 0.5;
    B.vy -= 4.4 * P.bob * kick; B.vs -= 3.3 * P.bob * (1.5 - kick);
    if (P.chase) go(nextSpot(), true);
  }
  var B = { y: 0, vy: 0, s: 0, vs: 0 };   // bob (up/down, in ball radii) and bounce (size)
  function spring(pos, vel, hz, damp, dt) {
    var w = 2 * Math.PI * hz, a = -w * w * pos - 2 * damp * w * vel;
    vel += a * dt;
    return [pos + vel * dt, vel];
  }
  // waking up: how far the eyes are open after 0, 1, 2, 3, 4+ taps. Both eyes open the same.
  var WAKE = [[0, 0], [0.30, 0.30], [0.55, 0.55], [0.82, 0.82], [1, 1]];
  function reset() { S.sets.forEach(function (s, i) { s.on = i === 0; }); S.last = -1; S.taps = 0; go(HOME, false); }
  function setPointer(e) {
    S.px = e.clientX - W / 2; S.py = e.clientY - H / 2; S.has = true;
  }
  if (!PREVIEW) {
    window.addEventListener('pointermove', setPointer);
    window.addEventListener('pointerdown', function (e) {
      setPointer(e);
      if (e.button || e.target !== canvas) return;
      // you have to catch him
      if (!P.chase || hit(e.clientX, e.clientY, e.pointerType !== 'mouse')) tap();
    });
    window.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse') S.has = false; });
    window.addEventListener('pointercancel', function () { S.has = false; });
    document.documentElement.addEventListener('pointerleave', function () { S.has = false; });
    window.addEventListener('blur', function () { S.has = false; });
    window.addEventListener('keydown', function (e) { if (e.key === 'r' || e.key === 'R' || e.key === 'Escape') reset(); });
  }

  // the shoot-out: "100 ease in" in After Effects terms = cubic-bezier(1, 0, 1, 1).
  // It hangs for a beat, then fires and hits full length at top speed, with no settle.
  function bezier(x1, y1, x2, y2, u) {
    var lo = 0, hi = 1, t = u;
    for (var i = 0; i < 24; i++) {
      t = (lo + hi) / 2;
      var x = 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
      if (x < u) lo = t; else hi = t;
    }
    return 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  }
  function pop(t, from) {
    if (t <= 0) return from;
    var u = t / (P.shoot * P.time);
    if (u >= 1) return 1;
    return from + (1 - from) * bezier(P.easeIn / 100, 0, 1, 1, u);
  }
  var SUCK = 0.07;   // a set that is already out snaps back in this fast before it fires again
  function fire(t, from, again) {
    if (!again) return pop(t, from);
    var ts = SUCK * P.time;
    if (t <= 0) return from;
    if (t < ts) { var u = t / ts; return from * Math.pow(1 - u, 2); }
    return pop(t - ts, 0);
  }

  var GROW = new Float32Array(48);
  function update(dt) {
    S.t += dt;
    if (PREVIEW) {
      // tile: he sleeps for a moment, gets tapped on his own, set after set, then goes back to sleep
      var nap = 1.8, beat = 1.4, taps = P.sets + 2, ph = S.t % (nap + taps * beat + 1.5);
      if (ph < S.pvPhase) reset();
      S.pvPhase = ph;
      while (ph > nap && S.taps < Math.min(Math.floor((ph - nap) / beat) + 1, taps)) tap();
      S.px = Math.cos(S.t * 0.7) * W * 0.3; S.py = Math.sin(S.t * 0.9) * H * 0.25; S.has = true;
    }
    travel(dt);
    var tx = 0, ty = 0;
    if (S.has) {
      // he looks from where he is to where the cursor is
      var m = Math.max(W, H) * 0.5, me = toPx(D.p);
      tx = Math.max(-1, Math.min(1, (S.px + W / 2 - me[0]) / m)); ty = Math.max(-1, Math.min(1, (S.py + H / 2 - me[1]) / m));
      var cur = !P.chase || hit(S.px + W / 2, S.py + H / 2, false) ? 'pointer' : 'default';
      if (cur !== S.cur) canvas.style.cursor = S.cur = cur;
    }
    for (var n = Math.max(1, Math.ceil(dt / 0.004)), k = 0; k < n; k++) {
      var r = spring(B.y, B.vy, 2.7, 0.24, dt / n); B.y = r[0]; B.vy = r[1];
      r = spring(B.s, B.vs, 4.1, 0.26, dt / n); B.s = r[0]; B.vs = r[1];
      r = spring(D.roll - D.lean, D.vr, 1.6, 0.42, dt / n); D.roll = r[0] + D.lean; D.vr = r[1];
    }
    var want = WAKE[Math.min(S.taps, WAKE.length - 1)];
    S.flinch += dt; S.blink += dt;
    var awakeNow = S.taps >= WAKE.length - 1;
    if (awakeNow && S.t > S.blinkAt) { S.blink = 0; S.blinkAt = S.t + 2.5 + rnd() * 4; }
    var shut = (S.flinch < 0.10 || (awakeNow && S.blink < 0.11)) ? 0.12 : 1;
    for (var e = 0; e < 2; e++) {
      var tgtLid = want[e] * shut;
      S.lid[e] += (tgtLid - S.lid[e]) * (1 - Math.exp(-dt * (tgtLid < S.lid[e] ? 40 : 13)));
    }
    S.awake += (Math.min(1, (want[0] + want[1]) * 0.5 * 1.2) - S.awake) * (1 - Math.exp(-dt * 6));
    var sum = 0;
    for (var i = 0; i < S.sets.length; i++) {
      var s = S.sets[i];
      if (S.forced !== null) { s.fast = s.slow = S.forced; }
      else if (s.on) {
        // the pop is a table of sizes, not a spring
        s.fast = fire(s.t * s.rate, s.from[0], s.again);
        s.slow = fire((s.t - P.lag) * s.rate, s.from[1], s.again);
        s.t += dt;
      } else {
        s.fast += (0 - s.fast) * (1 - Math.exp(-dt * P.fast * 1.8));
        s.slow += (0 - s.slow) * (1 - Math.exp(-dt * P.fast * 1.1));
      }
      GROW[i * 2] = s.fast; GROW[i * 2 + 1] = s.slow;
      sum += Math.min(1, s.fast);
    }
    S.grown = sum / S.sets.length;
    var kl = 1 - Math.exp(-dt * 7);
    S.lx += (tx - S.lx) * kl; S.ly += (ty - S.ly) * kl;
  }

  function draw() {
    resize();
    var follow = 0.1 + 0.9 * S.awake;   // asleep, he does not track the cursor
    // out at the sides he turns in towards the camera, so you still get his face
    var back = CAM - D.p[2], inX = Math.atan2(-D.p[0], back) * 0.85, inY = Math.atan2(D.p[1], Math.hypot(D.p[0], back)) * 0.85;
    var model = rotYX(D.yaw + inX + S.lx * P.tilt * follow, inY + S.ly * P.tilt * 0.8 * follow);
    var cz = Math.cos(D.roll), sz = Math.sin(D.roll);
    model = mul(new Float32Array([cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), model);
    // bounce: he squashes wide and short, then stretches; bob: he rides up and down
    var sq = Math.max(-0.3, Math.min(0.3, B.s + (1 - S.awake) * 0.03 * Math.sin(S.t * 1.7)));   // slow breathing while asleep
    var sxz = 1 - sq * 0.55, sy = 1 + sq;
    for (var c = 0; c < 3; c++) { model[c * 4] *= sxz; model[c * 4 + 1] *= sy; model[c * 4 + 2] *= sxz; }
    model[12] = D.p[0]; model[13] = D.p[1] + B.y; model[14] = D.p[2];
    D.m = model;
    var fv = fov(), lightMat = lightAt(D.p);
    var vp = mul(persp(fv[0], fv[1], 1, 130), lookAt([0, 0, CAM], [0, 0, 0], [0, 1, 0]));

    gl.bindVertexArray(vao);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    // shadow pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
    gl.viewport(0, 0, SM, SM);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 4);
    gl.useProgram(depth.p);
    gl.uniformMatrix4fv(depth.u.uModel, false, model);
    gl.uniformMatrix4fv(depth.u.uViewProj, false, lightMat);
    gl.uniformMatrix4fv(depth.u.uLight, false, lightMat);
    gl.uniform2fv(depth.u.uGrow, GROW);
    gl.uniform1f(depth.u.uLens, LENS);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // main pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(main.p);
    gl.uniformMatrix4fv(main.u.uModel, false, model);
    gl.uniformMatrix4fv(main.u.uViewProj, false, vp);
    gl.uniformMatrix4fv(main.u.uLight, false, lightMat);
    gl.uniform2fv(main.u.uGrow, GROW);
    gl.uniform1f(main.u.uLens, LENS);
    gl.uniform1f(main.u.uGrown, S.grown || 0);
    gl.uniform3fv(main.u.uKey, KEY);
    gl.uniform1f(main.u.uSoft, P.soft);
    gl.uniform1f(main.u.uTexel, 1 / SM);
    gl.uniform4f(main.u.uEye, 0, 0, 0, 0);
    gl.uniform4fv(main.u.uEye, [EYES[0].c[0], EYES[0].c[1], EYES[0].c[2], EYES[0].r, EYES[1].c[0], EYES[1].c[1], EYES[1].c[2], EYES[1].r]);
    // the pupils follow the cursor on top of the cross-eyed rest
    // (and make up for the way he landed, so he looks back at you)
    var gx = (S.lx * 0.55 - D.rest * 0.45) * S.awake, gy = -S.ly * 0.5 * S.awake;
    gl.uniform2f(main.u.uLid, S.lid[0], S.lid[1]);
    gl.uniform1f(main.u.uCurve, P.curve);
    gl.uniform3fv(main.u.uUp, FUP);
    gl.uniform3fv(main.u.uRight, FRIGHT);
    gl.uniform3fv(main.u.uPupil, [GAZE[0][0] + gx, GAZE[0][1] + gy, 1, GAZE[1][0] + gx, GAZE[1][1] + gy, 1]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.uniform1i(main.u.uShadow, 0);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0);
  }

  var last = 0;
  // the tile rests while it is scrolled out of view
  var offscreen = false;
  if (PREVIEW && window.IntersectionObserver) {
    new IntersectionObserver(function (es) { offscreen = !es[es.length - 1].isIntersecting; }).observe(canvas);
  }
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (S.paused || offscreen) return;
    update(dt);
    draw();
  }
  window.addEventListener('resize', function () { if (S.paused) draw(); });
  resize();
  requestAnimationFrame(frame);

  // test hook
  window.urchin = {
    state: S, params: P, bob: B, spikes: spikeCount, tris: indexCount / 3, eyes: EYES,
    pause: function () { S.paused = true; },
    play: function () { S.paused = false; },
    tick: function (dt, n) { for (var i = 0; i < (n || 1); i++) update(dt || 1 / 60); draw(); gl.finish(); },
    point: function (x, y) { S.px = x - W / 2; S.py = y - H / 2; S.has = true; },
    leave: function () { S.has = false; },
    tap: tap,
    reset: reset,
    dash: D, hit: hit, spot: function () { return toPx(D.p).concat(ballPx(CAM - D.p[2])); },
    // put him somewhere at once, for stills: page position -1..1, distance, which way he faces
    put: function (x, y, d, yaw) { D.to = { x: x, y: y, d: d }; D.a = D.c = place(D.to); D.t = 99; D.y0 = D.y1 = D.rest = yaw || 0; D.lean = D.roll = D.vr = 0; },
    // settle as if tapped n times (nose plus n sets of spikes), for stills
    open: function (n) {
      n = n === undefined || n === true ? P.sets - 1 : n === false ? 0 : n;
      S.sets.forEach(function (s, i) { s.on = i <= n; s.fast = s.slow = s.on ? 1 : 0; s.t = 9; s.again = false; });
      S.last = -1; S.taps = n;
      var w = WAKE[Math.min(n, WAKE.length - 1)]; S.lid = [w[0], w[1]]; S.awake = Math.min(1, (w[0] + w[1]) * 0.6); S.flinch = S.blink = 9; S.blinkAt = S.t + 99;
    },
    force: function (g) { S.forced = g; },
    snap: function () { update(0); draw(); }
  };
})();
