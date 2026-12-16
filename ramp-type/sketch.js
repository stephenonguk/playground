// ramp on one line: the letter under the cursor squeezes and the others stretch to fill the row.
// Move left and the logo grows to the full height of the page. Lower cursor = harder squeeze.
// Move the cursor off the page to relax back to the logo.

const BG = '#E4F222';        // Ramp Solar
const INK = '#0C0A08';
const ASPECT = 2000 / 620;   // shape of the wide artboard
const SHRINK = 0.35;         // width factor of the letter under the cursor
const GROW = 2.8;            // width factor of the letter furthest from it
const DAMP = 0.72;           // below 1 gives a little overshoot
const FREQ = [2.2, 2.05, 1.9, 1.75, 1.6];  // spring speed per letter (Hz), so each trails the one before

// official wordmark letters, r a m p, then the mark
const LOGO = [
  "M233.849,233.854C223.909,233.854 219.029,242.678 219.029,254.472L219.029,284.012L205.000,284.012L205.000,221.673L218.778,221.673L218.778,237.845L219.015,237.845C221.962,227.901 227.815,219.864 236.867,219.864C243.234,219.864 245.904,222.101 245.904,222.101L239.578,234.945C239.578,234.945 237.562,233.854 233.849,233.854Z",
  "M273.460,219.878C260.780,219.878 252.494,225.871 248.712,236.698L260.377,240.980C262.504,234.447 266.940,230.732 273.710,230.732C281.329,230.732 285.792,234.116 285.792,239.295C285.792,244.473 282.233,245.703 274.183,247.015C265.243,248.465 243.957,248.948 243.957,267.025C243.957,277.618 252.744,285.586 265.952,285.586C275.879,285.586 282.650,281.498 285.779,273.889L285.904,273.889L285.904,284.026L299.557,284.026L299.557,245.689C299.557,228.910 291.173,219.891 273.446,219.891L273.460,219.878ZM286.154,254.665C286.154,267.744 279.731,276.140 269.470,276.140C262.212,276.140 257.861,272.038 257.861,266.128C257.861,260.576 262.338,256.737 270.916,255.149C279.689,253.519 284.110,251.517 286.140,246.711L286.140,254.679L286.154,254.665Z",
  "M403.346,242.416L403.346,284.012L389.692,284.012L389.692,247.484C389.692,237.002 386.425,231.451 378.083,231.451C369.741,231.451 365.264,238.480 365.264,251.945L365.264,284.012L351.722,284.012L351.722,247.484C351.722,237.403 348.497,231.451 340.238,231.451C330.812,231.451 327.183,239.764 327.183,251.945L327.183,284.012L313.405,284.012L313.405,221.673L327.183,221.673L327.183,235.787L327.308,235.787C329.449,226.023 335.316,219.988 345.202,219.988C355.087,219.988 361.385,225.291 363.818,234.710C366.126,225.650 372.271,219.988 381.712,219.988C394.878,219.988 403.346,228.302 403.346,242.416Z",
  "M451.938,219.988C441.496,219.988 434.586,225.775 431.639,234.461L431.639,221.673L417.138,221.673L417.138,308.000L431.514,308.000L431.514,271.210L431.639,271.210C434.837,280.628 441.510,285.807 451.938,285.807C468.497,285.807 480.342,272.066 480.342,252.649C480.342,233.370 468.497,219.988 451.938,219.988ZM448.365,274.248C436.894,274.248 430.540,265.865 430.540,252.842C430.540,239.819 437.659,231.437 448.365,231.437C459.070,231.437 466.189,240.220 466.189,252.842C466.189,265.465 459.070,274.248 448.365,274.248Z",
  "M599.000,283.736L599.000,284.122L542.858,284.122L542.858,283.736C550.950,279.123 556.539,274.441 561.572,269.539L584.624,269.539L599.000,283.736ZM585.097,210.059L570.873,196.000L570.456,196.000C570.456,196.000 570.693,222.212 546.807,246.048C523.435,269.373 495.934,269.428 495.934,269.428L495.934,269.843L510.436,284.150C510.436,284.150 537.533,284.426 561.461,260.769C585.305,237.196 585.111,210.073 585.111,210.073L585.097,210.059Z"
];
const BOX = [[205.0, 219.864, 40.904, 64.148], [243.957, 219.878, 55.6, 65.708], [313.405, 219.988, 89.941, 64.024], [417.138, 219.988, 63.204, 88.012], [495.934, 196.0, 103.066, 88.15]];

const TOP = Math.min(...BOX.map(b => b[1]));
const BOTTOM = Math.max(...BOX.map(b => b[1] + b[3]));
const NATURAL = BOX.reduce((sum, b) => sum + b[2], 0);
const CENTRES = BOX.map((b, i) => (BOX.slice(0, i).reduce((s, o) => s + o[2], 0) + b[2] / 2) / NATURAL);

const letters = FREQ.map(freq => ({ v: 0, vel: 0, freq }));  // v = log of the width factor
const tall = { v: 0, vel: 0, freq: 2.0 };  // 0 = wide band, 1 = full page height
let paths, pointing = false;

function setup() {
  createCanvas(windowWidth, windowHeight);
  paths = LOGO.map(d => new Path2D(d));
  document.documentElement.addEventListener('pointerleave', () => { pointing = false; });
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
function mouseMoved() { pointing = true; }
function mouseDragged() { pointing = true; }
function mousePressed() { pointing = true; }

// the row always spans the page; its height goes from the logo's own shape to the whole page
function artboard() {
  const band = min(width / ASPECT, height);
  const h = lerp(band, height, tall.v);
  return { x: 0, y: (height - h) / 2, w: width, h };
}

function spring(s, to, dt, n) {
  const w = TWO_PI * s.freq;
  for (let k = 0; k < n; k++) {
    s.vel += (w * w * (to - s.v) - 2 * DAMP * w * s.vel) * dt;
    s.v += s.vel * dt;
  }
}

// cursor x as a position in the row: 0 = on the r, 4 = on the mark
function letterAt(u) {
  if (u <= CENTRES[0]) return 0;
  for (let i = 1; i < BOX.length; i++) {
    if (u <= CENTRES[i]) return i - 1 + (u - CENTRES[i - 1]) / (CENTRES[i] - CENTRES[i - 1]);
  }
  return BOX.length - 1;
}

function targets(a) {
  if (!pointing) return letters.map(() => 0);
  const j = letterAt((mouseX - a.x) / a.w);
  const strength = map(constrain(mouseY / height, 0, 1), 0, 1, 0.55, 1);
  return letters.map((_, i) =>
    strength * (Math.log(GROW) * abs(i - j) / (BOX.length - 1) + Math.log(SHRINK) * Math.exp(-sq((i - j) / 0.75))));
}

function draw() {
  const n = 8, dt = Math.min(deltaTime, 50) / 1000 / n;
  // full height once the cursor is near the left edge, the wide band near the right
  spring(tall, pointing ? constrain(map(mouseX / width, 0.9, 0.08, 0, 1), 0, 1) : 0, dt, n);
  const a = artboard();
  const to = targets(a);
  letters.forEach((l, i) => spring(l, to[i], dt, n));

  background(BG);
  const m = max(4, a.w * 0.007);  // outer margin
  const g = max(3, a.w * 0.004);  // gap between letters
  const sizes = letters.map((l, i) => BOX[i][2] * Math.exp(l.v));
  const total = sizes.reduce((s, v) => s + v, 0);
  const room = a.w - 2 * m - (BOX.length - 1) * g;
  const ctx = drawingContext;
  let x = a.x + m;
  sizes.forEach((size, i) => {
    const w = room * size / total;
    ctx.save();
    ctx.translate(x, a.y + m);
    ctx.scale(w / BOX[i][2], (a.h - 2 * m) / (BOTTOM - TOP));  // shared baseline, as in the lockup
    ctx.translate(-BOX[i][0], -TOP);
    ctx.fillStyle = INK;
    ctx.fill(paths[i], 'evenodd');
    ctx.restore();
    x += w + g;
  });
}
