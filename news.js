// News: headlines from several NFL outlets' public RSS/Atom feeds, merged newest first.
// Each story keeps its outlet's name and links to the outlet's own page (we show headlines, not articles).
// No libraries: a small, forgiving parser for RSS 2.0 and Atom.

// [outlet name, feed URLs tried in order]
export const FEEDS = [
  ['ESPN', ['https://www.espn.com/espn/rss/nfl/news']],
  ['CBS Sports', ['https://www.cbssports.com/rss/headlines/nfl/']],
  ['Yahoo Sports', ['https://sports.yahoo.com/nfl/rss.xml']],
  ['Pro Football Talk', ['https://www.nbcsports.com/profootballtalk.rss', 'https://profootballtalk.nbcsports.com/feed/']],
  ['Pro Football Rumors', ['https://www.profootballrumors.com/feed']],
  ['SB Nation', ['https://www.sbnation.com/rss/nfl/index.xml']],
];

// Team nicknames, matched case-sensitively in the headline and summary, so a story can be filtered by team.
const NICK = {
  ARI: 'Cardinals', ATL: 'Falcons', BAL: 'Ravens', BUF: 'Bills', CAR: 'Panthers', CHI: 'Bears', CIN: 'Bengals', CLE: 'Browns',
  DAL: 'Cowboys', DEN: 'Broncos', DET: 'Lions', GB: 'Packers', HOU: 'Texans', IND: 'Colts', JAX: 'Jaguars|Jags', KC: 'Chiefs',
  LV: 'Raiders', LAC: 'Chargers', LAR: 'Rams', MIA: 'Dolphins', MIN: 'Vikings', NE: 'Patriots|Pats', NO: 'Saints', NYG: 'Giants',
  NYJ: 'Jets', PHI: 'Eagles', PIT: 'Steelers', SF: '49ers|Niners', SEA: 'Seahawks', TB: 'Buccaneers|Bucs', TEN: 'Titans', WSH: 'Commanders',
};
const NICK_RE = Object.entries(NICK).map(([a, n]) => [a, new RegExp(`(^|[^A-Za-z])(${n})(?![A-Za-z])`)]);

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' };
export const decode = (s) => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
const cdata = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tag = (x, name) => { const m = x.match(new RegExp(`<${esc(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${esc(name)}>`, 'i')); return m ? cdata(m[1]).trim() : ''; };
const attr = (el, a) => { const m = el.match(new RegExp(`\\s${a}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i')); return m ? decode(m[2] ?? m[3]) : ''; };
const text = (html) => decode(decode(html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const okUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const https = (u) => okUrl(u).replace(/^http:/, 'https:');

function image(x) {
  for (const el of x.match(/<media:(content|thumbnail)\b[^>]*>/gi) || []) {
    const u = attr(el, 'url'), t = attr(el, 'type'), m = attr(el, 'medium');
    if (u && (m === 'image' || /^image\//.test(t) || (!t && !m) || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u))) return https(u);
  }
  for (const el of x.match(/<enclosure\b[^>]*>/gi) || []) if (/^image\//.test(attr(el, 'type'))) return https(attr(el, 'url'));
  const im = tag(x, 'image'); if (/^https?:\/\//.test(im)) return https(im);
  const html = decode(tag(x, 'content:encoded') || tag(x, 'description') || tag(x, 'content') || tag(x, 'summary'));
  const img = html.match(/<img\b[^>]*>/i); return img ? https(attr(img[0], 'src')) : '';
}

function link(x) {
  const orig = tag(x, 'feedburner:origLink'); if (okUrl(orig)) return okUrl(orig);
  const l = tag(x, 'link'); if (okUrl(decode(l))) return okUrl(decode(l));
  const els = x.match(/<link\b[^>]*>/gi) || [];
  const alt = els.find((e) => /rel\s*=\s*["']alternate["']/i.test(e)) || els.find((e) => !/rel\s*=/i.test(e)) || els[0];
  if (alt && okUrl(attr(alt, 'href'))) return okUrl(attr(alt, 'href'));
  const g = tag(x, 'guid'); return okUrl(decode(g));
}

export function teams(s) { return NICK_RE.filter(([, re]) => re.test(s)).map(([a]) => a); }

// One feed's XML → stories {t: headline, u: link, s: outlet, d: published (ms), x: summary, i: image, tm: team abbreviations}
export function parseFeed(xml, outlet) {
  const out = [];
  for (const x of String(xml).match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || []) {
    const t = text(tag(x, 'title')), u = link(x);
    const d = Date.parse(tag(x, 'pubDate') || tag(x, 'published') || tag(x, 'updated') || tag(x, 'dc:date'));
    if (!t || !u || !d) continue;
    let s = text(tag(x, 'description') || tag(x, 'summary') || tag(x, 'content:encoded') || tag(x, 'content'));
    if (s.length > 220) s = s.slice(0, 217).replace(/\s+\S*$/, '') + '…';
    out.push({ t, u, s: outlet, d, x: s === t ? '' : s, i: image(x), tm: teams(t + ' ' + s) });
  }
  return out;
}

const key = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);

// Merge outlets: newest first, last four days, duplicates (same headline) dropped, at most 25 a feed and 120 in all.
export function merge(lists, now = Date.now()) {
  const seen = new Set(), all = [];
  for (const L of lists) all.push(...L.sort((a, b) => b.d - a.d).slice(0, 25));
  return all.filter((x) => x.d <= now + 36e5 && now - x.d < 4 * 864e5).sort((a, b) => b.d - a.d)
    .filter((x) => { const k = key(x.t); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 120);
}

async function getFeed(urls) {
  let err = '';
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: { 'user-agent': 'TwoMinute/1.0 (+https://twominuteapp.download)', accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(6000), cf: { cacheTtl: 300 } });
      if (r.ok) return await r.text();
      err = 'HTTP ' + r.status;
    } catch (e) { err = String(e.message || e); }
  }
  throw new Error(err);
}

// GET /api/news → {at, items, src}. Cached 10 minutes at the edge (custom domain only).
export async function news(req, ctx) {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  const cache = caches.default, ck = new Request('https://twominuteapp.download/api/news?v=1');
  const hit = await cache.match(ck);
  if (hit) return hit;
  const src = {}, lists = await Promise.all(FEEDS.map(async ([name, urls]) => {
    try { const L = parseFeed(await getFeed(urls), name); src[name] = L.length; return L; } catch (e) { src[name] = 'error: ' + e.message; return []; }
  }));
  const items = merge(lists);
  const res = new Response(JSON.stringify({ at: Date.now(), items, src }), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' } });
  if (items.length) ctx.waitUntil(cache.put(ck, new Response(res.clone().body, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' } })));
  return res;
}
