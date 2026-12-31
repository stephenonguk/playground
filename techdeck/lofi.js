// The lofi look, after the opening shot of the reel: a small render blown up into chunky pixels, a fixed palette with
// ordered dithering, and a purple-to-blue glow that hugs the board and flares when it pops.
//
// How it works: p5 draws the scene at a low resolution, then paint() squashes that to the palette on a canvas of its own,
// which the browser scales back up with hard pixels. The physics never knows. ?look=led (or any older look) turns it off.
// Colours, pixel size and the glow are in this file; the deck art is still art.js.
const LOFI = (() => {
  const Q = new URLSearchParams(location.search), on = !Q.has('look') || Q.get('look') === 'lofi';
  const ACROSS = +Q.get('across') || 300;   // pixels across the short side of the page (the reel is about 200)
  const SS = 2;                             // drawn this many times finer, then averaged down
  const SHARE = 0.115;                      // deck length as a share of the page, in the folio
  const GRAFFITI = Q.has('graffiti');       // the big painted peeps on the floor too, under the stickers
  const px = () => Math.max(2, Math.round(Math.min(innerWidth, innerHeight) / ACROSS));

  const C = {
    black: '#0c0b0b', white: '#fff3e6', cream: '#f0dccb', sand: '#cfb99d', taupe: '#8a7462',
    yellow: '#f9c800', gold: '#e6a806', ochre: '#b87b12', brown: '#6d4712', umber: '#33210f',
    night: '#151022', plum: '#2a1f4c', purple: '#443776', violet: '#6256a6',
    teal: '#15303f', navy: '#184c78', blue: '#1f6bb0', sky: '#4a86cf', peri: '#8fa6ea',
    pink: '#d4566c', maroon: '#8a2c3c', wine: '#431620',
    peach: '#f2a583',
    char: '#26262b', grey: '#55555e',                                                        // the grip tape
    lilac: '#e3e5ff', mist: '#b2b7ea', indigo: '#626afa', neon: '#b012ee', magenta: '#ee1478',   // and the peeps' own colours
    orange: '#ff8a10', mint: '#1fe0a4', lime: '#8ceb28', green: '#3fa556', forest: '#1c4538', cyan: '#12d0ee',
  };
  // which colours may be stippled together (left to itself it mixes browns into the purples)
  const MIX = [
    ['pink', 'peach', 'cream', 'white'], ['peach', 'gold', 'yellow'], ['peach', 'orange', 'pink'], ['pink', 'violet', 'purple'], ['maroon', 'purple', 'plum'], ['wine', 'plum', 'night'],   // the skies
    ['black', 'umber', 'brown', 'ochre', 'gold', 'yellow', 'white'], ['black', 'umber', 'taupe', 'sand', 'cream', 'white'], ['gold', 'yellow', 'cream', 'sand'],
    ['black', 'wine', 'maroon', 'pink', 'cream'], ['pink', 'gold', 'ochre', 'maroon', 'yellow'],
    ['black', 'night', 'plum', 'purple', 'violet', 'peri'], ['black', 'night', 'teal', 'navy', 'blue', 'sky', 'peri', 'white'], ['plum', 'navy', 'teal'],
    ['black', 'char', 'grey', 'mist', 'lilac'], ['lilac', 'white'], ['indigo', 'mist', 'lilac'], ['black', 'night', 'indigo'], ['black', 'plum', 'neon'], ['neon', 'mist'], ['black', 'wine', 'magenta'], ['magenta', 'orange'], ['magenta', 'neon'], ['magenta', 'mist'],
    ['orange', 'yellow', 'gold'], ['black', 'brown', 'orange'], ['black', 'forest', 'green', 'mint'], ['green', 'lime'], ['lime', 'yellow'], ['mint', 'cyan'], ['forest', 'lime'], ['navy', 'cyan'], ['cyan', 'sky'],
  ];
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

  // ---------- the palette pass ----------
  // for every colour (32 steps a channel): which two palette colours to stipple together, and how much of the second
  function makeLut() {
    const P = Object.values(C).map(rgb), n = P.length, N = 32, out = new Uint8Array(N * N * N * 4), w = [0.55, 0.8, 0.4];
    const pairs = [], names = Object.keys(C), goes = (a, b) => a === b || MIX.some(m => m.includes(a) && m.includes(b));
    for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
      if (!goes(names[i], names[j])) continue;
      const v = P[j].map((q, k) => (q - P[i][k]) * w[k]), len = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
      pairs.push([i, j, P[i][0] * w[0], P[i][1] * w[1], P[i][2] * w[2], v[0], v[1], v[2], len]);
    }
    for (let b = 0, o = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++, o += 4) {
      const R = r / 31 * 255 * w[0], G = g / 31 * 255 * w[1], B = b / 31 * 255 * w[2];
      let best = 1e9, bi = 0, bj = 0, bt = 0;
      for (const [i, j, a0, a1, a2, v0, v1, v2, len] of pairs) {
        const d0 = R - a0, d1 = G - a1, d2 = B - a2, t = len ? Math.min(1, Math.max(0, (d0 * v0 + d1 * v1 + d2 * v2) / len)) : 0;
        const e0 = d0 - t * v0, e1 = d1 - t * v1, e2 = d2 - t * v2;
        const e = e0 * e0 + e1 * e1 + e2 * e2 + 0.16 * len * t * (1 - t);   // (far-apart pairs look noisy, so they cost more)
        if (e < best) { best = e; bi = i; bj = j; bt = t; }
      }
      out[o] = bi; out[o + 1] = bj; out[o + 2] = Math.round(bt * 255); out[o + 3] = 255;
    }
    return { lut: out, pal: Uint8Array.from(P.flatMap(p => [...p, 255])), n };
  }
  const FRAG = `
precision highp float;
uniform sampler2D uSrc, uLut, uPal;
uniform vec2 uRes;
uniform float uN;
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  vec3 c = texture2D(uSrc, (cell + 0.5) / uRes).rgb;
  float th = bayer4(cell) + 0.03125;
  vec3 k = clamp(floor(c * 31.0 + th), 0.0, 31.0);                    // (dithered into the table too, so its steps do not band)
  vec4 m = texture2D(uLut, vec2((k.r + k.g * 32.0 + 0.5) / 1024.0, (k.b + 0.5) / 32.0));
  float ix = th < m.b ? m.g : m.r;
  gl_FragColor = vec4(texture2D(uPal, vec2((ix * 255.0 + 0.5) / uN, 0.5)).rgb, 1.0);
}`;
  let cv, gl, uni, src;
  function start() {
    cv = document.createElement('canvas'); cv.id = 'lofi';
    document.body.appendChild(cv);
    gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false });
    const prog = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'p');
    gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
    const tex = (unit, filter) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    const { lut, pal, n } = makeLut();
    tex(1, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 32, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
    tex(2, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pal);
    src = tex(0, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    uni = k => gl.getUniformLocation(prog, k);
    gl.uniform1i(uni('uSrc'), 0); gl.uniform1i(uni('uLut'), 1); gl.uniform1i(uni('uPal'), 2); gl.uniform1f(uni('uN'), n);
  }
  // the page rounded up to whole pixels, and how finely p5 draws it
  function size() {
    const p = px();
    return { p, w: Math.ceil(innerWidth / p), h: Math.ceil(innerHeight / p), density: SS / p + 1e-6 };
  }
  function paint(canvas) {
    if (!cv) start();
    const { p, w, h } = size();
    if (cv.width !== w || cv.height !== h || cv.dataset.p !== String(p)) {
      cv.width = w; cv.height = h; cv.dataset.p = p;
      cv.style.width = w * p + 'px'; cv.style.height = h * p + 'px';
      document.documentElement.style.setProperty('--px', p + 'px');
      gl.viewport(0, 0, w, h); gl.uniform2f(uni('uRes'), w, h);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---------- the time of day ----------
  // The light goes by the clock where you are, with a hard cut from one mood to the next (blended, orange and blue go to mud).
  // Every mood is one of the reel's: dark
  // with a purple glow, the pink screen, and the bright blue once the smiley is out. ?hour=18.5 tries a time.
  // rest and air: the glow's colours from the board out, on the floor and up in the air (the last one is the whole floor)
  // dim: the light on the stickers away from the glow. label: the small type
  const NIGHT = { rest: ['#8fa6ea', '#443776', '#151022', '#0c0b0b'], air: ['#8fa6ea', '#4a86cf', '#184c78', '#15303f'], dim: '#4d4678', label: '#8fa6ea' };
  const DAWN = { rest: ['#fff3e6', '#f2a583', '#d4566c', '#443776'], air: ['#fff3e6', '#f2a583', '#d4566c', '#6256a6'], dim: '#a89ad0', label: '#f0dccb' };
  const DAY = { rest: ['#e3e5ff', '#8fa6ea', '#1f6bb0', '#1f6bb0'], air: ['#fff3e6', '#e3e5ff', '#8fa6ea', '#4a86cf'], dim: '#d8dcf4', label: '#fff3e6' };
  const DUSK = { rest: ['#f2a583', '#d4566c', '#8a2c3c', '#431620'], air: ['#f9c800', '#ff8a10', '#d4566c', '#8a2c3c'], dim: '#a8707c', label: '#f2a583' };
  const HOURS = [[0, NIGHT], [6, DAWN], [9, DAY], [16, DUSK], [20, NIGHT]];   // from this hour on
  let now = null, nextLook = 0;
  function sky() {
    const ms = performance.now();
    if (now && ms < nextLook) return now;
    nextLook = ms + 10000;
    const d = new Date(), h = Q.has('hour') ? +Q.get('hour') : d.getHours() + d.getMinutes() / 60, [from, A] = HOURS.filter(([t]) => h >= t).pop() || HOURS[0];
    if (now && now.from === from) return now;
    now = { from, rest: A.rest.map(rgb), air: A.air.map(rgb), dim: rgb(A.dim) };
    document.documentElement.style.setProperty('--label', A.label);
    return now;
  }

  // ---------- the glow ----------
  // pop: 0 at rest (close in), 1 with the board up in the air (wide and bright). It snaps up and eases back
  let pop = 0, lights = { pop: 0, at: Array(12).fill(0), by: [0, 0, 0] };
  function track(d, L, dt) {
    const up = deck.air || deck.grind ? Math.min(1, 0.35 + d.z / (0.7 * L)) : 0, target = fly ? 0.6 : up;
    pop += (target - pop) * (1 - Math.exp(-dt * (target > pop ? 14 : 3.2)));
    const at = [d.x / L, d.y / L, 0.36 * Math.cos(d.yaw), 0.36 * Math.sin(d.yaw)], by = [1.35 + 1.5 * pop, 0, 0];
    ['kicker', 'rail'].forEach((key, i) => {
      const o = BAG_ON && obst[key], h = key === 'rail' ? railLen(L) / L / 2 - 0.1 : 0.15;
      at.push(...(o ? [o.x, o.y, h * Math.cos(o.yaw), h * Math.sin(o.yaw)] : [0, 0, 0, 0]));
      by[i + 1] = o && !o.hidden ? 0.75 : 0;
    });
    lights = { pop, at, by };
  }

  // ---------- the decks ----------
  // They keep their own art and black grip (art.js). Only the trucks change: cream plastic, like the reel's laptop, as grey
  // metal turns to mush this small. c: the deck's texture, before its wheels are painted
  function plastic(c) {
    const x = c.getContext('2d'), im = x.getImageData(0, 0, c.width, Math.round(288 * c.width / 1024)), d = im.data, lo = rgb(C.sand), hi = rgb(C.white);
    for (let i = 0; i < d.length; i += 4) {
      const v = (d[i] + d[i + 1] + d[i + 2]) / 765;
      if (v > 0.2 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 26) for (let q = 0; q < 3; q++) d[i + q] = lo[q] + (hi[q] - lo[q]) * v;
    }
    x.putImageData(im, 0, 0);
  }

  if (on) document.documentElement.classList.add('lofi');
  return { on, px, size, paint, track, glowing: () => lights, plastic, C, rgb, SHARE, GRAFFITI, sky };
})();
