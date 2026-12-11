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
  const q = new URLSearchParams({ client_id: env.YAHOO_ID, redirect_uri: YAHOO_CB, response_type: 'code', state: s, language: 'en-us' });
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

export async function yahooImport(code, env) {
  const t = await fetch(TOKEN, {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(`${env.YAHOO_ID}:${env.YAHOO_SECRET}`), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: YAHOO_CB }),
  }).then((r) => r.json()).catch(() => null);
  if (!t?.access_token) throw new Error('Yahoo sign-in didn’t finish. Try again.');
  const get = (p) => fetch(`${API}/${p}?format=json`, { headers: { authorization: 'Bearer ' + t.access_token } })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Couldn’t read your Yahoo teams right now. Try again in a minute.'))));
  const [teamsJ, leaguesJ] = await Promise.all([
    get('users;use_login=1/games;game_keys=nfl/teams'),
    get('users;use_login=1/games;game_keys=nfl/leagues').catch(() => null),
  ]);
  const leagues = new Map(yCollect(leaguesJ, 'league_key').map((l) => [l.league_key, String(l.name || '')]));
  const teams = yCollect(teamsJ, 'team_key').slice(0, 10);
  if (!teams.length) throw new Error('No Yahoo fantasy football teams found for this season.');
  const out = [];
  for (const tm of teams) {
    const r = await get(`team/${tm.team_key}/roster/players`).catch(() => null);
    out.push({ name: String(tm.name || 'My Team').slice(0, 60), league: (leagues.get(tm.team_key.split('.t.')[0]) || '').slice(0, 60), players: r ? rosterOf(r).slice(0, 40) : [] });
  }
  return { src: 'yahoo', teams: out };
}

/* the page Yahoo sends the user back to: it goes straight back to the app, which picks the rosters up */
export const backPage = () => new Response(`<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Two Minute</title>
<body style="margin:0;padding:48px 20px;font:16px/1.4 system-ui,sans-serif;background:#08130d;color:#ecf3ee;text-align:center">
<p>Got it. Taking you back to Two Minute…</p><p><a href="/#command" style="color:#5fd39a">Back to Two Minute</a></p>
<script>location.replace('/#command')</script></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
