// Clip of the day for the tech deck. One Cloudflare Worker + one KV namespace (CLIPS).
//   GET  /today   -> { clip, name, score, tricks, falls, date } for today (UTC), or { clip: null }
//   POST /submit  -> body { name, clip }; replaces today's clip only if the score is higher. Returns { won, today }.
// The key is the date, so the clip "turns over" at midnight UTC; old days expire after 3 days.
const ORIGINS = ['https://stephenong.co.uk', 'http://localhost:8765', 'http://localhost:8000'];
const MAX_BYTES = 120000, MAX_MS = 20000;

const cors = req => {
  const o = req.headers.get('origin');
  return { 'access-control-allow-origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' };
};
const json = (req, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(req) } });
const day = () => new Date().toISOString().slice(0, 10);
const scoreOf = ev => Math.max(0, ev.reduce((s, e) => s + (e.k === 'stomp' ? e.p : e.k === 'make' ? Math.round(e.p / 2) : e.k === 'bail' ? -3 : 0), 0));

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
    const url = new URL(req.url), key = 'clip:' + day();
    if (url.pathname === '/today' && req.method === 'GET') {
      const cur = await env.CLIPS.get(key, 'json');
      return json(req, cur || { clip: null });
    }
    if (url.pathname === '/submit' && req.method === 'POST') {
      const raw = await req.text();
      if (raw.length > MAX_BYTES) return json(req, { error: 'Clip too big' }, 413);
      let b; try { b = JSON.parse(raw); } catch { return json(req, { error: 'Bad clip' }, 400); }
      const c = b && b.clip, name = String((b && b.name) || '').toUpperCase().replace(/[^A-Z0-9 _.\-]/g, '').trim().slice(0, 12);
      if (!name) return json(req, { error: 'Name needed' }, 400);
      if (!c || !Array.isArray(c.frames) || !Array.isArray(c.events) || c.frames.length < 2 || c.dur > MAX_MS + 500) return json(req, { error: 'Bad clip' }, 400);
      const score = scoreOf(c.events);                       // never trust the client's number
      if (score <= 0) return json(req, { error: 'Not a scoring clip' }, 400);
      const cur = await env.CLIPS.get(key, 'json');
      if (cur && cur.score >= score) return json(req, { won: false, today: cur });
      const entry = { date: day(), name, score, tricks: c.events.filter(e => e.k !== 'bail').length, falls: c.events.filter(e => e.k === 'bail').length, clip: { ...c, score, date: day() } };
      await env.CLIPS.put(key, JSON.stringify(entry), { expirationTtl: 3 * 86400 });
      return json(req, { won: true, today: entry });
    }
    return json(req, { error: 'Not found' }, 404);
  }
};
