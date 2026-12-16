// ramp logo with a 4-point distortion (corner pin).
// Move towards a corner and that corner of the logo follows the cursor.
// Move the cursor off the page to relax back to the logo.

const BG = '#E4F222';        // Ramp Solar
const INK = '#0C0A08';
const PAD = 0.08;            // space either side of the logo at rest, as a share of the width
const FREQ = 2.0;            // spring speed (Hz)
const DAMP = 0.68;           // below 1 gives a little overshoot

// official wordmark letters, r a m p, then the mark
const LOGO = [
  "M233.849,233.854C223.909,233.854 219.029,242.678 219.029,254.472L219.029,284.012L205.000,284.012L205.000,221.673L218.778,221.673L218.778,237.845L219.015,237.845C221.962,227.901 227.815,219.864 236.867,219.864C243.234,219.864 245.904,222.101 245.904,222.101L239.578,234.945C239.578,234.945 237.562,233.854 233.849,233.854Z",
  "M273.460,219.878C260.780,219.878 252.494,225.871 248.712,236.698L260.377,240.980C262.504,234.447 266.940,230.732 273.710,230.732C281.329,230.732 285.792,234.116 285.792,239.295C285.792,244.473 282.233,245.703 274.183,247.015C265.243,248.465 243.957,248.948 243.957,267.025C243.957,277.618 252.744,285.586 265.952,285.586C275.879,285.586 282.650,281.498 285.779,273.889L285.904,273.889L285.904,284.026L299.557,284.026L299.557,245.689C299.557,228.910 291.173,219.891 273.446,219.891L273.460,219.878ZM286.154,254.665C286.154,267.744 279.731,276.140 269.470,276.140C262.212,276.140 257.861,272.038 257.861,266.128C257.861,260.576 262.338,256.737 270.916,255.149C279.689,253.519 284.110,251.517 286.140,246.711L286.140,254.679L286.154,254.665Z",
  "M403.346,242.416L403.346,284.012L389.692,284.012L389.692,247.484C389.692,237.002 386.425,231.451 378.083,231.451C369.741,231.451 365.264,238.480 365.264,251.945L365.264,284.012L351.722,284.012L351.722,247.484C351.722,237.403 348.497,231.451 340.238,231.451C330.812,231.451 327.183,239.764 327.183,251.945L327.183,284.012L313.405,284.012L313.405,221.673L327.183,221.673L327.183,235.787L327.308,235.787C329.449,226.023 335.316,219.988 345.202,219.988C355.087,219.988 361.385,225.291 363.818,234.710C366.126,225.650 372.271,219.988 381.712,219.988C394.878,219.988 403.346,228.302 403.346,242.416Z",
  "M451.938,219.988C441.496,219.988 434.586,225.775 431.639,234.461L431.639,221.673L417.138,221.673L417.138,308.000L431.514,308.000L431.514,271.210L431.639,271.210C434.837,280.628 441.510,285.807 451.938,285.807C468.497,285.807 480.342,272.066 480.342,252.649C480.342,233.370 468.497,219.988 451.938,219.988ZM448.365,274.248C436.894,274.248 430.540,265.865 430.540,252.842C430.540,239.819 437.659,231.437 448.365,231.437C459.070,231.437 466.189,240.220 466.189,252.842C466.189,265.465 459.070,274.248 448.365,274.248Z",
  "M599.000,283.736L599.000,284.122L542.858,284.122L542.858,283.736C550.950,279.123 556.539,274.441 561.572,269.539L584.624,269.539L599.000,283.736ZM585.097,210.059L570.873,196.000L570.456,196.000C570.456,196.000 570.693,222.212 546.807,246.048C523.435,269.373 495.934,269.428 495.934,269.428L495.934,269.843L510.436,284.150C510.436,284.150 537.533,284.426 561.461,260.769C585.305,237.196 585.111,210.073 585.111,210.073L585.097,210.059Z"
];
const BOX = [[205.0, 219.864, 40.904, 64.148], [243.957, 219.878, 55.6, 65.708], [313.405, 219.988, 89.941, 64.024], [417.138, 219.988, 63.204, 88.012], [495.934, 196.0, 103.066, 88.15]];
const LEFT = Math.min(...BOX.map(b => b[0]));
const TOP = Math.min(...BOX.map(b => b[1]));
const WIDE = Math.max(...BOX.map(b => b[0] + b[2])) - LEFT;
const HIGH = Math.max(...BOX.map(b => b[1] + b[3])) - TOP;

let glyphs, corners, pointing = false;

function setup() {
  createCanvas(windowWidth, windowHeight);
  // every point as a position inside the logo's box, 0 to 1 each way
  glyphs = LOGO.map(d => flatten(d).map(shape => shape.map(([x, y]) => [(x - LEFT) / WIDE, (y - TOP) / HIGH])));
  settle();
  document.documentElement.addEventListener('pointerleave', () => { pointing = false; });
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); settle(); }
function mouseMoved() { pointing = true; }
function mouseDragged() { pointing = true; }
function mousePressed() { pointing = true; }

function settle() { corners = home().map(([x, y]) => ({ x, y, vx: 0, vy: 0 })); }

// the four corners at rest: top left, top right, bottom right, bottom left
function home() {
  const w = min(width, height * WIDE / HIGH) * (1 - 2 * PAD);
  const h = w * HIGH / WIDE;
  const x = (width - w) / 2, y = (height - h) / 2;
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

function targets() {
  if (!pointing) return home();
  const u = constrain(map(mouseX / width, 0.04, 0.96, 0, 1), 0, 1);
  const v = constrain(map(mouseY / height, 0.04, 0.96, 0, 1), 0, 1);
  const reach = min(1, dist(u, v, 0.5, 0.5) * 2);   // nothing in the middle, everything at the edges
  const share = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];  // how near each corner is
  return home().map(([x, y], i) => [lerp(x, mouseX, share[i] * reach), lerp(y, mouseY, share[i] * reach)]);
}

// break curves into short straight pieces (straight edges stay straight in perspective)
function flatten(d) {
  const shapes = [];
  let cur, shape;
  for (const [, cmd, args] of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const n = (args.match(/-?[\d.]+/g) || []).map(Number);
    if (cmd === 'M') {
      cur = n;
      shape = [cur];
      shapes.push(shape);
    } else if (cmd === 'L') {
      shape.push(n);
      cur = n;
    } else if (cmd === 'C') {
      for (let i = 1; i <= 24; i++) {
        shape.push([bezierPoint(cur[0], n[0], n[2], n[4], i / 24), bezierPoint(cur[1], n[1], n[3], n[5], i / 24)]);
      }
      cur = [n[4], n[5]];
    }
  }
  return shapes;
}

// perspective map from the logo's box (0 to 1) onto the four corners, like After Effects' Corner Pin
function cornerPin([p0, p1, p2, p3]) {
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x;
  const c = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y;
  return (s, t) => {
    const k = g * s + h * t + 1;
    return [(a * s + b * t + p0.x) / k, (c * s + e * t + p0.y) / k];
  };
}

function draw() {
  const to = targets();
  const n = 8, dt = Math.min(deltaTime, 50) / 1000 / n, w = TWO_PI * FREQ;
  corners.forEach((p, i) => {
    for (let k = 0; k < n; k++) {
      p.vx += (w * w * (to[i][0] - p.x) - 2 * DAMP * w * p.vx) * dt;
      p.vy += (w * w * (to[i][1] - p.y) - 2 * DAMP * w * p.vy) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  });

  background(BG);
  const pin = cornerPin(corners);
  const ctx = drawingContext;
  ctx.fillStyle = INK;
  glyphs.forEach(shapes => {
    ctx.beginPath();
    shapes.forEach(shape => {
      shape.forEach(([s, t], i) => {
        const [x, y] = pin(s, t);
        ctx[i ? 'lineTo' : 'moveTo'](x, y);
      });
      ctx.closePath();
    });
    ctx.fill('evenodd');
  });
}
