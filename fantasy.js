// Fantasy team import (Ryan, Dec 2026). Yahoo: the user signs in with Yahoo once, the server reads their NFL fantasy
// teams and rosters, and the app follows those players in the Command Center. Nothing of the Yahoo login is kept: the
// access token is used for these few reads and dropped. The rosters wait in the Hub for at most 10 minutes, under the
// app's one-time `state`, until the app picks them up (api/yahoo/result).
// Setup: a Yahoo app (developer.yahoo.com, API permission Fantasy Sports: Read) whose redirect URI is YAHOO_CB, and
// Cloudflare secrets YAHOO_ID (Client ID) and YAHOO_SECRET (Client Secret).
const AUTH = 'https://api.login.yahoo.com/oauth2/request_auth';
const TOKEN = 'https://api.login.yahoo.com/oauth2/get_token';
const API = 'https://fantasysports.yahooapis.com/fantasy/v2';
export const YAHOO_CB = 'https://twominuteapp.download/api/yahoo/callback';
export const STATE = /^[A-Za-z0-9-]{16,64}$/;

export function yahooLogin(url, env) {
  const s = url.searchParams.get('s') || '';
  if (!STATE.test(s)) return new Response('Bad request', { status: 400 });
  const q = new URLSearchParams({ client_id: env.YAHOO_ID.trim(), redirect_uri: YAHOO_CB, response_type: 'code', scope: 'fspt-r', state: s, language: 'en-us' }); // fspt-r: Fantasy Sports, read
  return Response.redirect(`${AUTH}?${q}`, 302);
}

/* Yahoo's JSON is its XML turned inside out: one thing is often an array of one-key objects ([{player_key},{name},…]),
   sometimes nested one array deeper, and lists are objects keyed "0", "1", … plus "count". So look fields up by name:
   merge each array's objects and keep every merged object (or plain object) that has `key`, the fullest per value. */
export function yCollect(node, key) {
  const best = new Map();
  const add = (o) => {
    const v = o[key];
    if (typeof v !== 'string') return;
    const cur = best.get(v);
    if (!cur || Object.keys(o).length > Object.keys(cur).length) best.set(v, o);
  };
  const walk = (n) => {
    if (Array.isArray(n)) {
      const m = {};
      const merge = (x) => { if (x && typeof x === 'object' && !Array.isArray(x)) Object.assign(m, x); };
      for (const x of n) Array.isArray(x) ? x.forEach(merge) : merge(x);
      if (key in m) add(m);
      n.forEach(walk);
    } else if (n && typeof n === 'object') {
      if (key in n) add(n);
      Object.values(n).forEach(walk);
    }
  };
  walk(node);
  return [...best.values()];
}

/* one roster: name, NFL team (Yahoo writes "Buf", "KC", "Was"), position and lineup slot (BN bench, IR …) */
const flat = (a) => (Array.isArray(a) ? Object.assign({}, ...a.flat().filter((x) => x && typeof x === 'object')) : a || {});
export const rosterOf = (j) => yCollect(j, 'player_key').map((p) => ({
  n: String(p.name?.full || '').slice(0, 60),
  t: String(p.editorial_team_abbr || '').toUpperCase().slice(0, 4),
  pos: String(p.display_position || '').split(',')[0].slice(0, 5),
  slot: String(flat(p.selected_position).position || '').slice(0, 5),
})).filter((p) => p.n && p.t);

/* why an import failed, for api/yahoo/diag: which step, Yahoo's HTTP status and its error text (long token-like
   strings cut out), never a token, name or roster */
export class YErr extends Error {
  constructor(msg, stage, status, info) { super(msg); this.diag = { stage, status, info: clip(info) }; }
}
const clip = (x) => String(x || '').replace(/[A-Za-z0-9._~+/=-]{40,}/g, '…').replace(/\s+/g, ' ').slice(0, 300);
/* the shape of a JSON reply (field names and types only), to see why no teams were found */
export const shape = (n, d = 0) => (d > 7 ? '…' : Array.isArray(n) ? `[${n.slice(0, 3).map((x) => shape(x, d + 1)).join(',')}${n.length > 3 ? ',…' : ''}]`
  : n && typeof n === 'object' ? `{${Object.keys(n).slice(0, 8).map((k) => `${/^\d+$/.test(k) ? '#' : k}:${shape(n[k], d + 1)}`).join(',')}}` : typeof n);
const UA = 'TwoMinute/1.0 (+https://twominuteapp.download)';

export async function yahooImport(code, env) {
  const id = String(env.YAHOO_ID).trim(), secret = String(env.YAHOO_SECRET).trim(); // a pasted secret can carry a stray space
  const tr = await fetch(TOKEN, {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(`${id}:${secret}`), 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: YAHOO_CB }),
  }).catch((e) => ({ status: 0, text: async () => 'network: ' + e.message }));
  const tx = await tr.text().catch(() => '');
  let t = null;
  try { t = JSON.parse(tx); } catch {}
  if (!t?.access_token) throw new YErr('Yahoo sign-in didn’t finish. Try again.', 'token', tr.status, t?.error ? `${t.error}: ${t.error_description || ''}` : tx);
  const get = async (p, stage) => {
    const r = await fetch(`${API}/${p}?format=json`, { headers: { authorization: 'Bearer ' + t.access_token, accept: 'application/json', 'user-agent': UA } })
      .catch((e) => ({ ok: false, status: 0, text: async () => 'network: ' + e.message }));
    if (r.ok) return r.json();
    const e = new YErr('Couldn’t read your Yahoo teams right now. Try again in a minute.', stage, r.status, await r.text().catch(() => ''));
    e.diag.tok = Object.keys(t).join(','); // the sign-in reply's field names (never their values), e.g. whether it carries an id_token
    throw e;
  };
  const [teamsJ, leaguesJ] = await Promise.all([
    get('users;use_login=1/games;game_keys=nfl/teams', 'teams').catch(async (e) => {
      /* refused: try Yahoo's public NFL game info too, to tell "no fantasy access at all" from "no access to user data" */
      if (e.diag) e.diag.probe = await get('game/nfl', 'probe').then(() => 'game/nfl ok', (x) => `game/nfl ${x.diag?.status}`);
      throw e;
    }),
    get('users;use_login=1/games;game_keys=nfl/leagues', 'leagues').catch(() => null),
  ]);
  const leagues = new Map(yCollect(leaguesJ, 'league_key').map((l) => [l.league_key, String(l.name || '')]));
  const teams = yCollect(teamsJ, 'team_key').slice(0, 10);
  if (!teams.length) throw new YErr('No Yahoo fantasy football teams found for this season.', 'teams', 200, 'no team_key in ' + shape(teamsJ));
  const out = [], warn = [];
  for (const tm of teams) {
    const r = await get(`team/${tm.team_key}/roster/players`, 'roster').catch((e) => { warn.push(e.diag); return null; });
    out.push({ name: String(tm.name || 'My Team').slice(0, 60), league: (leagues.get(tm.team_key.split('.t.')[0]) || '').slice(0, 60), players: r ? rosterOf(r).slice(0, 40) : [] });
    if (r && !out.at(-1).players.length) warn.push({ stage: 'roster', status: 200, info: 'no players in ' + clip(shape(r)) });
  }
  return { src: 'yahoo', teams: out, diag: warn[0] || { stage: 'ok', status: 200, info: `${out.length} teams, ${out.map((x) => x.players.length).join('/')} players` } };
}

/* the page Yahoo sends the user back to: it goes straight back to the app, which picks the rosters up */
export const backPage = () => new Response(`<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Two Minute</title>
<body style="margin:0;padding:48px 20px;font:16px/1.4 system-ui,sans-serif;background:#08130d;color:#ecf3ee;text-align:center">
<p>Got it. Taking you back to Two Minute…</p><p><a href="/#command" style="color:#5fd39a">Back to Two Minute</a></p>
<script>location.replace('/#command')</script></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
