// The camcorder. A REC button at the bottom, a VX1000-ish viewfinder while it runs, and a 20 second clip of the board that
// is scored on its tricks. The best take of the day becomes the "clip of the day".
//
// How it works:
//  - a clip is the board's movement sampled 30 times a second (in deck lengths, so it plays back at any window size),
//    plus the kicker and rail's positions and the list of landings. A 20s clip is about 30 KB.
//  - it is replayed live in the game's own renderer with the VHS look on top, so it is sharp and tiny to store.
//  - DOWNLOAD records that replay to a video and squeezes it with ffmpeg (ffmpeg.wasm, loaded only when you ask).
//  - sharing "clip of the day" between people needs the little Cloudflare Worker in tools/techdeck-clip-worker/. Put its
//    address in CLIP_API (or set window.TECHDECK_CLIP_API before this script). With none, clips live in this browser only.
//
// sketch.js calls CLIP.tick() every frame and CLIP.land() / CLIP.bail() when the board lands.

(() => {
  const CLIP_API = '';                                  // e.g. 'https://techdeck-clips.<you>.workers.dev'
  const API = (window.TECHDECK_CLIP_API || CLIP_API).replace(/\/$/, '');
  const MAX_MS = 20000, FPS = 30, FALL = 3;             // a clip is 20s at most; each fall costs 3 points
  const root = document.documentElement;
  const off = root.classList.contains('phone') || (typeof PREVIEW !== 'undefined' && PREVIEW) ||
    (root.classList.contains('embedded') && !root.classList.contains('folio'));
  const noop = { replaying: false, recording: false, tick() {}, land() {}, bail() {}, points: () => 0 };
  if (off) { window.CLIP = noop; return; }

  const FONT = 'ui-monospace, "SF Mono", Menlo, "Courier New", monospace';
  const S = { mode: 'idle', t0: 0, last: 0, frames: [], events: [], obs: [], sig: '', score: 0, falls: 0, tricks: 0, stomps: 0, take: null, replay: null, today: null, ff: null };
  const today = () => new Date().toISOString().slice(0, 10);        // the day turns over at midnight UTC, for everyone
  const q = v => Math.round(v * 1000);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clean = s => String(s || '').toUpperCase().replace(/[^A-Z0-9 _.\-]/g, '').trim().slice(0, 12);

  // ---------- points ----------
  // ollie 1, kickflip 4, varial kickflip 6, tre flip 8, impossible 8+, nollie / fakie +1 each
  const points = (nr, ny, np, nollie, fakie) => Math.round(1 + 3 * Math.abs(nr) + 2 * Math.abs(ny) + (np ? 8 : 0) + (nollie ? 1 : 0) + (fakie ? 1 : 0));
  const scoreOf = events => Math.max(0, events.reduce((s, e) => s + (e.k === 'stomp' ? e.p : e.k === 'make' ? Math.round(e.p / 2) : e.k === 'bail' ? -FALL : 0), 0));

  // ---------- styles and parts ----------
  const css = document.createElement('style');
  css.textContent = `
    :root { --recb: 28px; }
    .folio { --recb: 96px; }
    #hint { bottom: calc(var(--recb) + 96px) !important; }
    #rec { position: fixed; z-index: 6; left: 50%; bottom: calc(var(--recb) + env(safe-area-inset-bottom)); translate: -50% 0; width: 88px; height: 88px; padding: 0; border: 0; border-radius: 50%; cursor: pointer; touch-action: manipulation;
      background: radial-gradient(circle at 50% 35%, #6b6a67, #2a2a28 70%); box-shadow: 0 0 0 3px #111, 0 6px 14px rgba(0,0,0,.55), inset 0 2px 3px rgba(255,255,255,.25);
      font: 700 10px/1 ${FONT}; letter-spacing: .14em; color: #ddd; text-transform: uppercase; display: grid; place-items: center; }
    #rec::before { content: ''; position: absolute; inset: 9px; border-radius: 50%; background: repeating-conic-gradient(#1b1b1a 0 6deg, #3b3b39 6deg 12deg); box-shadow: inset 0 0 0 2px #111; }
    #rec i { position: relative; width: 50px; height: 50px; border-radius: 50%; display: grid; place-items: center; transition: transform .08s;
      background: radial-gradient(circle at 38% 30%, #ff8a7a 0, #e3261b 38%, #8e0d07 100%); box-shadow: 0 2px 5px rgba(0,0,0,.6), inset 0 -3px 6px rgba(0,0,0,.35); }
    #rec:active i { transform: scale(.93); }
    #rec b { font: inherit; color: #fff; text-shadow: 0 1px 2px #600; font-size: 9px; letter-spacing: .12em; }
    #rec.on i { animation: recpulse 1s steps(2) infinite; }
    #rec.on b::before { content: ''; display: block; width: 14px; height: 14px; background: #fff; margin: 0 auto; border-radius: 2px; }
    #rec.on b span { display: none; }
    @keyframes recpulse { 50% { filter: brightness(.55); } }
    #rec small { position: absolute; bottom: -17px; left: 50%; translate: -50% 0; font-size: 9px; letter-spacing: .16em; color: #b9b7b1; white-space: nowrap; }
    #vhs { position: fixed; inset: 0; width: 100%; height: 100%; z-index: 3; pointer-events: none; display: none; }
    .vhs #vhs { display: block; }
    .vhs .back, .vhs #hint, .vhs #score, .vhs #bag { opacity: 0; pointer-events: none; transition: opacity .2s; }
    .vhs #defaultCanvas0 { filter: contrast(1.14) saturate(1.28) brightness(1.02) blur(.5px) hue-rotate(-5deg); }
    #cotd { position: fixed; z-index: 5; top: 120px; right: 28px; text-align: right; font: 11px/1.5 ${FONT}; letter-spacing: .08em; text-transform: uppercase; color: #cfcdc6; cursor: pointer; background: none; border: 0; padding: 0; }
    #cotd b { display: block; color: #fff; font-weight: 600; font-size: 12px; }
    #cotd:hover b { color: #E4F222; }
    .vhs #cotd { opacity: 0; pointer-events: none; }
    #clipShield { position: fixed; inset: 0; z-index: 7; display: none; cursor: pointer; }
    .replaying #clipShield { display: block; }
    #clipPanel { position: fixed; z-index: 8; left: 50%; top: 50%; translate: -50% -50%; width: min(92vw, 380px); background: rgba(12,10,8,.92); color: #f0eee8; border: 1.5px solid #f0eee8; padding: 20px 22px 18px;
      font: 12px/1.5 ${FONT}; letter-spacing: .06em; text-transform: uppercase; display: none; box-shadow: 0 0 0 4px rgba(0,0,0,.5), 0 18px 40px rgba(0,0,0,.6); }
    #clipPanel.show { display: block; }
    #clipPanel h3 { margin: 0 0 2px; font-size: 11px; font-weight: 400; color: #ff4a3d; letter-spacing: .2em; }
    #clipPanel .big { font-size: 44px; line-height: 1.05; font-weight: 700; letter-spacing: 0; }
    #clipPanel .sub, #clipPanel .line { color: #b9b7b1; margin: 4px 0 0; }
    #clipPanel .line b { color: #E4F222; font-weight: 600; }
    #clipPanel .name { margin: 14px 0 0; display: flex; gap: 8px; }
    #clipPanel input { flex: 1; min-width: 0; font: 600 14px ${FONT}; letter-spacing: .14em; text-transform: uppercase; background: #000; color: #E4F222; border: 1.5px solid #E4F222; padding: 8px 10px; outline: none; }
    #clipPanel button { font: 600 11px ${FONT}; letter-spacing: .12em; text-transform: uppercase; background: #f0eee8; color: #0c0a08; border: 0; padding: 9px 12px; cursor: pointer; }
    #clipPanel button.ghost { background: transparent; color: #f0eee8; border: 1.5px solid #f0eee8; }
    #clipPanel button.go { background: #E4F222; }
    #clipPanel button:disabled { opacity: .4; cursor: default; }
    #clipPanel .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
    #clipPanel button.x { position: absolute; top: 6px; right: 8px; background: none; color: #f0eee8; border: 0; padding: 2px 8px; font-size: 22px; line-height: 1; letter-spacing: 0; }
    #clipPanel .st { margin: 10px 0 0; min-height: 1.5em; color: #E4F222; }
  `;
  document.head.appendChild(css);

  const vhs = Object.assign(document.createElement('canvas'), { id: 'vhs' });
  const shield = Object.assign(document.createElement('div'), { id: 'clipShield' });
  const rec = document.createElement('button');
  rec.id = 'rec'; rec.type = 'button'; rec.setAttribute('aria-label', 'Record a 20 second clip');
  rec.innerHTML = '<i><b><span>REC</span></b></i><small>20s clip</small>';
  const cotd = Object.assign(document.createElement('button'), { id: 'cotd', type: 'button' });
  cotd.hidden = true;
  const panel = Object.assign(document.createElement('div'), { id: 'clipPanel' });
  panel.innerHTML = `<button class="x" data-a="close" type="button" aria-label="Close">\u00d7</button><h3>TAPE ENDED</h3><div class="big"></div><p class="sub"></p><p class="line"></p>
    <div class="name" hidden><input maxlength="12" placeholder="YOUR NAME" autocomplete="off" spellcheck="false"><button class="go" type="button">Take the clip</button></div>
    <div class="row"><button class="ghost" data-a="watch" type="button">Watch</button><button class="ghost" data-a="dl" type="button">Download</button><button data-a="again" type="button">Record again</button></div>
    <p class="st"></p>`;
  document.body.append(vhs, shield, rec, cotd, panel);
  const $ = s => panel.querySelector(s), nameBox = $('.name'), nameIn = nameBox.querySelector('input'), st = $('.st');

  // ---------- the VHS look ----------
  const scan = document.createElement('canvas'); scan.width = 1; scan.height = 4;
  { const g = scan.getContext('2d'); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, 0, 1, 1); g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(0, 1, 1, 1); }
  const grain = Array.from({ length: 6 }, () => {
    const c = document.createElement('canvas'); c.width = c.height = 160; const g = c.getContext('2d'), id = g.createImageData(160, 160);
    for (let i = 0; i < id.data.length; i += 4) { const v = 90 + Math.random() * 150 | 0; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    g.putImageData(id, 0, 0); return c;
  });
  const pad2 = n => String(n).padStart(2, '0');
  const tc = ms => `${pad2(Math.floor(ms / 60000))}:${pad2(Math.floor(ms / 1000) % 60)}:${pad2(Math.floor(ms / 1000 * FPS) % FPS)}`;
  function ghost(g, str, x, y, size, align = 'left', col = '#fff') {
    g.font = `700 ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgba(255,40,70,.55)'; g.fillText(str, x - size * 0.06, y);
    g.fillStyle = 'rgba(40,220,255,.5)'; g.fillText(str, x + size * 0.06, y);
    g.fillStyle = col; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = size * 0.2; g.fillText(str, x, y); g.shadowBlur = 0;
  }
  // g: a 2D context, w / h its size. o: { mode: 'rec' | 'play', ms, n (frame counter), score, falls, label }
  function paintVHS(g, w, h, o) {
    const u = Math.max(0.75, Math.min(1.6, w / 1100));
    g.clearRect(0, 0, w, h);
    g.fillStyle = g.createPattern(scan, 'repeat'); g.fillRect(0, 0, w, h);                         // scanlines
    g.save(); g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.32;                     // grain
    g.translate(Math.random() * 160 | 0, Math.random() * 160 | 0);
    g.fillStyle = g.createPattern(grain[o.n % grain.length], 'repeat'); g.fillRect(-160, -160, w + 320, h + 320); g.restore();
    const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);   // vignette
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.62)'); g.fillStyle = v; g.fillRect(0, 0, w, h);
    const by = ((o.ms / 1000 * 0.11) % 1.2 - 0.1) * h;                                           // a slow tracking band
    g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(0, by, w, h * 0.045);
    g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(((Math.sin(o.ms / 90) + 1) * 6) | 0, by + h * 0.045, w, 2 * u);
    g.fillStyle = 'rgba(30,10,60,.07)'; g.fillRect(0, 0, w, h);
    // viewfinder
    const m = 0.065 * Math.min(w, h), len = 30 * u;
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2.5 * u; g.beginPath();
    [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]].forEach(([x, y, sx, sy]) => { g.moveTo(x, y + sy * len); g.lineTo(x, y); g.lineTo(x + sx * len, y); });
    g.moveTo(w / 2 - 9 * u, h / 2); g.lineTo(w / 2 + 9 * u, h / 2); g.moveTo(w / 2, h / 2 - 9 * u); g.lineTo(w / 2, h / 2 + 9 * u); g.stroke();
    const fs = 17 * u, x0 = m + 10 * u, x1 = w - m - 10 * u;
    if (o.mode === 'rec') {
      if (Math.floor(o.ms / 500) % 2 === 0) { g.fillStyle = '#ff2a1f'; g.beginPath(); g.arc(x0 + 7 * u, m + 22 * u, 7 * u, 0, 6.2832); g.fill(); }
      ghost(g, 'REC', x0 + 22 * u, m + 28 * u, fs);
    } else ghost(g, '\u25B6 PLAY', x0, m + 28 * u, fs);
    ghost(g, 'SP', x0, m + 54 * u, fs * 0.8);
    const bx = x1 - 34 * u;                                                                         // battery
    g.strokeStyle = '#fff'; g.lineWidth = 2 * u; g.strokeRect(bx, m + 12 * u, 30 * u, 15 * u); g.fillStyle = '#fff'; g.fillRect(bx + 30 * u, m + 16 * u, 3 * u, 7 * u);
    for (let i = 0; i < 3; i++) g.fillRect(bx + (3 + i * 9) * u, m + 15 * u, 7 * u, 9 * u);
    ghost(g, `PTS ${o.score}`, x1, m + 54 * u, fs * 0.9, 'right');
    if (o.falls) ghost(g, `FALLS ${o.falls}`, x1, m + 76 * u, fs * 0.7, 'right', '#ff8a80');
    ghost(g, tc(o.ms), x0, h - m - 30 * u, fs * 1.5);
    ghost(g, `/ ${tc(MAX_MS)}`, x0, h - m - 8 * u, fs * 0.8, 'left', '#d6d3cb');
    const d = new Date();
    ghost(g, d.toLocaleString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }).toUpperCase().replace(',', ''), x1, h - m - 30 * u, fs, 'right');
    ghost(g, d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }), x1, h - m - 8 * u, fs * 0.8, 'right', '#d6d3cb');
    if (o.label) ghost(g, o.label, w / 2, h - m - 8 * u, fs * 0.9, 'center', '#E4F222');
  }
  let vctx = vhs.getContext('2d'), vw = 0, vh = 0, vdpr = 1, vn = 0;
  function sizeVHS() {
    vdpr = Math.min(window.devicePixelRatio || 1, 1.5); vw = innerWidth; vh = innerHeight;
    vhs.width = Math.round(vw * vdpr); vhs.height = Math.round(vh * vdpr); vctx = vhs.getContext('2d');
  }
  sizeVHS(); addEventListener('resize', sizeVHS);
  function drawOverlay() {
    if (!root.classList.contains('vhs')) return;
    const r = S.replay, ms = r ? Math.min(r.ms, r.clip.dur) : performance.now() - S.t0;
    vctx.setTransform(vdpr, 0, 0, vdpr, 0, 0);
    paintVHS(vctx, vw, vh, { mode: r ? 'play' : 'rec', ms: Math.min(ms, MAX_MS), n: vn++, score: r ? r.score : S.score, falls: r ? r.falls : S.falls, label: r && r.clip.label });
  }
  (function loop() { drawOverlay(); requestAnimationFrame(loop); })();

  // ---------- recording ----------
  const mainCanvas = () => document.getElementById('defaultCanvas0');
  function startRec() {
    if (S.mode !== 'idle') return;
    hidePanel(); S.mode = 'rec'; S.t0 = performance.now(); S.last = -1e9;
    Object.assign(S, { frames: [], events: [], obs: [], sig: '', score: 0, falls: 0, tricks: 0, stomps: 0 });
    root.classList.add('vhs'); rec.classList.add('on');
    rec.querySelector('small').textContent = 'stop';
  }
  function obstacleSnap(now) {
    const sig = JSON.stringify([obst.kicker, obst.rail]);
    if (sig !== S.sig) { S.sig = sig; S.obs.push([Math.round(now), JSON.parse(JSON.stringify(obst.kicker)), JSON.parse(JSON.stringify(obst.rail))]); }
  }
  function stopRec() {
    if (S.mode !== 'rec') return;
    const dur = Math.min(MAX_MS, Math.round(performance.now() - S.t0));
    S.mode = 'idle'; root.classList.remove('vhs'); rec.classList.remove('on'); rec.querySelector('small').textContent = '20s clip';
    S.take = { v: 1, date: today(), dur, score: S.score, falls: S.falls, tricks: S.tricks, stomps: S.stomps, deck: deckIx, frames: S.frames, events: S.events, obs: S.obs };
    review(S.take);
  }
  rec.addEventListener('click', () => { if (S.mode === 'rec') stopRec(); else if (S.mode === 'idle') startRec(); });

  // ---------- scoring ----------
  function event(kind, name, p) {
    if (S.mode !== 'rec') return;
    const e = { t: Math.round(performance.now() - S.t0), k: kind, n: name, p };
    S.events.push(e);
    if (kind === 'bail') S.falls++; else { S.tricks++; if (kind === 'stomp') S.stomps++; }
    S.score = scoreOf(S.events);
  }

  // ---------- replay ----------
  function startReplay(clip, opts = {}) {
    if (S.mode !== 'idle' && !opts.force) return;
    hidePanel();
    S.mode = 'replay';
    S.replay = { clip, start: performance.now(), ms: 0, i: 0, e: 0, o: 0, score: 0, falls: 0, saved: { k: obst.kicker, r: obst.rail, deck: deckIx }, done: opts.done || null, export: opts.export || null };
    root.classList.add('vhs', 'replaying'); CLIP.replaying = true;
  }
  function endReplay() {
    const r = S.replay; if (!r) return;
    S.replay = null; S.mode = 'idle'; root.classList.remove('vhs', 'replaying'); CLIP.replaying = false;
    obst.kicker = r.saved.k; obst.rail = r.saved.r; deckIx = r.saved.deck; try { saveObst(); } catch (e) { /* fine */ }
    if (r.done) r.done(); else if (S.take) showPanel();
  }
  function fillReplay(d, L) {
    const r = S.replay, fr = r.clip.frames; r.ms = performance.now() - r.start;
    if (r.ms > r.clip.dur + 350 || !fr.length) { endReplay(); return; }
    while (r.i < fr.length - 2 && fr[r.i + 1][0] <= r.ms) r.i++;
    const a = fr[r.i], b = fr[Math.min(r.i + 1, fr.length - 1)], t = b[0] > a[0] ? Math.max(0, Math.min(1, (r.ms - a[0]) / (b[0] - a[0]))) : 0;
    d.x = lerp(a[1], b[1], t) / 1000 * L; d.y = lerp(a[2], b[2], t) / 1000 * L; d.z = lerp(a[3], b[3], t) / 1000 * L;
    d.yaw = lerp(a[4], b[4], t) / 1000; d.pitch = lerp(a[5], b[5], t) / 1000; d.roll = lerp(a[6], b[6], t) / 1000; d.flex = lerp(a[7], b[7], t) / 1000;
    deckIx = Math.max(0, Math.min(DECKS.length - 1, a[8]));
    const ob = r.clip.obs; while (r.o < ob.length && ob[r.o][0] <= r.ms) { obst.kicker = ob[r.o][1]; obst.rail = ob[r.o][2]; r.o++; }
    const ev = r.clip.events; while (r.e < ev.length && ev[r.e].t <= r.ms) {
      const e = ev[r.e++]; if (e.k === 'bail') { r.falls++; flash('bail', 'bad'); } else flash(e.n + (e.k === 'stomp' ? ' \u00b7 clean' : ''), 'good');
      r.score = scoreOf(ev.slice(0, r.e));
    }
  }
  shield.addEventListener('pointerdown', e => { e.stopPropagation(); if (S.replay && !S.replay.export) endReplay(); }, true);
  ['pointermove', 'pointerup', 'touchstart', 'touchmove', 'mousedown'].forEach(t => shield.addEventListener(t, e => e.stopPropagation(), true));

  // ---------- storage: the Worker if there is one, this browser if not ----------
  const localKey = 'techdeck-cotd';
  const readLocal = () => { try { const c = JSON.parse(localStorage.getItem(localKey) || 'null'); return c && c.date === today() ? c : null; } catch (e) { return null; } };
  async function loadToday() {
    let c = null;
    if (API) { try { const r = await fetch(API + '/today', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); c = j && j.clip ? j : null; if (c) c.shared = true; } } catch (e) { /* offline: fall back */ } }
    if (!c) c = readLocal();
    S.today = c; paintToday();
  }
  function paintToday() {
    const c = S.today; cotd.hidden = !c;
    if (c) cotd.innerHTML = `<b>${c.shared ? 'Clip of the day' : 'Your best today'}</b>${c.name} \u00b7 ${c.score}`;
  }
  cotd.addEventListener('click', () => { if (S.today && S.today.clip && S.mode === 'idle') { S.take = null; startReplay(Object.assign({}, S.today.clip, { label: S.today.shared ? `CLIP OF THE DAY \u00b7 ${S.today.name}` : `${S.today.name}` })); } });
  async function submit(clip, name) {
    const entry = { date: clip.date, name, score: clip.score, tricks: clip.tricks, falls: clip.falls, clip };
    if (API) {
      const r = await fetch(API + '/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, clip }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'The server said no');
      if (j.today) { S.today = Object.assign(j.today, { shared: true }); paintToday(); }
      return !!j.won;
    }
    const cur = readLocal(); if (cur && cur.score >= entry.score) return false;
    localStorage.setItem(localKey, JSON.stringify(entry)); S.today = entry; paintToday(); return true;
  }

  // ---------- the tape-ended panel ----------
  function hidePanel() { panel.classList.remove('show'); }
  function showPanel() { if (S.take) panel.classList.add('show'); }
  function review(t) {
    $('.big').textContent = `${t.score} pts`;
    $('.sub').textContent = `${t.tricks} landed \u00b7 ${t.stomps} stomped \u00b7 ${t.falls} fall${t.falls === 1 ? '' : 's'}`;
    const cur = S.today, beats = t.score > 0 && (!cur || t.score > cur.score), best = readLocal();
    if (!API) { if (t.score > 0 && (!best || t.score > best.score)) { /* kept below if named */ } }
    $('.line').innerHTML = cur ? `${cur.shared ? 'Clip of the day' : 'Your best today'}: <b>${cur.name} \u00b7 ${cur.score}</b>` : (t.score > 0 ? 'No clip of the day yet. Be the first.' : 'Land some tricks and stomp them.');
    nameBox.hidden = !beats; nameIn.value = localStorage.getItem('techdeck-name') || ''; panel.querySelector('.go').disabled = false;
    st.textContent = beats ? (cur ? 'You beat it. Put your name on the clip of the day.' : '') : (t.score > 0 && cur ? 'Not enough to take it. Stomp harder tricks, fall less.' : '');
    showPanel();
    if (beats) setTimeout(() => nameIn.focus(), 50);
  }
  panel.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a === 'close') { hidePanel(); return; }
    if (b.dataset.a === 'again') { hidePanel(); S.take = null; return; }
    if (b.dataset.a === 'watch' && S.take) { startReplay(S.take); return; }
    if (b.dataset.a === 'dl' && S.take) { download(S.take, b); return; }
    if (b.classList.contains('go')) doSubmit();
  });
  // click anywhere off the panel (or Esc) closes it and drops you back in the sandbox; that click does not push the board
  addEventListener('pointerdown', e => { if (panel.classList.contains('show') && !panel.contains(e.target) && !rec.contains(e.target)) { hidePanel(); e.stopPropagation(); e.preventDefault(); } }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape' && panel.classList.contains('show')) hidePanel(); });
  nameIn.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') doSubmit(); });
  async function doSubmit() {
    const name = clean(nameIn.value); if (!name) { st.textContent = 'Type a name first.'; nameIn.focus(); return; }
    const btn = panel.querySelector('.go'); btn.disabled = true; st.textContent = 'Saving the tape...';
    try {
      localStorage.setItem('techdeck-name', name);
      const won = await submit(S.take, name);
      st.textContent = won ? 'You hold the clip of the day until midnight (UTC).' : 'Someone just beat that. Try again.';
      nameBox.hidden = true;
    } catch (err) { st.textContent = err.message || 'Could not save it. Try again.'; btn.disabled = false; }
  }

  // ---------- download: record the replay, then squeeze it with ffmpeg ----------
  const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.appendChild(s); });
  async function ffmpeg(setMsg) {
    if (S.ff) return S.ff;
    setMsg('Loading ffmpeg...');
    await loadScript('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/umd/ffmpeg.js');
    await loadScript('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/umd/index.js');
    const { FFmpeg } = window.FFmpegWASM, { toBlobURL } = window.FFmpegUtil, core = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';
    const ff = new FFmpeg();
    await ff.load({
      classWorkerURL: await toBlobURL('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/umd/814.ffmpeg.js', 'text/javascript'),
      coreURL: await toBlobURL(core + '/ffmpeg-core.js', 'text/javascript'),
      wasmURL: await toBlobURL(core + '/ffmpeg-core.wasm', 'application/wasm')
    });
    return (S.ff = ff);
  }
  function save(blob, name) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function download(clip, btn) {
    if (S.mode !== 'idle' || !window.MediaRecorder) { st.textContent = window.MediaRecorder ? 'Finish what you are doing first.' : 'This browser cannot record video.'; return; }
    const src = mainCanvas(); if (!src) return;
    const W = Math.min(1280, src.width) & ~1, H = Math.round(src.height * W / src.width) & ~1;
    const comp = Object.assign(document.createElement('canvas'), { width: W, height: H }), cg = comp.getContext('2d');
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(m => MediaRecorder.isTypeSupported(m)) || '';
    const chunks = [], mr = new MediaRecorder(comp.captureStream(FPS), mime ? { mimeType: mime, videoBitsPerSecond: 3500000 } : undefined);
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    const stopped = new Promise(r => { mr.onstop = r; });
    let n = 0, live = true;
    const label = clip.label || null;
    btn.disabled = true; st.textContent = 'Rendering the clip... 0s';
    const paint = () => {
      if (!live) return;
      const r = S.replay;
      if (r) {
        cg.filter = 'contrast(1.14) saturate(1.28) brightness(1.02) blur(0.5px) hue-rotate(-5deg)';
        cg.drawImage(src, 0, 0, W, H); cg.filter = 'none';
        paintVHS(cg, W, H, { mode: 'play', ms: Math.min(r.ms, clip.dur), n: n++, score: r.score, falls: r.falls, label });
        if (n % 15 === 0) st.textContent = `Rendering the clip... ${Math.round(Math.min(r.ms, clip.dur) / 1000)}s`;
      }
      requestAnimationFrame(paint);
    };
    mr.start(250); paint();
    await new Promise(res => startReplay(clip, { force: false, export: true, done: res }));
    live = false; mr.stop(); await stopped;
    const raw = new Blob(chunks, { type: mime || 'video/webm' }), who = clean(clip.name || (S.today && S.today.name) || 'clip').replace(/ /g, '-') || 'clip', base = `techdeck-${who}-${clip.score}pts`;
    showPanel();
    try {
      const ff = await ffmpeg(m => { st.textContent = m; });
      const inName = mime.includes('mp4') ? 'in.mp4' : 'in.webm';
      ff.on('progress', ({ progress }) => { st.textContent = `Compressing... ${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`; });
      await ff.writeFile(inName, new Uint8Array(await raw.arrayBuffer()));
      // H.264, small: 30fps, crf 29, no audio, even dimensions, fast start for sharing
      await ff.exec(['-i', inName, '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '29', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', 'out.mp4']);
      const out = await ff.readFile('out.mp4');
      await ff.deleteFile(inName); await ff.deleteFile('out.mp4');
      const mp4 = new Blob([out.buffer], { type: 'video/mp4' });
      save(mp4, base + '.mp4'); st.textContent = `Saved ${base}.mp4 (${(mp4.size / 1048576).toFixed(1)} MB, was ${(raw.size / 1048576).toFixed(1)} MB)`;
    } catch (err) {
      console.warn('ffmpeg failed, giving the raw recording', err);
      save(raw, base + (mime.includes('mp4') ? '.mp4' : '.webm')); st.textContent = `Saved ${base} (${(raw.size / 1048576).toFixed(1)} MB, not compressed: ffmpeg could not load)`;
    }
    btn.disabled = false;
  }

  // ---------- what sketch.js talks to ----------
  window.CLIP = {
    replaying: false, recording: false, points,
    tick(d, L) {
      if (S.mode === 'rec') {
        this.recording = true;
        const now = performance.now() - S.t0;
        if (now - S.last >= 1000 / FPS - 2) {
          S.last = now; obstacleSnap(now);
          S.frames.push([Math.round(now), q(d.x / L), q(d.y / L), q(d.z / L), q(d.yaw), q(d.pitch), q(d.roll), q(d.flex), deckIx]);
        }
        if (now >= MAX_MS) stopRec();
      } else { this.recording = false; if (S.mode === 'replay' && S.replay) fillReplay(d, L); }
    },
    land(name, pts, stomped) { event(stomped ? 'stomp' : 'make', name, pts); },
    bail() { event('bail', 'bail', 0); }
  };
  loadToday();
})();
