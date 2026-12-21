// Cursor Burst: the screen fills with cursors that pack into a growing ball (the reel, 0:03.5). Come in with
// your own cursor (the big black one) and click: they blow out from the click, hit the ceiling and walls, fall
// and pile up on the floor. A beat after they settle, the floor drops away and the ball grows again.
//
// Physics, position-based: each cursor is a circle 0.31 of its length across the middle of its head, so
// neighbours overlap like the reel. While the ball grows there is no gravity: a pull to the middle packs them
// and each new one pushes the rest out. The blast hands every cursor a speed out from the click (a little faster
// near it) and lets them pass through each other for a moment so the ring opens clean, then they collide
// again and heap up. Measured off the reel: blast about 2 screen units a second, gravity about 9 a second², where a
// screen unit is √(width × height); the ball took 2.1 s to grow to 40% of the frame; the cursor came in from the
// right edge in 0.3 s and clicked 2.2 s after the first cursor appeared.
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
    grow: 1.8,      // seconds to grow to full
    blast: 0.65,       // × 2 screen units a second out from the click
    gravity: 1.2,     // × 9 screen units a second²
    bounce: 0.06,   // off the walls, floor and ceiling
    spin: 70,        // the most spin a blast gives a cursor, °/s (the reel keeps their angles)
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
  const RF = 0.31;                            // a cursor's circle, of its length
  const AREA = Math.PI * RF * RF / 0.9;       // room each takes in the packed ball, of its length²
  const G0 = 9, BLAST0 = 2;                   // gravity and blast speed, in screen units
  const PULL = 30, CALM = 10;                 // the growing ball: pull to the middle (1/s²), how fast it calms (1/s)
  const DRAG = 0.3;                           // air, once they're flying (1/s)
  const STEP = 1 / 180, ITER = 3;             // physics steps and passes over the contacts per step
  const WALL_GRIP = 0.5, GRIP = 0.1, REST = 0.35;   // friction on the walls and between cursors; a touching cursor
                                                  // slower than REST × one step of gravity stops (low, so the pile slumps flat)
  const HOLD = 13, HOLD_DAMP = 4;             // holding the click: pull to your cursor (screen units/s²), and calming near it (1/s)
  const CAP = 4000;
  const MINE = 1.55, MINE_TILT = -28 * Math.PI / 180;   // your cursor: bigger, leaning like a pointer

  // The cursor, tip at (0, 0) pointing up, 1 long to the end of the stem: a straight-sided head whose barbs
  // tuck in to a centred stem. Traced off the reel (head 0.73 deep and 0.56 wide, outline 0.045).
  const ARROW = [[0, 0], [0.28, 0.73], [0.05, 0.66], [0.05, 1], [-0.05, 1], [-0.05, 0.66], [-0.28, 0.73]];
  const LINE = 0.045, PIVOT = 0.45, HALF = 0.62;   // cursors turn about the middle of the head

  // ---------- state ----------
  const X = new Float64Array(CAP), Y = new Float64Array(CAP), PX = new Float64Array(CAP), PY = new Float64Array(CAP);
  const VX = new Float64Array(CAP), VY = new Float64Array(CAP), ANG = new Float64Array(CAP), SPIN = new Float64Array(CAP);
  const AGE = new Float64Array(CAP), CON = new Uint8Array(CAP), NEXT = new Int32Array(CAP);
  let HEAD = new Int32Array(1), GW = 1, GH = 1, CELL = 1;
  let n = 0;
  let W = 0, H = 0, U = 1, dpr = 1, L = 40, R = 12, cx = 0, cy = 0;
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

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = S.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const s2 = 2 * HALF * L;
    for (let i = 0; i < n; i++) {
      const c = Math.cos(ANG[i]) * dpr, s = Math.sin(ANG[i]) * dpr;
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
    R = RF * L;
    CELL = 2 * R;
    GW = Math.ceil(W / CELL) + 1;
    GH = Math.ceil(H / CELL) + 1;
    if (HEAD.length < GW * GH) HEAD = new Int32Array(GW * GH);
    makeSprite();
    makeCursor();
  }

  // how many make a full ball
  const target = () => Math.min(CAP, Math.max(1, Math.round(S.amount * W * H / (AREA * L * L))));
  // a new cursor's circle swells to full in 0.15 s, so it eases the others aside
  const rad = (i) => R * Math.min(1, 0.35 + AGE[i] * 4.3);

  // ---------- what happens ----------
  function spawn() {
    const i = n++;
    const r = Math.sqrt(n * AREA * L * L / Math.PI);   // the ball's radius now
    const a = Math.random() * TAU, d = 0.8 * r * Math.sqrt(Math.random());
    X[i] = PX[i] = cx + Math.cos(a) * d;
    Y[i] = PY[i] = cy + Math.sin(a) * d;
    VX[i] = VY[i] = 0;
    ANG[i] = Math.random() * TAU;
    SPIN[i] = 0;
    AGE[i] = 0;
  }

  function blast(x, y) {
    if (!n) return;
    let far = 1;
    for (let i = 0; i < n; i++) far = Math.max(far, Math.hypot(X[i] - x, Y[i] - y));
    const base = S.blast * BLAST0 * U, spin = S.spin * Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const dx = X[i] - x, dy = Y[i] - y, d = Math.hypot(dx, dy);
      const a = (d > 0.5 ? Math.atan2(dy, dx) : Math.random() * TAU) + (Math.random() - 0.5) * 0.35;
      const sp = base * (1.25 - 0.45 * smooth(0, far, d)) * (0.75 + 0.5 * Math.random());
      VX[i] = Math.cos(a) * sp;
      VY[i] = Math.sin(a) * sp;
      SPIN[i] = (Math.random() * 2 - 1) * spin;
    }
    phase = 'burst';
    phaseT = 0;
    sinceBlast = 0;
    calm = 0;
    settledAt = -1;
  }

  function toDrain() {
    if (phase === 'drain' || !n) return;
    phase = 'drain';
    phaseT = 0;
  }

  function toGrow() {
    phase = 'grow';
    phaseT = 0;
    n = 0;
  }

  // ---------- physics ----------
  function bin() {
    HEAD.fill(-1, 0, GW * GH);
    for (let i = 0; i < n; i++) {
      const c = cellY(Y[i]) * GW + cellX(X[i]);
      NEXT[i] = HEAD[c];
      HEAD[c] = i;
    }
  }
  const cellX = (x) => Math.min(GW - 1, Math.max(0, Math.floor(x / CELL)));
  const cellY = (y) => Math.min(GH - 1, Math.max(0, Math.floor(y / CELL)));

  function solve(stiff, last, grip) {
    for (let i = 0; i < n; i++) {
      const ri = rad(i), ax = cellX(X[i]), ay = cellY(Y[i]);
      for (let oy = -1; oy <= 1; oy++) {
        const yy = ay + oy;
        if (yy < 0 || yy >= GH) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const xx = ax + ox;
          if (xx < 0 || xx >= GW) continue;
          for (let j = HEAD[yy * GW + xx]; j !== -1; j = NEXT[j]) {
            if (j <= i) continue;
            let dx = X[j] - X[i], dy = Y[j] - Y[i];
            const rr = ri + rad(j), d2 = dx * dx + dy * dy;
            if (d2 >= rr * rr) continue;
            let d = Math.sqrt(d2);
            if (d < 1e-6) {
              const a = Math.random() * TAU;
              dx = Math.cos(a);
              dy = Math.sin(a);
              d = 1;
            }
            const nx = dx / d, ny = dy / d, push = (rr - Math.min(d, rr)) * 0.5 * stiff;
            X[i] -= nx * push; Y[i] -= ny * push;
            X[j] += nx * push; Y[j] += ny * push;
            if (last) {
              CON[i] = 1;
              CON[j] = 1;
              if (grip) {
                // take out some of their sliding past each other, so they heap rather than puddle
                const rx = (X[j] - PX[j]) - (X[i] - PX[i]), ry = (Y[j] - PY[j]) - (Y[i] - PY[i]);
                const f = (rx * -ny + ry * nx) * grip * 0.5;
                X[i] += -ny * f; Y[i] += nx * f;
                X[j] -= -ny * f; Y[j] -= nx * f;
              }
            }
          }
        }
      }
    }
  }

  function step(h) {
    phaseT += h;
    sinceBlast += h;
    const growing = phase === 'grow', floor = phase !== 'drain';
    const g = growing ? 0 : Math.max(S.gravity * G0 * U, floor ? 0 : 4 * U);   // a dropped floor always empties
    const calmF = Math.exp(-CALM * h), drag = Math.exp(-DRAG * h);
    const hold = me.down && !growing && sinceBlast > 0.35;   // a beat after the blast, so it still reads as a burst
    for (let i = 0; i < n; i++) {
      let vx = VX[i], vy = VY[i];
      if (growing) {
        vx = (vx + (cx - X[i]) * PULL * h) * calmF;
        vy = (vy + (cy - Y[i]) * PULL * h) * calmF;
      } else {
        vx *= drag;
        vy = (vy + g * h) * drag;
        if (hold) {   // held down: they're drawn in to your cursor, harder the further out, and settle round it
          const dx = me.x - X[i], dy = me.y - Y[i], d = Math.hypot(dx, dy) + 1e-6;
          const a = HOLD * U * Math.min(1, d / (0.6 * U));
          const damp = Math.exp(-HOLD_DAMP * smooth(0.25 * U, 0, d) * h);
          vx = (vx + dx / d * a * h) * damp;
          vy = (vy + dy / d * a * h) * damp;
        }
      }
      VX[i] = vx;
      VY[i] = vy;
      PX[i] = X[i];
      PY[i] = Y[i];
      X[i] += vx * h;
      Y[i] += vy * h;
      ANG[i] += SPIN[i] * h;
      AGE[i] += h;
      CON[i] = 0;
    }
    // just after a blast they pass through each other, so the ring opens clean; then they collide again
    const stiff = growing ? 1 : smooth(0.05, 0.3, sinceBlast);
    if (stiff > 0 && n > 1) {
      bin();
      for (let it = 0; it < ITER; it++) solve(stiff, it === ITER - 1, growing ? 0 : GRIP);
    }
    walls(h, growing, floor, g);
    if (!floor) cull();
  }

  // the walls, ceiling and floor, then each cursor's speed from how far it moved
  function walls(h, growing, floor, g) {
    const e = S.bounce, rest = REST * g * h, tap = 3 * g * h;
    let top = 0;
    for (let i = 0; i < n; i++) {
      const r = rad(i);
      let hx = 0, hy = 0;
      if (X[i] < r) { X[i] = r; hx = -1; } else if (X[i] > W - r) { X[i] = W - r; hx = 1; }
      if (Y[i] < r) { Y[i] = r; hy = -1; } else if (floor && Y[i] > H - r) { Y[i] = H - r; hy = 1; }
      const ux = VX[i], uy = VY[i];
      let vx = (X[i] - PX[i]) / h, vy = (Y[i] - PY[i]) / h;
      if (hx && ux * hx > 0) {
        vx = Math.abs(ux) > tap ? -e * ux : 0;
        vy -= Math.sign(vy) * Math.min(Math.abs(vy), WALL_GRIP * Math.abs(ux));
      }
      if (hy && uy * hy > 0) {
        vy = Math.abs(uy) > tap ? -e * uy : 0;
        vx -= Math.sign(vx) * Math.min(Math.abs(vx), WALL_GRIP * Math.abs(uy));
      }
      const touching = CON[i] || hx || hy;
      if (!growing && touching && vx * vx + vy * vy < rest * rest) { vx = 0; vy = 0; }   // resting: stays put
      if (touching) SPIN[i] *= 0.9;
      VX[i] = vx;
      VY[i] = vy;
      const s = vx * vx + vy * vy;
      if (s > top) top = s;
    }
    maxSpeed = Math.sqrt(top);
  }

  // drop the ones that have fallen out of the bottom (keeping the rest in order)
  function cull() {
    const lim = H + HALF * L + 2;
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (Y[i] > lim) continue;
      if (k !== i) {
        X[k] = X[i]; Y[k] = Y[i]; PX[k] = PX[i]; PY[k] = PY[i];
        VX[k] = VX[i]; VY[k] = VY[i]; ANG[k] = ANG[i]; SPIN[k] = SPIN[i]; AGE[k] = AGE[i];
      }
      k++;
    }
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
      calm = maxSpeed < 0.05 * U ? calm + frameDt : 0;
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

  let last = 0, paused = false;
  // each frame is cut into even steps no longer than STEP, so the motion is smooth at 60, 120 or 144 Hz
  // (fixed steps juddered at 120 Hz, landing 1, 2, 1, 2 a frame)
  function advance(dt) {
    frameDt = dt;
    direct();
    const k = Math.max(1, Math.ceil(dt / STEP - 1e-6));
    for (let i = 0; i < k; i++) step(dt / k);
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
