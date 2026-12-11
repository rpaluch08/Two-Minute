// Turns two ESPN scoreboard snapshots into alert messages (kickoff, scoring plays, two-minute warning, final).
const ALIAS = { WAS: 'WSH', LA: 'LAR', JAC: 'JAX', LVR: 'LV', OAK: 'LV', SD: 'LAC', STL: 'LAR' };

/* Compact game state from an ESPN scoreboard: { id: { s, a, h, an, hn, as, hs, q, clk, lp } } */
export function parseScoreboard(j) {
  const out = {};
  for (const ev of j?.events || []) {
    const c = ev.competitions?.[0] || {}, st = ev.status || c.status || {};
    const side = (x) => (c.competitors || []).find((t) => t.homeAway === x) || {};
    const H = side('home'), A = side('away');
    const ab = (t) => ALIAS[t.team?.abbreviation] || t.team?.abbreviation || '';
    out[ev.id] = {
      s: st.type?.state || 'pre',
      a: ab(A), h: ab(H),
      an: A.team?.shortDisplayName || A.team?.name || ab(A),
      hn: H.team?.shortDisplayName || H.team?.name || ab(H),
      as: +A.score || 0, hs: +H.score || 0,
      q: st.period || 0, clk: st.displayClock || '',
      lp: c.situation?.lastPlay?.text || '',
    };
  }
  return out;
}

const qtr = (g) => (g.q > 4 ? (g.q === 5 ? 'OT' : `${g.q - 4}OT`) : `Q${g.q}`) + (g.clk ? ` ${g.clk}` : '');
const line = (g) => `${g.a} ${g.as}, ${g.h} ${g.hs}`;
const secs = (c) => { const m = /^(\d+):(\d+)/.exec(c || ''); return m ? +m[1] * 60 + +m[2] : NaN; };
const KIND = { 2: 'Safety', 3: 'Field Goal', 6: 'Touchdown', 7: 'Touchdown', 8: 'Touchdown' };

const PAT = /extra point|two-point|2-point|two point|conversion/i;
const clip = (t) => (t.length > 140 ? t.slice(0, 137) + '…' : t);
const tdAlert = (base, g, nm, q, play, ab) => ({ ...base, kind: 'score', what: 'TD', team: ab, sc: [g.as, g.hs], head: `${line(g)} · ${q}`, title: `Touchdown ${nm}`, body: `${line(g)} · ${q}${play && /touchdown/i.test(play) ? `\n${clip(play)}` : ''}` });

/* What changed between two snapshots. Only games present in both are compared.
   A touchdown waits for its extra point or two-point try, so the alert shows the full score:
   `pend` holds touchdowns still waiting ({ gameId: { side, nm, q, lp, t } }); the new `pend` is returned with the alerts.
   A waiting touchdown is sent once the try adds points, the next play shows up, the game ends, or 4 minutes pass. */
export function diffGames(prev, cur, pend = {}, now = Date.now()) {
  const out = [], next = {};
  for (const [id, g] of Object.entries(cur)) {
    const p = prev?.[id];
    if (!p) continue;
    const base = { gid: id, teams: [g.a, g.h], url: `#game-${id}` };
    if (p.s === 'pre' && g.s === 'in') out.push({ ...base, kind: 'start', title: `Kickoff: ${g.an} at ${g.hn}`, body: 'Tap to follow it live.' });
    if (g.s === 'in' && p.s === 'in' && p.q === g.q && (g.q === 2 || g.q >= 4) && secs(p.clk) > 120 && secs(g.clk) <= 120)
      out.push({ ...base, kind: 'two', title: 'Two-Minute Warning', body: `${line(g)} · ${qtr(g)}` });
    let w = pend[id];
    if (g.s !== 'pre') {
      for (const [side, nm] of [['as', g.an], ['hs', g.hn]]) {
        const d = g[side] - p[side];
        if (w && w.side === side && (d === 1 || d === 2)) { out.push(tdAlert(base, g, w.nm, w.q, w.lp, w.ab)); w = null; continue; }
        if (d >= 6) {
          if (w) { out.push(tdAlert(base, p, w.nm, w.q, w.lp, w.ab)); w = null; }
          if (d === 6 && !PAT.test(g.lp) && g.s !== 'post') w = { side, nm, ab: side === 'as' ? g.a : g.h, q: qtr(g), lp: g.lp !== p.lp ? g.lp : '', t: now };
          else out.push(tdAlert(base, g, nm, qtr(g), g.lp !== p.lp && !PAT.test(g.lp) ? g.lp : '', side === 'as' ? g.a : g.h));
          continue;
        }
        if (d === 2 && PAT.test(g.lp)) continue;              // a two-point try with no touchdown waiting
        if (d === 2 || d === 3) {
          if (w) { out.push(tdAlert(base, p, w.nm, w.q, w.lp, w.ab)); w = null; }
          out.push({ ...base, kind: 'score', what: d === 3 ? 'FG' : 'SF', team: side === 'as' ? g.a : g.h, sc: [g.as, g.hs], head: `${line(g)} · ${qtr(g)}`, title: `${KIND[d]} ${nm}`, body: `${line(g)} · ${qtr(g)}${g.lp && g.lp !== p.lp ? `\n${clip(g.lp)}` : ''}` });
        }
      }
    }
    if (w && (g.s === 'post' || now - w.t > 4 * 60e3 || (g.lp && g.lp !== w.lp && g.lp !== p.lp))) { out.push(tdAlert(base, g, w.nm, w.q, w.lp, w.ab)); w = null; }
    if (w) next[id] = w;
    if (p.s !== 'post' && g.s === 'post') {
      const v = g.hs > g.as ? [g.hn, g.hs, g.an, g.as] : [g.an, g.as, g.hn, g.hs];
      const title = g.hs === g.as ? `Final: ${g.an} ${g.as}, ${g.hn} ${g.hs} (Tie)` : `Final: ${v[0]} ${v[1]}, ${v[2]} ${v[3]}`;
      out.push({ ...base, kind: 'final', title, body: 'Tap for the box score.' });
    }
  }
  return { events: out, pend: next };
}

/* Rewrite a scoring alert's body from the game summary's scoring plays, which name the play cleanly
   ("CeeDee Lamb 67 Yd pass from Dak Prescott (Brandon Aubrey Kick)") and say how the try went.
   Only a play with exactly the alert's score is used; otherwise null, and the alert keeps its scoreboard text. */
export function scoringBody(summary, e) {
  const ab = (t) => ALIAS[t] || t;
  const plays = (summary?.scoringPlays || []).filter((p) => ab(p.team?.abbreviation) === e.team && (p.type?.abbreviation === e.what || (e.what === 'SF' && /safety/i.test(p.type?.text || p.text || ''))));
  if (!plays.length) return null;
  const sp = plays.find((p) => +p.awayScore === e.sc[0] && +p.homeScore === e.sc[1]);
  if (!sp) return null;
  const m = (sp.text || '').trim().match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  const play = (m ? m[1] : sp.text || '').trim();
  if (!play) return null;
  e.who = play; // the play without the try, for matching followed players by name
  let tryLine = '';
  if (e.what === 'TD' && m) {
    const t = m[2];
    if (/two|2[- ]?pt|2-point|conversion/i.test(t)) tryLine = /fail|no good/i.test(t) ? 'Two-point try failed' : 'Two-point try good';
    else if (/block/i.test(t)) tryLine = 'Kick blocked';
    else if (/kick|pat/i.test(t)) tryLine = /fail|no good|miss/i.test(t) ? 'Kick missed' : 'Kick is good';
  }
  return `${e.head}\n${clip(play)}${tryLine ? `\n${tryLine}` : ''}`;
}

/* A followed player's name in a scoring play ("Jordan Mason 3 Yd Rush", "… pass from Kirk Cousins"): letters only,
   suffixes (Jr., Sr., II…) dropped, whole words. Only for his own team's scores, so a namesake on the other side doesn't match. */
const pnm = (s) => ` ${String(s).toLowerCase().replace(/[.'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
const pbase = (s) => pnm(s).replace(/ (jr|sr|ii|iii|iv|v) $/, ' ');
export const playerScored = (sub, e) => e.kind === 'score' && !!e.who &&
  !!sub.players?.some((p) => p.t === e.team && pnm(e.who).includes(pbase(p.n)));

/* Does this subscriber want this alert? */
export const wants = (sub, e) => !!(sub.ev?.[e.kind] ?? (e.kind === 'two')) &&   // older subscriptions predate 'two': on by default
  (sub.all || e.teams.some((t) => sub.teams?.includes(t)) || !!sub.games?.includes(String(e.gid)) || playerScored(sub, e));
