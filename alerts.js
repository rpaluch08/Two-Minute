// Turns two ESPN scoreboard snapshots into alert messages (kickoff, scoring plays, final).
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
const KIND = { 2: 'Safety', 3: 'Field Goal', 6: 'Touchdown', 7: 'Touchdown', 8: 'Touchdown' };
const EMOJI = { Touchdown: '🏈', 'Field Goal': '🎯', Safety: '🛡️' };

/* What changed between two snapshots. Only games present in both are compared. */
export function diffGames(prev, cur) {
  const out = [];
  for (const [id, g] of Object.entries(cur)) {
    const p = prev?.[id];
    if (!p) continue;
    const base = { gid: id, teams: [g.a, g.h], url: `#game-${id}` };
    if (p.s === 'pre' && g.s === 'in') out.push({ ...base, kind: 'start', title: `🟢 Kickoff: ${g.an} at ${g.hn}`, body: 'Tap to follow it live.' });
    if (g.s !== 'pre') {
      for (const [side, nm] of [['as', g.an], ['hs', g.hn]]) {
        const d = g[side] - p[side];
        if (d < 2 || !KIND[d] && d < 6) continue;           // extra points and corrections stay quiet
        if (d === 2 && /two-point|2-point|two point/i.test(g.lp)) continue;
        const what = KIND[d] || 'Touchdown';
        const play = g.lp && g.lp !== p.lp ? `\n${g.lp.length > 140 ? g.lp.slice(0, 137) + '…' : g.lp}` : '';
        out.push({ ...base, kind: 'score', title: `${EMOJI[what]} ${what} ${nm}`, body: `${line(g)} · ${qtr(g)}${play}` });
      }
    }
    if (p.s !== 'post' && g.s === 'post') {
      const w = g.hs > g.as ? [g.hn, g.hs, g.an, g.as] : [g.an, g.as, g.hn, g.hs];
      const title = g.hs === g.as ? `🏁 Final: ${g.an} ${g.as}, ${g.hn} ${g.hs} (Tie)` : `🏁 Final: ${w[0]} ${w[1]}, ${w[2]} ${w[3]}`;
      out.push({ ...base, kind: 'final', title, body: 'Tap for the box score.' });
    }
  }
  return out;
}

/* Does this subscriber want this alert? */
export const wants = (sub, e) => !!sub.ev?.[e.kind] && (sub.all || e.teams.some((t) => sub.teams?.includes(t)));
