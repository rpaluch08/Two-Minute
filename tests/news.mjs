// node tests/news.mjs: checks the news feed parser (news.js) on sample RSS 2.0, WordPress and Atom feeds.
import { parseFeed, merge, teams, decode, rank, words, same } from '../news.js';

let fail = 0;
const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) fail++; console.log((ok ? 'OK   ' : 'FAIL ') + name + (ok ? '' : `\n     got ${JSON.stringify(a)}\n     want ${JSON.stringify(b)}`)); };
const now = Date.parse('2026-12-10T12:00:00Z');

const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>NFL</title>
<item><title><![CDATA[Raiders' Brock Bowers (ankle) expected to play vs. Chargers]]></title>
<description><![CDATA[Tight end Brock Bowers is expected to play Sunday &amp; more.]]></description>
<link>https://www.example.com/nfl/story/1</link><pubDate>Wed, 09 Dec 2026 23:54:57 GMT</pubDate>
<image><![CDATA[https://a.example.com/photo/1.jpg]]></image></item>
<item><title>Bills &amp; Packers: Sunday night preview</title><link>http://www.example.com/2</link>
<pubDate>Wed, 09 Dec 2026 20:00:00 +0000</pubDate><media:content url="http://img.example.com/2.jpg" medium="image" width="600"/></item>
<item><title>Bad link</title><link>javascript:alert(1)</link><pubDate>Wed, 09 Dec 2026 20:00:00 GMT</pubDate></item>
<item><title>No date</title><link>https://www.example.com/3</link></item>
</channel></rss>`;
const A = parseFeed(rss, 'Outlet A');
eq('RSS: keeps 2 of 4 (bad link and no date dropped)', A.length, 2);
eq('RSS: CDATA title', A[0].t, "Raiders' Brock Bowers (ankle) expected to play vs. Chargers");
eq('RSS: entity summary', A[0].x, 'Tight end Brock Bowers is expected to play Sunday & more.');
eq('RSS: image tag', A[0].i, 'https://a.example.com/photo/1.jpg');
eq('RSS: date', A[0].d, Date.parse('2026-12-09T23:54:57Z'));
eq('RSS: teams', A[0].tm, ['LV', 'LAC']);
eq('RSS: entity title', A[1].t, 'Bills & Packers: Sunday night preview');
eq('RSS: media:content made https', A[1].i, 'https://img.example.com/2.jpg');
eq('RSS: outlet', A[1].s, 'Outlet A');

const wp = `<rss><channel><item><title>Jets release veteran receiver</title>
<link>https://wp.example.com/2026/12/jets-release/</link><pubDate>Thu, 10 Dec 2026 10:00:00 +0000</pubDate>
<description><![CDATA[<p>The Jets made a move. &#8220;We wish him well,&#8221; the coach said.</p>]]></description>
<content:encoded><![CDATA[<p><img src="https://wp.example.com/a.jpg" alt=""></p><p>Body</p>]]></content:encoded></item></channel></rss>`;
const B = parseFeed(wp, 'Outlet B');
eq('WordPress: summary from HTML', B[0].x, 'The Jets made a move. “We wish him well,” the coach said.');
eq('WordPress: image from content', B[0].i, 'https://wp.example.com/a.jpg');
eq('WordPress: teams', B[0].tm, ['NYJ']);

const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">The 49ers&#x2019; run is real</title>
<link rel="alternate" type="text/html" href="https://atom.example.com/a/1"/><published>2026-12-10T08:00:00-05:00</published>
<summary type="html">&lt;p&gt;Niners talk.&lt;/p&gt;</summary><content type="html">&lt;img src="https://atom.example.com/i.png"&gt;</content></entry>
<entry><title>Bills &amp; Packers: Sunday Night Preview</title><link href="https://atom.example.com/dup"/><updated>2026-12-09T21:00:00Z</updated></entry>
<entry><title>Old story</title><link href="https://atom.example.com/old"/><updated>2026-11-01T21:00:00Z</updated></entry></feed>`;
const C = parseFeed(atom, 'Outlet C');
eq('Atom: 3 entries', C.length, 3);
eq('Atom: title entity', C[0].t, 'The 49ers’ run is real');
eq('Atom: alternate link', C[0].u, 'https://atom.example.com/a/1');
eq('Atom: summary', C[0].x, 'Niners talk.');
eq('Atom: image from content', C[0].i, 'https://atom.example.com/i.png');
eq('Atom: teams', C[0].tm, ['SF']);

const M = merge([A, B, C], now);
eq('Merge: newest first, duplicate headline and old story dropped', M.map((x) => x.t), ['The 49ers’ run is real', 'Jets release veteran receiver', "Raiders' Brock Bowers (ankle) expected to play vs. Chargers", 'Bills & Packers: Sunday Night Preview']);
eq('Teams: lowercase words do not count', teams('Senate bills; giants of the game'), []);
eq('Teams: Bucs and Jags', teams('Bucs beat Jags'), ['JAX', 'TB']);
eq('Decode: numeric', decode('&#8217;&#x2014;'), '’—');

// top headlines: a story three outlets cover beats a fresher one-outlet story; one pick per story
const h = (t, s, hrs, i = '') => ({ t, s, d: now - hrs * 36e5, i, u: 'https://x/' + encodeURIComponent(t) });
const R = [
  h('Jets sign practice squad receiver', 'Outlet A', 0.5),
  h("Raiders' Brock Bowers expected to play vs. Chargers", 'Outlet A', 6, 'https://img/1.jpg'),
  h('Brock Bowers (ankle) expected to play Sunday', 'Outlet B', 5),
  h('Raiders TE Brock Bowers expected to suit up against Chargers', 'Outlet C', 4),
  h('Bears extend win streak to seven games', 'Outlet B', 3),
  h('Old big story everyone covered', 'Outlet A', 40), h('Old big story everyone covered again', 'Outlet B', 40),
];
eq('Same story: Bowers headlines match', same(words(R[1].t), words(R[2].t)), true);
eq('Same story: different stories do not', same(words(R[0].t), words(R[4].t)), false);
eq('Rank: Bowers first (3 outlets), the version with a photo, old stories out', rank(R, now).map((i) => R[i].t), ["Raiders' Brock Bowers expected to play vs. Chargers", 'Jets sign practice squad receiver', 'Bears extend win streak to seven games']);
eq('Teams: cities without a college namesake', teams('Kansas City and Green Bay trade; Miami and Houston prospects'), ['GB', 'KC']);

console.log(fail ? `${fail} FAILED` : 'All passed');
process.exit(fail ? 1 : 0);
