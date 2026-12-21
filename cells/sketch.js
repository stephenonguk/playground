// Cell Cut: press and drag across a cell to slice it. Each piece rounds off and
// grows back to its parent's size. Cells drift, wobble and bounce off one another.
// R starts again. ?preview cuts by itself (the Playground's front-page tile).

const GROUND = '#04050F';                 // near-black navy
// two lights on matte clay: blue-violet from the top left, hot pink from the bottom right
const COOL = '#4B2BFF', MID = '#C12FFF', WARM = '#FF2BD2', HOT = '#FF62AC';
const SHADE = 'rgba(5, 4, 34, ';          // what the forms fall away into at their edges
const TONES = [-0.45, -0.15, 0.15, 0.45]; // how far each cell leans blue (-) or pink (+)
const DEPTH = 0.2;                        // how much bigger the nearest cells are drawn than the farthest
const DIM = 0.12;                         // how far the farthest cells sink into the dark, 0 to 1
const SHADOW = 0.5;                       // strength of the shadow a near cell casts on the ones behind
const ROUGH = 0.3;                        // rough clay surface on the cells, 0 to 1
const GRAIN = 0.14;                       // film grain over everything, 0 to 1
const SHINE = 0.42;      // strength of the soft highlight on the pink side, 0 to 1
const STIFF = 0.15;      // how quickly a cell eases back to its shape
const PULL = 0.002;      // how hard the cluster is pulled to the middle
const DRIFT = 0.08;      // how hard each cell wanders on its own
const WOBBLE = 0.035;    // how much the outline breathes, as a share of its size
const REBOUND = 0.8;     // bounce: 0 = cells stop dead when they meet, 1 = full bounce
const KICK = 2.5;        // how hard the two halves fly apart when cut, px per step
const SWELL = 0.16;      // how much the halves puff up as they part
const RIPPLE = 1.6;      // how hard the pulse from a cut shoves the cells around it, px per step
const RIPPLE_SPEED = 900; // how fast that pulse travels outward, px per second
const RIPPLE_REACH = 0.45; // how far it travels, as a share of the window
const SIZES = [0.4, 1.25]; // a cut piece grows to somewhere in this range of its parent's size
const ODD = 0.2;         // how far a piece's shape may stray from a circle: ovals, eggs, soft triangles
const GROW = 1.5;        // how fast a cut piece grows back, per second
const ROOM = 1.0;        // how much of its round size a cut cell keeps clear: lower packs them into flat sides
const FILL = 0.4;        // most of the screen the cells may cover; past this they all get smaller
const MIN_PIECE = 90;    // smallest piece a cut can make, px²
const MAX_CELLS = 110;

const PREVIEW = location.search.includes('preview');

let GAP = 12;            // black space kept between cells, px (set from the window size)
let cells, blade, owed, clock, pulses, auto, rest;

function setup() {
  createCanvas(windowWidth, windowHeight);
  reset();
}

function reset() {
  const s = min(width / 1124, height / 814);
  GAP = constrain(11 * s, 5, 16);
  cells = DRAWING.map(d => {
    const pts = [];
    for (let i = 0; i < d.length; i += 2) {
      pts.push({ x: width / 2 + (d[i] - 562) * s, y: height / 2 + (d[i + 1] - 407) * s });
    }
    const smooth = soften(pts);
    return makeCell(smooth, abs(area(smooth)));
  });
  paintCells();
  blade = null;
  owed = 0;
  clock = 0;
  pulses = [];
  auto = null;
  rest = 50;
}

// give each cell the tone its nearest neighbours use least, so pink and blue cells mix
function paintCells() {
  const mids = cells.map(c => centroid(c.p)), used = TONES.map(() => 0);
  cells.forEach((c, i) => {
    const near = cells.map((o, j) => j).filter(j => j < i)
      .sort((a, b) => dist(mids[i].x, mids[i].y, mids[a].x, mids[a].y) - dist(mids[i].x, mids[i].y, mids[b].x, mids[b].y))
      .slice(0, 4);
    let best = 0, low = Infinity;
    TONES.forEach((tone, k) => {
      const score = near.filter(j => cells[j].tone === tone).length * 10 + used[k];
      if (score < low) { low = score; best = k; }
    });
    used[best]++;
    c.tone = TONES[best];
  });
}

// ---------- a cell: outline points, the shape it wants to be, and the size it wants to be ----------

function makeCell(pts, goal, vx = 0, vy = 0) {
  const c = centroid(pts);
  return {
    p: pts.map(q => ({ x: q.x, y: q.y })),
    rest: pts.map(q => ({ x: q.x - c.x, y: q.y - c.y })),
    goal, vx, vy, jx: 0, jy: 0,
    tone: 0, z: random(), heal: 0, pop: 0, cut: null, round: false, seed: random(1000)
  };
}

function area(p) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j].x * p[i].y - p[i].x * p[j].y;
  return a / 2;
}

function centroid(p) {
  let x = 0, y = 0;
  for (const q of p) { x += q.x; y += q.y; }
  return { x: x / p.length, y: y / p.length };
}

function inside(p, x, y) {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i].y > y) !== (p[j].y > y) &&
        x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) hit = !hit;
  }
  return hit;
}

// n points spaced evenly round a closed outline
function resample(p, n) {
  const len = p.map((a, i) => { const b = p[(i + 1) % p.length]; return Math.hypot(b.x - a.x, b.y - a.y); });
  const step = len.reduce((a, b) => a + b, 0) / n;
  const out = [];
  let i = 0, before = 0;
  for (let k = 0; k < n; k++) {
    while (i < p.length - 1 && before + len[i] < k * step) before += len[i++];
    const t = len[i] ? (k * step - before) / len[i] : 0, a = p[i], b = p[(i + 1) % p.length];
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

// a softer copy of an outline: each pass pulls every point toward its two neighbours
function rounded(pts, passes) {
  let p = pts;
  const n = p.length;
  for (let pass = 0; pass < passes; pass++) {
    p = p.map((q, i) => {
      const a = p[(i + n - 1) % n], b = p[(i + 1) % n];
      return { x: (q.x * 2 + a.x + b.x) / 4, y: (q.y * 2 + a.y + b.y) / 4 };
    });
  }
  return p;
}

// take the brush roughness off a traced outline, keeping its size
function soften(pts) {
  const was = abs(area(pts)), n = constrain(round(sqrt(was) * 0.3), 20, 64);
  const p = resample(pts, n);
  for (let pass = 0; pass < 3; pass++) {
    const old = p.map(q => ({ x: q.x, y: q.y }));
    for (let i = 0; i < n; i++) {
      const a = old[(i + n - 1) % n], b = old[(i + 1) % n];
      p[i].x = (old[i].x * 2 + a.x + b.x) / 4;
      p[i].y = (old[i].y * 2 + a.y + b.y) / 4;
    }
  }
  const c = centroid(p), s = sqrt(was / abs(area(p)));
  return p.map(q => ({ x: c.x + (q.x - c.x) * s, y: c.y + (q.y - c.y) * s }));
}

// ---------- cutting ----------

// move the blade from a to b through one cell; returns the two pieces if it came out the far side
function slice(c, a, b) {
  const p = c.p, n = p.length, dx = b.x - a.x, dy = b.y - a.y, hits = [];
  for (let i = 0; i < n; i++) {
    const q = p[i], r = p[(i + 1) % n], ex = r.x - q.x, ey = r.y - q.y, den = dx * ey - dy * ex;
    if (!den) continue;
    const t = ((q.x - a.x) * ey - (q.y - a.y) * ex) / den, u = ((q.x - a.x) * dy - (q.y - a.y) * dx) / den;
    if (t >= 0 && t < 1 && u >= 0 && u < 1) hits.push({ t, edge: i, x: a.x + dx * t, y: a.y + dy * t });
  }
  hits.sort((m, k) => m.t - k.t);
  let isIn = inside(p, a.x, a.y);
  if (!isIn) c.cut = null;
  for (const h of hits) {
    if (isIn && c.cut) {
      const two = divide(c, c.cut, h);
      c.cut = null;
      if (two) return { two, t: h.t };
    } else if (!isIn) {
      c.cut = { edge: h.edge, path: [{ x: h.x, y: h.y }] };
    }
    isIn = !isIn;
  }
  if (isIn && c.cut) c.cut.path.push({ x: b.x, y: b.y });
  else c.cut = null;
  return null;
}

function divide(c, cut, out) {
  const n = c.p.length, path = [...cut.path, { x: out.x, y: out.y }];
  if (cut.edge === out.edge || cells.length >= MAX_CELLS) return null;
  const walk = (from, to) => {
    const side = [];
    for (let k = (from + 1) % n; ; k = (k + 1) % n) { side.push(c.p[k]); if (k === to) return side; }
  };
  const polys = [
    [...path, ...walk(out.edge, cut.edge)],
    [...path.slice().reverse(), ...walk(cut.edge, out.edge)]
  ];
  if (polys.some(q => abs(area(q)) < MIN_PIECE)) return null;
  // a pulse goes out from the middle of the cut
  const at = path[path.length >> 1];
  pulses.push({ x: at.x, y: at.y, age: 0 });
  // open the cut: each half steps back 2 px and is kicked off at right angles to the cut
  const s = path[0], e = path[path.length - 1], L = Math.hypot(e.x - s.x, e.y - s.y) || 1;
  let nx = -(e.y - s.y) / L, ny = (e.x - s.x) / L;
  const m = centroid(polys[0]), o = centroid(polys[1]);
  if ((m.x - o.x) * nx + (m.y - o.y) * ny < 0) { nx = -nx; ny = -ny; }
  return polys.map((q, i) => {
    const way = i ? -1 : 1, count = constrain(round(sqrt(c.goal) * 0.3), 20, 64);
    // take the corners off the cut edge at once, so a piece is never angular
    const pts = rounded(resample(q, count), 9).map(v => ({ x: v.x + nx * way * 2, y: v.y + ny * way * 2 }));
    const piece = makeCell(pts, c.goal * random(SIZES[0], SIZES[1]), c.vx + nx * way * KICK, c.vy + ny * way * KICK);
    piece.tone = c.tone;                       // pieces keep their parent's tone
    // its own shape to settle into: an oval part and a three-sided part, each turned at random
    piece.form = { oval: random(0.3, 1) * ODD, ovalTurn: random(TWO_PI), tri: random(0, 0.5) * ODD, triTurn: random(TWO_PI) };
    piece.z = constrain(c.z + random(-0.3, 0.3), 0, 1);   // near its parent's depth, not on it
    piece.heal = 1;
    piece.pop = 1;
    piece.born = true;                         // its own pulse passes it by
    piece.round = true;
    return piece;
  });
}

function moveBlade(x, y) {
  const from = blade, to = { x, y };
  blade = to;
  if (!from || (from.x === x && from.y === y)) return;
  const queue = cells.map(c => ({ c, a: from })), next = [];
  while (queue.length) {
    const { c, a } = queue.shift(), done = slice(c, a, to);
    if (!done) { next.push(c); continue; }
    // carry the rest of the stroke on through both pieces, from just past the exit
    const t = min(1, done.t + 0.001), on = { x: a.x + (to.x - a.x) * t, y: a.y + (to.y - a.y) * t };
    for (const piece of done.two) queue.push({ c: piece, a: on });
  }
  cells = next;
}

function lift() {
  blade = null;
  for (const c of cells) c.cut = null;
}

function mousePressed() { blade = { x: mouseX, y: mouseY }; return false; }
function mouseDragged() { moveBlade(mouseX, mouseY); return false; }
function mouseReleased() { lift(); }
function keyPressed() { if (key === 'r' || key === 'R') reset(); }

function windowResized() {
  const dx = (windowWidth - width) / 2, dy = (windowHeight - height) / 2;
  resizeCanvas(windowWidth, windowHeight);
  for (const c of cells) for (const q of c.p) { q.x += dx; q.y += dy; }
}

// ---------- moving, growing and bouncing ----------

function step(dt) {
  clock += dt;
  const total = cells.reduce((s, c) => s + c.goal, 0), shrink = min(1, width * height * FILL / total);
  ripple(dt);
  for (const c of cells) {
    if (c.cut) continue;                       // a cell holds still while the blade is in it
    grow(c, c.goal * shrink, dt);
    c.pop *= exp(-dt * 5);
    // wander: a slow push that keeps changing, so nothing ever comes to rest
    c.vx = (c.vx + (noise(c.seed, clock * 0.25) - 0.5) * DRIFT) * 0.985;
    c.vy = (c.vy + (noise(c.seed + 50, clock * 0.25) - 0.5) * DRIFT) * 0.985;
    const speed = Math.hypot(c.vx, c.vy);
    if (speed > 5) { c.vx *= 5 / speed; c.vy *= 5 / speed; }
    move(c);
  }
  for (let k = 0; k < 3; k++) {
    measure();
    shove();
    collide();
  }
  bounce();
}

// each cut sends a ring outward: as it passes a cell, the cell is shoved away from the cut
// and puffs up a little, weaker the further the ring has gone
function ripple(dt) {
  const reach = Math.hypot(width, height) * RIPPLE_REACH;
  for (const w of pulses) {
    const from = w.age * RIPPLE_SPEED, to = (w.age += dt) * RIPPLE_SPEED;
    for (const c of cells) {
      if (c.cut || c.born) continue;
      const m = centroid(c.p), dx = m.x - w.x, dy = m.y - w.y, d = Math.hypot(dx, dy);
      if (d < from || d >= to || d > reach) continue;
      const power = (1 - d / reach) ** 2;
      c.vx += dx / (d || 1) * RIPPLE * power;
      c.vy += dy / (d || 1) * RIPPLE * power;
      c.pop = max(c.pop, 0.5 * power);
    }
  }
  for (const c of cells) c.born = false;
  pulses = pulses.filter(w => w.age * RIPPLE_SPEED < reach);
}

function grow(c, goal, dt) {
  const r = c.rest, n = r.length, was = abs(area(r));
  // a fresh piece rounds off into its own blob shape in about a second
  if (c.heal > 0.02) {
    const R = sqrt(was / PI), dir = area(r) > 0 ? 1 : -1, k = 1 - exp(-dt * 9 * c.heal);
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) {
      const a = atan2(r[i].y, r[i].x) - dir * TWO_PI * i / n;
      sx += cos(a); sy += sin(a);
    }
    const turn = atan2(sy, sx);
    for (let i = 0; i < n; i++) {
      const a = turn + dir * TWO_PI * i / n, f = c.form;
      const far = R * (1 + f.oval * cos(2 * a + f.ovalTurn) + f.tri * cos(3 * a + f.triTurn));
      r[i].x += (far * cos(a) - r[i].x) * k;
      r[i].y += (far * sin(a) - r[i].y) * k;
    }
    c.heal *= exp(-dt * 3);
  }
  const want = was + (goal - was) * (1 - exp(-dt * GROW)), s = sqrt(want / max(1, abs(area(r))));
  for (const q of r) { q.x *= s; q.y *= s; }
}

function move(c) {
  const mid = centroid(c.p), n = c.p.length;
  let rs = 0, rc = 0;
  for (let i = 0; i < n; i++) {
    const x = c.p[i].x - mid.x, y = c.p[i].y - mid.y, r = c.rest[i];
    rc += r.x * x + r.y * y;
    rs += r.x * y - r.y * x;
  }
  const L = Math.hypot(rs, rc) || 1;
  rc /= L; rs /= L;
  // how far each point has been pushed off the shape the cell wants; the shape itself
  // breathes, with two slow waves running round the outline in opposite directions
  const off = c.p.map((q, i) => {
    const r = c.rest[i], a = TWO_PI * i / n;
    const w = 1 + WOBBLE * (Math.sin(a * 2 + clock * 1.1 + c.seed) + Math.sin(a * 3 - clock * 0.8 + c.seed * 1.7)) + SWELL * c.pop;
    return { x: q.x - (mid.x + (r.x * rc - r.y * rs) * w), y: q.y - (mid.y + (r.x * rs + r.y * rc) * w) };
  });
  // a cell crushed inside out (pinned against a wall, say) snaps straight back to its shape
  const keep = area(c.p) * area(c.rest) > 0 ? 1 - STIFF : 0;
  const gx = c.vx + (width / 2 - mid.x) * PULL, gy = c.vy + (height / 2 - mid.y) * PULL;
  for (let i = 0; i < n; i++) {
    const q = c.p[i], o = off[i], a = off[(i + n - 1) % n], b = off[(i + 1) % n];
    // ease back to the shape, and even the push out along the skin so it never crinkles
    const x = q.x - o.x + (o.x + (a.x + b.x) / 2) / 2 * keep + gx;
    const y = q.y - o.y + (o.y + (a.y + b.y) / 2) / 2 * keep + gy;
    q.x = constrain(x, GAP, width - GAP);
    q.y = constrain(y, GAP, height - GAP);
    c.jx += q.x - x;                            // the walls bounce cells too
    c.jy += q.y - y;
  }
}

function measure() {
  for (const c of cells) {
    c.x0 = c.y0 = Infinity; c.x1 = c.y1 = -Infinity;
    let x = 0, y = 0;
    for (const q of c.p) {
      x += q.x; y += q.y;
      if (q.x < c.x0) c.x0 = q.x;
      if (q.x > c.x1) c.x1 = q.x;
      if (q.y < c.y0) c.y0 = q.y;
      if (q.y > c.y1) c.y1 = q.y;
    }
    c.mid = { x: x / c.p.length, y: y / c.p.length };
    c.r = sqrt(abs(area(c.rest)) / PI);
  }
}

function slide(c, x, y) {
  if (c.cut) return;
  for (const q of c.p) { q.x += x; q.y += y; }
  c.jx += x * c.p.length;
  c.jy += y * c.p.length;
}

// push whole cells apart before fitting the outlines together: cut cells like circles, which
// spreads the pressure through the pile, and any cell whose middle has ended up inside another
function shove() {
  for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
    const a = cells[i], b = cells[j];
    if (a.x0 > b.x1 + GAP || b.x0 > a.x1 + GAP || a.y0 > b.y1 + GAP || b.y0 > a.y1 + GAP) continue;
    const dx = b.mid.x - a.mid.x, dy = b.mid.y - a.mid.y, d = Math.hypot(dx, dy) || 1;
    let push = 0;
    if (a.round && b.round) push = max(0, (a.r + b.r) * ROOM + GAP - d) * 0.2;
    if (inside(a.p, b.mid.x, b.mid.y) || inside(b.p, a.mid.x, a.mid.y)) push = max(push, 2);
    if (!push) continue;
    slide(a, -dx / d * push, -dy / d * push);
    slide(b, dx / d * push, dy / d * push);
  }
}

// push every outline point out of its neighbours, leaving GAP between them
function collide() {
  for (const a of cells) for (const b of cells) {
    if (a === b || a.x0 > b.x1 + GAP || b.x0 > a.x1 + GAP || a.y0 > b.y1 + GAP || b.y0 > a.y1 + GAP) continue;
    for (const q of a.p) {
      if (q.x < b.x0 - GAP || q.x > b.x1 + GAP || q.y < b.y0 - GAP || q.y > b.y1 + GAP) continue;
      pushOut(q, a, b);
    }
  }
}

function pushOut(q, a, b) {
  const p = b.p, n = p.length;
  let best = Infinity, bx = 0, by = 0, bi = 0, bj = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ex = p[i].x - p[j].x, ey = p[i].y - p[j].y;
    let t = ((q.x - p[j].x) * ex + (q.y - p[j].y) * ey) / (ex * ex + ey * ey || 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const x = p[j].x + ex * t, y = p[j].y + ey * t, d = (q.x - x) ** 2 + (q.y - y) ** 2;
    if (d < best) { best = d; bx = x; by = y; bi = i; bj = j; }
  }
  const isIn = inside(p, q.x, q.y), d = sqrt(best);
  if (!isIn && d >= GAP) return;
  if (d < 1e-4) return;
  const deep = isIn ? GAP + d : GAP - d, way = isIn ? -1 : 1;
  const nx = way * (q.x - bx) / d, ny = way * (q.y - by) / d;
  const amount = min(deep, 12) * 0.35;
  if (!a.cut) {
    q.x += nx * amount; q.y += ny * amount;
    a.jx += nx * amount; a.jy += ny * amount;
  }
  if (!b.cut) {
    for (const k of [bi, bj]) { p[k].x -= nx * amount; p[k].y -= ny * amount; }
    b.jx -= nx * amount * 2; b.jy -= ny * amount * 2;
  }
}

// everything that pushed a cell this step adds up to one direction: if the cell was
// travelling into it, turn that part of its speed around
function bounce() {
  for (const c of cells) {
    const L = Math.hypot(c.jx, c.jy);
    if (L > 1e-6 && !c.cut) {
      const nx = c.jx / L, ny = c.jy / L, into = c.vx * nx + c.vy * ny;
      if (into < 0) {
        c.vx -= (1 + REBOUND) * into * nx;
        c.vy -= (1 + REBOUND) * into * ny;
      }
    }
    c.jx = c.jy = 0;
  }
}

// ---------- the preview: a stroke straight across the cluster every second and a half ----------

function autoplay() {
  if (!auto) {
    if (--rest > 0) return;
    if (cells.length > 40) return reset();
    const a = random(TWO_PI), b = a + PI + random(-0.7, 0.7), R = min(width, height) * 0.46;
    auto = { x0: width / 2 + cos(a) * R, y0: height / 2 + sin(a) * R, x1: width / 2 + cos(b) * R, y1: height / 2 + sin(b) * R, i: 0 };
    blade = { x: auto.x0, y: auto.y0 };
  }
  const t = ++auto.i / 14;
  moveBlade(lerp(auto.x0, auto.x1, t), lerp(auto.y0, auto.y1, t));
  if (auto.i >= 14) {
    lift();
    auto = null;
    rest = 80;
  }
}

// ---------- drawing ----------

function draw() {
  owed = min(owed + deltaTime / 1000, 3 / 60);
  while (owed >= 1 / 60) {
    if (PREVIEW) autoplay();
    step(1 / 60);
    owed -= 1 / 60;
  }
  paint();
}

// how near a cell is, 0 far to 1 near. It never changes, so which cell is in front of
// which never changes either, and no shadow ever flips
function depth(c) {
  return c.z;
}

function paint() {
  background(GROUND);
  const g = drawingContext, lx = 0.76, ly = 0.65;      // the way the pink light travels from
  // far cells first, so near ones lap over them
  for (const c of [...cells].sort((a, b) => depth(a) - depth(b))) {
    // drawn a little softer than the physics outline, so no corner ever shows, and
    // bigger the nearer it is: the physics keeps cells apart, the drawing lets them overlap
    const z = depth(c), at = centroid(c.p), big = 1 - DEPTH / 2 + DEPTH * z + 0.06;
    const p = rounded(c.p, 2).map(q => ({ x: at.x + (q.x - at.x) * big, y: at.y + (q.y - at.y) * big }));
    const n = p.length, shape = new Path2D();
    shape.moveTo((p[n - 1].x + p[0].x) / 2, (p[n - 1].y + p[0].y) / 2);
    for (let i = 0; i < n; i++) {
      const b = p[(i + 1) % n];
      shape.quadraticCurveTo(p[i].x, p[i].y, (p[i].x + b.x) / 2, (p[i].y + b.y) / 2);
    }
    // size the lighting to the cell: half its extent along the light
    let x = 0, y = 0;
    for (const q of p) { x += q.x; y += q.y; }
    x /= n; y /= n;
    let r = 0, far = 0, near = Infinity;
    for (const q of p) {
      const d = Math.hypot(q.x - x, q.y - y);
      r = max(r, abs((q.x - x) * lx + (q.y - y) * ly));
      far = max(far, d);
      near = min(near, d);
    }
    // blue-violet into hot pink across the cell, slid one way or the other by its tone
    const slide = -c.tone * r * 1.1, ax = x + lx * slide, ay = y + ly * slide;
    const light = g.createLinearGradient(ax - lx * r * 1.25, ay - ly * r * 1.25, ax + lx * r * 1.25, ay + ly * r * 1.25);
    light.addColorStop(0, COOL);
    light.addColorStop(0.36, MID);
    light.addColorStop(0.62, WARM);
    light.addColorStop(1, HOT);
    // the shadow it casts on whatever is behind: the same shape, a little bigger, slid away from
    // the pink light and fading out at its edge (longer and softer the nearer the cell)
    const reach = 6 + 18 * z, cx = x - lx * reach, cy = y - ly * reach, grow = 1 + (14 + 22 * z) / near;
    // it has faded to nothing by the shape's nearest edge, so no edge of the shadow ever shows
    const cast = g.createRadialGradient(x, y, near * 0.5, x, y, near);   // in the shape's own space
    cast.addColorStop(0, `rgba(3, 2, 22, ${SHADOW})`);
    cast.addColorStop(0.5, `rgba(3, 2, 22, ${SHADOW * 0.7})`);
    cast.addColorStop(0.8, `rgba(3, 2, 22, ${SHADOW * 0.25})`);
    cast.addColorStop(1, 'rgba(3, 2, 22, 0)');
    g.save();
    g.translate(cx, cy);
    g.scale(grow, grow);
    g.translate(-x, -y);
    g.fillStyle = cast;
    g.fill(shape);
    g.restore();
    g.fillStyle = light;
    g.fill(shape);
    // a soft bloom where the pink light lands
    const bx = x + lx * r * 0.3, by = y + ly * r * 0.3;
    const bloom = g.createRadialGradient(bx, by, 0, bx, by, far * 0.9);
    bloom.addColorStop(0, `rgba(255, 150, 215, ${SHINE})`);
    bloom.addColorStop(1, 'rgba(255, 150, 215, 0)');
    g.fillStyle = bloom;
    g.fill(shape);
    // matte falloff: the form turns away into dark navy at its edges, deepest on the far side
    const sx = x + lx * far * 0.22, sy = y + ly * far * 0.22;
    const shade = g.createRadialGradient(sx, sy, far * 0.3, sx, sy, far * 1.3);
    // ... and farther cells sink into the dark all over
    const sink = (1 - z) * DIM;
    shade.addColorStop(0, SHADE + sink + ')');
    shade.addColorStop(0.55, SHADE + (sink + (1 - sink) * 0.1) + ')');
    shade.addColorStop(1, SHADE + (sink + (1 - sink) * 0.55) + ')');
    g.fillStyle = shade;
    g.fill(shape);
    // rough surface, pinned to the cell so it travels with it
    if (ROUGH) {
      const skin = roughSkin(g);
      skin.setTransform(new DOMMatrix().translate(x + c.seed, y + c.seed * 0.37));
      g.globalCompositeOperation = 'overlay';
      g.globalAlpha = ROUGH;
      g.fillStyle = skin;
      g.fill(shape);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }
  }
  // the slit opening behind the blade
  g.strokeStyle = GROUND;
  g.lineWidth = 4;
  g.lineCap = g.lineJoin = 'round';
  for (const c of cells) if (c.cut) {
    g.beginPath();
    for (const q of c.cut.path) g.lineTo(q.x, q.y);
    g.stroke();
  }
  grain(g);
}

// the rough skin: a tile of soft blotches with a finer pitting on top, which repeats without a seam
let skinTile;
function roughSkin(g) {
  if (skinTile) return skinTile;
  const N = 256, tile = document.createElement('canvas');
  tile.width = tile.height = N;
  const t = tile.getContext('2d'), img = t.createImageData(N, N);
  const layer = cellsAcross => {
    const v = Array.from({ length: cellsAcross * cellsAcross }, () => Math.random());
    return (px, py) => {
      const fx = px / N * cellsAcross, fy = py / N * cellsAcross, x0 = Math.floor(fx), y0 = Math.floor(fy);
      const u = fx - x0, w = fy - y0, su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w);
      const at = (i, j) => v[(j % cellsAcross) * cellsAcross + (i % cellsAcross)];
      return (at(x0, y0) * (1 - su) + at(x0 + 1, y0) * su) * (1 - sw) + (at(x0, y0 + 1) * (1 - su) + at(x0 + 1, y0 + 1) * su) * sw;
    };
  };
  const blotch = layer(10), lump = layer(28), pit = layer(90);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = 128 + (blotch(x, y) - 0.5) * 70 + (lump(x, y) - 0.5) * 90 + (pit(x, y) - 0.5) * 110, i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  t.putImageData(img, 0, 0);
  return skinTile = g.createPattern(tile, 'repeat');
}

// film grain: one small tile of noise, laid over the picture at a new offset 12 times a second
let grainTile;
function grain(g) {
  if (!GRAIN) return;
  if (!grainTile) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 256;
    const t = tile.getContext('2d'), img = t.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (Math.random() + Math.random() + Math.random() - 1.5) * 150;
      img.data[i] = v + (Math.random() - 0.5) * 30;
      img.data[i + 1] = v;
      img.data[i + 2] = v + (Math.random() - 0.5) * 30;
      img.data[i + 3] = 255;
    }
    t.putImageData(img, 0, 0);
    grainTile = g.createPattern(tile, 'repeat');
  }
  const k = floor(millis() / 83), ox = (k * 97) % 256, oy = (k * 181) % 256;
  g.save();
  g.resetTransform();                        // one grain per screen pixel, whatever the pixel density
  g.globalCompositeOperation = 'overlay';
  g.globalAlpha = GRAIN;
  g.translate(-ox, -oy);
  g.fillStyle = grainTile;
  g.fillRect(ox, oy, g.canvas.width, g.canvas.height);
  g.restore();
}
