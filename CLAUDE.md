# Two Minute: project handoff

A FotMob-style live NFL app. Owner: Ryan (GitHub `Rpaluch08`). Live at **https://twominuteapp.download** (custom domain, Dec 2026; Cloudflare Worker with static assets, deployed by Cloudflare's Git integration on every push to `main`, within a minute or two). The old links (GitHub Pages https://rpaluch08.github.io/Two-Minute/ and https://two-minute.paluchryan.workers.dev) still serve `main`, but a script at the top of `<head>` forwards them to twominuteapp.download, keeping the `#hash`. Push subscriptions are per origin, so alerts must be turned on again from the new domain's home-screen app.

Ryan uses the app on his **phone** and has no external browser, so https://twominuteapp.download is how he sees every change. Design for a ~390px-wide screen first.

## How the code is laid out

- **Everything is in `index.html`** (~1,800 lines): CSS, markup and vanilla JS. There is no build step, no framework and no dependencies, apart from three.js r128 from cdnjs for the 3D stadiums. Keep it that way unless Ryan agrees to a change.
- **Routing:** hash routes, handled in `route()`.
  - Main tabs (no back button): `#live`, `#scores`, `#news`, `#standings`, `#playoffs` (a sub-tab of Standings), `#teams`, `#players`, `#settings`, `#search`.
  - Detail pages: `#game-ID`, `#team-ABBR`, `#team-ABBR-news`, `#team-ABBR-roster`, `#team-ABBR-history`, `#player-ID`, `#stadium-ABBR`, `#model-ABBR`.
  - Every non-main page has a back button.
  - Scrolling: a page opens at the top, and "back" restores the previous scroll position (`goingBack`).
- **State:** a global `S`.
  - `S.games` holds the season's games, normalized by `fromESPN(ev)`.
  - `S.pbp` holds compact play-by-play by game id.
  - `S.detail` caches game details.
- **Caching:** `store.get/set` wraps localStorage with a `snap.` prefix. `cached(key, ms, fn)` is the fetch-and-cache helper. Bump the version in a cache key whenever its stored shape changes. Current keys:
  - `season4`: all games.
  - `pbp3.<id>`: compact play-by-play, including player events.
  - `pb2.<id>`: player bio (includes `ln`, ESPN lastName, used for play-text name matching).
  - `pl3.<id>`: player game log.
  - `thumb44.`: stadium thumbnails, set once in `THUMB`. Bump it whenever the 3D models change.
- **Live refresh:** a 15-second timer in `boot()`. It refreshes on every tick while you're on `#live`, and every other tick elsewhere. It only fetches the weeks that have live or imminent games (`refreshLive`).

## Data sources (Ryan picked these; don't swap without asking)

| Data | Source |
|---|---|
| Live scores, box scores, standings, team season stats, schedules, rosters, players, play-by-play | **ESPN** (no key) |
| Win probability, highlights, odds | **Highlightly** (optional key in Settings, direct or via RapidAPI) |

**Public release (decided Dec 2026):** Ryan is launching Two Minute as a business, on the App Store and Google Play as well as the web. Money: free with ads, plus an ad-free paid tier later (in the store apps this must be an Apple/Google in-app subscription; sharing it with the web needs a purchase-sync service or accounts). ESPN's feed can't be used in a public app, so it's being replaced by **Highlightly** (scores, box scores, standings, highlights, odds, win probability) plus **BALLDONTLIE**'s NFL API (play-by-play, rosters, injuries; GOAT tier). Plan to move to **Sportradar** once the app succeeds. `worker.js` proxies BALLDONTLIE at `/api/bdl/<endpoint>` → `api.balldontlie.io/nfl/v1/<endpoint>` with secret `BDL_KEY`, cached 15s. Before wiring it in, check that its plays carry the yard line, down and distance that the mini field and heat maps need. Settings ends with an About section saying the app isn’t affiliated with the NFL (a legal notice, not a source credit), linking `privacy.html` and `terms.html` (standalone pages in the repo root, drafts for a lawyer to review; contact support@twominuteapp.download, which needs Cloudflare Email Routing). **Update `privacy.html` before adding ads, analytics or accounts**, and whenever the data the app or server keeps changes. `MAX_SUBS` in `worker.js` (200) must go up before launch. Team logos: none anywhere in the app (Ryan, Dec 2026). The coins (`chip()`) are team-color circles with the abbreviation, and the player banner's faded team logo was removed. NFL logos are licensed only through NFL Properties (no public price; older deals had about a $100,000 yearly minimum plus about 10% royalties), and Sportradar dropped NFL logos in January 2025, so don't add them back without a license. Still to do for launch: a privacy policy and terms, and a Capacitor wrap with cloud Mac builds (Ryan has no computer).

**ESPN endpoints** (`ESPN` = `site.api.espn.com/apis/site/v2/sports/football/nfl`, `ESPNW` = `site.web.api.espn.com/apis/common/v3/sports/football/nfl`):

- **Scoreboard:** `scoreboard?seasontype=2&week=N&dates=2026`. The postseason uses seasontype 3, weeks 1, 2, 3 and 5.
- **Game summary:** `summary?event=ID`, which returns boxscore, leaders, scoringPlays and drives (play-by-play).
  - Plays carry **no player ids**, so player credit is parsed from the play text (`playEvent`, `nmKey`, matching names like "A.St. Brown" and "T.J.Hockenson").
- **Team data:** `teams/{abbr}/statistics`, `/schedule` and `/roster`.
- **Standings:** the `apis/v2/.../standings` endpoint supplies playoffSeed and clincher.
- **League leaders:** `site.web.api.espn.com/apis/site/v3/sports/football/nfl/leaders`.
- **Athletes:** `${ESPNW}/athletes/{id}`, plus `/stats` and `/gamelog`.

## Features (all built and live)

- **Scores:**
  - Week arrows.
  - The current week shows finished games first, then upcoming ones in kickoff order.
  - Kickoff times in the viewer's own timezone.
  - TV networks on each card.
- **Live tab:** a badge shows the live count.
  - Each live card shows the score, clock, possession ball, timeouts and down and distance.
  - It has a mini field (ball spot, direction, first-down line, red zone) and the last play.
  - Below the live games: Coming Up and Just Finished.
- **Game page:**
  - ESPN stats, leaders, scoring plays and drives.
  - Highlightly win-probability chart, highlights and odds.
  - "How to Watch" (TV, streaming, local, radio).
  - **Two Minute Summary** (renamed from Season Insights by Ryan, Dec 2026; the header is the header wordmark SVG, cloned from `svg.brand-logo`, followed by "Summary"; before kickoff, after How to Watch; FotMob's Insights, using only this season's data): up to four plain-English facts per team (`seasonInsights()`, `insightsHTML()`), team chip on the left, each fact in a neutral box with a team-color bar on its left edge (Ryan tried filled team-color boxes and white away boxes, then picked this). **Ryan's rule: never change a team color, unless it's too dark to see on the dark background; then use the team's alternate color, never white.** So bars use the exact club color in both modes, except in dark mode a color with contrast under 1.8 against the dark card (16 clubs: LV, CHI, HOU, CLE, NE, SEA, NYG, BAL, IND, WSH, GB, BUF, DAL, LAR, MIN, PHI) switches to its `CHIP_INK` color, or `INS_ALT` for the five without one (Ravens gold, Colts gray, Giants red, Vikings gold, Eagles silver). **When the two teams' bars look alike** (`insSame()`: CIELAB difference under 31, or both near-black), only the away team changes: **white in dark mode; in light mode its non-white alternate** (`CHIP_INK` incl. black, else `INS_ALT_L`, e.g. Packers gold, Bills red, Chiefs gold). Ryan's rule. Checks: win/loss streaks, last five, home or road record, scoring and defense over the last five, point-differential rank, one-score games, record against winning teams, best or worst quarter from the line scores, halftime comebacks and blown leads, division record, an earlier meeting this season, bye or short week, first or last in the NFL in key team stats (`INS_STATS`, needs `espnAll()`), and players in the NFL top three of leader categories (`INS_LEAD`, at most two per team). Each fact gets a score for how unusual it is; the best four per team are kept, one per kind. **Ryan wants 2–4 facts per team:** when a team has fewer than two standout facts, backups fill it to two (`B`/`bk()` in `seasonInsights`): a top- or bottom-five stat rank ("the third-most sacks"), a player ranked 4th–10th in a leader category, the earlier meeting from the loser's side, record and division place (with playoff seed), last game, a two-game streak, and the plain home or road record. Sentences are templates, so they're always accurate. Leaders and league stats load once per visit (`S.lead`, `S.tsAll`), then the page repaints (`S.lastHead`).
  - Other games from the same week.
- **News tab** (Dec 2026, Ryan picked headlines from several outlets): `worker.js` routes `/api/news` to `news.js`, which fetches public RSS/Atom feeds (`FEEDS`: ESPN, CBS Sports, Yahoo Sports, Pro Football Talk, Pro Football Rumors, SB Nation), parses them without libraries (`parseFeed`), tags teams by nickname (`teams()`), merges newest first over the last four days with duplicates dropped (`merge`), and caches 10 minutes. The response's `src` shows each feed's story count or error, which is how to spot a dead feed URL. Headings use the wordmark via `brandH(word)` (Ryan's pick): "Two Minute Headlines" on the News tab, "Two Minute News" on team pages, "Two Minute Summary" on game pages. The News tab (`newsPage()`, Ryan's layout) shows the top headlines first: `rank()` in `news.js` groups headlines about the same story (`words()`/`same()`: at least two shared telling words and half of the shorter headline's) and scores 2 per outlet covering it, minus one per 8 hours, plus a little for a photo, keeping the best of each story, up to 8, from the last 36 hours (sent as `top`, indexes into `items`), then shown newest first (Ryan: order by publish time, not by outlet). **Latest News** below lists the rest, newest first. Each **team page has a News tab** (`#team-ABBR-news`, `teamNewsHTML()`, headed "Two Minute News"; tabs Overview, News, Roster, History, `.seg4`) with that team's stories. Team tags come from nicknames plus city names that no college team shares (`NICK`). `newsCards()` draws a big card for the first story with a photo, then rows with thumbnails; stories open on the outlet's site in a new tab. **Each story names its outlet: Ryan accepted this exception to the no-source-credits rule for news.** Photos are hotlinked from the outlets' feeds; have the lawyer check this before launch (dropping images is the safe fallback). The feeds couldn't be fetched from the build container (its network blocks them), so `node tests/news.mjs` tests the parser on sample feeds only; check `src` on the live site. Ryan asked for more information on paid news services (option C).
- **Standings:**
  - Computed with the **official NFL tiebreaker algorithm** (`nflStandings`), falling back to ESPN for net touchdowns and coin tosses.
  - Playoff teams get their own headers.
  - "Through Week N".
  - The Playoffs sub-tab shows the bracket, with sites by seed and TBD times.
- **Team page:**
  - Banner: stadium name (links to the stadium page), location (Google Maps link), and a 3D thumbnail on the right (links to the rotatable model).
  - Overview section:
    - Last 5 Games (the week at the top of each result tile, above the W or L), then **Next 3 Games** cards (FotMob-style, Ryan's ask): week, opponent, record, kickoff and a 5-step difficulty meter (Easy, Favorable, Even, Tough, Very Tough; green to red). Difficulty is the opponent's rating (`teamRatings()`: point margin adjusted for opponents and home field, a simple rating system, shrunk toward 0 early in the season) plus 1.5 points when away (`HFA`), placed against the league's rating fifths (`fdr()`). Above the cards, "Remaining Schedule: Nth hardest/easiest" from the opponents' combined record over the regular-season games left (`restSOS()`). They replaced the Next 5 strip. Each card also shows **Win Chance**: from Highlightly's betting odds when posted (`winChance()`, games within 8 days, cached 3 hours in `hl.wc.<id>`; `oddsProb()` reads decimal or American money lines, removes the bookmaker's margin and averages books; the odds shape is unverified, so check it once real odds flow), else from the ratings (`modelWin()`: rating gap plus home field over a 13.5-point spread), labeled "Our Model’s Win Chance:" (Ryan's wording, colon included; odds give "Win Chance:", live games "Live Win Chance:") so it isn't mistaken for the odds. A live game stays as the first card with its score, clock and Highlightly's live win chance. `hlMatchId()` is the shared Highlightly game lookup.
    - **Scoring Heat Map**, one field strip per quarter, with a Volume / Scoring Rate toggle plus TD and FG snap dots.
    - Season stats and splits.
    - Schedule split into Played (newest first) and To Play, with byes shown as "Bye" and flex games marked.
  - News tab (that team's stories) and Roster tab.
  - **History tab:** every playoff finish in franchise history (pre-Super Bowl NFL/AFL/AAFC title games included), newest first, with Super Bowl wins/trips and playoff-season tiles. Data is `HIST` in `index.html`, a one-time import from each team's Wikipedia "List of … seasons" page (rows `[season, stage, won, name, opponent, score]`, stage WC/DIV/CC/SB/LC/PO). `histRows()` adds the current season's finish from `S.games` once a team is out or wins the Super Bowl, so it needs no yearly edit.
  - **Super Bowl rings in the banner**, one silver ring per Super Bowl win (`lombardis()`/`trophy()`, image `ring.svg`, drawn from Ryan's reference ring sheets as a top view: silver cushion-square top with flared corners (Ryan picked silver over gold), black enamel arch banners reading SUPER BOWL and CHAMPIONS, a column of diamonds down each side, a black field with a two-row diamond halo, and a silver-rimmed medallion holding a tilted silver football (laces, seams, shading) instead of a logo; 32px tall in the banner so six fit on one row, Ryan's pick in Dec 2026; it replaced the Lombardi picture, an NFL trademark), also beside Super Bowl wins in the History tab. Then "Founded YEAR" (`FOUNDED`, from each team's Wikipedia infobox) above the stadium line.
- **Players tab:**
  - League Leaders (first tab), then position tabs listing all players.
  - Search, plus a site-wide search page.
- **Player page:**
  - **Award medals in the banner:** a gold medal (`mvp.svg`, blue ribbon, star and MVP, no glare) with the year under it for each AP NFL MVP season. Data is `MVP` in `index.html` (ESPN display name → `[position, seasons…]`); Super Bowl MVPs get a silver medal (`sbmvp.svg`, red ribbon, SB MVP) labeled "SB 58" style (Ryan's pick: the plain number, not Roman numerals), from `SBMVP` (same shape, Super Bowl numbers as plain numbers). `awards()` checks the position family (`POSG`, so OLB matches LB and PK matches K) so namesakes (CB Lamar Jackson) get none. AP Offensive and Defensive Player of the Year get gold medals too (`opoy.svg` green ribbon and football, `dpoy.svg` black ribbon and shield), from `OPOY` and `DPOY`. Banner order: MVP, OPOY, DPOY, SB MVP. Names compare letters only (`awKey`, so "T.J. Watt" matches "T. J. Watt"); ESPN's "Pat Surtain II" is keyed that way. **Add all four new winners each February.**
  - **Banner color:** the team color fading into the team's alternate color at the right end (Ryan, Dec 2026), `BANNER_ALT` first (white for BUF and KC, Ryan's pick), else the same non-white alternates as the Two Minute Summary (`CHIP_INK`, else `INS_ALT_L`). Banner text has a light shadow so it reads on light fades. No team logo.
  - Bio, season and career stats, and a game log.
  - Positive stats are highlighted when the player ranked in that week's NFL top 5, but only once the week's last game is final.
  - **Heat map for QB, RB, WR and TE:** yards by snap location, one strip per quarter.
  - **Offensive players and specialists never show defensive stats** (`DEF_CAT`, `DEF_COLS`).
- **Logo and app icons:** the header wordmark is an inline SVG (`.brand-logo`, letters in currentColor, stopwatch "o" in #ff4f1a). `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` and `manifest.webmanifest` sit in the repo root; keep their paths relative (the site is served from /Two-Minute/).
- **No source credits anywhere in the UI** (no "from ESPN", "From Highlightly", Wikipedia notes; errors don't name a provider). Only Settings names the key provider. TV networks like "ESPN · ABC" are fine.
- **Stadiums:** a facts page with SURFACE and ROOF in uppercase, facts only (no "new this season" notes), and no extra details for the Titans' stadium.
  - 3D models live in `S3D` profiles plus `stadiumGroup()`.
  - Custom builds so far, tuned from Ryan’s photos: SoFi (leaf-shaped see-through roof with a white rim, east end curling to the ground, pointed west end, open column sides, oval Infinity Screen `sofiHalo`; `sofiCanopy`), Lambeau (silver bleacher bowl, green-and-glass suite walls above both sidelines, G video board on the south end, black north scoreboard on legs, brick-and-green facade, the Atrium along the west side, no light poles), M&T Bank (a standalone model, `mtbankModel()`, built only from Ryan’s M&T photos and sharing nothing with the `stadiumGroup` template: a continuous lower tier, suite ring and middle tier; four upper decks mirrored end to end (both sidelines, bending round the corners, and both end zones) with narrow gaps at all four corners; white light rigs; brick-and-slatted outer wall; four corner towers with boards; a RAVENS board over each end deck; brick south building with green glass and the sign; its own field with RAVENS and BALTIMORE end zones), Northwest (burgundy seats with a gold middle tier, white truss crown, gray-and-white facade with dark window bands and beige towers, black boards over both end zones), MetLife (Giants and Jets share it; a standalone model, `metlifeModel()`, from Ryan’s MetLife photos only: one closed bowl with gray seats, Level 100, a suite band, Level 200 with a blue ribbon, two suite levels, a tall Level 300; a ring of separate gray light panels on dark arches over the rim; silver vertical louvers outside up to a dark band with METLIFE STADIUM in white; four corner video boards; a Giants version (blue end zones, ribbons and corner screens) and a Jets version (green), via `metlifeModel(T,team)`), Paycor (a standalone model, `paycorModel()`, from Ryan’s Paycor photos only: dark green seats; lower tier all round; 200 level on both sidelines wrapping the south end; 300 level on the sidelines under mirrored white canopies (no lettering) that follow the deck round the corners, overhang the outer wall, arch up along the front edge and taper to a sharp point at both ends, held on a row of white steel arches along the back; low north end with a board on legs and a white building; board on the south stands; striped orange-and-black BENGALS end zones) and Arrowhead (an oval with the ends cut off, a bowl inside, fluid bow dips at the end zones, sharp corners, big spiral ramp drums at the four corners, oval boards over each end zone, subtle red aisles).
  - All roofs are translucent.
  - More stadiums get rebuilt as Ryan sends photos. Ryan prefers a stadium rebuilt as its own standalone model (like `mtbankModel`) over tweaking the shared template, which made models look blended.

## Ryan's style rules

- **Headers in Title Case:** `capHeaders()` enforces it. Status text and labels use proper grammar (for example "Injured Reserve", "Out", "Practice Squad").
- **Team abbreviations link to the team page:** `linkTeams()` does this, but it must skip SVGs, buttons, `.nolink`, and "GB" when it means games behind.
- **Team colors:** circles and badges use the team's colors, with the team abbreviation next to the position. `CHIP_INK` overrides the white abbreviation: gold for GB, LAC, LAR and WSH, black for CIN, CAR and ATL, orange for CHI and CLE, silver for NE, LV and DAL, red for HOU and BUF, neon Action Green for SEA, orange for MIA and yellow-gold for KC (Ryan, Dec 2026). Navy for DEN, which shares CIN’s orange: Ryan wants the two told apart, so DEN must never be black (it was white before he picked blue).
- **When he corrects something visual, match his reference photo closely.** Don't reinterpret it.
- He likes analogies and visuals when something is explained. Keep replies short; he reads on a phone.
- **American spelling** everywhere, in replies and in the app (color, favorite, gray, canceled). Ryan lives in Brooklyn.

## Testing

There's no test framework. These scripts live in `tests/`:

- `node tests/tiebreakers.js` checks the computed playoff seeds against the real 2020–2024 seeds. All of them must say MATCH.
- `node tests/history.js` checks `HIST` against the playoff games in `tests/games.csv` (1999 onward) and the 60 Super Bowl winners total.
- `node tests/news.mjs` checks the news feed parser on sample RSS, WordPress and Atom feeds.
- `python3 tests/ui_mock.py` runs Playwright against `index.html`, with mocked ESPN responses built from `tests/games.csv`. Adapt it to screenshot any page: change the hash, then call `page.screenshot`. Send Ryan a screenshot after visual changes.

Check that the script parses after editing:
`node -e "const s=require('fs').readFileSync('index.html','utf8');new Function([...s.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).join('\n'))"`

## Still to do

- **Small server (Cloudflare Worker), when Ryan is ready:** to hide the Highlightly key, avoid CORS limits and maybe add push alerts. Ryan asked to revisit this in the final stages, and it should be free-tier. **Move hosting to Cloudflare Pages at the same time** (Ryan agreed, Dec 2026). Plan:
  1. Ryan makes a free Cloudflare account. Connect Cloudflare Pages to this GitHub repo (`main`, no build step, output dir `/`). The code stays on GitHub; pushes to `main` still deploy.
  2. Add a Worker (Pages Functions under `/api/*` keeps it one project): `/api/hl/*` proxies Highlightly with the key stored as a Cloudflare secret, and `/api/espn/*` proxies ESPN with short edge caching (about 15s live, longer otherwise). Then remove the key field from Settings.
  3. Paths: the site moves from `/Two-Minute/` to the root. Asset paths are already relative, so nothing breaks. Re-check `manifest.webmanifest` `start_url`/`scope`.
  4. Push alerts (optional, later): Web Push with VAPID keys as secrets, a service worker in the repo root, subscriptions in Workers KV, and a Cron Trigger that polls live games. On iPhone this needs the app added to the home screen (iOS 16.4+).
  5. Cut over: test on the `*.pages.dev` URL first, then tell Ryan the new link. Leave GitHub Pages up with a one-line redirect page for a while, so his home-screen shortcut keeps working until he re-adds it.
- **Cloudflare status (Dec 2026):** live at https://two-minute.paluchryan.workers.dev, a Worker with static assets (`wrangler.jsonc`, `worker.js`, `.assetsignore`; Cloudflare's Git integration runs `npx wrangler deploy` on every push to `main`). `worker.js` forwards `/api/hl/(matches|highlights|odds|standings)` to Highlightly with secret `HL_KEY`. In `index.html`, `SERVER` is true off github.io: it calls `api/hl/...` and hides the key form. Cut-over done: GitHub Pages forwards to Cloudflare (Settings-key code stays as a fallback). Still to do: ESPN proxy (optional).
- **Push alerts (built Dec 2026):** Settings → Alerts (Cloudflare only) picks teams (or All Teams) and kinds (scores, kickoffs, two-minute warnings, finals); `AL` in localStorage `alerts`. `sw.js` shows the notification and opens `#game-ID` on tap. Server side: `worker.js` routes `/api/push/(key|sub|unsub|test)` to the `Hub` Durable Object (SQLite-backed, free plan), which stores `subs`, the VAPID key pair (made on first use, never leaves the server) and the last scoreboard (`games`). A cron runs `tick()` every minute: ESPN scoreboard → `parseScoreboard` → `diffGames` (alerts.js) → `sendPush` (push.js, RFC 8291/8292 with WebCrypto, no libraries). Touchdown alerts wait for the extra point or two-point try (pending TDs kept in Hub storage `pend`), then show the full score; they also go out if the next play appears, the game ends, or 4 minutes pass. Extra points and two-point tries never alert on their own. The two-minute warning alert (kind `two`, Q2, Q4 and OT) fires when the clock crosses 2:00 between two scoreboard snapshots; subscriptions saved before it existed get it by default. Scoring alert text comes from the game summary's `scoringPlays` (`scoringBody`: play text, plus "Kick is good" / "Kick missed" / "Kick blocked" / "Two-point try good/failed" from the bracketed part), matched by team and exact score; if no match yet, the scoreboard's last play is used only when it mentions the touchdown. On iPhone it works only from the home-screen app (iOS 16.4+). `caches.default` (60s edge cache for Highlightly) only works on the custom domain, not workers.dev.
- **Stadiums:** rebuild the remaining stadium models from Ryan's photos.
- **First real test of the newest features:** the Live tab, team heat map and player heat maps were tested with mock data only. Watch for real-data surprises, especially player-name matching in play text.
