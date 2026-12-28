// Cell Cut: press and drag across a cell to slice it. Each piece rounds off and
// grows back to its parent's size. Cells drift, wobble and bounce off one another.
// R starts again. ?preview cuts by itself (the Playground's front-page tile).

const GROUND = '#04050F';                 // near-black navy
// two lights on matte clay, and what is left where neither reaches
const KEY = '#FF2C9C';                    // hot pink, from the bottom right
const FILL_LIGHT = '#5A3CFF';             // blue-violet, from the top left
const AMBIENT = '#2A0C52';                // deep violet in the shade
const ROUND = 1.0;                        // how steeply each cell domes: 0 flat, 1 a full pebble
const TONES = [-0.45, -0.15, 0.15, 0.45]; // how far each cell leans blue (-) or pink (+)
const DEPTH = 0.2;                        // how much bigger the nearest cells are drawn than the farthest
const DIM = 0.12;                         // how far the farthest cells sink into the dark, 0 to 1
const SHADOW = 0.5;                       // strength of the shadow a near cell casts on the ones behind
const ROUGH = 0.07;                        // rough clay bumps in the surface, 0 to 1
const GRAIN = 0.07;                       // film grain on the cells, 0 to 1
const SHINE = 0.04;      // strength of the soft sheen where the pink light glances off, 0 to 1
const CALM = 0.3;        // how quickly the drawn outline follows the physics: lower is calmer but laggier
const STIFF = 0.15;      // how quickly a cell eases back to its shape
const PULL = 0.002;      // how hard the cluster is pulled to the middle
const DRIFT = 0.08;      // how hard each cell wanders on its own
const WOBBLE = 0.035;    // how much the outline breathes, as a share of its size
const HIT = 0.35;        // slowest approach, px per step, that counts as a hit and bounces
const REBOUND = 0.8;     // bounce: 0 = cells stop dead when they meet, 1 = full bounce
const MEANDER = 0.06;     // how far the cut wanders off the blade's line, as a share of the cell's size
const FPS = 12;            // the picture is held on twelve frames a second, like stop-motion; the physics runs smooth underneath
const BOIL_FPS = 3;        // how often the clay re-settles into new lumps: slower than the picture, so it is calm
const BOIL = 0.7;          // how much the clay shifts between frames, px: the hand-made wobble of claymation
const MARKS = 0;           // thumbprints where a cell gets pushed: off, he did not like them (1 turns them on)
const LUMPS = 0.18;          // big soft lumps in the clay that are different on every held frame: the stop-motion boil
const SPLOSH = 1;          // how much splosh flies off a cut: 1 is two or three blobs, 0 is none
const GAPE = 0.1;         // how wide the cut opens behind the blade, as a share of the cell's size (half-width)
const SWING = 0.028;      // how much the halves turn as they peel apart, radians per step at first
const KICK = 2.5;        // how hard the two halves fly apart when cut, px per step
const SWELL = 0.16;      // how much the halves puff up as they part
const RIPPLE = 1.6;      // how hard the pulse from a cut shoves the cells around it, px per step
const RIPPLE_SPEED = 900; // how fast that pulse travels outward, px per second
const RIPPLE_REACH = 0.45; // how far it travels, as a share of the window
const SIZES = [0.4, 1.25]; // a cut piece grows to somewhere in this range of its parent's size
const ODD = 0.2;         // how far a piece's shape may stray from a circle: ovals, eggs, soft triangles
const GROW = 1.5;        // how fast a cut piece grows back, per second
const ROOM = 1.0;        // how much of its round size a cut cell keeps clear: lower packs them into flat sides
const FILL = 0.55;       // most of the screen the cells may cover; past this they all get smaller
// There is no limit on cuts. What ends it is size: every cut makes everything a little smaller,
// and a cut that would leave a piece under this share of the window does nothing.
const SMALLEST = 0.0009;

const PREVIEW = location.search.includes('preview');

let GAP = 12;            // black space kept between cells, px (set from the window size)
let cells, blade, owed, clock, pulses, auto, rest, squeeze = 1, drops = [], shown = -1;

function setup() {
  createCanvas(windowWidth, windowHeight);
  startGL();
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
  drops = [];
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
    show: pts.map(q => ({ x: q.x, y: q.y })),   // what is drawn: the outline, eased (see settle)
    rest: pts.map(q => ({ x: q.x - c.x, y: q.y - c.y })),
    goal, vx, vy, jx: 0, jy: 0,
    tone: 0, z: random(), heal: 0, pop: 0, spin: 0, cut: null,
    round: false, seed: random(1000),
    dent: { x: 0, y: 0, r: 1, s: 0 },         // the latest thumbprint: where (from the middle), how big, how fresh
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

// ---------- splosh ----------

// Little blobs of the cell flung off by the blade. `forward` is how much of the fling follows
// the blade (1 where it bursts out of the far side) against sideways off the cut.
function splosh(c, x, y, dx, dy, count, forward) {
  const L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, size = constrain(sqrt(abs(area(c.p))) / 110, 0.45, 1.2);
  for (let i = 0; i < count && drops.length < 70; i++) {
    const side = random(-1, 1) * (1.2 + 2.2 * (1 - forward)), along = random(0.8, 4.2) * forward + random(-0.6, 0.6);
    drops.push({
      x: x + random(-3, 3), y: y + random(-3, 3),
      vx: ux * along - uy * side, vy: uy * along + ux * side - random(0.6, 1.8),   // a little upward, then it falls
      r: random(7, 13) * size, life: 1, fade: random(0.7, 1.1), tone: c.tone, seed: random(1000),
    });
  }
}

// they fly, fall and shrink away to nothing
function fall(dt) {
  for (const d of drops) {
    d.vy += 0.3;
    d.vx *= 0.985;
    d.x += d.vx;
    d.y += d.vy;
    d.life -= dt * d.fade;
  }
  drops = drops.filter(d => d.life > 0 && d.y < height + 20);
}

// a drop as an outline the renderer can dome like any cell: a blob stretched the way it is going
function dropShape(d) {
  const speed = Math.hypot(d.vx, d.vy), stretch = min(0.7, speed * 0.07), dir = atan2(d.vy, d.vx);
  const r = d.r * pow(constrain(d.life * 2.5, 0, 1), 0.6), co = Math.cos(dir), si = Math.sin(dir), show = [];
  for (let i = 0; i < 12; i++) {
    const a = TWO_PI * i / 12, lx = Math.cos(a) * r * (1 + stretch), ly = Math.sin(a) * r / (1 + stretch * 0.4);
    show.push({ x: d.x + lx * co - ly * si, y: d.y + lx * si + ly * co });
  }
  return { show, z: 0.85, tone: d.tone, seed: d.seed, dent: { x: 0, y: 0, r: 1, s: 0 } };
}

// ---------- cutting ----------

// A cut is not a ruler line. This takes the line the blade drew and lets it wander from side
// to side like a tear: three slow waves of different lengths, held to nothing at both ends so
// it still starts and finishes exactly where the blade went in and came out. While the blade
// is still inside, the far end is the blade tip, so the tear loosens up behind the blade.
function tear(path, seed, c) {
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const total = lengths[lengths.length - 1];
  if (total < 4) return path.map(q => ({ x: q.x, y: q.y, on: q, t: 0 }));
  const reach = constrain(sqrt(abs(area(c.p))) * MEANDER, 1, 12), count = max(2, ceil(total / 6)), out = [];
  let k = 1;
  for (let i = 0; i <= count; i++) {
    const s = total * i / count;
    while (k < path.length - 1 && lengths[k] < s) k++;
    const a = path[k - 1], b = path[k], span = lengths[k] - lengths[k - 1] || 1, f = (s - lengths[k - 1]) / span;
    const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, nx = -(b.y - a.y) / span, ny = (b.x - a.x) / span;
    const hold = min(1, s / 30, (total - s) / 30);
    const off = reach * hold * (Math.sin(s * 0.045 + seed) + 0.6 * Math.sin(s * 0.021 + seed * 1.7)) / 1.2;
    out.push({ x: x + nx * off, y: y + ny * off, on: { x, y }, t: i / count });
  }
  // the hand never draws a clean line: round off its corners so the cut is one soft curve
  for (let pass = 0; pass < 4; pass++) {
    const was = out.map(q => ({ x: q.x, y: q.y }));
    for (let i = 1; i < out.length - 1; i++) {
      out[i].x = (was[i - 1].x + was[i].x * 2 + was[i + 1].x) / 4;
      out[i].y = (was[i - 1].y + was[i].y * 2 + was[i + 1].y) / 4;
    }
  }
  return out;
}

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
      if (two) {
        splosh(c, h.x, h.y, dx, dy, round(random(2, 3) * SPLOSH), 1);     // two or three blobs where the blade bursts out the far side
        return { two, t: h.t };
      }
    } else if (!isIn) {
      c.cut = { edge: h.edge, path: [{ x: h.x, y: h.y }], seed: random(1000) };
    }
    isIn = !isIn;
  }
  if (isIn && c.cut) {
    c.cut.path.push({ x: b.x, y: b.y });
  } else c.cut = null;
  return null;
}

function divide(c, cut, out) {
  // the seam is the blade's line gone organic, kept inside the cell
  const n = c.p.length, straight = [...cut.path, { x: out.x, y: out.y }];
  const path = tear(straight, cut.seed, c).map((q, i, all) => (i === 0 || i === all.length - 1 || inside(c.p, q.x, q.y)) ? q : q.on);
  if (cut.edge === out.edge) return null;
  const walk = (from, to) => {
    const side = [];
    for (let k = (from + 1) % n; ; k = (k + 1) % n) { side.push(c.p[k]); if (k === to) return side; }
  };
  const polys = [
    [...path, ...walk(out.edge, cut.edge)],
    [...path.slice().reverse(), ...walk(cut.edge, out.edge)]
  ];
  if (polys.some(q => abs(area(q)) < max(90, width * height * SMALLEST))) return null;
  // a pulse goes out from the middle of the cut
  const at = path[path.length >> 1];
  pulses.push({ x: at.x, y: at.y, age: 0 });
  // open the cut: each half steps back 2 px and is kicked off at right angles to the cut
  const s = path[0], e = path[path.length - 1], L = Math.hypot(e.x - s.x, e.y - s.y) || 1;
  let nx = -(e.y - s.y) / L, ny = (e.x - s.x) / L;
  const m = centroid(polys[0]), o = centroid(polys[1]);
  if ((m.x - o.x) * nx + (m.y - o.y) * ny < 0) { nx = -nx; ny = -ny; }
  const hinge = random() < 0.5 ? 1 : -1;       // which end of the cut stays together longest
  return polys.map((q, i) => {
    const way = i ? -1 : 1, count = constrain(round(sqrt(c.goal * squeeze) * 0.3), 10, 64);   // fewer points for smaller cells
    // take the corners off the cut edge at once, so a piece is never angular
    const pts = rounded(resample(q, count), 9).map(v => ({ x: v.x + nx * way * 2, y: v.y + ny * way * 2 }));
    // peel apart, not slide apart: each half gets its own strength of shove, a little of it
    // along the cut, and a turn, the two halves turning opposite ways like a seam opening
    const shove = KICK * random(0.6, 1.4), along = random(-0.35, 0.35) * KICK;
    const piece = makeCell(pts, c.goal * random(SIZES[0], SIZES[1]), c.vx + nx * way * shove - ny * along, c.vy + ny * way * shove + nx * along);
    // a thumbprint on the side that was just pushed off the seam
    const R = sqrt(abs(area(q)) / PI);
    press(piece, -nx * way * R * 0.35 + random(-0.15, 0.15) * R, -ny * way * R * 0.35 + random(-0.15, 0.15) * R, R, 1);
    piece.spin = way * hinge * SWING * random(0.5, 1.3) * constrain(sqrt(abs(area(q))) / 90, 0.2, 1);   // small pieces turn less: in a crowd they would catch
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
  shown = -1;
  for (const c of cells) for (const q of [...c.p, ...c.show]) { q.x += dx; q.y += dy; }
}

// ---------- moving, growing and bouncing ----------

function step(dt) {
  clock += dt;
  const total = cells.reduce((s, c) => s + c.goal, 0), shrink = min(1, width * height * FILL / total);
  squeeze = shrink;
  ripple(dt);
  for (const c of cells) {
    if (c.cut) continue;                       // a cell holds still while the blade is in it
    grow(c, c.goal * shrink, dt);
    c.pop *= exp(-dt * 5);
    c.dent.s *= exp(-dt * 0.4);                 // marks slowly smooth out
    // a freshly cut half is still turning from the cut
    if (abs(c.spin) > 0.0005) {
      const m = centroid(c.p), co = Math.cos(c.spin), si = Math.sin(c.spin);
      for (const q of c.p) {
        const x = q.x - m.x, y = q.y - m.y;
        q.x = m.x + x * co - y * si;
        q.y = m.y + x * si + y * co;
      }
      c.spin *= 0.92;
    }
    // wander: a slow push that keeps changing, so nothing ever comes to rest
    c.vx = (c.vx + (noise(c.seed, clock * 0.25) - 0.5) * DRIFT) * 0.985;
    c.vy = (c.vy + (noise(c.seed + 50, clock * 0.25) - 0.5) * DRIFT) * 0.985;
    const speed = Math.hypot(c.vx, c.vy);
    if (speed > 5) { c.vx *= 5 / speed; c.vy *= 5 / speed; }
    move(c);
  }
  for (let k = 0; k < (cells.length > 160 ? 2 : 3); k++) {      // one pass fewer when the screen is full
    measure();
    shove();
    collide();
  }
  bounce();
  settle();
  fall(dt);
}

// the drawn outline follows the physics outline a few frames behind, which takes out the
// tiny back-and-forth shoves between touching cells without slowing any real movement much
function settle() {
  for (const c of cells) {
    for (let i = 0; i < c.p.length; i++) {
      c.show[i].x += (c.p[i].x - c.show[i].x) * CALM;
      c.show[i].y += (c.p[i].y - c.show[i].y) * CALM;
    }
  }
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
  // the pull to the middle is weaker along the window's long side, so a crowd spreads into
  // the shape of the window instead of a round clump that crushes cells on the short side
  const short = min(width, height);
  const gx = c.vx + (width / 2 - mid.x) * PULL * sq(short / width), gy = c.vy + (height / 2 - mid.y) * PULL * sq(short / height);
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
  // the edges of the window push on a whole cell before they touch its skin, so a cell
  // at the edge stays a blob instead of being pressed flat
  for (const a of cells) {
    if (!a.round) continue;
    const reach = a.r * ROOM + GAP;
    const x = max(0, reach - a.mid.x) - max(0, a.mid.x - (width - reach)), y = max(0, reach - a.mid.y) - max(0, a.mid.y - (height - reach));
    if (x || y) slide(a, x * 0.2, y * 0.2);
  }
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
// leave a thumbprint in a cell, unless a fresher one is already there
function press(c, x, y, R, strength) {
  if (c.dent.s > strength * 0.7) return;
  c.dent = { x, y, r: constrain(R * random(0.32, 0.46), 5, 30), s: strength };
}
function bounce() {
  for (const c of cells) {
    const L = Math.hypot(c.jx, c.jy);
    if (L > 1e-6 && !c.cut) {
      const nx = c.jx / L, ny = c.jy / L, into = c.vx * nx + c.vy * ny;
      // a real hit bounces; cells just leaning on each other only stop pressing in,
      // otherwise they would be bounced every single frame and buzz
      if (into < 0) {
        const back = into < -HIT ? 1 + REBOUND : 1;
        if (into < -HIT && c.r) press(c, -nx * c.r * 0.5, -ny * c.r * 0.5, c.r, min(1, 0.35 - into * 0.6));   // a hit leaves a mark on that side
        c.vx -= back * into * nx;
        c.vy -= back * into * ny;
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
  owed = min(owed + deltaTime / 1000, 2 / 60);
  while (owed >= 1 / 60) {
    if (PREVIEW) autoplay();
    step(1 / 60);
    owed -= 1 / 60;
  }
  // stop-motion: a new picture only twelve times a second, held in between
  const frame = floor(millis() / 1000 * FPS);
  if (frame !== shown) { shown = frame; paint(); }
}

// how near a cell is, 0 far to 1 near. It never changes, so which cell is in front of
// which never changes either, and no shadow ever flips
function depth(c) {
  return c.z;
}

// The cells are drawn as real surfaces, not painted shapes. Each one is a domed pebble: its
// height at any pixel comes from how far that pixel is inside the outline, the slope of that
// dome gives the way the surface faces, and the two lights are worked out from that per pixel.
// The dome is built from one strip per outline edge, each running inward; where strips from
// different edges cover the same pixel the lowest one wins, which is the one from the nearest edge.
let gl, bodyShader, shadowShader, vertexBuffer, indexBuffer, glCanvas, casters = 0;
let vertexData = new Float32Array(1 << 18), indexData = new Uint32Array(1 << 16), formFloats = 0;
const FLOATS = 16;       // per corner: x, y, distance in, tone | inward x, y, dome radius, seed | centre x, y, layer, depth | thumbprint x, y, size, strength

const VERTEX = `#version 300 es
in vec4 aA; in vec4 aB; in vec4 aC; in vec4 aD;
uniform vec2 uSize; uniform float uCasting;
out float vIn; out vec2 vInward; out vec2 vLocal; out float vTone; out float vDome; out float vSeed; out float vLayer; out float vNear; out vec4 vDent;
void main() {
  vDent = aD;
  vec2 pos = aA.xy;
  float d = aA.z;
  if (uCasting > 0.5) {
    // the shadow: the same form, pushed out a little all round, slid away from the pink light, further the nearer the cell
    float wider = 8.0 + 16.0 * aC.w;
    pos -= aB.xy * wider + vec2(0.76, 0.65) * (6.0 + 20.0 * aC.w);
  }
  vIn = d; vInward = aB.xy; vLocal = aA.xy - aC.xy; vTone = aA.w; vDome = aB.z; vSeed = aB.w; vLayer = aC.z; vNear = aC.w;
  vec2 clip = pos / uSize * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const BODY = `#version 300 es
precision highp float;
in float vIn; in vec2 vInward; in vec2 vLocal; in float vTone; in float vDome; in float vSeed; in float vLayer; in float vNear; in vec4 vDent;
uniform vec2 uBoil;
uniform float uLayers, uTime, uRough, uGrain, uDim, uShine, uRound, uLumps, uCutWide, uCutLayer;
uniform vec3 uKey, uFill, uAmbient, uGround;
uniform vec2 uCut[32];
uniform int uCutN;
out vec4 colour;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// smooth random lumps with no grain direction: every grid corner pushes its own random way,
// so nothing lines up along the grid the way plain blocky noise does
vec2 push(vec2 i) { float a = hash(i) * 6.2832 + hash(i.yx + 7.3) * 3.1; return vec2(cos(a), sin(a)); }
float lumps(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(push(i), f), b = dot(push(i + vec2(1, 0)), f - vec2(1, 0));
  float c = dot(push(i + vec2(0, 1)), f - vec2(0, 1)), d = dot(push(i + vec2(1, 1)), f - vec2(1, 1));
  return 0.5 + 0.7 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// two sizes of lump, each turned a different way and slid apart, so they never agree on a direction
float skin(vec2 p) {
  return lumps(mat2(0.8, 0.6, -0.6, 0.8) * p * 0.045) * 0.6 + lumps(mat2(0.28, -0.96, 0.96, 0.28) * p * 0.11 + 31.7) * 0.4;
}
// a thumbprint: a shallow bowl pressed into the clay, with the ridges of the print in it
float print(vec2 p) {
  vec2 v = p - vDent.xy;
  float d = length(v) / max(vDent.z, 1.0), m = clamp(1.0 - d * d, 0.0, 1.0);
  m *= m;
  return m * (sin(length(v * vec2(1.0, 1.4)) * 1.5 + vSeed) * 0.6 - vDent.z * 0.42);
}
void main() {
  // the dome: flat-ish on top, rolling over steeply to the edge
  float t = clamp(1.0 - vIn / vDome, 0.0, 1.0);
  float height = 1.0 - pow(t, 2.5);
  gl_FragDepth = (vLayer + 0.9 * height) / uLayers;
  float slope = uRound * 2.5 * pow(t, 1.5);
  vec3 n = vec3(-normalize(vInward) * slope, 1.0);
  // rough clay: small real bumps in the surface, fixed to the cell
  // ...and shifted a touch on every held frame, the way handled clay never sits quite the same twice
  float spun = vSeed * 2.399;
  vec2 q = mat2(cos(spun), sin(spun), -sin(spun), cos(spun)) * vLocal + vSeed * 7.0 + (vec2(hash(vec2(uBoil.x, vSeed)), hash(vec2(vSeed, uBoil.x + 3.1))) - 0.5) * uBoil.y * 4.0;
  n.xy += uRough * vec2(skin(q + vec2(1.5, 0.0)) - skin(q - vec2(1.5, 0.0)), skin(q + vec2(0.0, 1.5)) - skin(q - vec2(0.0, 1.5))) * 2.4;
  // lumpy, hand-pressed clay: broad soft lumps, half of them staying put and half re-pressed on every held frame
  vec2 here = q * 0.034, moved = q * 0.05 + vec2(hash(vec2(uBoil.x, 1.7)), hash(vec2(2.9, uBoil.x))) * 60.0;
  n.xy += uLumps * (vec2(lumps(here + vec2(0.12, 0.0)) - lumps(here - vec2(0.12, 0.0)), lumps(here + vec2(0.0, 0.12)) - lumps(here - vec2(0.0, 0.12))) * 1.5
                  + vec2(lumps(moved + vec2(0.15, 0.0)) - lumps(moved - vec2(0.15, 0.0)), lumps(moved + vec2(0.0, 0.15)) - lumps(moved - vec2(0.0, 0.15))) * 1.3);
  // the cut: a round-bottomed groove pressed right through this cell along the blade's path.
  // Its walls are real slopes, so the same two lights and the same clay texture run down into it.
  float shade = 1.0, through = 0.0;
  if (uCutN > 1 && abs(vLayer - uCutLayer) < 0.5) {
    float best = 1e9;
    vec2 away = vec2(0.0, 1.0);
    for (int i = 0; i < 31; i++) {
      if (i >= uCutN - 1) break;
      vec2 a = uCut[i], ab = uCut[i + 1] - a;
      vec2 v = vLocal - (a + ab * clamp(dot(vLocal - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0));
      float d2 = dot(v, v);
      if (d2 < best) { best = d2; away = v; }
    }
    float d = sqrt(best) / (uCutWide * 0.5);          // 0 down the middle, 1 at the lip
    vec2 out2 = away / max(sqrt(best), 1e-3);
    float wall = smoothstep(1.0, 0.3, d);              // how far down the wall
    n.xy -= out2 * wall * 3.2;                         // the wall slopes down toward the middle
    n.xy += out2 * smoothstep(1.5, 1.0, d) * (1.0 - wall) * 0.55;   // clay pushed up into a soft lip beside it
    shade = mix(1.0, 0.5, wall * wall);                // darker the deeper
    through = smoothstep(0.42, 0.3, d);                // the bottom is cut right through
  }
  if (vDent.w > 0.02) n.xy -= vDent.w * vec2(print(vLocal + vec2(1.0, 0.0)) - print(vLocal - vec2(1.0, 0.0)), print(vLocal + vec2(0.0, 1.0)) - print(vLocal - vec2(0.0, 1.0))) * 0.7;
  n = normalize(n);
  // two soft lights: hot pink from the bottom right, blue-violet from the top left
  vec3 keyFrom = normalize(vec3(0.66, 0.56, 0.5)), fillFrom = normalize(vec3(-0.68, -0.56, 0.46));
  float key = pow(max(dot(n, keyFrom) * 0.68 + 0.32, 0.0), 2.1), fill = pow(max(dot(n, fillFrom) * 0.68 + 0.32, 0.0), 2.1);
  vec3 lit = uAmbient + uKey * key * (1.0 + vTone * 0.7) + uFill * fill * (1.0 - vTone * 0.7);
  // a soft sheen where the pink light glances off
  float sheen = pow(max(dot(n, normalize(keyFrom + vec3(0.0, 0.0, 1.0))), 0.0), 7.0);
  lit += vec3(1.0, 0.72, 0.9) * sheen * uShine;
  // plasticine: matte and mottled. The unevenness is in how light or dark each patch is, at
  // three sizes, not in bumps catching the light, because bumps lit from one side always
  // smear into lines across the light
  // ...and irregular: the pattern is dragged about by a slower one, so patches come out as
  // odd smears and blots of every size, and some areas are busy while others stay plain
  vec2 dragged = q + 55.0 * (vec2(lumps(q * 0.011 + 3.0), lumps(q * 0.011 + 61.0)) - 0.5);
  float busy = smoothstep(0.3, 0.7, lumps(q * 0.016 + 27.0));
  lit *= 0.82 + 0.2 * lumps(dragged * 0.024 + 5.0) + mix(0.06, 0.22, busy) * lumps(mat2(0.6, 0.8, -0.8, 0.6) * dragged * 0.085 + 19.0) + mix(0.03, 0.12, busy) * lumps(mat2(-0.8, 0.6, -0.6, -0.8) * dragged * 0.3 + 47.0);
  // contact shade right at the rim, and far cells a little darker
  lit *= mix(0.55, 1.0, smoothstep(0.0, 0.35, height));
  lit *= 1.0 - uDim * (1.0 - vNear);
  lit = mix(lit * shade, uGround, through);
  // film grain, a new pattern 12 times a second
  lit += (hash(gl_FragCoord.xy + floor(uTime * 12.0) * 17.0) - 0.5) * uGrain;
  colour = vec4(lit, 1.0);
}`;

const SHADOW_FRAG = `#version 300 es
precision highp float;
in float vIn; in float vLayer; in float vNear; in float vDome;
uniform float uLayers, uShadow;
out vec4 colour;
void main() {
  // sits just behind its own cell and in front of every farther one
  gl_FragDepth = (vLayer + 0.9 + 0.09 * clamp(vIn / 400.0, 0.0, 1.0)) / uLayers;
  float soft = 16.0 + 26.0 * vNear;
  colour = vec4(0.012, 0.008, 0.07, uShadow * smoothstep(0.0, soft, vIn));
}`;

function startGL() {
  glCanvas = document.createElement('canvas');
  glCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0;display:block';
  document.body.prepend(glCanvas);
  // the p5 canvas stays on top, see-through: it takes the mouse and shows the slit
  drawingContext.canvas.style.position = 'relative';
  drawingContext.canvas.style.zIndex = '1';
  gl = glCanvas.getContext('webgl2', { antialias: true, alpha: false, depth: true });
  if (!gl) return;
  const build = (fragment) => {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    ['aA', 'aB', 'aC', 'aD'].forEach((name, i) => gl.bindAttribLocation(program, i, name));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    return program;
  };
  bodyShader = build(BODY);
  shadowShader = build(SHADOW_FRAG);
  vertexBuffer = gl.createBuffer();
  indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  for (let i = 0; i < 4; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
  }
}

// one round of corner cutting: every corner becomes two points, a quarter of the way along
// each side. A value per point (here the dome size) is carried along the same way.
function chaikin(p, val) {
  const n = p.length, out = [], vals = [];
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    if (val) vals.push(val[i] * 0.75 + val[(i + 1) % n] * 0.25, val[i] * 0.25 + val[(i + 1) % n] * 0.75);
  }
  return val ? [out, vals] : out;
}

// which way is inward at each point of an outline
function inwards(p, turn) {
  const n = p.length;
  return p.map((q, i) => {
    const before = p[(i + n - 1) % n], after = p[(i + 1) % n];
    const tx = after.x - before.x, ty = after.y - before.y, L = Math.hypot(tx, ty) || 1;
    return { x: -ty / L * turn, y: tx / L * turn };
  });
}

// the strips for every cell, nearest cells in the lowest layers
function buildForms() {
  // splosh goes last, in front of everything
  const order = [...cells].sort((a, b) => depth(a) - depth(b)).concat(drops.map(dropShape));
  let k = 0, e = 0;
  const still = floor(millis() / 1000 * BOIL_FPS);
  order.forEach((c, rank) => {
    c.layer = order.length - 1 - rank;
    if (rank === cells.length) casters = e;     // splosh casts no shadow
    // drawn softer than the physics outline, and bigger the nearer it is, so near cells lap over far ones
    const z = depth(c), at = centroid(c.show), big = 1 - DEPTH / 2 + DEPTH * z + 0.06;
    // every frame the clay has been handled again: the outline shifts a hair, differently each time
    const base = rounded(c.show, 2).map((q, i) => {
      const boil = 1 + (noise(c.seed + i * 0.22, still * 3.7) - 0.5) * 2 * BOIL / max(6, Math.hypot(q.x - at.x, q.y - at.y));
      return { x: at.x + (q.x - at.x) * big * boil, y: at.y + (q.y - at.y) * big * boil };
    });
    const m = base.length, a = area(base), turn = a > 0 ? 1 : -1;
    let around = 0;
    for (let i = 0; i < m; i++) { const b = base[(i + 1) % m]; around += Math.hypot(b.x - base[i].x, b.y - base[i].y); }
    // the dome rises over about the cell's half-width...
    const whole = max(2, 2 * abs(a) / around * 0.92), baseIn = inwards(base, turn);
    // ...but never further than the biggest circle that fits inside the cell touching that spot,
    // so every part of the dome tops out level where it meets the part coming from the other
    // side: no crease, and no strip can run out of the far side of a thin or pointed cell
    const fits = base.map((q, i) => {
      const w = baseIn[i];
      let fit = whole;
      for (let j = 0; j < m; j++) {
        const gap = abs(j - i);
        if (gap < 2 || gap > m - 2) continue;
        const vx = base[j].x - q.x, vy = base[j].y - q.y, along = vx * w.x + vy * w.y;
        if (along > 0) fit = min(fit, (vx * vx + vy * vy) / (2 * along));
      }
      return fit;
    });
    // even it out along the outline, but never above what really fits
    let dome = fits;
    for (let pass = 0; pass < 2; pass++) dome = dome.map((d, i) => (dome[(i + m - 1) % m] + d * 2 + dome[(i + 1) % m]) / 4);
    dome = dome.map((d, i) => max(1.5, min(d, fits[i])));
    // corner cutting for a smooth silhouette, carrying the dome size along
    let p, rise;
    [p, rise] = chaikin(base, dome);
    if (around / p.length > 7) [p, rise] = chaikin(p, rise);   // another round wherever the sides are still long
    const n = p.length, pIn = inwards(p, turn), layer = order.length - 1 - rank;
    while (k + n * 2 * FLOATS > vertexData.length) {
      const bigger = new Float32Array(vertexData.length * 2);
      bigger.set(vertexData);
      vertexData = bigger;
    }
    while (e + n * 6 > indexData.length) {
      const bigger = new Uint32Array(indexData.length * 2);
      bigger.set(indexData);
      indexData = bigger;
    }
    // two corners per outline point: one on the outline, one run inward right across the circle
    // that fits there: past the middle (where the dome is level anyway), never out the far side
    const first = k / FLOATS, d = vertexData, mark = c.dent;
    for (let i = 0; i < n; i++) {
      const q = p[i], w = pIn[i], far = rise[i] * 1.9;
      for (let deep = 0; deep < 2; deep++) {
        d[k] = q.x + w.x * far * deep; d[k + 1] = q.y + w.y * far * deep; d[k + 2] = far * deep; d[k + 3] = c.tone;
        d[k + 4] = w.x; d[k + 5] = w.y; d[k + 6] = rise[i]; d[k + 7] = c.seed;
        d[k + 8] = at.x; d[k + 9] = at.y; d[k + 10] = layer; d[k + 11] = z;
        d[k + 12] = mark.x; d[k + 13] = mark.y; d[k + 14] = mark.r; d[k + 15] = mark.s * MARKS;
        k += 16;
      }
      // the strip between this point and the next, as two triangles
      const here = first + i * 2, next = first + ((i + 1) % n) * 2;
      indexData[e] = here; indexData[e + 1] = next; indexData[e + 2] = here + 1;
      indexData[e + 3] = next; indexData[e + 4] = next + 1; indexData[e + 5] = here + 1;
      e += 6;
    }
  });
  if (!drops.length) casters = e;
  formFloats = k;
  return e;
}

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

function paint() {
  clear();
  const g = drawingContext;
  if (!gl) return flat(g);

  const px = min(window.devicePixelRatio || 1, 2), w = round(width * px), h = round(height * px);
  if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
  gl.viewport(0, 0, w, h);
  const ground = rgb(GROUND);
  gl.clearColor(ground[0], ground[1], ground[2], 1);
  gl.clearDepth(1);
  gl.depthMask(true);
  gl.colorMask(true, true, true, true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  const count = buildForms();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertexData.subarray(0, formFloats), gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexData.subarray(0, count), gl.DYNAMIC_DRAW);
  gl.enable(gl.DEPTH_TEST);
  const set = (program, name, ...v) => gl['uniform' + v.length + 'f'](gl.getUniformLocation(program, name), ...v);

  // the forms themselves
  gl.useProgram(bodyShader);
  gl.disable(gl.BLEND);
  gl.depthFunc(gl.LESS);
  set(bodyShader, 'uSize', width, height);
  set(bodyShader, 'uCasting', 0);
  set(bodyShader, 'uLayers', cells.length + drops.length);
  set(bodyShader, 'uTime', millis() / 1000);
  set(bodyShader, 'uBoil', floor(millis() / 1000 * BOIL_FPS) % 997, BOIL);
  set(bodyShader, 'uRough', ROUGH);
  set(bodyShader, 'uLumps', LUMPS);
  set(bodyShader, 'uGround', ...ground);
  // the cut the blade is making right now, handed to the shader so it can carve it into that cell
  const open = cells.find(c => c.cut && c.cut.path.length > 1), groove = new Float32Array(64);
  let points = 0;
  if (open) {
    const at = centroid(open.show), big = 1 - DEPTH / 2 + DEPTH * depth(open) + 0.06;
    const line = tear(open.cut.path, open.cut.seed, open).map(q => ({ x: (q.x - at.x) * big, y: (q.y - at.y) * big }));
    const W = 2 * constrain(sqrt(abs(area(open.p))) * GAPE, 4, 16);
    // start it outside the cell, so the groove runs clean off the edge where the blade came in
    const second = line[min(2, line.length - 1)], L = Math.hypot(second.x - line[0].x, second.y - line[0].y) || 1;
    const all = [{ x: line[0].x - (second.x - line[0].x) / L * W, y: line[0].y - (second.y - line[0].y) / L * W }, ...line];
    points = min(32, all.length);
    for (let i = 0; i < points; i++) {
      const q = all[round(i * (all.length - 1) / (points - 1))];
      groove[i * 2] = q.x; groove[i * 2 + 1] = q.y;
    }
    set(bodyShader, 'uCutWide', W);
    set(bodyShader, 'uCutLayer', open.layer);
  }
  gl.uniform2fv(gl.getUniformLocation(bodyShader, 'uCut'), groove);
  gl.uniform1i(gl.getUniformLocation(bodyShader, 'uCutN'), points);
  set(bodyShader, 'uGrain', GRAIN);
  set(bodyShader, 'uDim', DIM);
  set(bodyShader, 'uShine', SHINE);
  set(bodyShader, 'uRound', ROUND);
  set(bodyShader, 'uKey', ...rgb(KEY));
  set(bodyShader, 'uFill', ...rgb(FILL_LIGHT));
  set(bodyShader, 'uAmbient', ...rgb(AMBIENT));
  gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);

  // their shadows, onto whatever is behind: first find the shadow nearest the eye at each pixel, then darken once
  gl.useProgram(shadowShader);
  set(shadowShader, 'uSize', width, height);
  set(shadowShader, 'uCasting', 1);
  set(shadowShader, 'uLayers', cells.length + drops.length);
  set(shadowShader, 'uShadow', SHADOW);
  gl.colorMask(false, false, false, false);
  gl.drawElements(gl.TRIANGLES, casters, gl.UNSIGNED_INT, 0);
  gl.colorMask(true, true, true, true);
  gl.depthMask(false);
  gl.depthFunc(gl.EQUAL);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.drawElements(gl.TRIANGLES, casters, gl.UNSIGNED_INT, 0);
}

// where WebGL 2 is missing: plain flat shapes, so the page still works
function flat(g) {
  g.globalCompositeOperation = 'destination-over';
  for (const c of [...cells].sort((a, b) => depth(b) - depth(a))) {
    g.fillStyle = c.tone > 0 ? KEY : FILL_LIGHT;
    g.beginPath();
    for (const q of chaikin(chaikin(c.p))) g.lineTo(q.x, q.y);
    g.fill();
  }
  g.fillStyle = GROUND;
  g.fillRect(0, 0, width, height);
  g.globalCompositeOperation = 'source-over';
}
