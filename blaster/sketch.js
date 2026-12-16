// Receipt Blaster: the cursor is the Ramp logo, and it blasts receipts.
// Receipts float around the page as rigid bodies, knocking into
// each other and the walls. A receipt's total sets how long it is (1 to 10
// lines) and how many coins it pays out. Click one and it bursts into Bills coins,
// shoving its neighbours away; a fresh receipt pops in somewhere else.
// A click on empty space just flicks out a couple of coins. Bottom left, a
// running total adds up every bill you've blasted.
//
// You can lose money two ways. Every receipt is due: its yellow total chip
// drains like a fuse, the receipt shakes when it's nearly out, and if it runs
// out it's stamped OVERDUE, a late fee comes off your total, and it goes up
// in a cartoon puff of smoke. And some receipts are fakes. They look almost
// right, with small tells: a faint lavender tint, crooked print, and T0TAL
// spelt with a zero. Blast one and you pay it (it shows FRAUD as the money
// goes); leave it and it's stamped BLOCKED and puffs away free.
//
// It's a 30-second round. The clock (bottom right) starts on your first
// click; nothing counts down before that. When time's up, every receipt goes
// up in smoke at once and a card shows what you ended on. Click to go again.

const INK = '#000';
const BG = '#FFFFFF';
const YELLOW = '#E4F222';
const GRAVITY = 1700;
const COIN_SCALE = 0.42;     // px per coin unit
const MAX_COINS = 40;        // oldest go first past this
// Flying coins are drawn from pre-rendered sprite sheets, not from scratch:
// one sheet per tilt direction, COIN_FRAMES steps through a full flip. The
// in-plane spin is a plain rotation when the sprite is drawn.
const COIN_FRAMES = 32;
const COIN_TILT = 0.6;
let coinSheets = null;       // { sheets: [tilted one way, the other], cell, half, pd }

// Receipts
const RECEIPT_W = 150;
const LINE_H = 13;           // one item line, at full size
const TOTAL_RANGE = [4, 150];
const LINES = [1, 10];
const COIN_Z = 0.75;         // every coin the same size
const TEETH = 9;             // zigzag teeth along the torn bottom
const CRUISE = [45, 85];     // px per second each receipt settles back to
const BOUNCE = 0.85;         // restitution, receipts and walls
const SPIN_DAMP = 0.35;      // angular damping per second
const UPRIGHT = 3.2;         // pull back towards its resting tilt after a knock
const RESPAWN_DELAY = 0.45;  // seconds after a burst before the next one pops in
const POP_IN = 0.55;         // seconds to pop in
const SHOVE_R = 480;         // a burst shoves receipts within this far
const SHOVE = 520;

// Losing money
const DUE = [5, 8];          // seconds a receipt has before it's overdue
const LATE_FEE = 0.5;        // share of an overdue receipt's total you lose
const FRAUD_CHANCE = 0.2;    // share of receipts that are fraud
const STAMP_TIME = 0.42;     // seconds an OVERDUE / BLOCKED stamp shows before it puffs
const SHAKE_AT = 0.25;       // starts shaking with this much of its time left
const PURPLE = '#B196F8';
let floats = [];             // floating +$ / -$ amounts
let smokes = [];             // cartoon smoke puffs

// Toon lighting, as on the coins: lit from the top left.
const PAPER_SHADE = '#DCDEF2';  // cool shadow on white paper (the avatar's eye shade)
const CHIP_SHADE = '#AFBA00';   // the coins' yellow shadow tone
const FAKE_PAPER = '#F3EFFF';   // a fake's paper: only just lavender
const FAKE_SHADE = '#D8D0F6';   // its shadow tone
const LIGHT_OFF = 11;           // px the shading is offset by, screen space

let coins = [];
let receipts = [];
let rings = [];
let pending = [];            // respawns waiting: { at, awayFrom }
let clock = 0;

// The Ramp logo cursor.
const AIM_SIZE = 64;         // px across
let aimPath;
const aim = { shown: false, kick: 0, kv: 0, lean: 0 };
let blasts = [];             // blast lines: { x, y, born }

// The round.
const GAME_TIME = 30;        // seconds
const REPLAY_LOCK = 0.9;     // seconds after time's up before a click restarts
const game = { phase: 'ready', start: 0, overAt: 0, lastSec: GAME_TIME, pop: 0, pv: 0, rect: null };

// Running total of blasted bills.
const score = { total: 0, shown: 0, pop: 0, pv: 0, rect: null }; // rect: where the chip sits, receipts bounce off it

function setup() {
  createCanvas(windowWidth, windowHeight);
  // The $ needs its font before the coin sprites can be rendered.
  document.fonts.load('100px Pirata').then(() => (coinSheets = renderCoinSheets()));
  document.fonts.load('800 20px InterV');
  aimPath = new Path2D(RAMP_PATH);
  document.addEventListener('mousemove', () => (aim.shown = true));
  document.addEventListener('mouseleave', () => (aim.shown = false));
  window.addEventListener('blur', () => (aim.shown = false));
  const n = receiptCount();
  for (let i = 0; i < n; i++) {
    pending.push({ at: 0.15 + i * 0.18, awayFrom: null });
  }
}

function receiptCount() {
  // About one receipt per 165,000 px² of stage: 5 on a laptop, 3 on a phone.
  return constrain(Math.round((width * height) / 165000), 3, 6);
}

// 0 for the smallest total, 1 for the biggest.
function totalT(total) {
  return constrain((total - TOTAL_RANGE[0]) / (TOTAL_RANGE[1] - TOTAL_RANGE[0]), 0, 1);
}

// ---------- receipts ----------

function makeReceipt(awayFrom) {
  const total = Math.round(random(TOTAL_RANGE[0], TOTAL_RANGE[1]) * 20) / 20; // to 5 cents
  const lines = Math.round(lerp(LINES[0], LINES[1], totalT(total)));
  const k = Math.min(1, Math.max(0.7, width / 1100));
  const w = RECEIPT_W * k;
  // Header, date, rule, items, rule, total chip, torn foot.
  const h = (126 + LINE_H * lines) * k;
  const m = Math.hypot(w, h) / 2 + 10;
  // Somewhere clear of the burst and the other receipts.
  let best = null;
  let bestScore = -1;
  for (let t = 0; t < 40; t++) {
    const x = random(Math.min(m, width / 2), Math.max(width - m, width / 2));
    const y = random(Math.min(m, height / 2), Math.max(height - m, height / 2));
    let clear = Infinity; // how far this spot is from anything in the way
    for (const r of receipts) {
      clear = Math.min(clear, Math.hypot(r.x - x, r.y - y) - Math.hypot(r.w, r.h) / 2);
    }
    if (awayFrom) {
      clear = Math.min(clear, Math.hypot(awayFrom.x - x, awayFrom.y - y));
    }
    // Keep clear of the score and clock chips.
    for (const b of [score.rect, game.rect]) {
      if (b) {
        const gx = Math.max(b.x0 - x, 0, x - b.x1);
        const gy = Math.max(b.y0 - y, 0, y - b.y1);
        clear = Math.min(clear, Math.hypot(gx, gy) - m);
      }
    }
    if (clear > bestScore) {
      bestScore = clear;
      best = { x, y };
    }
  }
  const a = random(TWO_PI);
  const cruise = random(CRUISE[0], CRUISE[1]);
  const mass = (w * h) / 1000;
  return {
    x: best.x, y: best.y, w, h, k,
    vx: Math.cos(a) * cruise, vy: Math.sin(a) * cruise,
    ang: random(-0.3, 0.3), av: random(-0.3, 0.3),
    rest: random(-0.22, 0.22), // the tilt it settles back to
    cruise,
    mass,
    inertia: (mass * (w * w + h * h)) / 12,
    born: clock,
    hover: 0,
    items: Array.from({ length: lines }, () => random(0.3, 0.62)),
    total,
    header: random(0.45, 0.7),
    fraud: random() < FRAUD_CHANCE,
    // A fake's print is a bit off: each line nudged and tilted a touch.
    wonk: Array.from({ length: lines + 2 }, () => ({ dx: random(-4, 4), dy: random(-1.6, 1.6), a: random(-0.05, 0.05) })),
    due: random(DUE[0], DUE[1]),
    dying: null, // { at, stamp } once it's overdue or blocked
    // A fake hides a skull behind it that keeps peeking out over one edge.
    skull: {
      edge: random(['top', 'top', 'left', 'right']),
      at: random(-0.28, 0.28), // where along that edge, as a share of its length
      phase: random(),
      rate: random(0.45, 0.7), // peeks per second
      tilt: random(-0.35, 0.35),
    },
  };
}

// Share of its time a receipt has left: 1 when it lands, 0 when it's due.
function timeLeft(r) {
  return constrain(1 - (clock - r.born - POP_IN) / r.due, 0, 1);
}

// Out of time: an ordinary receipt costs a late fee; a fraud one is just blocked.
function expire(r) {
  r.dying = { at: clock, stamp: r.fraud ? 'BLOCKED' : 'OVERDUE' };
  if (!r.fraud) {
    const fee = Math.round(r.total * LATE_FEE * 100) / 100;
    lose(fee, r.x, r.y);
  }
}

function gain(amount, x, y) {
  score.total += amount;
  score.pv += 14;
  floats.push({ x, y, amount, born: clock });
}

function lose(amount, x, y, label) {
  score.total -= amount;
  score.pv += 18;
  floats.push({ x, y, amount: -amount, born: clock, label });
}

function receiptScale(r) {
  // Pop in with an overshoot (ease out back), then grow a touch on hover.
  const u = constrain((clock - r.born) / POP_IN, 0, 1);
  const c1 = 2.2;
  const pop = 1 + (c1 + 1) * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
  return pop * (1 + 0.07 * r.hover);
}

// The receipt's four corners in world space (the torn foot counts as square).
function corners(r, pad) {
  const c = Math.cos(r.ang);
  const s = Math.sin(r.ang);
  const hw = r.w / 2 + pad;
  const hh = r.h / 2 + pad;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([lx, ly]) =>
    [r.x + lx * c - ly * s, r.y + lx * s + ly * c]);
}

// Deepest corner of A inside box B: { px, py, nx, ny, depth }, normal pointing
// out of B towards A's corner. null if none.
function cornerInBox(A, B) {
  const c = Math.cos(-B.ang);
  const s = Math.sin(-B.ang);
  let best = null;
  for (const [px, py] of corners(A, 0)) {
    const dx = px - B.x;
    const dy = py - B.y;
    const lx = dx * c - dy * s;
    const ly = dx * s + dy * c;
    const ox = B.w / 2 - Math.abs(lx);
    const oy = B.h / 2 - Math.abs(ly);
    if (ox <= 0 || oy <= 0) {
      continue;
    }
    // Out through the nearest face.
    const depth = Math.min(ox, oy);
    let nlx = 0;
    let nly = 0;
    if (ox < oy) {
      nlx = Math.sign(lx) || 1;
    } else {
      nly = Math.sign(ly) || 1;
    }
    // Back to world.
    const nx = nlx * Math.cos(B.ang) - nly * Math.sin(B.ang);
    const ny = nlx * Math.sin(B.ang) + nly * Math.cos(B.ang);
    if (!best || depth > best.depth) {
      best = { px, py, nx, ny, depth };
    }
  }
  return best;
}

// Impulse between A and B (or a wall when B is null) at contact point p,
// along normal n pointing from A towards B, overlapping by depth.
function resolve(A, B, px, py, nx, ny, depth) {
  if (B) {
    const tot = A.mass + B.mass;
    A.x -= nx * depth * (B.mass / tot);
    A.y -= ny * depth * (B.mass / tot);
    B.x += nx * depth * (A.mass / tot);
    B.y += ny * depth * (A.mass / tot);
  } else {
    A.x -= nx * depth;
    A.y -= ny * depth;
  }
  const rax = px - A.x;
  const ray = py - A.y;
  let vrx = -(A.vx - A.av * ray);
  let vry = -(A.vy + A.av * rax);
  let rbx = 0;
  let rby = 0;
  if (B) {
    rbx = px - B.x;
    rby = py - B.y;
    vrx += B.vx - B.av * rby;
    vry += B.vy + B.av * rbx;
  }
  const vn = vrx * nx + vry * ny;
  if (vn >= 0) {
    return; // already separating
  }
  const raXn = rax * ny - ray * nx;
  const rbXn = rbx * ny - rby * nx;
  let denom = 1 / A.mass + (raXn * raXn) / A.inertia;
  if (B) {
    denom += 1 / B.mass + (rbXn * rbXn) / B.inertia;
  }
  const j = (-(1 + BOUNCE) * vn) / denom;
  A.vx -= (j * nx) / A.mass;
  A.vy -= (j * ny) / A.mass;
  A.av -= (j * raXn) / A.inertia;
  if (B) {
    B.vx += (j * nx) / B.mass;
    B.vy += (j * ny) / B.mass;
    B.av += (j * rbXn) / B.inertia;
  }
}

function stepReceipts(dt) {
  for (const r of receipts) {
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    r.ang += r.av * dt;
    // Spin freely when knocked, then come back upright so the total reads.
    let off = (r.ang - r.rest) % TWO_PI;
    if (off > PI) {
      off -= TWO_PI;
    } else if (off < -PI) {
      off += TWO_PI;
    }
    r.av -= off * UPRIGHT * dt;
    r.av *= Math.pow(SPIN_DAMP, dt);
    // Ease back to cruising speed after a knock, so they never stall or race.
    const sp = Math.hypot(r.vx, r.vy) || 1;
    const f = 1 + ((r.cruise - sp) / sp) * Math.min(1, dt * 0.9);
    r.vx *= f;
    r.vy *= f;
  }

  // Receipt against receipt. Ones still popping in, or stamped, sit out.
  const live = receipts.filter((r) => clock - r.born > POP_IN * 0.5 && !r.dying);
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const A = live[i];
      const B = live[j];
      if (Math.hypot(A.x - B.x, A.y - B.y) > (Math.hypot(A.w, A.h) + Math.hypot(B.w, B.h)) / 2) {
        continue;
      }
      // A corner of one inside the other: push them apart through that face.
      const ab = cornerInBox(A, B); // A's corner inside B
      const ba = cornerInBox(B, A);
      if (ab && (!ba || ab.depth >= ba.depth)) {
        resolve(B, A, ab.px, ab.py, ab.nx, ab.ny, ab.depth);
      } else if (ba) {
        resolve(A, B, ba.px, ba.py, ba.nx, ba.ny, ba.depth);
      }
    }
  }

  // Walls: every corner stays inside.
  const pad = 4;
  for (const r of receipts) {
    for (const [px, py] of corners(r, 0)) {
      const walls = [
        [pad - px, -1, 0],
        [px - (width - pad), 1, 0],
        [pad - py, 0, -1],
        [py - (height - pad), 0, 1],
      ];
      for (const [depth, nx, ny] of walls) {
        if (depth > 0) {
          resolve(r, null, px, py, nx, ny, depth);
        }
      }
      // The score and clock chips are solid: out through the nearest side.
      for (const b of [score.rect, game.rect]) {
        if (b && px > b.x0 && px < b.x1 && py > b.y0 && py < b.y1) {
          const sides = [[px - b.x0, 1, 0], [b.x1 - px, -1, 0], [py - b.y0, 0, 1], [b.y1 - py, 0, -1]];
          sides.sort((m, n) => m[0] - n[0]);
          const [depth, nx, ny] = sides[0];
          resolve(r, null, px, py, nx, ny, depth);
        }
      }
    }
  }

  const over = hitReceipt(mouseX, mouseY);
  for (const r of receipts) {
    r.hover += ((r === over ? 1 : 0) - r.hover) * Math.min(1, dt * 14);
  }
}

function receiptPath(ctx, w, h) {
  const z = (w / TEETH) * 0.5; // tooth depth
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2);
  ctx.lineTo(w / 2, -h / 2);
  ctx.lineTo(w / 2, h / 2 - z);
  for (let i = 0; i < TEETH; i++) {
    const x0 = w / 2 - (i / TEETH) * w;
    const step = w / TEETH;
    ctx.lineTo(x0 - step / 2, h / 2);
    ctx.lineTo(x0 - step, h / 2 - z);
  }
  ctx.closePath();
}

function drawReceipt(ctx, r) {
  const s = receiptScale(r);
  if (s <= 0.01) {
    return;
  }
  const { w, h, k } = r;
  const left0 = timeLeft(r);
  // Nearly due: it shakes, harder as it runs out.
  // Fakes shake too: a nearly-due fake is tempting to blast.
  const shake = !r.dying && left0 < SHAKE_AT ? 1 - left0 / SHAKE_AT : 0;
  ctx.save();
  ctx.translate(r.x + Math.sin(clock * 53) * 3 * shake, r.y + Math.cos(clock * 47) * 2 * shake);
  ctx.rotate(r.ang + Math.sin(clock * 38) * 0.06 * shake);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Flat paper, black outline and print. A fake's paper is only just lavender.
  const paper = r.fraud ? FAKE_PAPER : '#fff';
  const print = INK;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  // Toon shading: fill the shadow tone, then lay the
  // paper over it nudged towards the light, leaving a crescent on the far
  // edges. The nudge is screen-aligned, so the light stays put as it turns.
  const toLight = (d) => {
    const a = -r.ang;
    const lx = -0.7 * d;
    const ly = -0.7 * d;
    return [(lx * Math.cos(a) - ly * Math.sin(a)) / s, (lx * Math.sin(a) + ly * Math.cos(a)) / s];
  };
  if (r.fraud) {
    drawSkull(ctx, r);
  }
  receiptPath(ctx, w, h);
  ctx.fillStyle = r.fraud ? FAKE_SHADE : PAPER_SHADE;
  ctx.fill();
  ctx.save();
  receiptPath(ctx, w, h);
  ctx.clip();
  const [ox, oy] = toLight(LIGHT_OFF);
  ctx.translate(ox, oy);
  receiptPath(ctx, w, h);
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.restore();
  receiptPath(ctx, w, h);
  ctx.stroke();
  ctx.strokeStyle = print;

  // Print: merchant, date, dashed rule, items, rule, total on a yellow chip.
  const left = -w / 2 + 16 * k;
  const right = w / 2 - 16 * k;
  const inner = right - left;
  let y = -h / 2 + 22 * k;
  // A printed bar. On a fake, line i is nudged and tilted a touch.
  const bar = (x, yy, bw, bh, i) => {
    const w = r.fraud && i !== undefined ? r.wonk[i] : null;
    ctx.save();
    if (w) {
      ctx.translate(x + bw / 2 + w.dx * k, yy + w.dy * k);
      ctx.rotate(w.a);
      ctx.translate(-(x + bw / 2), -yy);
    }
    ctx.beginPath();
    ctx.roundRect(x, yy - bh / 2, bw, bh, bh / 2);
    ctx.fill();
    ctx.restore();
  };
  ctx.fillStyle = print;
  bar(-inner * r.header / 2, y, inner * r.header, 10 * k, 0);
  y += 15 * k;
  bar(-inner * 0.2, y, inner * 0.4, 4 * k, 1);
  y += 14 * k;
  const rule = (yy) => {
    ctx.save();
    ctx.setLineDash([5 * k, 5 * k]);
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.moveTo(left, yy);
    ctx.lineTo(right, yy);
    ctx.stroke();
    ctx.restore();
  };
  rule(y);
  y += 14 * k;
  r.items.forEach((f, i) => {
    bar(left, y, inner * f, 5 * k, i + 2);
    bar(right - inner * 0.18, y, inner * 0.18, 5 * k, i + 2);
    y += LINE_H * k;
  });
  rule(y);
  y += 22 * k;

  // Total chip: the yellow drains left to right as it nears its due date,
  // like a fuse. Fakes have one too, so they look the part.
  const cx = left - 5 * k;
  const cw = inner + 10 * k;
  const chip = () => {
    ctx.beginPath();
    ctx.roundRect(cx, y - 15 * k, cw, 30 * k, 8 * k);
  };
  ctx.lineWidth = 3 * k;
  ctx.strokeStyle = INK;
  {
    ctx.fillStyle = '#fff';
    chip();
    ctx.fill();
    ctx.save();
    chip();
    ctx.clip();
    // The fuse: yellow drains left to right. Its shadow tone sits along the
    // bottom, with a white glint along the top.
    const fw = cw * (r.dying ? 0 : left0);
    ctx.fillStyle = CHIP_SHADE;
    ctx.fillRect(cx, y - 15 * k, fw, 30 * k);
    ctx.fillStyle = YELLOW;
    ctx.fillRect(cx, y - 15 * k, fw, 22 * k);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(cx + 7 * k, y - 11 * k, Math.max(0, Math.min(fw - 14 * k, cw * 0.32)), 3.5 * k);
    ctx.restore();
  }
  chip();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${11 * k}px InterV, sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText(r.fraud ? 'T0TAL' : 'TOTAL', left + 2 * k, y + 1 * k); // a fake spells it with a zero
  ctx.font = `850 ${16 * k}px InterV, sans-serif`;
  ctx.textAlign = 'right';
  ctx.fillText(`$${r.total.toFixed(2)}`, right - 2 * k, y + 1 * k);

  // OVERDUE / BLOCKED stamp, slammed on at an angle.
  if (r.dying) {
    const u = constrain((clock - r.dying.at) / 0.14, 0, 1);
    const slam = 1 + 0.8 * (1 - u) * (1 - u);
    ctx.save();
    ctx.rotate(-0.28);
    ctx.scale(slam, slam);
    ctx.font = `900 ${24 * k}px InterV, sans-serif`;
    ctx.textAlign = 'center';
    const tw = ctx.measureText(r.dying.stamp).width + 22 * k;
    const th = 40 * k;
    ctx.beginPath();
    ctx.roundRect(-tw / 2, -th / 2, tw, th, 6 * k);
    ctx.fillStyle = r.fraud ? PURPLE : '#fff';
    ctx.fill();
    ctx.lineWidth = 5 * k;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.fillText(r.dying.stamp, 0, 2 * k);
    ctx.restore();
  }
  ctx.restore();
}

// How far a fake's skull is out from behind it, 0 (hidden) to 1: it pops up
// fast, has a look round, ducks back down and stays hidden for a while.
function skullPeek(r) {
  if (r.dying) {
    return 0;
  }
  const u = (clock * r.skull.rate + r.skull.phase) % 1;
  const ease = (t) => t * t * (3 - 2 * t);
  if (u < 0.1) return ease(u / 0.1);
  if (u < 0.5) return 1;
  if (u < 0.6) return 1 - ease((u - 0.5) / 0.1);
  return 0;
}

// A cartoon skull behind a fake receipt, drawn in the receipt's own space
// before its paper, so the paper hides its lower half. Same flat look as the
// receipts: white bone, thick black outline, black sockets.
function drawSkull(ctx, r) {
  const peek = skullPeek(r);
  if (peek <= 0.001) {
    return;
  }
  const { w, h, k } = r;
  const S = Math.min(w, h) * 0.5; // skull height
  const sk = r.skull;
  ctx.save();
  // Anchor on the chosen edge, then turn so the skull's "up" points outwards.
  if (sk.edge === 'top') {
    ctx.translate(sk.at * w, -h / 2);
  } else if (sk.edge === 'left') {
    ctx.translate(-w / 2, sk.at * h);
    ctx.rotate(-Math.PI / 2);
  } else {
    ctx.translate(w / 2, sk.at * h);
    ctx.rotate(Math.PI / 2);
  }
  // Rise out from behind the edge, leaning and looking round while it's up.
  const look = Math.sin(clock * 5 + sk.phase * 9) * 0.12 * peek;
  ctx.translate(0, S * 0.62 - peek * S * 1.02);
  ctx.rotate(sk.tilt * peek + look);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = INK;

  const cr = S * 0.42; // cranium radius
  const jw = S * 0.5, jh = S * 0.3, jy = S * 0.12; // jaw
  const bone = () => {
    ctx.beginPath();
    ctx.arc(0, -S * 0.08, cr, Math.PI * 0.82, Math.PI * 2.18);
    ctx.roundRect(-jw / 2, jy, jw, jh, [0, 0, jh * 0.45, jh * 0.45]);
  };
  // Shadow tone, then bone nudged up-left, as the receipts are lit.
  bone();
  ctx.fillStyle = PAPER_SHADE;
  ctx.fill();
  ctx.save();
  bone();
  ctx.clip();
  ctx.translate(-S * 0.05, -S * 0.06);
  bone();
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.restore();
  bone();
  ctx.stroke();

  // Sockets, nose, teeth.
  ctx.fillStyle = INK;
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(sx * S * 0.17, -S * 0.04, S * 0.12, S * 0.14, sx * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(0, S * 0.08);
  ctx.lineTo(-S * 0.05, S * 0.17);
  ctx.lineTo(S * 0.05, S * 0.17);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (const tx of [-0.12, 0, 0.12]) {
    ctx.moveTo(tx * S, jy + jh * 0.35);
    ctx.lineTo(tx * S, jy + jh * 0.95);
  }
  ctx.stroke();
  ctx.restore();
}

// Topmost receipt under (mx, my), or null.
function hitReceipt(mx, my) {
  for (let i = receipts.length - 1; i >= 0; i--) {
    const r = receipts[i];
    if (r.dying) {
      continue;
    }
    const a = -r.ang;
    const s = receiptScale(r);
    const dx = mx - r.x;
    const dy = my - r.y;
    const lx = (dx * Math.cos(a) - dy * Math.sin(a)) / s;
    const ly = (dx * Math.sin(a) + dy * Math.cos(a)) / s;
    if (Math.abs(lx) < r.w / 2 + 6 && Math.abs(ly) < r.h / 2 + 6) {
      return r;
    }
  }
  return null;
}

function cashIn(r) {
  receipts = receipts.filter((q) => q !== r);
  if (r.fraud) {
    // You paid the fraudster: no coins, money off, and it shows itself.
    lose(r.total, r.x, r.y, 'FRAUD');
  } else {
    gain(r.total, r.x, r.y);
    const t = totalT(r.total);
    // Bigger totals pay out more coins.
    const n = Math.round(lerp(6, 12, t));
    fireCoins(r.x, r.y, n, lerp(0.85, 1.1, t));
  }
  rings.push({ x: r.x, y: r.y, born: clock, size: Math.max(r.w, r.h) });
  pending.push({ at: clock + RESPAWN_DELAY, awayFrom: { x: r.x, y: r.y } });
  // The blast shoves the neighbours.
  for (const q of receipts) {
    const dx = q.x - r.x;
    const dy = q.y - r.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < SHOVE_R) {
      const f = SHOVE * (1 - d / SHOVE_R);
      q.vx += (dx / d) * f;
      q.vy += (dy / d) * f;
      q.av += random(-2.5, 2.5) * (1 - d / SHOVE_R);
    }
  }
}

// ---------- coins ----------

// One full flip of the coin, lit, for each tilt direction, as sprite sheets.
function renderCoinSheets() {
  const pd = Math.min(2, pixelDensity());
  const half = Coin.R * COIN_Z * COIN_SCALE + 14; // radius plus room for the edge
  const cell = Math.ceil(half * 2 * pd);
  const cols = 8;
  const sheets = [COIN_TILT, -COIN_TILT].map((tilt) => {
    const sheet = document.createElement('canvas');
    sheet.width = cell * cols;
    sheet.height = cell * Math.ceil(COIN_FRAMES / cols);
    const g = sheet.getContext('2d');
    for (let f = 0; f < COIN_FRAMES; f++) {
      g.setTransform(pd, 0, 0, pd, (f % cols) * cell, Math.floor(f / cols) * cell);
      Coin.draw(g, { x: half, y: half, z: COIN_Z, a: (f / COIN_FRAMES) * TWO_PI, tilt, roll: 0 }, COIN_SCALE);
    }
    return sheet;
  });
  return { sheets, cell, cols, half, pd };
}

function drawCoins(ctx) {
  if (!coinSheets) {
    return; // a moment at load, before the $ font is in
  }
  const { sheets, cell, cols, half, pd } = coinSheets;
  const base = ctx.getTransform();
  for (const c of coins) {
    const f = ((Math.round((c.a / TWO_PI) * COIN_FRAMES) % COIN_FRAMES) + COIN_FRAMES) % COIN_FRAMES;
    const cs = Math.cos(c.roll);
    const sn = Math.sin(c.roll);
    // base × translate(x, y) × rotate(roll), written out so no matrix objects
    // are made per coin.
    ctx.setTransform(
      base.a * cs + base.c * sn, base.b * cs + base.d * sn,
      base.c * cs - base.a * sn, base.d * cs - base.b * sn,
      base.a * c.x + base.c * c.y + base.e, base.b * c.x + base.d * c.y + base.f);
    ctx.drawImage(sheets[c.tilt > 0 ? 0 : 1], (f % cols) * cell, Math.floor(f / cols) * cell, cell, cell, -half, -half, half * 2, half * 2);
  }
  ctx.setTransform(base);
}

// A burst out of (x, y) in every direction with an upward kick.
function fireCoins(x, y, n, power) {
  for (let i = 0; i < n; i++) {
    const a = random(TWO_PI);
    const v = random(300, 950) * power;
    coins.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - random(450, 850) * power,
      z: COIN_Z,
      a: random(TWO_PI),
      spin: random([-1, 1]) * random(7, 15),
      tilt: random([-1, 1]) * COIN_TILT, // only the sign matters: it picks the sheet
      roll: random(-0.5, 0.5),
      rollSpeed: random([-1, 1]) * random(0.6, 2),
    });
  }
  if (coins.length > MAX_COINS) {
    coins.splice(0, coins.length - MAX_COINS);
  }
}

function stepCoins(dt) {
  for (const c of coins) {
    c.vy += GRAVITY * dt;
    c.vx *= Math.pow(0.6, dt);
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.a += c.spin * dt;
    c.roll += c.rollSpeed * dt;
  }
  coins = coins.filter((c) => c.y < height + 260);
}

// ---------- loop ----------

function mousePressed() {
  // Time's up: after a beat, a click starts a new round.
  if (game.phase === 'over') {
    if (clock - game.overAt > REPLAY_LOCK) {
      newRound();
    }
    return;
  }
  // The first click starts the clock (and still fires).
  if (game.phase === 'ready') {
    game.phase = 'play';
    game.start = clock;
  }
  // Recoil, and blast lines out of the logo.
  aim.kv += 26;
  blasts.push({ x: mouseX, y: mouseY, born: clock });
  const r = hitReceipt(mouseX, mouseY);
  if (r) {
    cashIn(r);
  } else {
    fireCoins(mouseX, mouseY, 2, 0.7);
  }
}

function draw() {
  const dt = Math.min(deltaTime / 1000, 1 / 30);
  clock += dt;
  // Before the first click, fuses don't burn: push every due date back.
  if (game.phase === 'ready') {
    for (const r of receipts) {
      if (clock - r.born > POP_IN) {
        r.born += dt;
      }
    }
  }
  if (game.phase === 'play' && clock - game.start >= GAME_TIME) {
    timeUp();
  }
  // Due dates: overdue receipts get stamped, stamped ones leave after a beat.
  for (const r of receipts) {
    if (!r.dying && clock - r.born > POP_IN + r.due) {
      expire(r);
    }
  }
  receipts = receipts.filter((r) => {
    if (r.dying && clock - r.dying.at > STAMP_TIME) {
      puff(r.x, r.y, Math.max(r.w, r.h));
      pending.push({ at: clock + 0.35, awayFrom: { x: r.x, y: r.y } });
      return false;
    }
    return true;
  });
  // Keep the field topped up (the right count can change with the window).
  if (game.phase !== 'over') {
    const live = receipts.filter((r) => !r.dying).length;
    for (let i = live + pending.length; i < receiptCount(); i++) {
      pending.push({ at: clock + 0.2 + (i - live) * 0.15, awayFrom: null });
    }
  }
  pending = pending.filter((p) => {
    if (game.phase === 'over') {
      return false;
    }
    if (clock >= p.at && receipts.length < receiptCount()) {
      receipts.push(makeReceipt(p.awayFrom));
      return false;
    }
    return true;
  });
  // Substeps keep fast knocks from tunnelling.
  for (let i = 0; i < 3; i++) {
    stepReceipts(dt / 3);
  }
  stepCoins(dt);
  stepAim(dt);

  background(BG);
  const ctx = drawingContext;
  receipts.forEach((r) => drawReceipt(ctx, r));
  drawSmoke(ctx);

  // Burst ring: a thick black outline that snaps out and thins away.
  const RING = 0.28;
  rings = rings.filter((g) => clock - g.born < RING);
  for (const g of rings) {
    const u = (clock - g.born) / RING;
    const e = 1 - Math.pow(1 - u, 3);
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 24 * Math.pow(1 - u, 1.5);
    ctx.beginPath();
    ctx.arc(g.x, g.y, g.size * (0.2 + 0.45 * e), 0, TWO_PI);
    ctx.stroke();
    ctx.restore();
  }

  drawScore(ctx, dt);
  drawClock(ctx, dt);
  drawCoins(ctx);
  drawFloats(ctx);
  drawBlasts(ctx);
  drawTimeUp(ctx);
  drawAim(ctx); // the cursor stays on top of everything, the card included
}

// ---------- cartoon smoke ----------

// A puff, in two beats. First a lumpy cloud of overlapping circles blooms
// out as one outlined shape. Then it breaks up: every lump splits into a few
// small puffs that fly on outward (and a little up), each dwindling away to
// nothing as it goes. Nothing is ever pulled back towards the middle.
// Drawn the cartoon way: every circle's outline first, then every fill on
// top, so touching circles merge into one outlined shape and separate into
// their own outlines as they spread. Each circle has a shadow crescent.
const SMOKE_LIFE = 1.0;
const SMOKE_SPLIT = 0.26; // seconds: when the cloud breaks into small puffs
const SMOKE_LINE = 6;     // px: one outline width for every circle, big or small

function puff(x, y, size) {
  const lumps = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TWO_PI + random(-0.3, 0.3);
    lumps.push({ ux: Math.cos(a), uy: Math.sin(a) * 0.85, d: size * random(0.12, 0.28), r: size * random(0.18, 0.27) });
  }
  lumps.push({ ux: 0, uy: 0, d: 0, r: size * 0.32 });
  // Each lump's small puffs: where in the lump they start, how big, and which
  // way they fly (roughly away from the centre).
  for (const l of lumps) {
    const base = l.d > 0 ? Math.atan2(l.uy, l.ux) : random(TWO_PI);
    l.kids = Array.from({ length: l.d > 0 ? 3 : 5 }, () => {
      const at = random(TWO_PI);
      // Outer lumps' puffs fly roughly away from the centre; the centre lump's
      // fly out along their own offset. Either way, always outward.
      const dir = l.d > 0 ? base + random(-0.8, 0.8) : at + random(-0.3, 0.3);
      return {
        ox: Math.cos(at) * random(0.15, 0.45), oy: Math.sin(at) * random(0.15, 0.45), // in lump radii
        rf: random(0.42, 0.6),
        dx: Math.cos(dir), dy: Math.sin(dir) * 0.85,
        v: size * random(0.35, 0.75),
        life: random(0.75, 1), // share of the remaining time it lasts
      };
    });
  }
  smokes.push({ x, y, born: clock, lumps });
}

const easeOut3 = (v) => 1 - Math.pow(1 - constrain(v, 0, 1), 3);

// A lump at time t (before the split): pops up to size and pushes out.
function lumpAt(m, l, t) {
  const bloom = easeOut3(t / 0.16);
  const spread = easeOut3(t / SMOKE_SPLIT);
  const r = l.r * (0.3 + 0.7 * bloom + 0.15 * spread);
  const d = l.d * (0.5 + 0.5 * bloom) + l.r * 0.35 * spread;
  return [m.x + l.ux * d, m.y + l.uy * d, r];
}

// Every circle of a puff at time t, as [x, y, radius].
function smokeCircles(m, t) {
  const lift = -60 * Math.pow(t / SMOKE_LIFE, 2);
  const out = [];
  if (t < SMOKE_SPLIT) {
    for (const l of m.lumps) {
      const [x, y, r] = lumpAt(m, l, t);
      out.push([x, y + lift, r]);
    }
    return out;
  }
  // After the split: the small puffs, starting where their lump was.
  const rest = SMOKE_LIFE - SMOKE_SPLIT;
  for (const l of m.lumps) {
    const [lx, ly, lr] = lumpAt(m, l, SMOKE_SPLIT);
    for (const k of l.kids) {
      const v = (t - SMOKE_SPLIT) / (rest * k.life);
      if (v >= 1) {
        continue;
      }
      const go = easeOut3(v) * k.v + (t - SMOKE_SPLIT) * k.v * 0.25; // fast, then drifting
      const r = lr * k.rf * Math.pow(1 - v, 0.8);
      // Once it's too small to carry the outline it's gone (no black dots).
      if (r > SMOKE_LINE * 0.9) {
        out.push([lx + k.ox * lr + k.dx * go, ly + k.oy * lr + k.dy * go + lift, r]);
      }
    }
  }
  return out;
}

let smokeLayer = null; // off-screen canvas each puff is drawn into before fading

function drawSmoke(ctx) {
  smokes = smokes.filter((m) => clock - m.born < SMOKE_LIFE);
  if (!smokes.length) {
    return;
  }
  const pd = pixelDensity();
  if (!smokeLayer) {
    smokeLayer = document.createElement('canvas');
  }
  if (smokeLayer.width !== width * pd || smokeLayer.height !== height * pd) {
    smokeLayer.width = width * pd;
    smokeLayer.height = height * pd;
  }
  const g = smokeLayer.getContext('2d');
  g.setTransform(pd, 0, 0, pd, 0, 0);
  g.clearRect(0, 0, width, height);
  for (const m of smokes) {
    const circles = smokeCircles(m, clock - m.born);
    // Outlines: the same width on every circle, big or small.
    g.fillStyle = INK;
    for (const [cx, cy, r] of circles) {
      g.beginPath();
      g.arc(cx, cy, r + SMOKE_LINE, 0, TWO_PI);
      g.fill();
    }
    // Shadow tone, then the lit white nudged up-left: a crescent per circle.
    // The white stays inside its circle, so it never eats into the outline.
    g.fillStyle = PAPER_SHADE;
    for (const [cx, cy, r] of circles) {
      g.beginPath();
      g.arc(cx, cy, r, 0, TWO_PI);
      g.fill();
    }
    g.fillStyle = '#fff';
    for (const [cx, cy, r] of circles) {
      g.beginPath();
      g.arc(cx - r * 0.12, cy - r * 0.12, r * 0.8, 0, TWO_PI);
      g.fill();
    }
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(smokeLayer, 0, 0);
  ctx.restore();
}

// ---------- the round ----------

// Time's up: every receipt goes up in smoke, nothing new comes in.
function timeUp() {
  game.phase = 'over';
  game.overAt = clock;
  for (const r of receipts) {
    puff(r.x, r.y, Math.max(r.w, r.h));
  }
  receipts = [];
  pending = [];
}

function newRound() {
  score.total = 0;
  score.shown = 0;
  floats = [];
  game.phase = 'play';
  game.start = clock;
  game.lastSec = GAME_TIME;
  const n = receiptCount();
  for (let i = 0; i < n; i++) {
    pending.push({ at: clock + 0.1 + i * 0.15, awayFrom: null });
  }
}

function secondsLeft() {
  if (game.phase === 'ready') {
    return GAME_TIME;
  }
  if (game.phase === 'over') {
    return 0;
  }
  return Math.max(0, GAME_TIME - (clock - game.start));
}

// Bottom right, mirroring the score: a TIME label over a chip. Before the
// first click it reads BLAST TO START. In the last 10 seconds the chip goes
// black and bumps on every second.
function drawClock(ctx, dt) {
  const left = secondsLeft();
  const sec = Math.ceil(left);
  if (sec !== game.lastSec) {
    if (game.phase === 'play' && sec <= 10) {
      game.pv += 16;
    }
    game.lastSec = sec;
  }
  const K = 380;
  const C = 2 * 0.4 * Math.sqrt(K);
  game.pv += (-K * game.pop - C * game.pv) * dt;
  game.pop += game.pv * dt;

  const k = Math.min(1, Math.max(0.65, width / 900));
  const pad = 22 * k;
  const urgent = game.phase === 'play' && left <= 10;
  const label = game.phase === 'ready' ? 'BLAST TO START' : 'TIME';
  const figure = sec >= 60 ? '1:00' : `0:${String(sec).padStart(2, '0')}`;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.font = `850 ${38 * k}px InterV, sans-serif`;
  const fw = ctx.measureText('0:00').width;
  const chipW = fw + 28 * k;
  const chipH = 54 * k;
  const x = width - pad - chipW;
  const y = height - pad - chipH;
  // Label and chip together, plus a little air, as an obstacle for receipts.
  game.rect = { x0: x - 12, y0: y - 28 * k, x1: width, y1: height };

  ctx.translate(x + chipW, y + chipH);
  ctx.scale(1 + 0.14 * game.pop, 1 + 0.14 * game.pop);
  ctx.translate(-(x + chipW), -(y + chipH));

  ctx.fillStyle = INK;
  ctx.font = `800 ${13 * k}px InterV, sans-serif`;
  ctx.textAlign = 'right';
  ctx.fillText(label, x + chipW - 2 * k, y - 9 * k);

  ctx.fillStyle = urgent ? INK : YELLOW;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(x, y, chipW, chipH, 12 * k);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = urgent ? '#fff' : INK;
  ctx.font = `850 ${38 * k}px InterV, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(figure, x + chipW / 2, y + chipH / 2 + 13 * k);
  ctx.restore();
}

// The time's-up card, popped in over the middle of the stage.
function drawTimeUp(ctx) {
  if (game.phase !== 'over') {
    return;
  }
  const t = clock - game.overAt - 0.25; // after the smoke's first burst
  if (t < 0) {
    return;
  }
  const u = constrain(t / 0.45, 0, 1);
  const c1 = 2.0;
  const pop = 1 + (c1 + 1) * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
  const k = Math.min(1, Math.max(0.6, width / 900));
  const w = 420 * k;
  const h = 250 * k;
  const owing = score.total < -0.004;
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-0.04);
  ctx.scale(pop, pop);
  // Card: white, outlined, with the same cool shadow crescent as the receipts.
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 22 * k);
  ctx.fillStyle = PAPER_SHADE;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.roundRect(-w / 2 - 9, -h / 2 - 9, w, h, 22 * k);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 22 * k);
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.font = `900 ${46 * k}px InterV, sans-serif`;
  ctx.fillText("TIME'S UP!", 0, -h / 2 + 64 * k);
  ctx.font = `800 ${13 * k}px InterV, sans-serif`;
  ctx.fillText('BILLS BLASTED', 0, -h / 2 + 98 * k);

  const figure = money.format(score.total);
  ctx.font = `850 ${40 * k}px InterV, sans-serif`;
  const cw = ctx.measureText(figure).width + 32 * k;
  const ch = 58 * k;
  ctx.beginPath();
  ctx.roundRect(-cw / 2, -h / 2 + 110 * k, cw, ch, 12 * k);
  ctx.fillStyle = owing ? INK : YELLOW;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = owing ? '#fff' : INK;
  ctx.fillText(figure, 0, -h / 2 + 110 * k + ch / 2 + 14 * k);

  // Once a click would restart, say so, gently pulsing.
  if (clock - game.overAt > REPLAY_LOCK) {
    ctx.font = `700 ${15 * k}px InterV, sans-serif`;
    ctx.fillStyle = INK;
    ctx.globalAlpha = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin((clock - game.overAt) * 5));
    ctx.fillText('Click to play again', 0, h / 2 - 22 * k);
  }
  ctx.restore();
}

// ---------- running total ----------

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

// Bottom left: a small label over the total, set on a yellow chip like the
// receipts' own. The figure rolls up to the new total and the chip jumps.
function drawScore(ctx, dt) {
  // Roll the shown figure up to the real one.
  score.shown += (score.total - score.shown) * Math.min(1, dt * 7);
  if (Math.abs(score.total - score.shown) < 0.005) {
    score.shown = score.total;
  }
  // Jump on a stiff spring.
  const K = 380;
  const C = 2 * 0.4 * Math.sqrt(K);
  score.pv += (-K * score.pop - C * score.pv) * dt;
  score.pop += score.pv * dt;

  const k = Math.min(1, Math.max(0.65, width / 900)); // smaller on phones
  const pad = 22 * k;
  const label = 'BILLS BLASTED';
  const figure = money.format(score.shown);
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.font = `850 ${38 * k}px InterV, sans-serif`;
  const fw = ctx.measureText(figure).width;
  const chipW = fw + 28 * k;
  const chipH = 54 * k;
  const x = pad;
  const y = height - pad - chipH;
  // Label and chip together, plus a little air, as an obstacle for receipts.
  score.rect = { x0: 0, y0: y - 28 * k, x1: x + Math.max(chipW, 150 * k) + 12, y1: height };

  ctx.translate(x, y + chipH);
  ctx.scale(1 + 0.14 * score.pop, 1 + 0.14 * score.pop);
  ctx.translate(-x, -(y + chipH));

  ctx.fillStyle = INK;
  ctx.font = `800 ${13 * k}px InterV, sans-serif`;
  ctx.fillText(label, x + 2 * k, y - 9 * k);

  // In the negative the chip goes black.
  const owing = score.shown < -0.004;
  ctx.fillStyle = owing ? INK : YELLOW;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(x, y, chipW, chipH, 12 * k);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = owing ? '#fff' : INK;
  ctx.font = `850 ${38 * k}px InterV, sans-serif`;
  ctx.fillText(figure, x + 14 * k, y + chipH / 2 + 13 * k);
  ctx.restore();
}

// +$ / -$ amounts that float up from where the money came or went: gains on
// a yellow chip, losses on a black one.
function drawFloats(ctx) {
  const LIFE = 1.1;
  floats = floats.filter((f) => clock - f.born < LIFE);
  const k = Math.min(1, Math.max(0.7, width / 900));
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `850 ${24 * k}px InterV, sans-serif`;
  for (const f of floats) {
    const u = (clock - f.born) / LIFE;
    const rise = 1 - Math.pow(1 - u, 3);
    const pop = Math.min(1, u / 0.12);
    const text = (f.label ? f.label + ' ' : '') + (f.amount < 0 ? '-' : '+') + money.format(Math.abs(f.amount));
    const tw = ctx.measureText(text).width + 18 * k;
    const th = 34 * k;
    ctx.save();
    ctx.globalAlpha = u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1;
    ctx.translate(f.x, f.y - 30 - 70 * rise);
    ctx.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop);
    ctx.beginPath();
    ctx.roundRect(-tw / 2, -th / 2, tw, th, 9 * k);
    ctx.fillStyle = f.amount < 0 ? INK : YELLOW;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = f.amount < 0 ? '#fff' : INK;
    ctx.fillText(text, 0, 1);
    ctx.restore();
  }
  ctx.restore();
}

// ---------- the Ramp cursor ----------

function stepAim(dt) {
  // Recoil on a stiff spring; leans in when it's over a receipt.
  const K = 420;
  const C = 2 * 0.45 * Math.sqrt(K);
  aim.kv += (-K * aim.kick - C * aim.kv) * dt;
  aim.kick += aim.kv * dt;
  const over = hitReceipt(mouseX, mouseY) ? 1 : 0;
  aim.lean += (over - aim.lean) * Math.min(1, dt * 14);
}

function drawAim(ctx) {
  if (!aim.shown) {
    return;
  }
  const k = (AIM_SIZE / 19) * (1 + 0.18 * aim.lean - 0.25 * aim.kick);
  ctx.save();
  ctx.translate(mouseX, mouseY);
  ctx.rotate(-0.12 - 0.25 * aim.lean + 0.45 * aim.kick);
  ctx.scale(k, k);
  ctx.translate(-9.5, -9.5);
  // A thin white keyline so it reads over black outlines and coins.
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3 / k;
  ctx.strokeStyle = '#fff';
  ctx.stroke(aimPath);
  ctx.fillStyle = INK;
  ctx.fill(aimPath);
  ctx.restore();
}

// Short black dashes that shoot out from the shot and vanish.
function drawBlasts(ctx) {
  const LIFE = 0.2;
  blasts = blasts.filter((b) => clock - b.born < LIFE);
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  for (const b of blasts) {
    const u = (clock - b.born) / LIFE;
    const e = 1 - Math.pow(1 - u, 3);
    ctx.lineWidth = 7 * (1 - u);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TWO_PI + 0.2;
      const r0 = 26 + 40 * e;
      const r1 = r0 + 22 * (1 - u);
      ctx.beginPath();
      ctx.moveTo(b.x + Math.cos(a) * r0, b.y + Math.sin(a) * r0);
      ctx.lineTo(b.x + Math.cos(a) * r1, b.y + Math.sin(a) * r1);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
