// Phosphor: turns a p5 demo into an 8-bit monochrome terminal in Ramp yellow.
// Load it after p5 and before the sketch:
//   <script src="p5.min.js"></script>
//   <script src="../lib/phosphor.js"></script>
//   <script src="sketch.js"></script>
// The sketch draws in its usual colours. Each frame is then:
//   1. drawn small (big chunky pixels, scaled up without smoothing),
//   2. read back and mapped by brightness onto four phosphor tones, inverted so
//      black ink glows yellow and white paper goes dark, with ordered dithering,
//   3. shown at a steppier frame rate, under a soft bloom and scanlines.
// Add ?phosphor=0 to a demo's URL to see it in its original colours.
(function () {
  if (typeof p5 === 'undefined' || /[?&]phosphor=0\b/.test(location.search)) {
    return;
  }

  const FPS = 30;          // steppier than 60, but the sims' dt clamps still hold
  const TARGET_W = 250;    // roughly how many pixels across the screen is
  const MIN_PX = 2;        // never finer than 2 CSS px per pixel
  // Four tones, darkest first: off black, dim, mid, Ramp Solar.
  const TONES = [
    [11, 12, 8],
    [58, 64, 15],
    [143, 154, 26],
    [228, 242, 34],
  ];
  // 4x4 Bayer matrix, scaled to -0.5..0.5 of one tone step.
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);

  // Brightness (0..255) to tone index, before dithering, as a lookup.
  const LUM = new Float32Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    LUM[i] = 0.299 * i;
    LUM[256 + i] = 0.587 * i;
    LUM[512 + i] = 0.114 * i;
  }

  // Inverted brightness (0..255) to tone steps. Anything lighter than Ramp
  // yellow (white paper, the yellow page itself) goes fully dark, so the
  // background stays clean black instead of a dither mesh.
  const DEAD = 0.2;
  const CURVE = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const v = Math.max(0, (i / 255 - DEAD) / (1 - DEAD));
    CURVE[i] = v * (TONES.length - 1);
  }

  // Pixel size for a canvas this wide, in CSS px.
  const pixelFor = (w) => Math.max(MIN_PX, Math.round(w / TARGET_W));
  let density = 1 / pixelFor(window.innerWidth);

  // Every pixelDensity() call the sketch makes gets our chunky density instead.
  const origDensity = p5.prototype.pixelDensity;
  p5.prototype.pixelDensity = function (val) {
    if (val === undefined) {
      return origDensity.call(this);
    }
    density = 1 / pixelFor(this.width || window.innerWidth);
    return origDensity.call(this, density);
  };

  // Keep the density in step with the window, whatever the sketch does on resize.
  const origResize = p5.prototype.resizeCanvas;
  p5.prototype.resizeCanvas = function (w, h, noRedraw) {
    const want = 1 / pixelFor(w);
    if (Math.abs(want - origDensity.call(this)) > 1e-6) {
      density = want;
      this._pixelDensity = want;
    }
    return origResize.call(this, w, h, noRedraw);
  };

  let started = false;
  p5.prototype.registerMethod('pre', function () {
    if (started) {
      return;
    }
    started = true;
    this.frameRate(FPS);
    origDensity.call(this, 1 / pixelFor(this.width));
    const c = this.canvas;
    c.style.imageRendering = 'pixelated';
    c.style.imageRendering = 'crisp-edges';
    c.style.imageRendering = 'pixelated';
  });

  // Map the frame onto the phosphor tones.
  p5.prototype.registerMethod('post', function () {
    const c = this.canvas;
    const ctx = c.getContext('2d');
    const w = c.width, h = c.height;
    if (!w || !h) {
      return;
    }
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const steps = TONES.length - 1;
    for (let y = 0, i = 0; y < h; y++) {
      const row = (y & 3) << 2;
      for (let x = 0; x < w; x++, i += 4) {
        // Inverted brightness, 0 (white) .. 1 (black), in tone steps.
        const lum = (LUM[d[i]] + LUM[256 + d[i + 1]] + LUM[512 + d[i + 2]]) / 255;
        let t = Math.round(CURVE[(255 - lum * 255) | 0] + BAYER[row | (x & 3)]);
        t = t < 0 ? 0 : t > steps ? steps : t;
        const tone = TONES[t];
        d[i] = tone[0];
        d[i + 1] = tone[1];
        d[i + 2] = tone[2];
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });

  // The page around the canvas: off black, a soft bloom and scanlines on top.
  function dress() {
    const css = document.createElement('style');
    css.textContent =
      'html,body{background:#0b0c08!important}' +
      '.phosphor-fx{position:fixed;inset:0;pointer-events:none;z-index:2147483000}' +
      '.phosphor-fx.bloom{-webkit-backdrop-filter:blur(5px) brightness(1.4);backdrop-filter:blur(5px) brightness(1.4);mix-blend-mode:screen;opacity:0.55}' +
      '.phosphor-fx.lines{background:repeating-linear-gradient(180deg,rgba(0,0,0,.18) 0 1px,transparent 1px 3px),radial-gradient(ellipse at center,transparent 60%,rgba(0,0,0,.45) 100%)}';
    document.head.appendChild(css);
    // Inside the Arcade the frame already adds scanlines and a vignette.
    const layers = window.top !== window ? ['bloom'] : ['bloom', 'lines'];
    for (const k of layers) {
      const el = document.createElement('div');
      el.className = 'phosphor-fx ' + k;
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
    }
  }
  if (document.body) {
    dress();
  } else {
    document.addEventListener('DOMContentLoaded', dress);
  }
})();
