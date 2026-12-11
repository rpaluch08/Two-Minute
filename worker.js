// Two Minute server.
// - Serves the app's files.
// - /api/hl/... forwards to Highlightly with the key kept on Cloudflare (secret HL_KEY). The key never reaches the browser.
// - /api/bdl/... forwards to BALLDONTLIE's NFL API (play-by-play, rosters, injuries) the same way (secret BDL_KEY), cached 15s.
// - /api/push/... and the once-a-minute cron run push alerts through the Hub Durable Object, which keeps the
//   subscriptions, the VAPID keys (made on first use, never leave the server) and the last scoreboard it saw.
// - /api/news merges NFL outlets' headline feeds (news.js), cached 10 minutes.
// - /api/yahoo/... imports a Yahoo fantasy team (fantasy.js): sign in with Yahoo, read the rosters, keep no login.
// - /api/sync/... shares one follow list across a person's devices (the browser, the home-screen app, other phones), in the Hub.
import { makeVapid, sendPush } from './push.js';
import { parseScoreboard, diffGames, wants, scoringBody } from './alerts.js';
import { news } from './news.js';
import { yahooLogin, yahooImport, backPage, STATE, YErr } from './fantasy.js';

const HL = 'https://american-football.highlightly.net';
const HL_OK = /^\/(matches|highlights|odds|standings)(\/[\w-]+)?$/;
const BDL = 'https://api.balldontlie.io/nfl/v1';
const BDL_OK = /^\/[a-z_]+(\/[\w-]+)?$/;
const SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const SUMMARY = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary';
const SUBJECT = 'https://twominuteapp.download';
const PUSH_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|mozilla\.com|mozaws\.net|windows\.com|apple\.com)\//;
const MAX_SUBS = 200;
const MAX_SYNC = 1000; // shared follow lists; raise before launch, like MAX_SUBS
const SYNC_KEY = /^[A-Za-z0-9_-]{22,64}$/;
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 letters and digits, no 0/O or 1/I to mix up

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (url.pathname.startsWith('/api/hl/')) return highlightly(req, url, env, ctx);
    if (url.pathname.startsWith('/api/bdl/')) return balldontlie(req, url, env, ctx);
    if (url.pathname === '/api/news') return news(req, ctx);
    if (url.pathname.startsWith('/api/yahoo/')) return yahoo(req, url, env);
    if (/^\/api\/sync\/(get|put|pair|join|off)$/.test(url.pathname)) return hub(env).fetch(new Request('https://hub' + url.pathname.slice(4), req));
    if (url.pathname.startsWith('/api/push/')) {
      const path = url.pathname.slice('/api/push'.length);
      if (!['/key', '/sub', '/unsub', '/test'].includes(path)) return json({ error: 'Not found' }, 404);
      return hub(env).fetch(new Request('https://hub' + path, req));
    }
    return json({ error: 'Not found' }, 404);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(hub(env).fetch('https://hub/tick'));
  },
};

const hub = (env) => env.HUB.get(env.HUB.idFromName('main'));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

/* Yahoo fantasy import: /ready (is it set up), /login?s=STATE (to Yahoo's sign-in), /callback (Yahoo sends the user
   back here: read the rosters, park them in the Hub under STATE for 10 minutes), /result?s=STATE (the app picks them up once) */
async function yahoo(req, url, env) {
  const p = url.pathname.slice('/api/yahoo'.length), ready = !!(env.YAHOO_ID && env.YAHOO_SECRET);
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  if (p === '/ready') return json({ ready, id: !!env.YAHOO_ID, secret: !!env.YAHOO_SECRET }); // which secret is missing, never its value
  if (!ready) return json({ error: 'Not set up' }, 503);
  if (p === '/login') return yahooLogin(url, env);
  if (p === '/callback') {
    const s = url.searchParams.get('state') || '', code = url.searchParams.get('code');
    let d, diag;
    try {
      const err = url.searchParams.get('error');
      if (!code) throw new YErr(err === 'access_denied' ? 'Yahoo sign-in was canceled.' : 'Yahoo sign-in didn’t finish. Try again.', 'callback', 0, `${err || 'no code'}: ${url.searchParams.get('error_description') || ''}`);
      d = await yahooImport(code, env);
      diag = d.diag; delete d.diag;
    } catch (e) { d = { error: e.message || 'Couldn’t import your Yahoo team.' }; diag = e.diag || { stage: 'other', status: 0, info: String(e.message || e).slice(0, 300) }; }
    if (!STATE.test(s)) diag = { stage: 'state', status: 0, info: 'bad state' };
    else await hub(env).fetch('https://hub/fput', { method: 'POST', body: JSON.stringify({ s, d }) });
    await hub(env).fetch('https://hub/ydiag', { method: 'POST', body: JSON.stringify(diag) });
    return backPage();
  }
  if (p === '/diag') return hub(env).fetch('https://hub/ydiag'); // the last import's outcome, for debugging (no personal data)
  if (p === '/result') {
    const s = url.searchParams.get('s') || '';
    if (!STATE.test(s)) return json({ error: 'Bad request' }, 400);
    return hub(env).fetch('https://hub/fget?s=' + s);
  }
  return json({ error: 'Not found' }, 404);
}

async function highlightly(req, url, env, ctx) {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  if (!env.HL_KEY) return json({ error: 'Not set up' }, 503);
  const path = url.pathname.slice('/api/hl'.length);
  if (!HL_OK.test(path)) return json({ error: 'Not found' }, 404);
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
}

async function balldontlie(req, url, env, ctx) {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  if (!env.BDL_KEY) return json({ error: 'Not set up' }, 503);
  const path = url.pathname.slice('/api/bdl'.length);
  if (!BDL_OK.test(path)) return json({ error: 'Not found' }, 404);
  const target = BDL + path + url.search;
  const cache = caches.default, key = new Request(target);
  const hit = await cache.match(key);
  if (hit) return hit;
  const up = await fetch(target, { headers: { Authorization: env.BDL_KEY } });
  const res = new Response(up.body, { status: up.status, headers: { 'content-type': up.headers.get('content-type') || 'application/json' } });
  if (up.ok) {
    res.headers.set('cache-control', 'public, max-age=15');
    ctx.waitUntil(cache.put(key, res.clone()));
  }
  return res;
}

async function hashId(s) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return Array.from(d.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class Hub {
  constructor(ctx, env) { this.s = ctx.storage; this.env = env; }

  async vapid() {
    let v = await this.s.get('vapid');
    if (!v) { v = await makeVapid(); await this.s.put('vapid', v); }
    return v;
  }

  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/key') return json({ key: (await this.vapid()).pub });
    if (path === '/tick') return json(await this.tick());
    /* Yahoo rosters waiting for the app (fantasy.js), at most 10 minutes, handed out once */
    if (path === '/fput') { const { s, d } = await req.json(); await this.s.put('y:' + s, { at: Date.now(), d }); return json({ ok: true }); }
    /* the last Yahoo import's outcome (step, status, Yahoo's error text), kept an hour */
    if (path === '/ydiag') {
      if (req.method === 'POST') { await this.s.put('ydiag', { at: Date.now(), ...(await req.json()) }); return json({ ok: true }); }
      const v = await this.s.get('ydiag');
      return json(v && Date.now() - v.at < 36e5 ? v : { none: true });
    }
    if (path.startsWith('/sync/')) return this.sync(path, req);
    if (path === '/fget') {
      const k = 'y:' + new URL(req.url).searchParams.get('s'), v = await this.s.get(k);
      if (v) await this.s.delete(k);
      return json(v && Date.now() - v.at < 6e5 ? v.d : { pending: true });
    }
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const b = await req.json().catch(() => null);
    const ep = b?.sub?.endpoint || b?.endpoint;
    if (typeof ep !== 'string' || !PUSH_HOSTS.test(ep) || ep.length > 1000) return json({ error: 'Bad subscription' }, 400);
    const id = await hashId(ep), subs = (await this.s.get('subs')) || {};

    if (path === '/sub') {
      const k = b.sub?.keys;
      if (typeof k?.p256dh !== 'string' || typeof k?.auth !== 'string') return json({ error: 'Bad subscription' }, 400);
      if (!subs[id] && Object.keys(subs).length >= MAX_SUBS) return json({ error: 'Too many subscriptions' }, 429);
      const teams = (Array.isArray(b.teams) ? b.teams : []).filter((t) => typeof t === 'string' && /^[A-Z]{2,3}$/.test(t)).slice(0, 32);
      const ev = { score: !!b.ev?.score, start: !!b.ev?.start, two: !!b.ev?.two, final: !!b.ev?.final };
      // followed games (the Command Center's bell on a game page), by ESPN event id
      const games = (Array.isArray(b.games) ? b.games : []).map(String).filter((g) => /^\d{1,12}$/.test(g)).slice(0, 50);
      // followed players: name and team, for scoring alerts that name them
      const players = (Array.isArray(b.players) ? b.players : []).filter((p) => typeof p?.n === 'string' && p.n.length <= 60 && typeof p.t === 'string' && /^[A-Z]{2,3}$/.test(p.t)).map((p) => ({ n: p.n, t: p.t })).slice(0, 30);
      subs[id] = { sub: { endpoint: ep, keys: { p256dh: k.p256dh, auth: k.auth } }, teams, games, players, all: !!b.all, ev };
      await this.s.put('subs', subs);
      return json({ ok: true });
    }
    if (path === '/unsub') {
      delete subs[id];
      await this.s.put('subs', subs);
      return json({ ok: true });
    }
    if (path === '/test') {
      if (!subs[id]) return json({ error: 'Not subscribed' }, 404);
      const status = await sendPush(subs[id].sub, { title: 'Alerts Are On', body: 'You’ll get alerts for everything in your Command Center.', url: '#scores' }, await this.vapid(), SUBJECT);
      return json({ status }, status < 300 ? 200 : 502);
    }
    return json({ error: 'Not found' }, 404);
  }

  /* Scoring alerts: take the play (and how the try went) from the game summary when it's there. */
  async cleanPlays(events) {
    const sums = {};
    for (const e of events) {
      if (!e.what) continue;
      try {
        sums[e.gid] ??= await fetch(`${SUMMARY}?event=${e.gid}`, { cf: { cacheTtl: 0 } }).then((r) => (r.ok ? r.json() : null));
        const b = scoringBody(sums[e.gid], e);
        if (b) e.body = b;
      } catch {}
    }
  }

  /* Once a minute: compare the scoreboard with the last one and send alerts for what changed. */
  /* Sync (Ryan, Dec 2026): one follow list (the app's FOL, fantasy team included) shared by a person's devices, since an
     iPhone keeps the browser and the home-screen app apart. A device holds a random secret key (never shown); the list is
     stored under its hash with a version number, and a write must name the version it read (else 409 with the current list,
     and the app merges and tries again). /pair makes a 6-character code, good for 10 minutes and used once, that hands the
     key to another device (/join). /off deletes the list; a device still linked puts it back on its next sync.
     No names or emails; lists unused for a year are deleted (tick). */
  async sync(path, req) {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const b = (await req.json().catch(() => null)) || {};
    if (path === '/sync/join') {
      const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 6) return json({ error: 'Bad code' }, 400);
      const p = await this.s.get('pair:' + code);
      if (p) await this.s.delete('pair:' + code);
      if (!p || Date.now() > p.exp) return json({ error: 'Code not found' }, 404);
      return json({ k: p.k });
    }
    if (typeof b.k !== 'string' || !SYNC_KEY.test(b.k)) return json({ error: 'Bad key' }, 400);
    const id = 'sync:' + (await hashId(b.k)), cur = await this.s.get(id);
    if (path === '/sync/get') {
      if (cur && Date.now() - cur.at > 864e5) { cur.at = Date.now(); await this.s.put(id, cur); }
      return json(cur ? { v: cur.v, doc: cur.doc } : { v: 0, doc: null });
    }
    if (path === '/sync/put') {
      const doc = b.doc;
      if (!doc || typeof doc !== 'object' || Array.isArray(doc) || JSON.stringify(doc).length > 50000) return json({ error: 'Bad list' }, 400);
      if ((cur?.v || 0) !== b.v) return json({ error: 'Changed', v: cur?.v || 0, doc: cur?.doc || null }, 409);
      if (!cur) {
        const n = (await this.s.get('syncN')) || 0;
        if (n >= MAX_SYNC) return json({ error: 'Too many' }, 429);
        await this.s.put('syncN', n + 1);
      }
      const v = (cur?.v || 0) + 1;
      await this.s.put(id, { v, doc, at: Date.now() });
      return json({ v });
    }
    if (path === '/sync/pair') {
      if (!cur) return json({ error: 'Not found' }, 404);
      let code;
      do code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => CODE_CHARS[x & 31]).join('');
      while (await this.s.get('pair:' + code));
      await this.s.put('pair:' + code, { k: b.k, exp: Date.now() + 6e5 });
      return json({ code });
    }
    if (path === '/sync/off') {
      if (cur) { await this.s.delete(id); await this.s.put('syncN', Math.max(0, ((await this.s.get('syncN')) || 1) - 1)); }
      return json({ ok: true });
    }
    return json({ error: 'Not found' }, 404);
  }

  async tick() {
    /* drop Yahoo rosters nobody picked up */
    for (const [k, v] of await this.s.list({ prefix: 'y:' })) if (Date.now() - (v?.at || 0) > 6e5) await this.s.delete(k);
    /* once a day: drop expired link codes and follow lists unused for a year */
    if (Date.now() - ((await this.s.get('syncSweep')) || 0) > 864e5) {
      await this.s.put('syncSweep', Date.now());
      for (const [k, v] of await this.s.list({ prefix: 'pair:' })) if (Date.now() > (v?.exp || 0)) await this.s.delete(k);
      let gone = 0;
      for (const [k, v] of await this.s.list({ prefix: 'sync:' })) if (Date.now() - (v?.at || 0) > 365 * 864e5) { await this.s.delete(k); gone++; }
      if (gone) await this.s.put('syncN', Math.max(0, ((await this.s.get('syncN')) || 0) - gone));
    }
    const r = await fetch(SCOREBOARD, { cf: { cacheTtl: 0 } });
    if (!r.ok) return { error: r.status };
    const cur = parseScoreboard(await r.json());
    const prev = await this.s.get('games');
    const same = JSON.stringify(prev) === JSON.stringify(cur);
    if (!same) await this.s.put('games', cur);
    const pend = (await this.s.get('pend')) || {};
    if (!prev || (same && !Object.keys(pend).length)) return { events: 0 };
    const { events, pend: next } = diffGames(prev, cur, pend);
    if (JSON.stringify(next) !== JSON.stringify(pend)) await this.s.put('pend', next);
    if (!events.length) return { events: 0 };
    await this.cleanPlays(events);
    const subs = (await this.s.get('subs')) || {}, vapid = await this.vapid();
    let sent = 0, gone = 0;
    for (const [id, s] of Object.entries(subs)) {
      for (const e of events) {
        if (!wants(s, e)) continue;
        const status = await sendPush(s.sub, { title: e.title, body: e.body, url: e.url }, vapid, SUBJECT).catch(() => 0);
        if (status === 404 || status === 410) { delete subs[id]; gone++; break; }
        if (status && status < 300) sent++;
      }
    }
    if (gone) await this.s.put('subs', subs);
    return { events: events.length, sent, gone };
  }
}
