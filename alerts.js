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

const PAT = /extra point|two-point|2-point|two point|conversion/i;
const clip = (t) => (t.length > 140 ? t.slice(0, 137) + '…' : t);
const tdAlert = (base, g, nm, q, play) => ({ ...base, kind: 'score', title: `Touchdown ${nm}`, body: `${line(g)} · ${q}${play ? `\n${clip(play)}` : ''}` });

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
    let w = pend[id];
    if (g.s !== 'pre') {
      for (const [side, nm] of [['as', g.an], ['hs', g.hn]]) {
        const d = g[side] - p[side];
        if (w && w.side === side && (d === 1 || d === 2)) { out.push(tdAlert(base, g, w.nm, w.q, w.lp)); w = null; continue; }
        if (d >= 6) {
          if (w) { out.push(tdAlert(base, p, w.nm, w.q, w.lp)); w = null; }
          if (d === 6 && !PAT.test(g.lp) && g.s !== 'post') w = { side, nm, q: qtr(g), lp: g.lp !== p.lp ? g.lp : '', t: now };
          else out.push(tdAlert(base, g, nm, qtr(g), g.lp !== p.lp && !PAT.test(g.lp) ? g.lp : ''));
          continue;
        }
        if (d === 2 && PAT.test(g.lp)) continue;              // a two-point try with no touchdown waiting
        if (d === 2 || d === 3) {
          if (w) { out.push(tdAlert(base, p, w.nm, w.q, w.lp)); w = null; }
          out.push({ ...base, kind: 'score', title: `${KIND[d]} ${nm}`, body: `${line(g)} · ${qtr(g)}${g.lp && g.lp !== p.lp ? `\n${clip(g.lp)}` : ''}` });
        }
      }
    }
    if (w && (g.s === 'post' || now - w.t > 4 * 60e3 || (g.lp && g.lp !== w.lp && g.lp !== p.lp))) { out.push(tdAlert(base, g, w.nm, w.q, w.lp)); w = null; }
    if (w) next[id] = w;
    if (p.s !== 'post' && g.s === 'post') {
      const v = g.hs > g.as ? [g.hn, g.hs, g.an, g.as] : [g.an, g.as, g.hn, g.hs];
      const title = g.hs === g.as ? `Final: ${g.an} ${g.as}, ${g.hn} ${g.hs} (Tie)` : `Final: ${v[0]} ${v[1]}, ${v[2]} ${v[3]}`;
      out.push({ ...base, kind: 'final', title, body: 'Tap for the box score.' });
    }
  }
  return { events: out, pend: next };
}

/* Does this subscriber want this alert? */
export const wants = (sub, e) => !!sub.ev?.[e.kind] && (sub.all || e.teams.some((t) => sub.teams?.includes(t)));
