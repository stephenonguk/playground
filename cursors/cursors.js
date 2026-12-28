// Cursor Burst: the screen fills with cursors that pack into a growing ball (the reel, 0:03.5). Come in with
// your own cursor (the big black one) and click: they blow out from the click, hit the ceiling and walls, fall
// and pile up on the floor. A beat after they settle, the floor drops away and the ball grows again.
//
// Physics: each cursor is a solid arrow (head and stem, out to the edge of its outline) with weight and spin, so they
// knock, tumble and stack but never overlap. While the ball grows there is no gravity: a gentle pull to the middle
// packs them; for each new one the rest part first, unseen, then it snaps into the gap. The blast hands every
// cursor a speed out from the click, a little faster near it. Measured off the reel: blast about 2 screen units a
// second, gravity about 9 a second², where a screen unit is √(width × height); the ball took 2.1 s to grow to 40% of
// the frame; the cursor came in from the right edge in 0.3 s and clicked 2.2 s after the first cursor appeared.
//
// Settings (kept in the address): ?bg ?fill ?line ?mine (colours, hex without the #) ?size ?amount ?grow ?blast
// ?gravity ?bounce ?spin ?refill.  ?preview plays itself in the reel's timing (front-page tile).
// Hold the click after the burst and they're pulled to your cursor: drag them around, let go and they fall.
// Reset (the floor drops, then it regrows): the on-screen Reset button, a double-click or double-tap, or R.
// Keys: H hides the buttons and panel, Space bursts at your cursor.  Test hook: window.cb
(function () {
  'use strict';

  const root = document.documentElement;
  const Q = new URLSearchParams(location.search);
  const PREVIEW = Q.has('preview');
  const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2;

  // ---------- the settings ----------
  const DEFAULT = {
    bg: '#E4F222', fill: '#FFFFFF', line: '#000000', mine: '#000000',   // ground: Ramp Solar (the reel's green was #43F78F)
    size: 0.7,        // × the base cursor length (6% of a screen unit, 30 to 90 px; the reel's were 9.9%)
    amount: 0.28,   // how much of the screen the ball covers when it's full (the reel's was 0.4)
    grow: 6,        // seconds to grow to full
    blast: 0.5,        // × 2 screen units a second out from the click
    gravity: 0.9,     // × 9 screen units a second²
    bounce: 0,      // off the walls, floor and ceiling
    spin: 40,        // the most spin a blast gives a cursor, °/s (the reel keeps their angles)
    refill: 2.1,      // seconds after they settle before the floor drops (0: never)
  };
  const S = Object.assign({}, DEFAULT);
  const isHex = (v) => /^#?[0-9a-f]{6}$/i.test(String(v));
  function load(from) {
    for (const k in DEFAULT) {
      const v = from[k];
      if (v == null || v === '') continue;
      if (typeof DEFAULT[k] === 'string') {
        if (isHex(v)) S[k] = '#' + String(v).replace('#', '').toUpperCase();
      } else {
        const x = parseFloat(v);
        if (Number.isFinite(x)) S[k] = x;
      }
    }
  }
  load(Object.fromEntries(Q));
  if (PREVIEW) Object.assign(S, { amount: 0.4, grow: 2.1, refill: 1.6 });

  // ---------- the feel ----------
  const AREA = 0.41;                         // room each takes in the packed ball, of its length²
  const G0 = 9, BLAST0 = 2;                   // gravity and blast speed, in screen units
  const PULL = 10, CALM = 20;                // the growing ball: pull to the middle (1/s²), how fast it calms (1/s)
  const SWELL = 0.25, POP = 0.75;              // a new one: the rest part for it over SWELL seconds, unseen; once there's
                                              // POP of the room it needs, it snaps in, never bigger than the gap
  const DRAG = 0.3;                           // air, once they're flying (1/s)
  const WALL_GRIP = 0.3, GRIP = 0.15;         // friction on the walls and between cursors (low, so the pile slumps flat)
  const HOLD = 13, HOLD_DAMP = 8;             // holding the click: pull to your cursor (screen units/s²), and how fast it calms
                                              // (1/s; about 9 stops them swinging past at all, 4 near the cursor only sloshed)
  const CAP = 1200;
  const MINE = 1.55, MINE_TILT = -28 * Math.PI / 180;   // your cursor: bigger, leaning like a pointer

  // The cursor, tip at (0, 0) pointing up, 1 long to the end of the stem: a straight-sided head whose barbs
  // tuck in to a centred stem. Traced off the reel (head 0.73 deep and 0.56 wide, outline 0.045).
  const ARROW = [[0, 0], [0.28, 0.73], [0.05, 0.66], [0.05, 1], [-0.05, 1], [-0.05, 0.66], [-0.28, 0.73]];
  const LINE = 0.045, HALF = 0.64;
  // The solid shape: the head as a triangle and the stem as a box, out to the outside of the outline
  const SOLID = [[0, -0.063], [0.3175, 0.765], [-0.3175, 0.765], [0.0725, 0.7], [0.0725, 1.0225], [-0.0725, 1.0225], [-0.0725, 0.7]];
  const PART = [0, 6], SIDES = [3, 4];             // where each part starts (in numbers), and its corners
  const PIVOT = 0.54, INERTIA = 0.064;             // its balance point, which it turns about, and how hard it is to turn
  const REACH = 0.605;                             // the furthest corner from there
  const VERT = new Float64Array(14), NORM = new Float64Array(14);
  SOLID.forEach(([x, y], k) => { VERT[2 * k] = x; VERT[2 * k + 1] = y - PIVOT; });
  PART.forEach((o, p) => {
    for (let k = 0; k < SIDES[p]; k++) {
      const a = o + 2 * k, b = o + 2 * ((k + 1) % SIDES[p]), ex = VERT[b] - VERT[a], ey = VERT[b + 1] - VERT[a + 1], l = Math.hypot(ex, ey);
      NORM[a] = ey / l;
      NORM[a + 1] = -ex / l;
    }
  });
  const MID = [0.412 - PIVOT, 0.861 - PIVOT], ROUND = [0.476, 0.178];   // a circle round each part

  // ---------- state ----------
  const F = (k) => new Float64Array(k);
  const X = F(CAP), Y = F(CAP), VX = F(CAP), VY = F(CAP), ANG = F(CAP), OM = F(CAP);   // where, how fast, which way up, how fast it turns
  const AGE = F(CAP), SC = F(CAP), II = F(CAP), DX = F(CAP), DY = F(CAP), DA = F(CAP), G = F(CAP * 14), N = F(CAP * 14);
  const CON = new Uint8Array(CAP), TIGHT = new Uint8Array(CAP), NEXT = new Int32Array(CAP);
  // contacts: who, which way, the gap, the turning arms, the push so far
  const MAXC = CAP * 10, CA = new Int32Array(MAXC), CB = new Int32Array(MAXC);
  const NX = F(MAXC), NY = F(MAXC), SEP = F(MAXC), AN = F(MAXC), AT = F(MAXC), BN = F(MAXC), BT = F(MAXC);
  const MN = F(MAXC), MT = F(MAXC), JN = F(MAXC), JT = F(MAXC), KEY = F(MAXC), HIT = F(MAXC);
  const HMASK = (1 << 16) - 1, OLDK = F(HMASK + 1), OLDN = F(HMASK + 1), OLDT = F(HMASK + 1);
  let nc = 0, still = 0;
  let HEAD = new Int32Array(1), GW = 1, GH = 1, CELL = 1;
  let n = 0;
  let W = 0, H = 0, U = 1, dpr = 1, L = 40, cx = 0, cy = 0;
  let phase = 'grow', phaseT = 0, sinceBlast = 9, calm = 0, settledAt = -1, maxSpeed = 0, frameDt = 1 / 60;
  const me = { x: 0, y: 0, on: false, mouse: false, down: false };

  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'A ball of white cursors. Click to blow them apart.');
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  const sprite = document.createElement('canvas');
  const sc = sprite.getContext('2d');

  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- drawing ----------
  function arrow(c, fill, line) {
    c.beginPath();
    ARROW.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = LINE;
    c.lineJoin = 'miter';
    c.miterLimit = 6;
    c.strokeStyle = line;
    c.stroke();
  }

  function makeSprite() {
    const px = Math.max(8, Math.ceil(2 * HALF * L * dpr));
    sprite.width = sprite.height = px;
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.clearRect(0, 0, px, px);
    const k = px / (2 * HALF);
    sc.setTransform(k, 0, 0, k, px / 2, px / 2 - PIVOT * k);
    arrow(sc, S.fill, S.line);
  }

  // how big a cursor is drawn, from how much room it has (both of its full size)
  const seen = (s) => (s >= 1 ? 1 : s <= POP ? 0 : s * Math.min(1, (s - POP) / (1 - POP) * 5));

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = S.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const s2 = 2 * HALF * L;
    for (let i = 0; i < n; i++) {
      const k = seen(SC[i]);
      if (!k) continue;
      const c = Math.cos(ANG[i]) * dpr * k, s = Math.sin(ANG[i]) * dpr * k;
      ctx.setTransform(c, s, -s, c, X[i] * dpr, Y[i] * dpr);
      ctx.drawImage(sprite, -s2 / 2, -s2 / 2, s2, s2);
    }
    if (me.on && mine.drawn) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(me.x, me.y);
      ctx.rotate(MINE_TILT);
      ctx.scale(mine.len, mine.len);
      arrow(ctx, S.mine, S.mine);
    }
  }

  // ---------- your cursor ----------
  // The system draws it, not the page, so it never trails the mouse: the black arrow goes to CSS as the cursor
  // image (sharp on retina where the browser takes image-set; 120 px at most, as browsers ignore bigger ones).
  // Browsers drop a cursor image over 32 px when it would poke out of the window, so near the right and bottom
  // edges the page hides the system cursor and draws the same arrow itself. Touch and the preview are drawn too.
  const mine = { css: 'none', len: 40, w: 0, h: 0, hx: 0, hy: 0, drawn: true };
  function makeCursor() {
    const c = Math.cos(MINE_TILT), s = Math.sin(MINE_TILT);
    const pts = ARROW.map(([x, y]) => [x * c - y * s, x * s + y * c]);
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), pad = 0.1;   // pad: room for the mitred outline
    const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
    const len = Math.min(L * MINE, 120 / Math.max(x1 - x0, y1 - y0));
    Object.assign(mine, {
      len, w: Math.ceil((x1 - x0) * len), h: Math.ceil((y1 - y0) * len),
      hx: Math.round(-x0 * len), hy: Math.round(-y0 * len),
    });
    const png = (k) => {
      const cv = document.createElement('canvas');
      cv.width = mine.w * k;
      cv.height = mine.h * k;
      const g = cv.getContext('2d');
      g.translate(mine.hx * k, mine.hy * k);
      g.rotate(MINE_TILT);
      g.scale(len * k, len * k);
      arrow(g, S.mine, S.mine);
      return cv.toDataURL('image/png');
    };
    const one = png(1), two = png(2), at = `${mine.hx} ${mine.hy}`;
    mine.css = `url(${one}) ${at}, default`;
    for (const f of ['image-set', '-webkit-image-set']) {
      const v = `${f}(url(${one}) 1x, url(${two}) 2x) ${at}, url(${one}) ${at}, default`;
      if (window.CSS && CSS.supports('cursor', v)) { mine.css = v; break; }
    }
    mine.drawn = null;
    placeCursor();
  }
  function placeCursor() {
    const x = me.x - mine.hx, y = me.y - mine.hy;
    const fits = me.mouse && x >= 0 && y >= 0 && x + mine.w <= W && y + mine.h <= H;
    if (mine.drawn === !fits) return;
    mine.drawn = !fits;
    canvas.style.cursor = fits ? mine.css : 'none';
  }

  // ---------- sizes ----------
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    U = Math.sqrt(W * H);
    cx = W / 2;
    cy = H / 2;
    sizeUp();
  }

  function sizeUp() {
    const base = PREVIEW ? 0.099 * U : Math.min(90, Math.max(30, 0.06 * U));
    L = base * S.size;
    CELL = 2 * REACH * L + 0.03 * L;
    still = 0;
    GW = Math.ceil(W / CELL) + 1;
    GH = Math.ceil(H / CELL) + 1;
    if (HEAD.length < GW * GH) HEAD = new Int32Array(GW * GH);
    makeSprite();
    makeCursor();
  }

  // how many make a full ball
  const target = () => Math.min(CAP, Math.max(1, Math.round(S.amount * W * H / (AREA * L * L))));

  // ---------- what happens ----------
  // how far a point is from the nearest cursor (0 inside one)
  function room(x, y) {
    let best = 1.2 * L;
    const ax = cellX(x), ay = cellY(y);
    for (let yy = Math.max(0, ay - 1); yy <= Math.min(GH - 1, ay + 1); yy++) for (let xx = Math.max(0, ax - 1); xx <= Math.min(GW - 1, ax + 1); xx++) {
      for (let i = HEAD[yy * GW + xx]; i !== -1; i = NEXT[i]) {
        for (let p = 0; p < 2; p++) {
          const o = i * 14 + PART[p], m = SIDES[p];
          let inside = true, d = 1e9;
          for (let k = 0; k < m; k++) {
            const a = o + 2 * k, b = o + 2 * ((k + 1) % m), px = x - G[a], py = y - G[a + 1];
            if (px * N[a] + py * N[a + 1] > 0) inside = false;
            const ex = G[b] - G[a], ey = G[b + 1] - G[a + 1], t = clamp01((px * ex + py * ey) / (ex * ex + ey * ey));
            d = Math.min(d, Math.hypot(px - ex * t, py - ey * t));
          }
          best = Math.min(best, inside ? 0 : d);
        }
      }
    }
    return best;
  }

  // a new cursor starts in the roomiest gap it can find
  function spawn() {
    const r = Math.sqrt((n + 1) * AREA * L * L / Math.PI);   // the ball's radius now
    let bx = cx, by = cy, best = -1;
    for (let k = 0; k < 16; k++) {
      const a = Math.random() * TAU, d = 0.92 * r * Math.sqrt(Math.random());
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, q = room(x, y);
      if (q > best) { best = q; bx = x; by = y; }
    }
    const i = n++;
    X[i] = bx;
    Y[i] = by;
    VX[i] = VY[i] = OM[i] = AGE[i] = 0;
    ANG[i] = Math.random() * TAU;
    SC[i] = Math.min(0.6, Math.max(0.04, best / (REACH * L) * 0.95));
    place(i);
    const c = cellY(by) * GW + cellX(bx);
    NEXT[i] = HEAD[c];
    HEAD[c] = i;
    still = 0;
  }

  function blast(x, y) {
    if (!n) return;
    let far = 1;
    for (let i = 0; i < n; i++) far = Math.max(far, Math.hypot(X[i] - x, Y[i] - y));
    const base = S.blast * BLAST0 * U, spin = S.spin * Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const dx = X[i] - x, dy = Y[i] - y, d = Math.hypot(dx, dy);
      const a = (d > 0.5 ? Math.atan2(dy, dx) : Math.random() * TAU) + (Math.random() - 0.5) * 0.12;
      const sp = base * (1.25 - 0.45 * smooth(0, far, d)) * (0.85 + 0.3 * Math.random());
      VX[i] = Math.cos(a) * sp;
      VY[i] = Math.sin(a) * sp;
      OM[i] = (Math.random() * 2 - 1) * spin;
    }
    phase = 'burst';
    phaseT = 0;
    sinceBlast = 0;
    calm = 0;
    settledAt = -1;
    still = 0;
    maxSpeed = 1.5 * base;
  }

  function toDrain() {
    if (phase === 'drain' || !n) return;
    phase = 'drain';
    phaseT = 0;
    still = 0;
  }

  function toGrow() {
    phase = 'grow';
    phaseT = 0;
    n = nc = 0;
    still = 0;
    HEAD.fill(-1);
  }

  // ---------- physics ----------
  // Every cursor is a solid arrow: a head (triangle) and a stem (box) grown by half the outline, so two that touch
  // meet outline to outline. Contacts are found where the shapes meet (separating axes, then clipping), and solved
  // for speed and spin in small steps with last time's push as a head start, so a pile stands still.
  const cellX = (x) => Math.min(GW - 1, Math.max(0, Math.floor(x / CELL)));
  const cellY = (y) => Math.min(GH - 1, Math.max(0, Math.floor(y / CELL)));
  function bin() {
    HEAD.fill(-1, 0, GW * GH);
    for (let i = 0; i < n; i++) {
      const c = cellY(Y[i]) * GW + cellX(X[i]);
      NEXT[i] = HEAD[c];
      HEAD[c] = i;
    }
  }

  // where a cursor's corners and edges are on the screen
  function place(i) {
    const k = L * SC[i], c = Math.cos(ANG[i]), s = Math.sin(ANG[i]), o = i * 14;
    for (let v = 0; v < 14; v += 2) {
      const x = VERT[v] * k, y = VERT[v + 1] * k;
      G[o + v] = X[i] + x * c - y * s;
      G[o + v + 1] = Y[i] + x * s + y * c;
      N[o + v] = NORM[v] * c - NORM[v + 1] * s;
      N[o + v + 1] = NORM[v] * s + NORM[v + 1] * c;
    }
    II[i] = 1 / (INERTIA * k * k);
  }

  let edge = 0;
  // the widest gap (or the shallowest overlap, negative) between two convex parts, along the first one's edges
  function gap(a, na, b, nb, far) {
    let best = -1e9;
    for (let e = 0; e < na; e++) {
      const q = a + 2 * e, nx = N[q], ny = N[q + 1], x = G[q], y = G[q + 1];
      let m = 1e9;
      for (let v = 0; v < nb; v++) {
        const p = b + 2 * v, d = nx * (G[p] - x) + ny * (G[p + 1] - y);
        if (d < m) m = d;
      }
      if (m > best) {
        best = m;
        edge = e;
        if (m > far) return m;
      }
    }
    return best;
  }

  function contact(i, j, nx, ny, px, py, sep, key) {
    if (nc >= MAXC) return;
    const c = nc++;
    CA[c] = i; CB[c] = j; NX[c] = nx; NY[c] = ny; SEP[c] = sep; KEY[c] = key;
    const bx = px - X[j], by = py - Y[j], bn = bx * ny - by * nx, bt = bx * nx + by * ny;   // turning arms: r × n, r × t (t = -ny, nx)
    let kn = 1 + II[j] * bn * bn, kt = 1 + II[j] * bt * bt, an = 0, at = 0;
    if (i >= 0) {
      const ax = px - X[i], ay = py - Y[i];
      an = ax * ny - ay * nx;
      at = ax * nx + ay * ny;
      kn += 1 + II[i] * an * an;
      kt += 1 + II[i] * at * at;
    }
    AN[c] = an; AT[c] = at; BN[c] = bn; BT[c] = bt; MN[c] = 1 / kn; MT[c] = 1 / kt;
    // the push it had last time, if this contact was there
    let h = hash(key);
    JN[c] = JT[c] = 0;
    while (OLDK[h] !== 0) {
      if (OLDK[h] === key) { JN[c] = OLDN[h]; JT[c] = OLDT[h]; break; }
      h = (h + 1) & HMASK;
    }
    HIT[c] = i < 0 ? VX[j] * nx + VY[j] * ny : 0;
    if (sep < -0.02 * L) { if (i >= 0) TIGHT[i] = 1; TIGHT[j] = 1; }
    if (sep < 0.01 * L) { if (i >= 0) CON[i] = 1; CON[j] = 1; }
  }
  const hash = (k) => ((k % 1048573) * 2654435 >>> 0) & HMASK;

  // two convex parts: the edge they meet on, and one or two points along it
  function meet(i, pa, j, pb, far) {
    const a = i * 14 + PART[pa], na = SIDES[pa], b = j * 14 + PART[pb], nb = SIDES[pb];
    const sa = gap(a, na, b, nb, far);
    if (sa > far) return;
    const ea = edge, sb = gap(b, nb, a, na, far);
    if (sb > far) return;
    const flip = sb > sa + 0.004 * L;   // (a small lean to the first, so the choice doesn't flicker)
    const r = flip ? b : a, nr = flip ? nb : na, e = flip ? edge : ea, o = flip ? a : b, no = flip ? na : nb;
    const q = r + 2 * e, q2 = r + 2 * ((e + 1) % nr), nx = N[q], ny = N[q + 1], x1 = G[q], y1 = G[q + 1];
    const len = Math.hypot(G[q2] - x1, G[q2 + 1] - y1), tx = -ny, ty = nx;
    let f = 0, low = 1e9;
    for (let v = 0; v < no; v++) {
      const d = nx * N[o + 2 * v] + ny * N[o + 2 * v + 1];
      if (d < low) { low = d; f = v; }
    }
    const p = o + 2 * f, p2 = o + 2 * ((f + 1) % no);
    let ax = G[p], ay = G[p + 1], bx = G[p2], by = G[p2 + 1];
    let ta = (ax - x1) * tx + (ay - y1) * ty, tb = (bx - x1) * tx + (by - y1) * ty;
    const lo = 0, hi = len, d = tb - ta, sx = bx - ax, sy = by - ay;
    let ua = 0, ub = 1;
    if (Math.abs(d) > 1e-9) {
      const u0 = (lo - ta) / d, u1 = (hi - ta) / d;
      ua = Math.max(0, Math.min(u0, u1));
      ub = Math.min(1, Math.max(u0, u1));
    }
    if (ua > ub) ua = ub = clamp01((ua + ub) / 2);
    const key0 = ((i * CAP + j) * 4 + pa * 2 + pb) * 64 + (flip ? 32 : 0) + e * 8 + f * 2 + 1;
    const sgn = flip ? -1 : 1;
    for (let k = 0; k < 2; k++) {
      const u = k ? ub : ua;
      if (k && ub - ua < 1e-6) break;
      const px = ax + sx * u, py = ay + sy * u, s = (px - x1) * nx + (py - y1) * ny;
      if (s <= far) contact(i, j, nx * sgn, ny * sgn, px - nx * s / 2, py - ny * s / 2, s, key0 + k * 0.5);
    }
  }

  // every place two cursors, or a cursor and a wall, touch (or nearly)
  function collide(floor) {
    // remember last time's pushes
    OLDK.fill(0);
    for (let c = 0; c < nc; c++) {
      if (JN[c] === 0) continue;
      let h = hash(KEY[c]);
      while (OLDK[h] !== 0) h = (h + 1) & HMASK;
      OLDK[h] = KEY[c]; OLDN[h] = JN[c]; OLDT[h] = JT[c];
    }
    nc = 0;
    for (let i = 0; i < n; i++) { place(i); CON[i] = TIGHT[i] = 0; }
    bin();
    const far = 0.03 * L;
    for (let i = 0; i < n; i++) {
      const ax = cellX(X[i]), ay = cellY(Y[i]), ki = L * SC[i];
      for (let oy = -1; oy <= 1; oy++) {
        const yy = ay + oy;
        if (yy < 0 || yy >= GH) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const xx = ax + ox;
          if (xx < 0 || xx >= GW) continue;
          for (let j = HEAD[yy * GW + xx]; j !== -1; j = NEXT[j]) {
            if (j <= i) continue;
            const dx = X[j] - X[i], dy = Y[j] - Y[i], kj = L * SC[j], rr = REACH * (ki + kj) + far;
            if (dx * dx + dy * dy > rr * rr) continue;
            for (let a = 0; a < 2; a++) {
              // each part's own circle first: most pairs of parts are nowhere near
              const ca = MID[a] * ki, mx = X[i] - Math.sin(ANG[i]) * ca, my = Y[i] + Math.cos(ANG[i]) * ca;
              for (let b = 0; b < 2; b++) {
                const cb = MID[b] * kj, qx = X[j] - Math.sin(ANG[j]) * cb - mx, qy = Y[j] + Math.cos(ANG[j]) * cb - my;
                const r2 = ROUND[a] * ki + ROUND[b] * kj + far;
                if (qx * qx + qy * qy < r2 * r2) meet(i, a, j, b, far);
              }
            }
          }
        }
      }
      const R1 = REACH * ki + far;
      if (X[i] < R1 || X[i] > W - R1 || Y[i] < R1 || (floor && Y[i] > H - R1)) {
        for (let v = 0; v < 7; v++) {
          const x = G[i * 14 + 2 * v], y = G[i * 14 + 2 * v + 1], key = (CAP * CAP + i) * 256 + v * 4 + 1;
          if (x < far) contact(-1, i, 1, 0, x, y, x, key);
          if (x > W - far) contact(-1, i, -1, 0, x, y, W - x, key + 1);
          if (y < far) contact(-1, i, 0, 1, x, y, y, key + 2);
          if (floor && y > H - far) contact(-1, i, 0, -1, x, y, H - y, key + 3);
        }
      }
    }
  }

  // one pass over the contacts. ease: also squeeze out what overlap there is
  function solve(h, ease) {
    const w = TAU * Math.min(120, 0.25 / h), a1 = 2 * 3 + h * w, a2 = h * w * a1, a3 = 1 / (1 + a2), rate = w / a1, most = 12 * L;
    for (let c = 0; c < nc; c++) {
      const i = CA[c], j = CB[c], nx = NX[c], ny = NY[c];
      let vx = VX[j], vy = VY[j], wj = OM[j], s = SEP[c] + DX[j] * nx + DY[j] * ny + DA[j] * BN[c];
      let vn = vx * nx + vy * ny + wj * BN[c];
      if (i >= 0) {
        vn -= VX[i] * nx + VY[i] * ny + OM[i] * AN[c];
        s -= DX[i] * nx + DY[i] * ny + DA[i] * AN[c];
      }
      let bias = 0, ms = 1, is = 0;
      if (s > 0) bias = s / h;
      else if (ease) { bias = Math.max(rate * Math.min(0, s + 0.004 * L), -most); ms = a2 * a3; is = a3; }
      let p = -MN[c] * ms * (vn + bias) - is * JN[c];
      const was = JN[c], now = Math.max(0, was + p);
      p = now - was;
      JN[c] = now;
      push(i, j, p * nx, p * ny, p * AN[c], p * BN[c]);
      // friction along the edge
      let vt = -VX[j] * ny + VY[j] * nx + OM[j] * BT[c];
      if (i >= 0) vt -= -VX[i] * ny + VY[i] * nx + OM[i] * AT[c];
      const lim = (i < 0 ? WALL_GRIP : GRIP) * now, wt = JT[c], nt = Math.max(-lim, Math.min(lim, wt - MT[c] * vt)), q = nt - wt;
      JT[c] = nt;
      push(i, j, -q * ny, q * nx, q * AT[c], q * BT[c]);
    }
  }
  function push(i, j, x, y, a, b) {
    VX[j] += x; VY[j] += y; OM[j] += b * II[j];
    if (i >= 0) { VX[i] -= x; VY[i] -= y; OM[i] -= a * II[i]; }
  }

  function step(dt) {
    phaseT += dt;
    sinceBlast += dt;
    const growing = phase === 'grow', floor = phase !== 'drain';
    const hold = me.down && !growing && sinceBlast > 0.35;   // a beat after the blast, so it still reads as a burst
    // the room for a new cursor opens up, slower while the ones round it are still moving over
    let small = false;
    for (let i = 0; i < n; i++) {
      AGE[i] += dt;
      if (SC[i] >= 1) continue;
      small = true;
      SC[i] = Math.min(1, SC[i] + dt / SWELL * (TIGHT[i] ? 0.5 : 1));
    }
    collide(floor);
    const g = growing ? 0 : Math.max(S.gravity * G0 * U, floor ? 0 : 4 * U);   // a dropped floor always empties
    const k = Math.max(2, Math.ceil(dt * 480 - 1e-6)), h = dt / k;
    // the last of a landing is calmed away, so the pile comes to rest instead of twitching
    const soothe = phase === 'burst' && !hold ? 14 * smooth(1, 2.2, sinceBlast) : 0;
    const slow = Math.exp(-(growing ? CALM : hold ? HOLD_DAMP : DRAG) * h), turn = Math.exp(-(growing ? CALM : hold ? HOLD_DAMP : DRAG) * h);
    const rest = Math.exp(-soothe * h);
    for (let i = 0; i < n; i++) DX[i] = DY[i] = DA[i] = 0;
    for (let q = 0; q < k; q++) {
      for (let i = 0; i < n; i++) {
        let ax = 0, ay = g;
        if (growing) {
          ax = (cx - X[i]) * PULL;
          ay = (cy - Y[i]) * PULL;
        } else if (hold) {   // held down: they're drawn in to your cursor, harder the further out, and settle under it
          const dx = me.x - X[i], dy = me.y - Y[i], d = Math.hypot(dx, dy) + 1e-6, a = HOLD * U * Math.min(1, d / (0.6 * U));
          ax += dx / d * a;
          ay += dy / d * a;
        }
        const f = CON[i] ? slow * rest : slow;
        VX[i] = (VX[i] + ax * h) * f;
        VY[i] = (VY[i] + ay * h) * f;
        OM[i] *= CON[i] ? turn * rest : turn;
      }
      for (let c = 0; c < nc; c++) {   // the head start
        const i = CA[c], nx = NX[c], ny = NY[c], p = JN[c], t = JT[c];
        if (p === 0) continue;
        push(i, CB[c], p * nx - t * ny, p * ny + t * nx, p * AN[c] + t * AT[c], p * BN[c] + t * BT[c]);
      }
      solve(h, true);
      for (let i = 0; i < n; i++) {
        const x = VX[i] * h, y = VY[i] * h, a = OM[i] * h;
        X[i] += x; Y[i] += y; ANG[i] += a;
        DX[i] += x; DY[i] += y; DA[i] += a;
      }
      solve(h, false);
    }
    if (S.bounce > 0) {   // off the walls
      for (let c = 0; c < nc; c++) {
        if (CA[c] >= 0 || JN[c] === 0 || HIT[c] > -0.15 * U) continue;
        const j = CB[c], vn = VX[j] * NX[c] + VY[j] * NY[c], p = Math.max(0, -S.bounce * HIT[c] - vn);
        VX[j] += p * NX[c]; VY[j] += p * NY[c];
      }
    }
    let top = 0;
    for (let i = 0; i < n; i++) {
      const w = OM[i] * 0.4 * L, s = VX[i] * VX[i] + VY[i] * VY[i] + w * w;
      if (s > top) top = s;
    }
    maxSpeed = Math.sqrt(top);
    // all still: stop working it out until something happens
    still = !small && !hold && phase !== 'drain' && maxSpeed < 0.012 * U && (growing ? n >= target() : sinceBlast > 1) ? still + dt : 0;
    if (!floor) cull();
  }

  // drop the ones that have fallen out of the bottom (keeping the rest in order)
  function cull() {
    const lim = H + REACH * L + 2;
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (Y[i] > lim) continue;
      if (k !== i) for (const a of [X, Y, VX, VY, ANG, OM, AGE, SC]) a[k] = a[i];
      k++;
    }
    if (k !== n) nc = 0;   // (they've been renumbered: forget last time's pushes)
    n = k;
  }

  // ---------- the run of it ----------
  function direct() {
    if (phase === 'grow') {
      const u = STILL ? 1 : Math.min(1, phaseT / Math.max(0.05, S.grow));
      const want = Math.min(CAP, Math.round(target() * u * u));   // the radius grows at an even rate
      while (n < want) spawn();
    } else if (phase === 'burst') {
      if (!n) return toGrow();
      if (me.down) { calm = 0; settledAt = -1; return; }   // held: the floor waits until you let go
      calm = maxSpeed < 0.03 * U ? calm + frameDt : 0;
      if (settledAt < 0 && (calm > 0.3 || sinceBlast > 6)) settledAt = phaseT;
      if (settledAt >= 0 && S.refill > 0 && phaseT - settledAt >= S.refill) toDrain();
    } else if (!n) {
      toGrow();
    }
    if (PREVIEW) script();
  }

  // the reel, on a loop: the cursor comes in off the right edge 1.42 s after the first cursor (0.3 s, eased out),
  // and clicks in the middle at 2.2 s
  function script() {
    if (phase !== 'grow') return;
    const t = phaseT - 1.42;
    if (t < 0) { me.on = false; return; }
    const u = 1 - Math.pow(1 - Math.min(1, t / 0.3), 3);
    me.on = true;
    me.x = lerp(W + 0.2 * L, cx, u);
    me.y = lerp(0.68 * H, cy, u);
    if (phaseT >= 2.2) blast(me.x, me.y);
  }

  let last = 0, paused = false, stepCost = 0.5;
  // each frame is cut into even steps, more of them when they're moving fast (so none skips past another)
  function advance(dt) {
    frameDt = dt;
    direct();
    if (still > 0.4) { phaseT += dt; sinceBlast += dt; return; }
    const want = Math.max(1, Math.ceil(dt * 120 - 0.01), Math.ceil(2 * maxSpeed * dt / (0.2 * L)));
    const k = Math.min(want, 8, Math.max(2, Math.floor(10 / stepCost)));   // (a slow phone takes fewer, not longer)
    const t = performance.now();
    for (let i = 0; i < k; i++) step(dt / k);
    stepCost = lerp(stepCost, Math.max(0.1, (performance.now() - t) / k), 0.1);
  }
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    if (!paused) advance(dt);
    draw();
    requestAnimationFrame(frame);
  }

  // ---------- you ----------
  function bind() {
    addEventListener('resize', resize);
    if (PREVIEW) return;
    const track = (e) => {
      me.x = e.clientX;
      me.y = e.clientY;
      me.on = true;
      me.mouse = e.pointerType !== 'touch';
      placeCursor();
    };
    canvas.addEventListener('pointermove', track);
    canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') me.on = false; });
    // a click bursts; a second press soon after, near the first, resets (works for a double-tap too)
    let lastDown = { t: -1e9, x: 0, y: 0 };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      track(e);
      const now = performance.now();
      if (now - lastDown.t < 350 && Math.hypot(me.x - lastDown.x, me.y - lastDown.y) < 40) {
        lastDown.t = -1e9;
        toDrain();
        return;
      }
      lastDown = { t: now, x: me.x, y: me.y };
      blast(me.x, me.y);
      me.down = true;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });
    const release = () => { me.down = false; };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    addEventListener('blur', release);
    const resetButton = document.querySelector('.scene-reset');
    if (resetButton) resetButton.addEventListener('click', () => { toDrain(); resetButton.blur(); });
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target, inField = t && t.closest && t.closest('input, textarea, select, button');
      const k = e.key.toLowerCase();
      if (k === 'r') toDrain();
      else if (k === 'h') root.classList.toggle('bare');
      else if (k === ' ' && !inField) {
        e.preventDefault();
        blast(me.on ? me.x : cx, me.on ? me.y : cy);
      }
    });
  }

  // ---------- the panel ----------
  const FMT = {
    size: (v) => v.toFixed(2) + 'X',
    amount: (v) => Math.round(v * 100) + '%',
    grow: (v) => v.toFixed(1) + 'S',
    blast: (v) => v.toFixed(2) + 'X',
    gravity: (v) => v.toFixed(2) + 'X',
    bounce: (v) => Math.round(v * 100) + '%',
    spin: (v) => (v ? Math.round(v) + '°/S' : 'OFF'),
    refill: (v) => (v ? v.toFixed(1) + 'S' : 'NEVER'),
  };

  function apply(k) {
    if (k === 'size' || k === 'all') sizeUp();
    else if (k === 'fill' || k === 'line') makeSprite();
    else if (k === 'mine') makeCursor();
    document.body.style.background = S.bg;
  }

  function panel() {
    const P = document.querySelector('.panel');
    if (!P) return;
    if (root.classList.contains('embedded')) { P.remove(); return; }
    const field = (k) => P.querySelector('#' + k);
    const swatches = [...P.querySelectorAll('[data-colour]')];
    function sync() {
      for (const k in FMT) {
        field(k).value = S[k];
        P.querySelector(`output[for="${k}"]`).textContent = FMT[k](S[k]);
      }
      swatches.forEach((s) => { s.value = S[s.dataset.colour].toLowerCase(); });
    }
    function share() {
      try {
        const p = new URLSearchParams(location.search);
        for (const k in DEFAULT) {
          const v = S[k];
          if (v === DEFAULT[k]) p.delete(k);
          else p.set(k, typeof v === 'string' ? v.slice(1).toLowerCase() : String(+v.toFixed(3)));
        }
        const q = p.toString();
        window.history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
      } catch (err) { /* some frames won't let the address change; the panel still works */ }
    }
    let soon = 0;
    const changed = () => { sync(); clearTimeout(soon); soon = setTimeout(share, 200); };

    for (const k in FMT) field(k).addEventListener('input', (e) => { S[k] = +e.target.value; apply(k); changed(); });
    swatches.forEach((s) => s.addEventListener('input', () => {
      S[s.dataset.colour] = s.value.toUpperCase();
      apply(s.dataset.colour);
      changed();
    }));
    P.querySelector('.reset').addEventListener('click', () => { Object.assign(S, DEFAULT); apply('all'); changed(); });

    // open and shut (shut to start with on a phone, where it would cover the pile)
    const head = P.querySelector('.panel-head');
    const setOpen = (open) => { P.classList.toggle('closed', !open); head.setAttribute('aria-expanded', String(open)); };
    head.addEventListener('click', () => setOpen(P.classList.contains('closed')));
    if (matchMedia('(max-width: 720px)').matches) setOpen(false);
    sync();
  }

  // ---------- go ----------
  function start(data) {
    if (data && data.S) load(data.S);
    resize();
    apply('bg');
    panel();
    bind();
    requestAnimationFrame(frame);
  }

  window.cb = {
    S,
    pause() { paused = true; },
    play() { paused = false; last = 0; },
    tick(dt = 1 / 60, times = 1) { for (let k = 0; k < times; k++) advance(dt); draw(); return this.state(); },
    blast(x = cx, y = cy) { blast(x, y); return this.state(); },
    refill() { toDrain(); },
    point(x, y) { me.x = x; me.y = y; me.on = true; me.mouse = false; placeCursor(); draw(); },
    // the fastest few (index, x, y, speed) and the pile's top in 8 columns, as fractions of the height
    movers(k = 5) {
      const all = [];
      for (let i = 0; i < n; i++) all.push([i, Math.round(X[i]), Math.round(Y[i]), Math.round(Math.hypot(VX[i], VY[i]))]);
      return all.sort((a, b) => b[3] - a[3]).slice(0, k);
    },
    profile(cols = 8) {
      const top = new Array(cols).fill(1);
      for (let i = 0; i < n; i++) {
        const c = Math.min(cols - 1, Math.floor(X[i] / W * cols));
        top[c] = Math.min(top[c], Y[i] / H);
      }
      return top.map((t) => +(1 - t).toFixed(2));
    },
    state() {
      return { phase, n, target: target(), t: +phaseT.toFixed(3), speed: Math.round(maxSpeed), settled: settledAt >= 0, L: +L.toFixed(1), W, H };
    },
  };

  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ S: Object.assign({}, S) }));
  if (hot && hot.ready) hot.ready(start);
  else start((hot && hot.data) || {});
})();
