// Two Minute server. Serves the app's files, and forwards /api/hl/... to Highlightly with the key kept on Cloudflare
// (secret HL_KEY, set in the Cloudflare dashboard). The key never reaches the browser.
const HL = 'https://american-football.highlightly.net';
const ALLOWED = /^\/(matches|highlights|odds|standings)(\/[\w-]+)?$/;

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (!url.pathname.startsWith('/api/hl/')) return json({ error: 'Not found' }, 404);
    if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    if (!env.HL_KEY) return json({ error: 'Not set up' }, 503);
    const path = url.pathname.slice('/api/hl'.length);
    if (!ALLOWED.test(path)) return json({ error: 'Not found' }, 404);

    const target = HL + path + url.search;
    const cache = caches.default, key = new Request(target);
    const hit = await cache.match(key);
    if (hit) return hit;
    const up = await fetch(target, { headers: { 'x-rapidapi-key': env.HL_KEY } });
    const res = new Response(up.body, { status: up.status, headers: { 'content-type': up.headers.get('content-type') || 'application/json' } });
    if (up.ok) {
      res.headers.set('cache-control', 'public, max-age=60');
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    return res;
  },
};

const json = (o, status) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
