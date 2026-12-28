// The crowd of eyes, following the cursor.
//   move   -> they watch you and part a little; the long ones curl round you and squash the rest out of shape
//   press  -> everyone near does a big fat blink
//   still  -> they lose interest and look about
// Shapes are in eyes.js, traced from the original drawing.

// ---- things to play with ----
const FPS = 12;           // drawings a second
const PART = 75;          // how far eyes shuffle out of your way
const REACH = 135;        // how far away they start shuffling
const CURSOR = 72;        // size of the dent you make
const GAP = 6;            // black between eyes
const SQUISH = 0.32;      // most an eye can be dented, as a share of its thickness. Never flattens past this.
const SMOOTH = 3;         // rounds the dents off. Higher = cleaner edges
const KEEP = 0.8;         // how close two middles can get, as a share of where they started
const HOLD = 0.72;        // most an eye gives up to a neighbour, as a share of the way to its middle
const FIRM = 0.16;        // how hard they spring back to shape. Lower = floppier
const DAMP = 0.80;        // higher = wobbles for longer
const BEND = 0.85;        // how far the long eyes curl round you
const WRIGGLE = 0.38;     // how much they bend on their own
const STIFF = [43];       // the wedge in the corner has no room to bend
const STRETCH = 0.16;     // how much the round ones pull towards what they're looking at
const SHOVE = 0.42;       // how much a squashed eye passes the push on
const DRIFT = 2.2;        // never quite still
const BLINK = 0.6;        // height of the shut drawing (fat)
const INSIDE = 0.66;      // how far pupils go before the edge. 1 = they bite out of it
const BITERS = [1, 3, 5, 8, 12, 16, 18, 28, 33, 40, 43, 47, 50];   // these bit the edge in the drawing, so they still can
const RIPPLE = 170;       // the look spreads this far per drawing
const JUMP = 16;          // pupil moves bigger than this are a jump, not a follow
const BOIL = 1.1;         // line wobble
const BORED = 3;          // seconds of stillness
const BODY = '#E3E3FD', SHADE = '#BEBFFA', INK = '#000', GLINT = '#fff';

const ART = 650, WALL = 24, STEPS = 5;
let crowd, pairs, keep, cur = { x: 325, y: 325 }, prev = cur, trail = [], movedAt = -1e9, awake = false, here = 0;
let idle = { x: 325, y: 325 }, nextIdle = 0;

function setup() {
  createCanvas(windowWidth, windowHeight);
  frameRate(FPS);
  noiseSeed(4);
  crowd = EYES.map((d, i) => {
    const n = d.p.length, cx = d.p.reduce((s, q) => s + q[0], 0) / n, cy = d.p.reduce((s, q) => s + q[1], 0) / n;
    const rest = d.p.map(([x, y]) => [x - cx, y - cy]);
    const xs = rest.map(q => q[0]), ys = rest.map(q => q[1]);
    // long axis of the eye, and how bendy it is (0 = round, 1 = long)
    let xx = 0, yy = 0, xy = 0;
    for (const [x, y] of rest) { xx += x * x; yy += y * y; xy += x * y; }
    const ax = 0.5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(ax), uy = Math.sin(ax);
    const long = max(rest.map(([x, y]) => abs(x * ux + y * uy))), wide = max(rest.map(([x, y]) => abs(-x * uy + y * ux)));
    return {
      ux, uy, long, core: core(rest, ux, uy, long, wide, [d.c[0] - cx, d.c[1] - cy]), bendy: STIFF.includes(d.id) ? 0 : constrain((long / wide - 1.2) / 0.6, 0, 1), curl: 0, curlV: 0, pull: 0, pullV: 0, pullDir: 0,
      ...d, i, n, rest, hx: cx, hy: cy, x: cx, y: cy, rot: 0,
      eyeAt: [d.c[0] - cx, d.c[1] - cy],                      // where the pupil swings from
      w: (max(xs) - min(xs)) / 2, h: (max(ys) - min(ys)) / 2, far: max(rest.map(q => Math.hypot(...q))),
      pts: d.p.map(([x, y]) => ({ x, y, vx: 0, vy: 0 })),
      gaze: [...d.rest], to: null, smear: 1, dir: 0, lid: 1, shut: 0,
      blinkAt: floor(random(10, 150)), late: floor(random(0, 1.7)), ph: random(TWO_PI),
    };
  });
  for (const e of crowd) e.near = crowd.filter(b => b !== e && dist(e.hx, e.hy, b.hx, b.hy) < e.far + b.far + 90);
  keep = [];
  crowd.forEach((a, i) => crowd.slice(i + 1).forEach(b => { if (a.near.includes(b)) keep.push({ a, b, rest: min(closest(mids(a), mids(b)).d, (a.thick + b.thick) * 1.05) }); }));
  pairs = [];
  for (const a of crowd) for (const b of crowd) if (a !== b && dist(a.hx, a.hy, b.hx, b.hy) < a.far + b.far + 90) pairs.push([a, b]);
  addEventListener('pointermove', track, { passive: true });
  addEventListener('pointerdown', e => { track(e); flinch(); });
  document.addEventListener('pointerleave', () => { movedAt = -1e9; });
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
function keyPressed() { if (key === 's' || key === 'S') saveCanvas('eyes', 'png'); }

// room to leave for a page's own buttons: set window.PAD = { top, bottom } in pixels before this file loads
const PAD = window.PAD || { top: 0, bottom: 0 };
const zoom = () => min(width, height - PAD.top - PAD.bottom) / ART, midY = () => (height + PAD.top - PAD.bottom) / 2;
function track(e) {
  cur = { x: (e.clientX - width / 2) / zoom() + ART / 2, y: (e.clientY - midY()) / zoom() + ART / 2 };
  movedAt = millis(); awake = true;
}
function flinch() {
  for (const e of crowd) {
    const d = dist(cur.x, cur.y, e.x, e.y);
    if (d < 190) e.shut = 3 + floor((190 - d) / 50);
    const k = 9 * Math.exp(-sq(d / 130));
    for (const p of e.pts) { p.vx += ((e.x - cur.x) / (d || 1)) * k; p.vy += ((e.y - cur.y) / (d || 1)) * k; }
  }
}

function draw() {
  const bored = !awake || millis() - movedAt > BORED * 1000;
  if (bored && frameCount > nextIdle) {
    idle = { x: random(-100, 750), y: random(-100, 750) };
    nextIdle = frameCount + floor(random(12, 30));
  }
  trail.unshift(bored ? idle : cur); trail.length = min(trail.length, 12);

  for (let s = 1; s <= STEPS; s++) {
    here = lerp(here, awake && millis() - movedAt < 6000 ? 1 : 0, 0.08);   // the gap closes slowly once you stop
    step({ x: lerp(prev.x, cur.x, s / STEPS), y: lerp(prev.y, cur.y, s / STEPS) });
  }
  prev = cur;

  background(INK);
  translate(width / 2, midY());
  scale(zoom());
  translate(-ART / 2, -ART / 2);
  for (const e of crowd) { look(e); lid(e); shape(e); }
  untangle();
  for (const e of crowd) paint(e);
}

// ---- soft bodies ----
function step(m) {
  const t = frameCount / FPS;
  // right on the middle of an eye there's no gap to make, so everyone relaxes
  const on = max(crowd.map(e => 1 - dist(m.x, m.y, e.x, e.y) / e.thick)), room = here * (1 - 0.75 * constrain(on * 1.6, 0, 1));
  for (const e of crowd) {
    // shuffle away from the cursor
    const dx = e.hx - m.x, dy = e.hy - m.y, d = Math.hypot(dx, dy) || 1;
    const go = PART * room * Math.exp(-sq(d / REACH)) * min(1, d / (e.thick * 0.8));
    const tx = e.hx + (dx / d) * go + Math.sin(t * 1.3 + e.ph) * DRIFT, ty = e.hy + (dy / d) * go + Math.cos(t * 1.1 + e.ph * 2) * DRIFT;
    e.rot = Math.sin(t * 0.9 + e.ph * 3) * 0.02;
    const c = Math.cos(e.rot), s = Math.sin(e.rot);
    e.x = lerp(e.x, tx, 0.22); e.y = lerp(e.y, ty, 0.22);
    flex(e, m, room, t);
    e.goal = e.rest.map(q => warp(e, ...q)).map(([x, y]) => [e.x + x * c - y * s, e.y + x * s + y * c]);
    // the frame slides an eye back in rather than squashing it
    const gx = e.goal.map(g => g[0]), gy = e.goal.map(g => g[1]);
    const inX = max(0, WALL - min(gx)) - max(0, max(gx) - ART + WALL), inY = max(0, WALL - min(gy)) - max(0, max(gy) - ART + WALL);
    e.x += inX; e.y += inY;
    for (const g of e.goal) { g[0] += inX; g[1] += inY; }
    e.pts.forEach((p, k) => {
      p.vx = (p.vx + (e.goal[k][0] - p.x) * FIRM) * DAMP; p.vy = (p.vy + (e.goal[k][1] - p.y) * FIRM) * DAMP;
      p.x += p.vx; p.y += p.vy;
      const qx = p.x - m.x, qy = p.y - m.y, q = Math.hypot(qx, qy) || 1, r = CURSOR * room;
      if (q < r) { p.x += (qx / q) * (r - q) * 0.4; p.y += (qy / q) * (r - q) * 0.4; }
    });
    bounds(e);
  }
  for (let r = 0; r < 2; r++) for (const [a, b] of pairs) press(a, b);
  for (const e of crowd) settle(e);
  for (let r = 0; r < 3; r++) for (const q of keep) apart(q);
}

// Long eyes curl their ends round the cursor, round ones stretch towards it. Both on springs, so they overshoot.
function flex(e, m, room, t) {
  const at = here > 0.3 ? m : idle, dx = at.x - e.x, dy = at.y - e.y, d = Math.hypot(dx, dy) || 1, near = Math.exp(-sq(d / 190));
  const side = Math.tanh((-dx * e.uy + dy * e.ux) / 45);
  const curl = e.bendy * (side * BEND * (0.2 + 0.8 * near) * (0.4 + 0.6 * here) + WRIGGLE * Math.sin(t * 1.5 + e.ph));
  e.curlV = (e.curlV + (curl - e.curl) * 0.05) * 0.88; e.curl = constrain(e.curl + e.curlV, -0.85, 0.85);
  const pull = (1 - e.bendy) * STRETCH * (0.35 + 0.65 * near) * min(1, d / e.thick);
  e.pullV = (e.pullV + (pull - e.pull) * 0.06) * 0.87; e.pull += e.pullV;
  const a = Math.atan2(dy, dx) - e.pullDir; e.pullDir += Math.atan2(Math.sin(a * 2), Math.cos(a * 2)) * 0.5 * 0.12;
}

// Where a point of the resting eye ends up once it has bent and stretched. Pupils go through this too.
function warp(e, x, y) {
  if (e.bendy > 0) {
    const a = x * e.ux + y * e.uy;
    const b = (-x * e.uy + y * e.ux);
    const k = (abs(e.curl) < 0.001 ? 0.001 : e.curl) / e.long, s = Math.sin(k * a), c = Math.cos(k * a);
    const p = s / k - s * b, q = (1 - c) / k + c * b - (k * e.long * e.long) / 6;
    x = p * e.ux - q * e.uy; y = p * e.uy + q * e.ux;
  }
  const c = Math.cos(e.pullDir), s = Math.sin(e.pullDir), g = 1 + e.pull;
  const p = (x * c + y * s) * g, q = (-x * s + y * c) / g;
  return [p * c - q * s, p * s + q * c];
}

function bounds(e) {
  e.l = e.t = 1e9; e.r = e.b = -1e9;
  for (const p of e.pts) { if (p.x < e.l) e.l = p.x; if (p.x > e.r) e.r = p.x; if (p.y < e.t) e.t = p.y; if (p.y > e.b) e.b = p.y; }
}

// Two eyes' middles never get closer than KEEP of how far apart they were drawn: both shuffle back to make the room.
function mids(e) {
  const c = Math.cos(e.rot), s = Math.sin(e.rot);
  return e.core.filter((_, k) => k % 3 === 0).map(q => { const [x, y] = warp(e, ...q); return [e.x + x * c - y * s, e.y + x * s + y * c]; });
}
function closest(A, B) {
  let best = 1e9, v;
  for (const p of A) for (const q of B) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < best) { best = d; v = [p[0] - q[0], p[1] - q[1]]; } }
  return { d: best, v };
}
function apart({ a, b, rest }) {
  const { d, v } = closest(mids(a), mids(b)), short = rest * KEEP - d;
  if (short <= 0) return;
  const ux = v[0] / (d || 1), uy = v[1] / (d || 1);
  for (const [e, w] of [[a, 0.5], [b, -0.5]]) {
    // whoever is against the frame can't back off that way, so the other one does it all
    const o = e === a ? b : a, sg = Math.sign(w), stuck = q => (q === a ? 1 : -1) * ux * (q.x < 80 ? -1 : q.x > ART - 80 ? 1 : 0) > 0.3 || (q === a ? 1 : -1) * uy * (q.y < 80 ? -1 : q.y > ART - 80 ? 1 : 0) > 0.3;
    const share = stuck(e) ? (stuck(o) ? 0.5 : 0) : stuck(o) ? 1 : 0.5, x = ux * short * share * sg, y = uy * short * share * sg;
    e.x += x; e.y += y;
    for (const p of e.pts) { p.x += x; p.y += y; }
  }
}

// Any point of a that is inside b (or too close) gets pushed out, and b gives way by the same amount.
function press(a, b) {
  if (a.l > b.r + GAP || a.r < b.l - GAP || a.t > b.b + GAP || a.b < b.t - GAP) return;
  const give = (2 * a.thick) / (a.thick + b.thick);          // fat ones give way more than thin ones
  for (const p of a.pts) {
    if (p.x < b.l - GAP || p.x > b.r + GAP || p.y < b.t - GAP || p.y > b.b + GAP) continue;
    let best = 1e9, bx, by, bi, bj, inside = false;
    for (let i = 0, j = b.n - 1; i < b.n; j = i++) {
      const u = b.pts[j], v = b.pts[i], ex = v.x - u.x, ey = v.y - u.y;
      if ((u.y > p.y) !== (v.y > p.y) && p.x < (ex * (p.y - u.y)) / ey + u.x) inside = !inside;
      const k = constrain(((p.x - u.x) * ex + (p.y - u.y) * ey) / (ex * ex + ey * ey || 1), 0, 1);
      const x = u.x + ex * k, y = u.y + ey * k, d = sq(p.x - x) + sq(p.y - y);
      if (d < best) { best = d; bx = x; by = y; bi = v; bj = u; }
    }
    const d = Math.sqrt(best) || 0.01, over = inside ? d + GAP : GAP - d;
    if (over <= 0) continue;
    const f = ((inside ? -1 : 1) * min(over, 14) * 0.35) / d, nx = (p.x - bx) * f, ny = (p.y - by) * f;
    p.x += nx * give; p.y += ny * give;
    const back = 0.7 * (2 - give);
    bi.x -= nx * back; bi.y -= ny * back; bj.x -= nx * back; bj.y -= ny * back;
  }
}

// Spread dents along the edge so they stay round, cap them so nothing goes flat, keep inside the frame.
function settle(e) {
  const n = e.n, off = e.pts.map((p, k) => [p.x - e.goal[k][0], p.y - e.goal[k][1]]), most = e.thick * SQUISH;
  // being squashed on one side moves the whole eye over, which squashes the next one
  const sx = (off.reduce((s, o) => s + o[0], 0) / n) * SHOVE, sy = (off.reduce((s, o) => s + o[1], 0) / n) * SHOVE;
  e.x += sx; e.y += sy;
  e.goal.forEach((g, k) => { g[0] += sx; g[1] += sy; off[k][0] -= sx; off[k][1] -= sy; });
  for (let pass = 0; pass < SMOOTH; pass++) {
    const was = off.map(o => [...o]);
    for (let k = 0; k < n; k++) for (const i of [0, 1]) off[k][i] = (was[(k + n - 1) % n][i] + 2 * was[k][i] + was[(k + 1) % n][i]) / 4;
  }
  for (let k = 0; k < n; k++) {
    const a = off[(k + n - 1) % n], b = off[k], c = off[(k + 1) % n];
    let x = (a[0] + 2 * b[0] + c[0]) / 4, y = (a[1] + 2 * b[1] + c[1]) / 4;
    const d = Math.hypot(x, y);
    if (d > most * 0.5) { const s = most * (1 - 0.5 * Math.exp(1 - d / (most * 0.5))) / d; x *= s; y *= s; }
    const p = e.pts[k];
    p.x = constrain(e.goal[k][0] + x, WALL, ART - WALL); p.y = constrain(e.goal[k][1] + y, WALL, ART - WALL);
  }
}

// ---- looking ----
function look(e) {
  const ex = e.x + e.eyeAt[0], ey = e.y + e.eyeAt[1];
  const t = trail[min(trail.length - 1, floor(dist(cur.x, cur.y, ex, ey) / RIPPLE) + e.late)];
  const dx = t.x - ex, dy = t.y - ey, d = Math.hypot(dx, dy), k = (((Math.atan2(dy, dx) / TWO_PI) * 24) % 24 + 24) % 24, i = floor(k);
  const go = min(d, lerp(e.travel[i % 24], e.travel[(i + 1) % 24], k - i) * (BITERS.includes(e.id) ? 0.92 : INSIDE)), w = d ? [(dx / d) * go, (dy / d) * go] : [0, 0];
  e.smear = 1;
  if (e.to) { e.gaze = e.to; e.to = null; e.smear = 1.12; return; }
  const gx = w[0] - e.gaze[0], gy = w[1] - e.gaze[1], gap = Math.hypot(gx, gy);
  if (gap > JUMP) {
    e.dir = Math.atan2(gy, gx); e.smear = 1 + 0.35 * min(1, gap / 50); e.to = w;
    e.gaze = [e.gaze[0] + gx * 0.5, e.gaze[1] + gy * 0.5];
  } else e.gaze = [e.gaze[0] + gx * 0.75, e.gaze[1] + gy * 0.75];
}

function lid(e) {
  if (e.shut > 0) { e.shut--; e.lid = e.shut ? 0 : 0.6; return; }
  const f = frameCount - e.blinkAt;
  e.lid = f < 0 ? 1 : [0.45, 0, 0, 0.6, 1.12][f] ?? 1;
  if (f >= 5) e.blinkAt = frameCount + floor(random(30, 150));
}

// ---- drawing ----
// The outline as it will be drawn: soft body, plus the blink.
function shape(e) {
  const f = frameCount % 3, wob = (k, s) => (noise(k * 0.45, s * 7 + f * 31) - 0.5) * 2 * BOIL;
  bounds(e);
  const mx = (e.l + e.r) / 2, my = (e.t + e.b) / 2, w = (e.r - e.l) / 2, h = (e.b - e.t) / 2;

  // blink: the whole eye squashes to a fat round pill. Tall thin and leaning ones only dip.
  const least = max(BLINK, h > w * 1.7 ? 0.75 : 0, STIFF.includes(e.id) || (e.bendy > 0.3 && abs(e.ux * e.uy) > 0.2) ? 0.8 : 0, min(1, 24 / h)), sy = lerp(least, 1, e.lid), sx = 1 + (1 - min(1, sy)) * 0.08;
  // leaning eyes keep their own shape: a pill as wide as they lean would sit on the neighbours
  let area = 0;
  for (let k = 0, j = e.n - 1; k < e.n; j = k++) area += e.pts[j].x * e.pts[k].y - e.pts[k].x * e.pts[j].y;
  const puff = e.convex ? 0.8 * (1 - min(1, e.lid)) * constrain((abs(area) / 2 / (4 * w * h) - 0.66) / 0.1, 0, 1) : 0;
  const pts = e.pts.map((p, k) => {
    let x = (p.x - mx) * sx, y = (p.y - my) * sy;
    if (puff) { // a pill: round ends, flat-ish middle
      const a = Math.atan2(y / (h * sy), x / (w * sx)), R = min(w * sx, h * sy), rx = w * sx - R, ry = h * sy - R;
      x = lerp(x, Math.cos(a) * R + constrain(Math.cos(a) * 1.5, -1, 1) * rx, puff); y = lerp(y, Math.sin(a) * R + constrain(Math.sin(a) * 1.5, -1, 1) * ry, puff);
    }
    return { x: mx + x + wob(k, e.i), y: my + y + wob(k + 60, e.i) };
  });
  const c = Math.cos(e.rot), s = Math.sin(e.rot);
  const mids = e.core.map(q => warp(e, ...q)).map(([x, y]) => ({ x: mx + (e.x + x * c - y * s - mx) * sx, y: my + (e.y + x * s + y * c - my) * sy }));
  e.drawn = { pts, core: mids, n: e.n, thick: e.thick, mx, my, sy, wob };
}

// Last word before drawing: no outline sits on another one. Where two overlap they meet halfway.
// Each point of an edge can only back off towards its own eye's middle (its core), so nothing folds or spikes.
function untangle() {
  for (const e of crowd) bounds(e.drawn);
  const back = crowd.map(e => {
    const d = e.drawn, near = e.near.filter(b => !(d.l > b.drawn.r + GAP || d.r < b.drawn.l - GAP || d.t > b.drawn.b + GAP || d.b < b.drawn.t - GAP));
    let t = d.pts.map((p, k) => {
      const c = d.core[k], dx = c.x - p.x, dy = c.y - p.y, len = Math.hypot(dx, dy) || 1;
      let go = 0;
      for (const b of near) {
        const over = f => inside(b.drawn, p.x + dx * f, p.y + dy * f) + GAP > f * len;
        if (!over(go)) continue;
        let lo = go, hi = HOLD;
        if (over(hi)) { go = hi; continue; }
        for (let q = 0; q < 7; q++) { const m = (lo + hi) / 2; if (over(m)) lo = m; else hi = m; }
        go = hi;
      }
      return go;
    });
    const n = d.n, need = t;
    for (let q = 0; q < 5; q++) t = t.map((v, k) => max(need[k], (t[(k + n - 1) % n] + 2 * v + t[(k + 1) % n]) / 4));   // ease the dent into the edge around it
    return t;
  });
  crowd.forEach((e, i) => e.drawn.pts.forEach((p, k) => { const c = e.drawn.core[k]; p.x += (c.x - p.x) * back[i][k]; p.y += (c.y - p.y) * back[i][k]; }));
}

// How deep a point is inside an outline (minus = how far outside).
function inside(b, x, y) {
  if (x < b.l - 20 || x > b.r + 20 || y < b.t - 20 || y > b.b + 20) return -20;
  let best = 1e9, hit = false;
  for (let i = 0, j = b.n - 1; i < b.n; j = i++) {
    const u = b.pts[j], v = b.pts[i], ex = v.x - u.x, ey = v.y - u.y;
    if ((u.y > y) !== (v.y > y) && x < (ex * (y - u.y)) / ey + u.x) hit = !hit;
    const k = constrain(((x - u.x) * ex + (y - u.y) * ey) / (ex * ex + ey * ey || 1), 0, 1);
    best = min(best, sq(x - u.x - ex * k) + sq(y - u.y - ey * k));
  }
  return Math.sqrt(best) * (hit ? 1 : -1);
}

// The core of an eye: a dot in the middle of round ones, a line down the middle of long ones.
function core(rest, ux, uy, long, wide, dot) {
  if (long / wide < 1.35) return rest.map(() => dot);
  const ab = rest.map(([x, y]) => [x * ux + y * uy, -x * uy + y * ux]), lo = min(ab.map(q => q[0])), hi = max(ab.map(q => q[0])), n = ab.length;
  const midAt = a => {
    const bs = [];
    for (let k = 0; k < n; k++) { const p = ab[k], q = ab[(k + 1) % n]; if ((p[0] > a) !== (q[0] > a)) bs.push(lerp(p[1], q[1], (a - p[0]) / (q[0] - p[0]))); }
    return (min(bs) + max(bs)) / 2;
  };
  return ab.map(([a]) => { const c = constrain(a, lo + wide * 0.8, hi - wide * 0.8), b = midAt(c); return [c * ux - b * uy, c * uy + b * ux]; });
}

function paint(e) {
  const c = drawingContext, { mx, my, sy, wob } = e.drawn, pts = e.drawn.pts.map(p => [p.x, p.y]);
  const body = ring(pts);

  c.lineJoin = 'round'; c.lineWidth = GAP; c.strokeStyle = INK; c.stroke(body);
  c.save();
  c.fillStyle = SHADE; c.fill(body);
  c.clip(body);
  const off = min(15, e.thick * 0.2);
  c.fillStyle = BODY; c.fill(ring(pts.map(([x, y]) => [x - off, y - off * 0.15])));

  // pupil: pushed about with the body, squashed to a fat bar when shut
  const at = [e.eyeAt[0] + e.gaze[0], e.eyeAt[1] + e.gaze[1]], mid = warp(e, ...at);
  let px = e.x + mid[0], py = e.y + mid[1];
  const shut = 1 - min(1, e.lid), ca = Math.cos(e.dir), sa = Math.sin(e.dir);
  px = lerp(px, lerp(px, mx, 0.4), shut); py = lerp(my + (py - my) * sy, my, shut * 0.7);
  const py2 = lerp(1, max(0.42, 7 / max(...e.pupil.map(q => q[1]))), shut), px2 = 1 + shut * 0.12;
  c.fillStyle = INK;
  const pup = ring(e.pupil.map(([x, y], k) => {
    [x, y] = warp(e, at[0] + x, at[1] + y); x -= mid[0]; y -= mid[1];
    x *= px2; y *= min(1, py2);
    const u = (x * ca + y * sa) * e.smear, v = (-x * sa + y * ca) / Math.sqrt(e.smear);
    return [px + u * ca - v * sa + wob(k, e.i + 40) * 0.7, py + u * sa + v * ca + wob(k + 60, e.i + 40) * 0.7];
  }));
  c.fill(pup); c.lineWidth = 5; c.stroke(pup);          // the stroke swallows hairlines of white at the edge
  if (shut < 0.5) {
    const [ox, oy, a, b, r] = e.glint, tip = warp(e, at[0] + ox, at[1] + oy), gx = tip[0] - mid[0], gy = tip[1] - mid[1];
    c.fillStyle = GLINT; c.beginPath(); c.ellipse(px + gx, py + gy * py2, a, b, r, 0, TWO_PI); c.fill();
  }
  c.restore();
}

function ring(p) {                           // smooth closed curve through the points
  const q = new Path2D(), n = p.length, m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  q.moveTo(...m(p[n - 1], p[0]));
  for (let i = 0; i < n; i++) q.quadraticCurveTo(...p[i], ...m(p[i], p[(i + 1) % n]));
  q.closePath();
  return q;
}
