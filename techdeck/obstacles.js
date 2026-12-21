// ---------- the bag, bottom right: a kicker and a rail ----------
// Click one in the bag and it goes out into the world (or drag it out to where you want it). Once it is out, drag it
// about, tap it to turn it, and drop it back on the bag (or click it there) to put it away.
// The kicker gives a rolling board a bit of pop off its lip. The rail takes a board that comes down on it, and how it
// lands says what it does: along the rail on both trucks a 50-50 (just the front truck: a nosegrind, just the back: a
// 5-0), across it a boardslide (nose or tail on it: a noseslide or tailslide), at an angle a crooked or smith grind.
// It runs to the end and drops off, or a flick off a tail pops out. Sizes are in deck lengths; both are sticker-bombed.
const BAG_ON = RACK_ON;
const KICK = { len: 0.6, wide: 0.85, high: 0.18, curve: 2.1, pop: 2.3 };   // pop: the lift off the lip, deck lengths per second (enough to clear the rail)
const RAIL = { len: 2.07, high: 0.2, bar: 0.07, thick: 0.045, legIn: 0.16 };   // len: about half the big face painted on the floor
const GRIND_DRAG = 0.3, SLIDE_DRAG = 0.8;   // how quickly a grind and a slide slow along the rail (per second)
const STICKERS = ['clients-a', 'clients-b', 'clients-row', 'portflio', 'mail', 'eye'];
const obst = { kicker: null, rail: null };
try { const s = JSON.parse(localStorage.getItem('techdeck-obst') || '{}'); obst.kicker = s.kicker || null; obst.rail = s.rail || null; } catch (e) { /* none out */ }
const saveObst = () => localStorage.setItem('techdeck-obst', JSON.stringify(obst));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));   // a - b, the short way round
let obDrag = null, stickerImgs = [], kickTex = null, railTex = null;

const railLen = L => Math.min(RAIL.len * L, 0.41 * width);   // (kept on the page when it is narrow)
// where each goes when it first comes out of the bag, in deck lengths: the rail across the middle, up the page from
// where the board starts; the kicker down and to the left, rising toward the middle
function homeOf(key) {
  const L = deckLength();
  return key === 'rail' ? { x: 0, y: -0.85, yaw: 0 } : { x: -Math.min(1.7 * L, 0.28 * width) / L, y: 0.75, yaw: 0 };
}

// a spot on the floor in an obstacle's own terms: u along it (the kicker rises toward +u), v across, in px
function local(o, x, y) {
  const L = deckLength(), c = Math.cos(o.yaw), s = Math.sin(o.yaw), rx = x - o.x * L, ry = y - o.y * L;
  return [rx * c + ry * s, -rx * s + ry * c];
}
// the kicker under a spot on the floor: its height and slope there, or null off it
function kickerAt(x, y) {
  const o = BAG_ON && obst.kicker; if (!o) return null;
  const L = deckLength(), [u, v] = local(o, x, y), hl = KICK.len * L / 2;
  if (Math.abs(u) > hl || Math.abs(v) > KICK.wide * L / 2) return null;
  const t = (u + hl) / (2 * hl), H = KICK.high * L;
  return { z: H * Math.pow(t, KICK.curve), slope: H * KICK.curve * Math.pow(t, KICK.curve - 1) / (2 * hl), t };
}

// ---------- the kicker, in the physics ----------
// called each physics step once the board has moved: the floor under it, how it tips to match, and the walls
function kickerStep(d, dt, L, W) {
  const k = kickerAt(d.x, d.y), o = obst.kicker;
  d.sP = d.sR = 0;
  if (k && !d.air) {
    const s = Math.atan(k.slope), rel = o.yaw - d.yaw;
    d.sP = -s * Math.cos(rel); d.sR = s * Math.sin(rel);           // nose up the slope, or tipped across it
  }
  if (o) kickerWalls(d, L, W);
  return k;
}
// riding it: the board rises with the slope, and off the lip it pops
function kickerRide(d, k, wasOn, L, touching) {
  const o = obst.kicker;
  if (touching && k && !d.air) {
    const along = d.vx * Math.cos(o.yaw) + d.vy * Math.sin(o.yaw);
    d.vz = k.slope * along;                                        // the floor coming up under the wheels
    d.onKick = k.t;
  } else if (!k && d.onKick > 0.8 && !d.air) {                     // just rolled off the top
    const along = d.vx * Math.cos(o.yaw) + d.vy * Math.sin(o.yaw);
    if (along > 0.35 * L) {                                        // it just throws you: no timing needed (a flick on the way up pops higher)
      setStance(false, 0);
      d.vz = Math.max(0, d.vz) + KICK.pop * L * clamp(along / (2.5 * L), 0.85, 1.25);
      d.vz = Math.min(d.vz, 4.2 * L);                               // (fast, it goes further, not higher: it stays on the page)
      while (d.vz > 2.5 * L && !fits(d.z, d.vz / L)) d.vz -= 0.1 * L;
      Object.assign(d, { air: true, ollie: true, catch: false, tried: false, settle: 0, bop: false, flipped: false, planPitch: 0, roll0: d.roll, yaw0: d.yaw, kick: performance.now() });
    }
    d.onKick = 0;
  } else if (!k) d.onKick = 0;
}
// rolling into its back or sides: it knocks the board back (the low front edge is the way on)
function kickerWalls(d, L, W) {
  const o = obst.kicker, [u, v] = local(o, d.x, d.y), hl = KICK.len * L / 2, hw = KICK.wide * L / 2, R = 0.3 * L;
  const cu = clamp(u, -hl, hl), cv = clamp(v, -hw, hw), du = u - cu, dv = v - cv, dist = Math.hypot(du, dv);
  if (!dist || dist >= R) return;                                  // on it, or clear of it
  if (cu === -hl && Math.abs(v) <= hw) return;                     // coming on at the bottom
  const wall = KICK.high * L * Math.pow((cu + hl) / (2 * hl), KICK.curve);
  if (d.z + lowest(rot(d.yaw, d.pitch, d.roll), W) > wall - 0.01 * L) return;   // above it
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw), nu = du / dist, nv = dv / dist, nx = nu * c - nv * s, ny = nu * s + nv * c;
  d.x += nx * (R - dist); d.y += ny * (R - dist);
  const vn = d.vx * nx + d.vy * ny;
  if (vn < 0) { d.vx -= 1.4 * vn * nx; d.vy -= 1.4 * vn * ny; d.wy += (Math.random() - 0.5) * 4; }
}

// ---------- the rail, in the physics ----------
// where the rail runs under the board, in the board's own terms (u along it, v across), or null if it misses
function railHit(d, L, W) {
  const o = obst.rail, rl = railLen(L), c = Math.cos(o.yaw), s = Math.sin(o.yaw), bc = Math.cos(d.yaw), bs = Math.sin(d.yaw);
  let n = 0, su = 0, umin = 1e9, umax = -1e9;
  for (let k = 0; k <= 64; k++) {
    const t = -rl / 2 + rl * k / 64, rx = o.x * L + c * t - d.x, ry = o.y * L + s * t - d.y;
    const u = rx * bc + ry * bs, v = -rx * bs + ry * bc;
    if (Math.abs(u) < L / 2 && Math.abs(v) < 0.5 * W + 0.04 * L) { n++; su += u; umin = Math.min(umin, u); umax = Math.max(umax, u); }
  }
  if (!n) return null;
  let a = Math.abs(angDiff(o.yaw, d.yaw)); if (a > Math.PI / 2) a = Math.PI - a;   // 0: along the board, 90: across it
  return { u: su / n, umin, umax, a: a * 180 / Math.PI };
}
// coming down on the rail: lock on, and name it by how it landed
function railCatch(d, L, W) {
  const o = BAG_ON && obst.rail; if (!o || !d.air || d.vz >= 0) return false;
  const H = RAIL.high * L, M = rot(d.yaw, d.pitch, d.roll), low = d.z + lowest(M, W);
  const low0 = prev.z + lowest(rot(prev.yaw, prev.pitch, prev.roll), W);
  if (low > H || low0 < H - 0.04 * L) return false;               // not at the rail's height this step
  const hit = railHit(d, L, W); if (!hit) return false;
  if (M[8] < Math.cos(50 * Math.PI / 180)) {                       // on its side or upside down: it clatters off
    d.vz = Math.abs(d.vz) * 0.35; d.wr += (Math.random() - 0.5) * 6;
    const nx = -Math.sin(o.yaw), ny = Math.cos(o.yaw), side = Math.sign((d.x - o.x * L) * nx + (d.y - o.y * L) * ny) || 1;
    d.vx += nx * side * L; d.vy += ny * side * L;
    if (!PREVIEW) { flash('clipped the rail', 'bad'); streak = 0; showScore(); }
    return false;
  }
  return startGrind(d, hit, L, W);
}
function startGrind(d, hit, L, W) {
  const o = obst.rail, uT = TRUCK_U * W, zw = WHEEL_Z - WHEEL_R;
  const near = (a, b) => d.yaw + (Math.abs(angDiff(a, d.yaw)) < Math.abs(angDiff(b, d.yaw)) ? angDiff(a, d.yaw) : angDiff(b, d.yaw));
  let name, P, yaw = d.yaw, tilt = 0, slide = false, trail = 0;
  if (hit.a < 25) {                                                // along the rail: on the trucks
    yaw = near(o.yaw, o.yaw + Math.PI);
    const nose = hit.umin <= uT && hit.umax >= uT, tail = hit.umin <= -uT && hit.umax >= -uT;
    if (nose && !tail) { name = 'nosegrind'; P = [TRUCK_U, 0, zw]; tilt = 0.16; }
    else if (tail && !nose) { name = '5-0'; P = [-TRUCK_U, 0, zw]; tilt = -0.16; }
    else { name = '50-50'; P = [0, 0, zw]; trail = uT; }
  } else if (hit.a > 62) {                                         // across it: on the wood
    yaw = near(o.yaw + Math.PI / 2, o.yaw - Math.PI / 2); slide = true;
    if (Math.abs(hit.u) < 0.85 * uT) { name = 'boardslide'; P = [clamp(hit.u / W, -0.8, 0.8), 0, 0]; }
    else { name = hit.u > 0 ? 'noseslide' : 'tailslide'; P = [Math.sign(hit.u) * (TRUCK_U + 0.38), 0, 0]; }
    P[2] = surface(P[0], 0) - T / 2;
  } else if (hit.u >= 0) { name = 'crooked grind'; P = [TRUCK_U, 0, zw]; tilt = 0.12; }   // at an angle: one truck
  else { name = hit.a < 42 ? 'feeble grind' : 'smith grind'; P = [-TRUCK_U, 0, zw]; tilt = 0.14; }

  // a flip or shove on the way in: "kickflip to boardslide"
  const nr = d.flipped ? Math.round((d.roll - d.roll0) / TWO_PI_) : 0, ny = d.flipped ? Math.round((d.yaw - d.yaw0) / Math.PI) : 0, np = d.planPitch || 0;
  const into = nr || ny || np ? withStance(trickName(nr, ny, np)) + ' to ' : '';
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw), M = rot(d.yaw, d.pitch, d.roll);
  const wx = d.x + W * (M[0] * P[0] + M[1] * P[1] + M[2] * P[2]), wy = d.y + W * (M[3] * P[0] + M[4] * P[1] + M[5] * P[2]);
  const rl = railLen(L), s0 = (wx - o.x * L) * c + (wy - o.y * L) * s;
  if (Math.abs(s0) > rl / 2) return false;                         // the part that would be on it is past the end: it misses
  let vr = d.vx * c + d.vy * s;
  if (Math.abs(vr) < L) vr = (Math.sign(vr) || Math.sign(Math.cos(d.yaw) * c + Math.sin(d.yaw) * s) || 1) * L;   // always some way along it
  d.grind = {
    name: into + name, P, slide, trail, vr,
    s: s0,
    yaw, pitch: Math.round(d.pitch / Math.PI) * Math.PI + tilt, roll: Math.round(d.roll / Math.PI) * Math.PI, dz: 0,
  };
  const z0 = d.z;
  Object.assign(d, { air: false, catch: false, ollie: false, bop: false, settle: 0, wy: 0, wp: 0, wr: 0 });
  grindStep(d, 0, L, W);
  d.grind.dz = z0 - d.z; d.z = z0;
  d.flexV += FLEX_LAND * 0.5;
  if (!PREVIEW) flash(d.grind.name, 'meh');
  return true;
}
function grindStep(d, dt, L, W) {
  const G = d.grind, o = obst.rail;
  if (!o) { endGrind(d, L, false); return; }
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw), rl = railLen(L);
  G.vr *= Math.exp(-(G.slide ? SLIDE_DRAG : GRIND_DRAG) * dt);
  G.s += G.vr * dt;
  const e = dt ? 1 - Math.exp(-22 * dt) : 0;
  d.yaw += angDiff(G.yaw, d.yaw) * e; d.pitch += (G.pitch - d.pitch) * e; d.roll += (G.roll - d.roll) * e;
  G.dz *= Math.exp(-30 * dt);
  const M = rot(d.yaw, d.pitch, d.roll), P = G.P;                  // the contact point stays on the rail
  d.x = o.x * L + c * G.s - W * (M[0] * P[0] + M[1] * P[1] + M[2] * P[2]);
  d.y = o.y * L + s * G.s - W * (M[3] * P[0] + M[4] * P[1] + M[5] * P[2]);
  d.z = RAIL.high * L - W * (M[6] * P[0] + M[7] * P[1] + M[8] * P[2]) + G.dz;
  d.vx = c * G.vr; d.vy = s * G.vr; d.vz = 0;
  if (Math.sign(G.vr) * G.s > rl / 2 + G.trail) endGrind(d, L, true);   // off the end
  else if (Math.abs(G.vr) < 0.3 * L) endGrind(d, L, false);            // run out of speed: it tips off the side
}
function endGrind(d, L, offEnd) {
  const G = d.grind, o = obst.rail; d.grind = null;
  Object.assign(d, { air: true, vz: offEnd ? 0.5 * L : 0.15 * L, ollie: false, flipped: false, bop: false, tried: false, catch: false, settle: 0,
    planPitch: 0, roll0: d.roll, yaw0: d.yaw, wy: 0, wp: 0, wr: 0, afterGrind: G.name, offRail: performance.now() });
  if (!offEnd && o) {
    const nx = -Math.sin(o.yaw), ny = Math.cos(o.yaw), side = Math.sign((d.x - o.x * deckLength()) * nx + (d.y - o.y * deckLength()) * ny) || 1;
    d.vx += nx * side * 0.9 * L; d.vy += ny * side * 0.9 * L;
  }
}
// a board on the floor rolling into the rail bumps off it (it has to be ollied onto, or over)
function railWalls(d, L, W) {
  const o = BAG_ON && obst.rail; if (!o || d.grind || performance.now() - (d.offRail || 0) < 300) return;
  if (d.z + lowest(rot(d.yaw, d.pitch, d.roll), W) > RAIL.high * L - 0.02 * L) return;   // above it
  const rc = Math.cos(o.yaw), rs = Math.sin(o.yaw), rl = railLen(L), rx = d.x - o.x * L, ry = d.y - o.y * L;
  const s = rx * rc + ry * rs, n = -rx * rs + ry * rc, bc = Math.cos(d.yaw), bs = Math.sin(d.yaw);
  const ea = L / 2 * Math.abs(bc * rc + bs * rs) + 0.5 * W * Math.abs(-bs * rc + bc * rs);              // the board's reach along the rail
  const en = L / 2 * Math.abs(-bc * rs + bs * rc) + 0.5 * W * Math.abs(bs * rs + bc * rc) + RAIL.thick * L / 2;   // and across it
  if (Math.abs(n) >= en || s + ea < -rl / 2 || s - ea > rl / 2) return;
  const side = Math.sign(n) || 1, push = side * en - n;
  d.x -= rs * push; d.y += rc * push;
  const vn = -d.vx * rs + d.vy * rc;
  if (vn * side < 0) { d.vx += 1.4 * vn * rs; d.vy -= 1.4 * vn * rc; d.wy += (Math.random() - 0.5) * 4; }
}

// ---------- in and out of the bag ----------
function bagRect() { const b = el('bag'); return b ? b.getBoundingClientRect() : null; }
function overBag(px, py) { const r = bagRect(); return !!r && px > r.left - 12 && px < r.right + 12 && py > r.top - 12 && py < r.bottom + 12; }
function showBag() {
  const b = el('bag'); if (!b) return;
  b.querySelectorAll('button').forEach(btn => btn.classList.toggle('out', !!obst[btn.dataset.ob]));
  b.classList.toggle('drop', !!(obDrag && obDrag.moved && overBag(pointer.x, pointer.y)));
}
// an obstacle's outline on the screen, for clicks on it
function obstacleHull(key) {
  const o = obst[key]; if (!o) return null;
  const L = deckLength(), c = Math.cos(o.yaw), s = Math.sin(o.yaw);
  const [hl, hw, H] = key === 'rail' ? [railLen(L) / 2, 0.09 * L, RAIL.high * L] : [KICK.len * L / 2, KICK.wide * L / 2, KICK.high * L];
  const pts = [];
  for (const u of [-hl, hl]) for (const v of [-hw, hw]) for (const z of [0, H]) pts.push(project(o.x * L + u * c - v * s, o.y * L + u * s + v * c, z));
  return convexHull(pts);
}
function inHull(h, px, py) {
  if (!h) return false;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    if ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]) < 0) return false;
  }
  return true;
}
const obstacleAt = (px, py) => !BAG_ON ? null : inHull(obstacleHull('rail'), px, py) ? 'rail' : inHull(obstacleHull('kicker'), px, py) ? 'kicker' : null;

// a press on the bag, or on an obstacle out in the world: returns true if it took it
function obstaclePress(e) {
  if (!BAG_ON) return false;
  const btn = e.target.closest && e.target.closest('#bag button');
  const key = btn ? btn.dataset.ob : obstacleAt(e.clientX, e.clientY);
  if (!key) return !!(e.target.closest && e.target.closest('#bag'));
  const L = deckLength(), g = unproject(e.clientX, e.clientY, 0);
  obDrag = { key, x0: e.clientX, y0: e.clientY, moved: false, fromBag: !!btn, wasOut: !!obst[key] };
  if (btn && !obst[key]) obst[key] = Object.assign(homeOf(key), { x: g[0] / L, y: g[1] / L, hidden: true });   // follows the finger out of the bag
  const o = obst[key]; obDrag.ox = g[0] / L - o.x; obDrag.oy = g[1] / L - o.y;
  if (key === 'rail' && deck.grind) endGrind(deck, L, false);      // moving the rail out from under a grind drops the board
  showBag();
  return true;
}
function obstacleMove(px, py) {
  const D = obDrag; if (!D) return false;
  if (!D.moved && Math.hypot(px - D.x0, py - D.y0) > 6) D.moved = true;
  if (D.moved && !(D.fromBag && D.wasOut)) {
    const o = obst[D.key], L = deckLength(), g = unproject(clamp(px, 0, width), clamp(py, 0.12 * height, height), 0);
    o.x = g[0] / L - D.ox; o.y = g[1] / L - D.oy; o.hidden = overBag(px, py);
  }
  showBag();
  return true;
}
function obstacleRelease(px, py) {
  const D = obDrag; if (!D) return false;
  obDrag = null;
  const o = obst[D.key];
  if (D.fromBag && !D.moved) {                                     // a click in the bag: out to its spot, or back in
    obst[D.key] = D.wasOut ? null : homeOf(D.key);
  } else if (D.moved && overBag(px, py)) obst[D.key] = null;       // dropped back on the bag
  else if (!D.moved) o.yaw += Math.PI / 4;                         // a tap on it out in the world: a turn
  else if (o) delete o.hidden;
  if (D.key === 'rail' && !obst.rail && deck.grind) endGrind(deck, deckLength(), false);
  saveObst(); showBag();
  return true;
}

// ---------- drawing ----------
// sticker-bombed: the stickers (Stephen's sheet, and the peeps off the decks, each with a white die-cut edge), thrown
// on all over, overlapping, at all angles. A seeded shuffle, so it is the same bombing every time
function makeStickerArt() {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const edged = (src, w, h, pad) => {                              // a white die-cut edge round a picture
    const c = scratch(w + 2 * pad, h + 2 * pad), x = c.getContext('2d'), m = scratch(w + 2 * pad, h + 2 * pad), mx = m.getContext('2d');
    mx.drawImage(src, pad, pad, w, h); mx.globalCompositeOperation = 'source-in'; mx.fillStyle = '#FAFAF6'; mx.fillRect(0, 0, m.width, m.height);
    for (let k = 0; k < 16; k++) { const a = k / 16 * TWO_PI_; x.drawImage(m, Math.cos(a) * pad * 0.8, Math.sin(a) * pad * 0.8); }
    x.drawImage(src, pad, pad, w, h);
    return c;
  };
  const art = stickerImgs.filter(im => im && im.width).map(im => im.canvas || im.elt);
  DECKS.forEach(dk => { if (dk.img) art.push(edged(cutPeep(dk.img, 300).c, 300, 300, 10)); });
  if (!art.length) return null;
  const pickArt = () => art[Math.floor(rnd() * art.length)];
  const stick = (x, im, cx, cy, size, turn) => {
    const k = size / Math.max(im.width, im.height);
    x.save(); x.translate(cx, cy); x.rotate(turn);
    x.shadowColor = 'rgba(0,0,0,0.25)'; x.shadowBlur = 3; x.shadowOffsetY = 1;
    x.drawImage(im, -im.width * k / 2, -im.height * k / 2, im.width * k, im.height * k);
    x.restore();
  };
  // the kicker: plywood, bombed edge to edge
  const K = scratch(1024, 1024), kx = K.getContext('2d');
  kx.fillStyle = '#B8894F'; kx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 90; i++) {                                   // a little grain
    kx.strokeStyle = `rgba(${rnd() < 0.5 ? '90,55,20' : '230,190,130'},${0.06 + 0.08 * rnd()})`; kx.lineWidth = 1 + 3 * rnd();
    const y = rnd() * 1024; kx.beginPath(); kx.moveTo(0, y); kx.bezierCurveTo(340, y + 30 * (rnd() - 0.5), 680, y + 30 * (rnd() - 0.5), 1024, y + 20 * (rnd() - 0.5)); kx.stroke();
  }
  for (let i = 0; i < 46; i++) stick(kx, pickArt(), rnd() * 1100 - 38, rnd() * 1100 - 38, 150 + 190 * rnd(), (rnd() - 0.5) * 1.6);
  // the rail's sides: bare steel, stickered along most of it
  const R = scratch(2048, 64), rx = R.getContext('2d'), sheen = rx.createLinearGradient(0, 0, 0, 64);
  sheen.addColorStop(0, '#9A9CA2'); sheen.addColorStop(0.5, '#C9CBD0'); sheen.addColorStop(1, '#6E7076');
  rx.fillStyle = sheen; rx.fillRect(0, 0, 2048, 64);
  for (let x = 30; x < 2020;) { const size = 54 + 26 * rnd(); stick(rx, pickArt(), x, 32 + 8 * (rnd() - 0.5), size, (rnd() - 0.5) * 0.7); x += size * (0.45 + 0.6 * rnd()); }
  kickTex = fromCanvas(K); railTex = fromCanvas(R);
}

// a soft shadow for an obstacle: its box, thrown away from the lamp (or down and right with no lamps)
function obstacleShadow(o, hl, hw, H) {
  const L = deckLength(), c = Math.cos(o.yaw), s = Math.sin(o.yaw), gl = drawingContext, pts = [];
  for (const u of [-hl, hl]) for (const v of [-hw, hw]) for (const z of [0, H]) pts.push([o.x * L + u * c - v * s, o.y * L + u * s + v * c, z]);
  const lp = LOOK.lamps && LOOK.lamps[0], P = lp && lampAt(lp);
  const hull = convexHull(pts.map(([x, y, z]) => P ? [P[0] + (x - P[0]) * P[2] / (P[2] - z), P[1] + (y - P[1]) * P[2] / (P[2] - z)] : [x + SHADOW_X * z, y + SHADOW_Y * z]));
  let cx = 0, cy = 0; hull.forEach(p => { cx += p[0]; cy += p[1]; }); cx /= hull.length; cy /= hull.length;
  gl.disable(gl.DEPTH_TEST); blendMode(MULTIPLY);
  const a = 1 - 0.55 * (LOOK.shade || 0.3), layers = 4;
  fill(255 * Math.pow(a, 1 / layers));
  for (let k = layers - 1; k >= 0; k--) {
    const g = 1 + 0.025 * k;
    beginShape(); hull.forEach(p => vertex(cx + (p[0] - cx) * g, cy + (p[1] - cy) * g, 0.4)); endShape(CLOSE);
  }
  blendMode(BLEND); gl.enable(gl.DEPTH_TEST);
}
function drawObstacles() {
  if (!BAG_ON || !(obst.kicker || obst.rail)) return;
  if (!kickTex && stickerImgs.length) makeStickerArt();
  const L = deckLength();
  noStroke();
  const k = obst.kicker, r = obst.rail;
  if (k && !k.hidden) obstacleShadow(k, KICK.len * L / 2, KICK.wide * L / 2, KICK.high * L);
  if (r && !r.hidden) obstacleShadow(r, railLen(L) / 2, 0.06 * L, RAIL.high * L);
  if (k && !k.hidden) drawKicker(k, L);
  if (r && !r.hidden) drawRail(r, L);
  mip(kickTex); mip(railTex);
}
function drawKicker(o, L) {
  const hl = KICK.len * L / 2, hw = KICK.wide * L / 2, H = KICK.high * L, N = 16, z = t => H * Math.pow(t, KICK.curve);
  lightBoard(o.x * L, o.y * L);
  push();
  translate(o.x * L, o.y * L, 0); rotateZ(o.yaw);
  if (kickTex) texture(kickTex); else fill(184, 137, 79);
  beginShape(TRIANGLE_STRIP);                                      // the ride: curving up to the lip
  for (let i = 0; i <= N; i++) {
    const t = i / N, u = -hl + 2 * hl * t, sl = H * KICK.curve * Math.pow(t, KICK.curve - 1) / (2 * hl), n = Math.hypot(sl, 1);
    normal(-sl / n, 0, 1 / n); vertex(u, -hw, z(t), t * 0.62, 0);
    normal(-sl / n, 0, 1 / n); vertex(u, hw, z(t), t * 0.62, Math.min(1, 1.04 * KICK.wide));
  }
  endShape();
  fill(112, 78, 42);                                               // the sides and back: bare ply, darker, so the wedge reads
  for (const sd of [-1, 1]) {
    beginShape(TRIANGLE_STRIP);
    for (let i = 0; i <= N; i++) { const t = i / N, u = -hl + 2 * hl * t; normal(0, sd, 0); vertex(u, sd * hw, z(t)); normal(0, sd, 0); vertex(u, sd * hw, 0); }
    endShape();
  }
  fill(84, 58, 32);
  beginShape(); normal(1, 0, 0); vertex(hl, -hw, 0); vertex(hl, hw, 0); vertex(hl, hw, H); vertex(hl, -hw, H); endShape(CLOSE);
  fill(150, 152, 158); push(); translate(hl - 0.012 * L, 0, H - 0.003 * L); box(0.024 * L, 2 * hw, 0.01 * L); pop();   // a steel edge on the lip
  pop();
}
function drawRail(o, L) {
  const rl = railLen(L), H = RAIL.high * L, b = RAIL.bar * L, th = RAIL.thick * L;
  lightBoard(o.x * L, o.y * L);
  push();
  translate(o.x * L, o.y * L, 0); rotateZ(o.yaw);
  fill(176, 178, 184); push(); translate(0, 0, H - b / 2); box(rl, th, b); pop();   // the bar
  for (const sd of [-1, 1]) {                                      // the legs and feet
    const x = sd * (rl / 2 - RAIL.legIn * L);
    fill(28, 28, 30); push(); translate(x, 0, (H - b) / 2); box(0.032 * L, 0.032 * L, H - b); pop();
    push(); translate(x, 0, 0.005 * L); box(0.07 * L, 0.2 * L, 0.01 * L); pop();
  }
  if (railTex) {                                                   // stickers down both sides of the bar
    texture(railTex);
    for (const sd of [-1, 1]) {
      const y = sd * (th / 2 + 0.3);
      beginShape();
      normal(0, sd, 0); vertex(-rl / 2, y, H - b, sd > 0 ? 0 : 1, 1); vertex(rl / 2, y, H - b, sd > 0 ? 1 : 0, 1);
      vertex(rl / 2, y, H, sd > 0 ? 1 : 0, 0); vertex(-rl / 2, y, H, sd > 0 ? 0 : 1, 0);
      endShape(CLOSE);
    }
  }
  pop();
}
// put back in reach anything left off the page (after the window changes size)
function keepObstaclesInShot() {
  if (!BAG_ON || obDrag) return;
  for (const key of ['kicker', 'rail']) {
    const o = obst[key]; if (!o) continue;
    const L = deckLength(), s = project(o.x * L, o.y * L, 0);
    if (s[0] < 0.04 * width || s[0] > 0.96 * width || s[1] < 0.1 * height || s[1] > 0.96 * height) { obst[key] = homeOf(key); saveObst(); }
  }
}
// a press goes to the bag or an obstacle only when it is not for the board: the board in the air (a stomp), or a
// finger on the board on the floor, comes first
function obstaclePressFirst(e) {
  if (!BAG_ON) return false;
  if (e.target.closest && e.target.closest('#bag')) return obstaclePress(e);
  if (deck.grind || (deck.air && overBoard(e.clientX, e.clientY)) || (!deck.air && zoneAt(e.clientX, e.clientY))) return false;
  return obstaclePress(e);
}
