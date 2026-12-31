// Deck art. This is the only file that decides how the board looks, so it is
// the one to swap. The sketch calls makeGrip() and makeUnderside() once and
// uses whatever image they return. To use your own art, return a p5.Image
// (loadImage works too) of any size with the SAME 3.55 : 1 proportions.
//   grip:      the top of the deck, what you see when it is the right way up
//   underside: the graphic, what you see after a kickflip
// Underside reads correctly when the board is rolled over its long edge.
// The Blender board (the default) uses its own texture instead; makePeepDeck() below turns that into a black deck
// with a peep on it, for the deck rack.

const BG = '#F9F8F5', SOLAR = '#E4F222', INK = '#0C0A08';
const RAMP_MARK = 'M18.5447 17.2183V17.2887L8.44458 17.2923V17.2183C9.90099 16.3839 10.9063 15.534 11.8109 14.6459H15.9582L18.5447 17.2183ZM16.0422 3.87542L13.4821 1.32812H13.4077C13.4077 1.32812 13.4509 6.07536 9.15239 10.3929C4.9463 14.6185 0 14.628 0 14.628V14.702L2.60811 17.2935C2.60811 17.2935 7.48243 17.3424 11.7881 13.0583C16.0782 8.78857 16.0422 3.87542 16.0422 3.87542Z';

const LOGO = [
  "M233.849,233.854C223.909,233.854 219.029,242.678 219.029,254.472L219.029,284.012L205.000,284.012L205.000,221.673L218.778,221.673L218.778,237.845L219.015,237.845C221.962,227.901 227.815,219.864 236.867,219.864C243.234,219.864 245.904,222.101 245.904,222.101L239.578,234.945C239.578,234.945 237.562,233.854 233.849,233.854Z",
  "M273.460,219.878C260.780,219.878 252.494,225.871 248.712,236.698L260.377,240.980C262.504,234.447 266.940,230.732 273.710,230.732C281.329,230.732 285.792,234.116 285.792,239.295C285.792,244.473 282.233,245.703 274.183,247.015C265.243,248.465 243.957,248.948 243.957,267.025C243.957,277.618 252.744,285.586 265.952,285.586C275.879,285.586 282.650,281.498 285.779,273.889L285.904,273.889L285.904,284.026L299.557,284.026L299.557,245.689C299.557,228.910 291.173,219.891 273.446,219.891L273.460,219.878ZM286.154,254.665C286.154,267.744 279.731,276.140 269.470,276.140C262.212,276.140 257.861,272.038 257.861,266.128C257.861,260.576 262.338,256.737 270.916,255.149C279.689,253.519 284.110,251.517 286.140,246.711L286.140,254.679L286.154,254.665Z",
  "M403.346,242.416L403.346,284.012L389.692,284.012L389.692,247.484C389.692,237.002 386.425,231.451 378.083,231.451C369.741,231.451 365.264,238.480 365.264,251.945L365.264,284.012L351.722,284.012L351.722,247.484C351.722,237.403 348.497,231.451 340.238,231.451C330.812,231.451 327.183,239.764 327.183,251.945L327.183,284.012L313.405,284.012L313.405,221.673L327.183,221.673L327.183,235.787L327.308,235.787C329.449,226.023 335.316,219.988 345.202,219.988C355.087,219.988 361.385,225.291 363.818,234.710C366.126,225.650 372.271,219.988 381.712,219.988C394.878,219.988 403.346,228.302 403.346,242.416Z",
  "M451.938,219.988C441.496,219.988 434.586,225.775 431.639,234.461L431.639,221.673L417.138,221.673L417.138,308.000L431.514,308.000L431.514,271.210L431.639,271.210C434.837,280.628 441.510,285.807 451.938,285.807C468.497,285.807 480.342,272.066 480.342,252.649C480.342,233.370 468.497,219.988 451.938,219.988ZM448.365,274.248C436.894,274.248 430.540,265.865 430.540,252.842C430.540,239.819 437.659,231.437 448.365,231.437C459.070,231.437 466.189,240.220 466.189,252.842C466.189,265.465 459.070,274.248 448.365,274.248Z",
  "M599.000,283.736L599.000,284.122L542.858,284.122L542.858,283.736C550.950,279.123 556.539,274.441 561.572,269.539L584.624,269.539L599.000,283.736ZM585.097,210.059L570.873,196.000L570.456,196.000C570.456,196.000 570.693,222.212 546.807,246.048C523.435,269.373 495.934,269.428 495.934,269.428L495.934,269.843L510.436,284.150C510.436,284.150 537.533,284.426 561.461,260.769C585.305,237.196 585.111,210.073 585.111,210.073L585.097,210.059Z"
];
const BOX = [[205.0, 219.864, 40.904, 64.148], [243.957, 219.878, 55.6, 65.708], [313.405, 219.988, 89.941, 64.024], [417.138, 219.988, 63.204, 88.012], [495.934, 196.0, 103.066, 88.15]];
const LOGO_W = 394, LOGO_H = 112, LOGO_L = 205, LOGO_T = 196;  // the wordmark's box inside LOGO

const TEX_W = 1536, TEX_H = Math.round(1536 / 3.55);

function scratch(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function makeGrip() {
  const c = scratch(TEX_W, TEX_H), x = c.getContext('2d');
  x.fillStyle = '#141312';
  x.fillRect(0, 0, TEX_W, TEX_H);
  // grit
  for (let i = 0; i < 70000; i++) {
    const v = 40 + Math.random() * 90 | 0;
    x.fillStyle = `rgba(${v},${v},${v},${0.05 + Math.random() * 0.2})`;
    x.fillRect(Math.random() * TEX_W, Math.random() * TEX_H, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6);
  }
  // faded Ramp logo, worn into the grip
  const l = scratch(TEX_W, TEX_H), lx = l.getContext('2d');
  const s = TEX_W * 0.6 / LOGO_W;
  lx.translate(TEX_W / 2 - LOGO_W * s / 2, TEX_H / 2 - LOGO_H * s / 2);
  lx.scale(s, s);
  lx.translate(-LOGO_L, -LOGO_T);
  lx.fillStyle = 'rgba(214,211,203,0.30)';
  LOGO.forEach(d => lx.fill(new Path2D(d), 'evenodd'));
  lx.setTransform(1, 0, 0, 1, 0, 0);
  lx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 38000; i++) {
    lx.fillStyle = `rgba(0,0,0,${0.2 + Math.random() * 0.6})`;
    lx.fillRect(Math.random() * TEX_W, Math.random() * TEX_H, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  x.drawImage(l, 0, 0);
  return fromCanvas(c);
}

function makeUnderside() {
  const c = scratch(TEX_W, TEX_H), x = c.getContext('2d');
  x.fillStyle = SOLAR;
  x.fillRect(0, 0, TEX_W, TEX_H);
  for (let i = 0; i < 9000; i++) {
    x.fillStyle = `rgba(12,10,8,${Math.random() * 0.035})`;
    x.fillRect(Math.random() * TEX_W, Math.random() * TEX_H, 2, 2);
  }
  // the Ramp mark, black, centred
  const s = TEX_H * 0.6 / 19;
  x.save();
  x.translate(TEX_W / 2 - 19 * s / 2, TEX_H / 2 - 19 * s / 2);
  x.scale(s, s);
  x.fillStyle = INK;
  x.fill(new Path2D(RAMP_MARK));
  x.restore();
  return fromCanvas(c);
}

// ---------- peep decks (the Blender board) ----------
// A peep deck is the model's texture with the solar yellow painted black (the graphic, and the bottom ply on the
// edge), then the peep in the middle of the graphic. The peeps are drawn on black, so they go on with 'lighten':
// the square round each one vanishes into the black deck.
const GRAPHIC = { x: 0, y: 288, w: 228, h: 735 };   // where the underside graphic sits in the 1024 square texture
const DECK_BLACK = [17, 16, 15];
const PEEP_SIZE = 0.92;                              // the peep image across the deck, as a share of its width

// the board's texture, all black: done once, every peep deck starts from it
function makeBlackDeck(base, colour = DECK_BLACK) {
  const c = scratch(base.width, base.height), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(base.canvas, 0, 0);
  const px = x.getImageData(0, 0, c.width, c.height), d = px.data, W = c.width, G = GRAPHIC;
  for (let k = 0; k < d.length; k += 4) {
    const r = d[k], g = d[k + 1], b = d[k + 2], i = k / 4, X = i % W, Y = (i - X) / W;
    const yellow = g > 24 && g > r * 0.93 && b < 0.55 * g;                                          // (and yellow fading to black)
    const wordmark = r + g + b < 120 && X >= G.x && X < G.x + G.w && Y >= G.y && Y < G.y + G.h;     // the black Ramp wordmark
    if (yellow || wordmark) { d[k] = colour[0]; d[k + 1] = colour[1]; d[k + 2] = colour[2]; }
  }
  x.putImageData(px, 0, 0);
  return c;
}

// the wheels, in a neon each (per deck). The wheels are the model's faces out past the trucks and below the deck: mark
// where those sit in the texture, then paint the black there in the neon, and darken the bearings (the metal) to black
// so they contrast with it
const BEARING = [9, 9, 9];
// col is one [r,g,b], or a list of four (one per wheel: front/back x left/right) for a multicolour deck
function paintWheels(c, g, col) {
  const w = c.width, h = c.height, x = c.getContext('2d');
  const multi = Array.isArray(col[0]), cols = multi ? col : [col];
  const uv = i => Array.isArray(g.uvs[0]) ? g.uvs[i] : [g.uvs[2 * i], g.uvs[2 * i + 1]];
  const onWheel = v => Math.abs(v.x) > 1.25 && Math.abs(Math.abs(v.z) - 2.75) < 0.45 && v.y > 0.07;
  const px = x.getImageData(0, 0, w, h), d = px.data;
  cols.forEach((wc, q) => {
    const m = scratch(w, h), mx = m.getContext('2d');
    mx.lineWidth = 3; mx.lineJoin = 'round';        // a little over the edge, so no black creeps in when it is drawn small
    mx.beginPath();
    for (const f of g.faces) {
      if (!f.every(i => onWheel(g.vertices[i]))) continue;
      const v0 = g.vertices[f[0]];
      if (multi && ((v0.x > 0 ? 2 : 0) + (v0.z > 0 ? 1 : 0)) !== q) continue;
      f.forEach((i, k) => { const [u, v] = uv(i); mx[k ? 'lineTo' : 'moveTo'](u * w, v * h); });
      mx.closePath();
    }
    mx.fill(); mx.stroke();
    const mask = mx.getImageData(0, 0, w, h).data;
    for (let k = 0; k < d.length; k += 4) {
      if (mask[k + 3] <= 100) continue;
      const to = d[k] + d[k + 1] + d[k + 2] < 130 ? wc : BEARING;
      d[k] = to[0]; d[k + 1] = to[1]; d[k + 2] = to[2]; d[k + 3] = 255;
    }
  });
  x.putImageData(px, 0, 0);
}

// ---------- grip wear ----------
// where the grip tape sits in the 1024 square texture (long way up the texture)
const GRIP_PATCH = { x: 455, y: 292, w: 450, h: 732 };
// a copy of the black deck, so each deck gets its own wheels and wear
function cloneCanvas(src) {
  const c = scratch(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c;
}
// worn grip: pale scuffs and bald patches where the feet and tricks land. o: { scuff, bald, edge, ends, scrape, mark }
function wearGrip(c, o) {
  const x = c.getContext('2d'), G = GRIP_PATCH, k = c.width / 1024;
  const rr = (a, b) => a + Math.random() * (b - a);
  x.save();
  x.beginPath(); x.rect(G.x * k, G.y * k, G.w * k, G.h * k); x.clip();
  x.translate(G.x * k, G.y * k); x.scale(k, k);
  const W = G.w, H = G.h;
  // soft pale scuffing, thickest in the middle where the feet go
  for (let i = 0; i < o.scuff * 1400; i++) {
    const px = W / 2 + (Math.random() + Math.random() - 1) * W * 0.5, py = H / 2 + (Math.random() + Math.random() - 1) * H * 0.42;
    x.fillStyle = `rgba(${150 + Math.random() * 60 | 0},${145 + Math.random() * 55 | 0},${135 + Math.random() * 50 | 0},${0.05 + Math.random() * 0.22})`;
    x.fillRect(px, py, 1 + Math.random() * 3, 1 + Math.random() * 2);
  }
  // bald patches: grip rubbed right through to pale wood
  for (let n = 0; n < o.bald; n++) {
    const cx = rr(W * 0.2, W * 0.8), cy = rr(H * 0.2, H * 0.8), r = rr(14, 40) * (0.7 + o.scuff * 0.2);
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * r;
      x.fillStyle = `rgba(${176 + Math.random() * 40 | 0},${158 + Math.random() * 36 | 0},${122 + Math.random() * 30 | 0},${0.12 + Math.random() * 0.4})`;
      x.fillRect(cx + Math.cos(a) * d * 1.3, cy + Math.sin(a) * d, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
  }
  // edges chewed by grinds and flip catches
  for (let i = 0; i < o.edge * 900; i++) {
    const side = Math.random() < 0.5 ? 0 : 1, d = Math.pow(Math.random(), 2.2) * 26, py = Math.random() * H;
    x.fillStyle = `rgba(${170 + Math.random() * 60 | 0},${155 + Math.random() * 50 | 0},${130 + Math.random() * 40 | 0},${0.12 + Math.random() * 0.45})`;
    x.fillRect(side ? W - d : d, py, 1 + Math.random() * 3, 1 + Math.random() * 4);
  }
  // nose and tail scraped
  for (let i = 0; i < o.ends * 1100; i++) {
    const top = Math.random() < 0.5, d = Math.pow(Math.random(), 2) * 70;
    x.fillStyle = `rgba(${165 + Math.random() * 60 | 0},${150 + Math.random() * 50 | 0},${120 + Math.random() * 40 | 0},${0.1 + Math.random() * 0.4})`;
    x.fillRect(Math.random() * W, top ? d : H - d, 1 + Math.random() * 4, 1 + Math.random() * 2);
  }
  // long scrapes along the deck
  for (let n = 0; n < o.scrape; n++) {
    const sx = rr(W * 0.1, W * 0.9), sy = rr(0, H * 0.7), len = rr(60, 230), dx = rr(-0.25, 0.25);
    x.strokeStyle = `rgba(${190 + Math.random() * 40 | 0},${180 + Math.random() * 40 | 0},${160 + Math.random() * 40 | 0},${0.12 + Math.random() * 0.22})`;
    x.lineWidth = rr(0.8, 2.4);
    x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + dx * len, sy + len); x.stroke();
  }
  // a dab of colour left behind (wax, paint, sticker glue)
  if (o.mark) {
    for (let n = 0; n < 5; n++) {
      const cx = rr(W * 0.15, W * 0.85), cy = rr(H * 0.15, H * 0.85);
      for (let i = 0; i < 90; i++) {
        x.fillStyle = `rgba(${o.mark[0]},${o.mark[1]},${o.mark[2]},${0.08 + Math.random() * 0.25})`;
        x.fillRect(cx + (Math.random() - 0.5) * 36, cy + (Math.random() - 0.5) * 12, 1 + Math.random() * 3, 1 + Math.random() * 3);
      }
    }
  }
  x.restore();
}

// scuffed underside: the more worn the deck, the more it is scratched up, chipped at the edges and ground on the middle
// (where it hits ledges), with bare wood showing through the chips. Drawn after the peep, over the top of it
function wearBottom(c, o, flat = null) {
  const x = c.getContext('2d'), G = GRAPHIC, k = c.width / 1024, W = G.w, H = G.h;
  const rr = (a, b) => a + Math.random() * (b - a), lv = Math.max(0, o.scuff - 0.3);   // quiver-new decks stay clean
  if (lv <= 0) return;
  x.save();
  x.beginPath(); x.rect(G.x * k, G.y * k, G.w * k, G.h * k); x.clip();
  x.translate(G.x * k, G.y * k); x.scale(k, k);
  // fine scratches, every direction, mostly along the deck
  for (let n = 0; n < lv * 70; n++) {
    const sx = rr(0, W), sy = rr(0, H), len = rr(10, 70), a = Math.PI / 2 + rr(-0.5, 0.5);
    x.strokeStyle = flat ? `rgba(40,40,40,${0.1 + Math.random() * 0.25})` : `rgba(${200 + Math.random() * 40 | 0},${195 + Math.random() * 40 | 0},${185 + Math.random() * 40 | 0},${0.12 + Math.random() * 0.3})`;
    x.lineWidth = rr(0.5, 1.6);
    x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len); x.stroke();
  }
  // grind scuffs in the middle: rough grey smears
  for (let n = 0; n < lv * 18; n++) {
    const cx = rr(W * 0.25, W * 0.75), cy = H / 2 + (Math.random() + Math.random() - 1) * H * 0.4;
    for (let i = 0; i < 60; i++) {
      x.fillStyle = flat ? `rgba(60,60,55,${0.06 + Math.random() * 0.2})` : `rgba(${150 + Math.random() * 60 | 0},${148 + Math.random() * 55 | 0},${140 + Math.random() * 50 | 0},${0.08 + Math.random() * 0.25})`;
      x.fillRect(cx + (Math.random() - 0.5) * 30, cy + (Math.random() - 0.5) * 8, 1 + Math.random() * 3, 1 + Math.random() * 2);
    }
  }
  // chipped edges and tail, bare wood coming through
  for (let i = 0; i < (o.edge + o.ends) * lv * 260; i++) {
    const side = Math.random(), py = Math.random() < 0.35 ? (Math.random() < 0.5 ? Math.pow(Math.random(), 2) * 70 : H - Math.pow(Math.random(), 2) * 70) : Math.random() * H;
    const d = Math.pow(Math.random(), 2.4) * 16, px = side < 0.5 ? d : W - d;
    x.fillStyle = `rgba(${190 + Math.random() * 40 | 0},${160 + Math.random() * 35 | 0},${115 + Math.random() * 30 | 0},${0.3 + Math.random() * 0.55})`;
    x.fillRect(px, py, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  x.restore();
}

// a peep on the black deck. size: the texture's width in px (the quiver's decks are small, so they make do with half).
// turn: which way up the peep goes. The floor deck's lies the same way round as the Ramp wordmark it replaces, reading
// across the deck; the quiver's decks stand on end, so theirs reads along it
function makePeepDeck(black, peep, size = black.width, turn = -Math.PI / 2, wear = null, flat = null, pat = null) {
  const k = size / black.width, c = scratch(size, Math.round(black.height * k)), x = c.getContext('2d'), G = GRAPHIC;
  x.imageSmoothingQuality = 'high';
  x.drawImage(black, 0, 0, c.width, c.height);
  const s = G.w * PEEP_SIZE * k;
  x.save();
  x.beginPath();
  x.rect(G.x * k, G.y * k, G.w * k, G.h * k);
  x.clip();
  if (pat) {                                       // the face multiplied down the deck: a stacked, sticker-bombed pattern
    const sp = Math.round(G.w * pat.size * k), cut = cutPeep(peep, sp).c;
    for (let i = 0; i < pat.n; i++) {
      const t = (i + 0.5) / pat.n, side = (i % 2 ? 1 : -1) * pat.stagger * G.w * 0.5 * k;
      x.save();
      x.translate((G.x + G.w / 2) * k + side, (G.y + G.h * t) * k);
      x.rotate(turn + pat.tilt * Math.sin(i * 2.7 + 1));
      x.drawImage(cut, -sp / 2, -sp / 2, sp, sp);
      x.restore();
    }
  } else {
    x.translate((G.x + G.w / 2) * k, (G.y + G.h / 2) * k);
    x.rotate(turn);
    if (flat) x.drawImage(cutPeep(peep, Math.round(s)).c, -s / 2, -s / 2, s, s);   // coloured deck: the peep cut out of its black square, outline kept
    else { x.globalCompositeOperation = 'lighten'; x.drawImage(peep.canvas, -s / 2, -s / 2, s, s); }
  }
  x.restore();
  if (wear) wearBottom(c, wear, flat);
  return fromCanvas(c);
}

// ---------- graffiti on the floor ----------
// The peeps sprayed on the ground, as one see-through picture. The floor shader lights it and wears it away (see
// FLOOR_PAINT in sketch.js); this only lays it out. Where each one goes, in deck lengths from the middle of the page:
// x across, y down the page, size, turn (radians), paint: how much of it there is (1: a full coat). Later ones go on top
const FLOOR_PEEPS = [
  { name: 'brows', x: -3.0, y: -1.5, size: 2.5, turn: -0.3, paint: 0.6 },
  { name: 'rainbow', x: 3.0, y: -1.7, size: 2.5, turn: 0.22, paint: 0.6 },
  { name: 'quiff', x: 3.1, y: 1.5, size: 2.2, turn: 0.3, paint: 0.5 },
  { name: 'tongue', x: -2.9, y: 1.1, size: 2.1, turn: -0.16, paint: 0.5 },
  { name: 'sunny', x: 0, y: -0.1, size: 4.1, turn: -0.07, paint: 1 },
];
const FOLIO = /[?&]folio\b/.test(location.search);
const STICK_ART = FOLIO ? { w: 24, h: 18, px: 120 } : { w: 10, h: 8, px: 210 };   // the sticker layer: on the slideshow the deck is small, so the frame holds far more floor and needs a bigger sheet
const FLOOR_ART = { w: 10, h: 8, px: 210 };   // the picture: deck lengths across and down, and px to a deck length
const FLOOR_STRETCH = 1.3;                    // painted taller than it is, like road markings, as you see the floor at a slant

// one peep cut out of its black square, with its black outline (and anything the outline closes in) kept as paint
function cutPeep(img, size) {
  const c = scratch(size, size), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(img.canvas, 0, 0, size, size);
  const px = x.getImageData(0, 0, size, size), d = px.data, n = size * size;
  const bright = scratch(size, size), bx = bright.getContext('2d', { willReadFrequently: true }), bd = bx.createImageData(size, size);   // the coloured parts alone
  for (let i = 0; i < n * 4; i += 4) {
    const v = Math.max(d[i], d[i + 1], d[i + 2]);
    if (v > 60) { bd.data[i] = d[i]; bd.data[i + 1] = d[i + 1]; bd.data[i + 2] = d[i + 2]; bd.data[i + 3] = 255; }
  }
  bx.putImageData(bd, 0, 0);
  const fat = scratch(size, size), fx = fat.getContext('2d', { willReadFrequently: true }), R = size * 0.024;   // grown all round by the outline's width
  for (let k = 0; k < 24; k++) fx.drawImage(bright, R * Math.cos(k / 24 * 2 * Math.PI), R * Math.sin(k / 24 * 2 * Math.PI));
  const f = fx.getImageData(0, 0, size, size).data, out = new Uint8Array(n), todo = [0];
  out[0] = 1;                                    // fill in from the corner: whatever it cannot reach is the peep
  while (todo.length) {
    const i = todo.pop(), X = i % size;
    for (const j of [X ? i - 1 : -1, X < size - 1 ? i + 1 : -1, i - size, i + size]) {
      if (j >= 0 && j < n && !out[j] && f[j * 4 + 3] < 128) { out[j] = 1; todo.push(j); }
    }
  }
  for (let i = 0; i < n; i++) d[i * 4 + 3] = out[i] ? f[i * 4 + 3] : 255;
  x.putImageData(px, 0, 0);
  return { c, bright };
}

// ---------- old stickers on the floor ----------
// Paper stickers, on a layer of their own so the floor can treat them differently from the spray paint: they stay crisp and
// flat on the ground: a cream die-cut edge, paper grain, grime, scuffs, rubbed-through patches and torn edges. Each face is cut out of its
// black square (see cutPeep); some have a corner peeled or picked at
const STICKER_SIZE = [0.3, 0.62];   // little ones: how big (deck lengths). Each picture is used once, so how many = how many pictures
function makeFloorStickerLayer(faces, clients = [], lots = []) {   // faces: the peep faces; clients: the client-list logo stickers (already transparent); lots: the Lots cards (square, rounded corners)
  const A = STICK_ART, c = scratch(A.w * A.px, A.h * A.px), x = c.getContext('2d');
  if (!faces.length) return fromCanvas(c);
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // every picture goes down once, never twice: the big ones first (they are the hardest to fit), then the little faces
  const shuf = a => a.map(v => [rnd(), v]).sort((u, w) => u[0] - w[0]).map(u => u[1]);
  const few = (arr, keep, extra = 0) => shuf(arr).slice(0, Math.max(1, Math.round(arr.length * keep)) + extra), KEEP = 0.25;   // a light sprinkle: a quarter of them
  const WIDE = FOLIO ? (LOFI.on ? 1.75 : 2.6) : 1;   // (the board is bigger in lofi, so less floor shows: closer together)
  // lofi in the folio: none under the rack and the hint, the bag, or the score (a phone shows none of those)
  const busy = (px, py) => LOFI.on && FOLIO && !document.documentElement.classList.contains('phone') && ((py > 1.25 && (px < 1.7 || px > 2.3)) || (py < -2.2 && px > 3.4));
  const items = [...few(lots, KEEP).map(img => ({ img, kind: 'lot' })), ...few(clients, KEEP).map(img => ({ img, kind: 'client' })), ...few(faces, KEEP, 8).map(img => ({ img, kind: 'face' }))], placed = [];
  x.imageSmoothingQuality = 'high';
  for (let n = 0, tries = 0; n < items.length && tries < 20000; tries++) {
    const item = items[n], mult = item.kind === 'client' ? 1.5 : item.kind === 'lot' ? 1.15 : 1;
    const px = (rnd() - 0.5) * Math.min(8.4 * WIDE, A.w - 0.8), py = (rnd() - 0.5) * Math.min(6.4 * WIDE, A.h - 0.8), size = (STICKER_SIZE[0] + (STICKER_SIZE[1] - STICKER_SIZE[0]) * Math.pow(rnd(), 1.4)) * (FOLIO ? 1.9 : 1);
    if (Math.hypot(px, py * 1.1) < (LOFI.on ? 1.2 + size * mult / 2 : 0.62)) continue;                                    // keep the middle clear: that is where the deck plays
    if (busy(px, py)) continue;
    if (placed.some(q => Math.hypot(q[0] - px, (q[1] - py) * 1.2) < 0.5 * (q[2] + size * mult) * 0.92)) continue;   // hardly any overlap
    placed.push([px, py, size * mult]);
    const S = Math.round(size * mult * A.px);
    let cut;
    if (item.kind === 'lot') {                                                       // a Lots card: a square sticker with rounded corners
      const src = item.img.canvas, f = Math.min(S / src.width, S / src.height);       // just the building: fit it in the square, its own outline becomes the die-cut
      cut = scratch(S, S); cut.getContext('2d').drawImage(src, (S - src.width * f) / 2, (S - src.height * f) / 2, src.width * f, src.height * f);
    } else if (item.kind === 'client') {                                             // a logo sticker: fit it in the square, its own outline is the die-cut
      const src = item.img.canvas, f = Math.min(S / src.width, S / src.height);
      cut = scratch(S, S); cut.getContext('2d').drawImage(src, (S - src.width * f) / 2, (S - src.height * f) / 2, src.width * f, src.height * f);
    } else cut = cutPeep(item.img, S).c;
    const pad = Math.max(3, Math.round(S * 0.055));
    const m = S + pad * 2, st = scratch(m, m), sx = st.getContext('2d');
    const sil = scratch(S, S), six = sil.getContext('2d');                           // the cut-out as a solid cream shape
    const cr = 238 + rnd() * 14 | 0, cg = 233 + rnd() * 14 | 0, cb = 218 + rnd() * 18 | 0;
    six.drawImage(cut, 0, 0); six.globalCompositeOperation = 'source-in'; six.fillStyle = `rgb(${cr},${cg},${cb})`; six.fillRect(0, 0, S, S);
    for (let k = 0; k < 20; k++) sx.drawImage(sil, pad + pad * Math.cos(k / 20 * 6.2832), pad + pad * Math.sin(k / 20 * 6.2832));   // grown all round: the border
    sx.drawImage(cut, pad, pad);
    {                                                                                // paper is solid: anything enclosed by the die-cut edge becomes opaque cream, so nothing shows through
      const id = sx.getImageData(0, 0, m, m), d = id.data, out = new Uint8Array(m * m), stack = [];
      const push = i => { if (!out[i] && d[i * 4 + 3] < 128) { out[i] = 1; stack.push(i); } };
      for (let i = 0; i < m; i++) { push(i); push((m - 1) * m + i); push(i * m); push(i * m + m - 1); }
      while (stack.length) { const i = stack.pop(), xx = i % m; if (xx) push(i - 1); if (xx < m - 1) push(i + 1); if (i >= m) push(i - m); if (i < m * (m - 1)) push(i + m); }
      for (let i = 0; i < m * m; i++) {
        if (out[i]) continue;                                                        // inside the cut
        const a = d[i * 4 + 3];
        if (a === 255) continue;
        const t = a / 255;                                                           // blend whatever is there over cream, and make it solid
        d[i * 4] = d[i * 4] * t + cr * (1 - t); d[i * 4 + 1] = d[i * 4 + 1] * t + cg * (1 - t); d[i * 4 + 2] = d[i * 4 + 2] * t + cb * (1 - t); d[i * 4 + 3] = 255;
      }
      sx.putImageData(id, 0, 0);
    }
    sx.globalCompositeOperation = 'source-atop';                                     // printed paper from here on, only where the sticker is
    sx.fillStyle = 'rgba(232,220,196,0.13)'; sx.fillRect(0, 0, m, m);                // the print has gone a little dull and yellow
    for (let k = 0; k < m * m * 0.06; k++) {                                         // paper fibre
      const v = rnd() < 0.5 ? 255 : 90;
      sx.fillStyle = `rgba(${v},${v},${v - 10},${0.04 + rnd() * 0.1})`;
      sx.fillRect(rnd() * m, rnd() * m, 1, 1 + rnd());
    }
    for (let k = 0; k < 2 + rnd() * 3; k++) {                                        // creases, pressed flat: just a faint dark line
      const x0 = rnd() * m, y0 = rnd() * m, a = rnd() * 3.14, l = m * (0.3 + rnd() * 0.5);
      sx.lineWidth = 0.7; sx.strokeStyle = 'rgba(50,42,34,0.16)'; sx.beginPath(); sx.moveTo(x0, y0); sx.lineTo(x0 + Math.cos(a) * l, y0 + Math.sin(a) * l); sx.stroke();
    }
    for (let k = 0; k < 7 + rnd() * 6; k++) {                                        // ground-in dirt and tyre scuffs, dark and flat
      const x0 = rnd() * m, y0 = rnd() * m, a = rnd() * 3.14, l = m * (0.2 + rnd() * 0.6);
      sx.lineCap = 'round'; sx.lineWidth = 1.5 + rnd() * m * 0.05; sx.strokeStyle = `rgba(38,32,26,${0.05 + rnd() * 0.16})`;
      sx.beginPath(); sx.moveTo(x0, y0); sx.lineTo(x0 + Math.cos(a) * l, y0 + Math.sin(a) * l); sx.stroke();
    }
    for (let k = 0; k < 6 + rnd() * 8; k++) {                                        // grime patches
      const gx = rnd() * m, gy = rnd() * m, gr = m * (0.05 + rnd() * 0.14);
      for (let j = 0; j < 40; j++) { sx.fillStyle = `rgba(45,38,30,${0.04 + rnd() * 0.12})`; sx.fillRect(gx + (rnd() - 0.5) * gr * 2, gy + (rnd() - 0.5) * gr * 2, 1 + rnd() * 3, 1 + rnd() * 3); }
    }
    sx.globalCompositeOperation = 'destination-out';
    if (rnd() < 0.5) {                                                               // a corner torn away
      const cn = Math.floor(rnd() * 4), r = m * (0.14 + 0.16 * rnd()), cx = cn % 2 ? m : 0, cy = cn > 1 ? m : 0, ex = cx + (cn % 2 ? -r : r), ey = cy + (cn > 1 ? -r : r);
      sx.beginPath(); sx.moveTo(cx, cy); sx.lineTo(ex, cy); sx.lineTo(cx, ey); sx.closePath(); sx.fill();
    }
    for (let k = 0; k < 2 + rnd() * 3; k++) {                                        // print rubbed thin: patches the ground shows through
      const wx = rnd() * m, wy = rnd() * m, wr = m * (0.03 + rnd() * 0.06);
      for (let j = 0; j < 45; j++) { sx.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.6})`; sx.fillRect(wx + (rnd() - 0.5) * wr * 2.4, wy + (rnd() - 0.5) * wr * 1.6, 1 + rnd() * 3, 1 + rnd() * 2.5); }
    }
    for (let k = 0; k < 10 + rnd() * 30; k++) {                                      // a few nicks and picked-at bits on the edge only
      const a = rnd() * 6.28, rr = m * (0.44 + rnd() * 0.08);
      sx.fillStyle = 'rgba(0,0,0,1)'; sx.beginPath(); sx.arc(m / 2 + Math.cos(a) * rr, m / 2 + Math.sin(a) * rr, 0.6 + rnd() * 1.8, 0, 6.2832); sx.fill();
    }
    x.save();
    x.translate((px + A.w / 2) * A.px, (py + A.h / 2) * A.px);
    x.scale(1, FLOOR_STRETCH);
    x.rotate((rnd() - 0.5) * 1.8);
    x.shadowColor = 'rgba(0,0,0,0.3)'; x.shadowBlur = 1.5; x.shadowOffsetX = 0; x.shadowOffsetY = 0;   // lying flat: only a hairline of contact
    x.drawImage(st, -m / 2, -m / 2);
    x.restore();
    n++;
  }
  return fromCanvas(c);
}

function makeFloorPeeps(peeps) {                 // peeps: name -> p5.Image
  const A = FLOOR_ART, c = scratch(A.w * A.px, A.h * A.px), x = c.getContext('2d');
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;   // the same splats every time
  x.imageSmoothingQuality = 'high';
  for (const p of FLOOR_PEEPS) {
    if (!peeps[p.name]) continue;
    const S = Math.round(p.size * A.px), { c: cut, bright } = cutPeep(peeps[p.name], S);
    x.save();
    x.translate((p.x + A.w / 2) * A.px, (p.y + A.h / 2) * A.px);
    x.scale(1, FLOOR_STRETCH);
    x.rotate(p.turn);
    // overspray: the colours, blurred (shrunk right down and blown back up, as canvas blur is missing in Safari)
    const tiny = scratch(28, 28), half = scratch(160, 160);
    tiny.getContext('2d').drawImage(bright, 2, 2, 24, 24);
    const hx = half.getContext('2d'); hx.imageSmoothingQuality = 'high'; hx.drawImage(tiny, 0, 0, 160, 160);
    x.globalAlpha = 0.7 * p.paint;
    x.drawImage(half, -S * 0.585, -S * 0.585, S * 1.17, S * 1.17);
    x.globalAlpha = p.paint;
    x.drawImage(cut, -S / 2, -S / 2);
    // and a few stray splats in its own colours
    const bx = bright.getContext('2d');
    for (let k = 0; k < 70; k++) {
      const a = rnd() * 2 * Math.PI, r = S * (0.3 + 0.28 * rnd()), q = bx.getImageData(Math.floor(rnd() * S), Math.floor(rnd() * S), 1, 1).data;
      const size = S * (0.0015 + 0.006 * Math.pow(rnd(), 4));
      if (!q[3]) continue;
      x.fillStyle = `rgb(${q[0]},${q[1]},${q[2]})`;
      x.beginPath(); x.arc(r * Math.cos(a), r * Math.sin(a), size, 0, 2 * Math.PI); x.fill();
    }
    x.restore();
  }
  return fromCanvas(c);
}

// canvas -> p5.Image (static, so it uploads to the GPU once)
function fromCanvas(c) {
  const img = createImage(c.width, c.height);
  img.drawingContext.drawImage(c, 0, 0);
  img.setModified(true);
  return img;
}
