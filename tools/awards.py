#!/usr/bin/env python3
"""Rebuild awards.json: every honor in each current NFL player's Wikipedia
infobox ("Career highlights and awards"), keyed by ESPN athlete id.

Run it again each year once the Pro Bowl, All-Pro teams and AP awards are out
(January to February), and whenever rosters have changed a lot:

    python3 tools/awards.py            # writes awards.json in the repo root

Standard library only. It asks Wikipedia for about 60 pages in batches, slowly,
and backs off when told to.

Output: {"<espn id>": [[group, count, title, detail], ...]}
  group  "n" (NFL) or "c" (college)
  count  number of times (1 when the infobox gives none)
  title  e.g. "Super Bowl champion", "Pro Bowl", "First-team All-Pro"
  detail what follows in brackets, e.g. "LIV, LVII, LVIII" or "2018–2023"
"""
import json, os, re, sys, tempfile, time, unicodedata, urllib.error, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "awards.json")
# pages already fetched, so a run cut short by rate limits picks up where it stopped
CACHE = os.path.join(tempfile.gettempdir(), "awards-import-pages.json")
UA = "awards-import-script/1.0 (yearly batch, low rate)"

TEAMS = {
    "ARI": "Arizona Cardinals", "ATL": "Atlanta Falcons", "BAL": "Baltimore Ravens",
    "BUF": "Buffalo Bills", "CAR": "Carolina Panthers", "CHI": "Chicago Bears",
    "CIN": "Cincinnati Bengals", "CLE": "Cleveland Browns", "DAL": "Dallas Cowboys",
    "DEN": "Denver Broncos", "DET": "Detroit Lions", "GB": "Green Bay Packers",
    "HOU": "Houston Texans", "IND": "Indianapolis Colts", "JAX": "Jacksonville Jaguars",
    "KC": "Kansas City Chiefs", "LV": "Las Vegas Raiders", "LAC": "Los Angeles Chargers",
    "LAR": "Los Angeles Rams", "MIA": "Miami Dolphins", "MIN": "Minnesota Vikings",
    "NE": "New England Patriots", "NO": "New Orleans Saints", "NYG": "New York Giants",
    "NYJ": "New York Jets", "PHI": "Philadelphia Eagles", "PIT": "Pittsburgh Steelers",
    "SF": "San Francisco 49ers", "SEA": "Seattle Seahawks", "TB": "Tampa Bay Buccaneers",
    "TEN": "Tennessee Titans", "WSH": "Washington Commanders",
}


def get(url, tries=12):
    wait = 10
    for _ in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            ra = e.headers.get("Retry-After") if e.headers else None
            pause = max(wait, int(ra)) if ra and ra.isdigit() else wait
            print("  retry in %ss (%s)" % (pause, e), file=sys.stderr)
            time.sleep(pause)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            print("  retry in %ss (%s)" % (wait, e), file=sys.stderr)
            time.sleep(wait)
        wait = min(wait * 2, 300)
    raise SystemExit("gave up on " + url[:120] + "… (run again: fetched pages are kept)")


def wiki(titles):
    """Current wikitext of up to 50 pages, as {asked title: text}."""
    q = {"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
         "redirects": "1", "titles": "|".join(titles), "format": "json",
         "formatversion": "2", "maxlag": "5"}
    d = get("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(q))["query"]
    hop = {}
    for k in ("normalized", "redirects"):
        for x in d.get(k, []):
            hop[x["from"]] = x["to"]
    text = {p["title"]: p["revisions"][0]["slots"]["main"]["content"]
            for p in d.get("pages", []) if p.get("revisions")}
    out = {}
    for t in titles:
        u, seen = t, set()
        while u in hop and u not in seen:
            seen.add(u)
            u = hop[u]
        if u in text:
            out[t] = text[u]
    time.sleep(5)
    return out


def key(n):
    n = unicodedata.normalize("NFKD", n)        # Piñeiro -> Pineiro
    return re.sub(r"[^a-z]", "", n.lower())


def nosfx(n):
    return key(re.sub(r"\s+(jr\.?|sr\.?|ii|iii|iv|v)$", "", n.strip(), flags=re.I))


def initial(n):
    """Last name and first initial, so "Pat Surtain II" meets "Patrick Surtain II"."""
    w = re.sub(r"\s+(jr\.?|sr\.?|ii|iii|iv|v)$", "", n.strip(), flags=re.I).split()
    return "^" + key(w[0])[:1] + key(" ".join(w[1:])) if len(w) > 1 else None


# ---- roster templates -> (team, name, article) ----

def roster_players(text):
    for m in re.finditer(r"\{\{\s*NFLplayer\s*\|([^{}]*)\}\}", text):
        parts = [p.strip() for p in m.group(1).split("|")]
        pos = [p for p in parts if "=" not in p]
        named = dict(p.split("=", 1) for p in parts if "=" in p)
        if len(pos) < 2:
            continue
        name = pos[1]
        title = named.get("link") or named.get("l") or (
            "%s (%s)" % (name, named["d"]) if named.get("d") else name)
        yield name, title


# ---- infobox highlights -> rows ----

COLLEGE_LINK = re.compile(
    r"football|NCAA|College|All-America|Heisman|Maxwell Award|Walter Camp|O'Brien|"
    r"Biletnikoff|Doak Walker|Outland|Lombardi Award|Bednarik|Nagurski|Butkus|Thorpe|"
    r"Lott|Rimington|Mackey|Ray Guy|Groza|Golden Arm|Manning Award|Hornung|Hendricks|"
    r"Polynesian|Rose Bowl|Sugar Bowl|Orange Bowl|Cotton Bowl|Fiesta Bowl|Peach Bowl|"
    r"Citrus Bowl|Big Ten|Big 12|Big East|Pac-12|Pac-10|SEC|ACC|Mountain West|"
    r"Sun Belt|Conference USA|Mid-American|MAC |Ivy League|FCS|Division I|"
    r"conference|Freshman|national championship|National Champion", re.I)
NFL_LINK = re.compile(r"Super Bowl|Pro Bowl|All-Pro|\bNFL\b|National Football League|"
                      r"Pro Football|\bPFWA\b|\bAFC\b|\bNFC\b|" + "|".join(TEAMS.values()))
NFL_TEXT = re.compile(r"\bNFL\b|Super Bowl|Pro Bowl|All-Pro|\bPFWA\b")
COLLEGE_TEXT = re.compile(r"\bNCAA\b|\bCFP\b|\bFCS\b|\bFBS\b|All-America|\bAll-[A-Z]|college|"
                          r"national champion|Heisman|Freshman|Newcomer|conference|\b(ACC|SEC|MAC|MW|AAC|"
                          r"CAA|MVFC|Big Ten|Big 12|Big East|Pac-12|Pac-10|Sun Belt|C-USA|Ivy)\b|"
                          r"Morris Trophy|Jacobs Blocking|Conerly Trophy|Bill Willis|Kent Hull|Vlade|"
                          r"Mannelly|Joe Moore|Campbell Trophy|Senior Bowl|Shrine|Burlsworth|Wuerffel|"
                          r"Thorpe|Butkus|Lott|Rimington|Outland|Biletnikoff|Doak Walker|O'Brien|"
                          r"Maxwell|Walter Camp|Lombardi Award|Nagurski|Bednarik|Hornung|Ray Guy|Groza|"
                          r"Golden Arm|Manning Award|Polynesian|Mackey|Johnny Rodgers|Tyler Rose|"
                          r"Jet Award|Senior CLASS|Mosi Tatupu|Hendricks|All-Time All-American|Cliff Harris|"
                          r"Gene Upshaw|GLIAC|Jerry Rice Award|Sammy Baugh|Harlon Hill|Walter Payton Award|"
                          r"Buck Buchanan|Division II|Division III|NAIA|D-II|\bBowl\b|Elite 11|Vanier|"
                          r"Archie Griffin|Tatum|Bobby Bowden|Dudley Award|Pop Warner|Swede|Lourie|"
                          r"Hardman|MIAA|\bGAC\b|Metras|Cornish|Lambert Trophy|Warfield Trophy|"
                          r"Ozzie Newsome|Mu[nñ]oz Award|Disney Spirit|Maurice Bassett", re.I)


def highlights(text):
    """The raw lines of the infobox's highlights field, records left out."""
    m = re.search(r"\|\s*highlights\s*=", text)
    if not m:
        return []
    rest = re.sub(r"<!--.*?-->", "", text[m.end():], flags=re.S)
    out, depth = [], 1          # 1: inside the infobox template
    for line in rest.split("\n"):
        s, d, ln, i, stop = line.strip(), depth, 0, 0, False
        # walk the line: it ends where the infobox closes ("}}") or the next field starts ("|pfr=")
        while i < len(s):
            two = s[i:i + 2]
            if two == "{{":
                d += 1; i += 2; continue
            if two == "}}":
                d -= 1
                if d == 0:
                    s, stop = s[:i], True
                    break
                i += 2; continue
            if two == "[[":
                ln += 1; i += 2; continue
            if two == "]]":
                ln = max(ln - 1, 0); i += 2; continue
            if s[i] == "|" and d == 1 and ln == 0 and re.match(r"\|\s*[a-z_0-9 ]+\s*=", s[i:]):
                s, stop = s[:i], True
                break
            i += 1
        s = s.strip()
        # ";NFL records" or a bold "NFL records" line: what follows is records, not awards
        if s.startswith(";") or (not s.startswith("*") and re.search(r"records?\b", s, re.I)):
            break
        if s.startswith("*"):
            out.append(s.lstrip("*").strip())
        if stop:
            break
        depth = d
    return out


def strip_tags(s):
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"<ref[^>/]*/>", "", s)
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"<ref[^>]*>.*$", "", s)
    return s


def untemplate(s):
    keep = {"small", "nowrap", "nobr", "abbr", "sc", "smallcaps", "lang"}
    for _ in range(6):
        def rep(m):
            parts = m.group(1).split("|")
            name = parts[0].strip().lower()
            if name in keep and len(parts) > 1:
                return parts[1]
            if name in ("snd", "spaced ndash", "ndash", "spnd"):
                return " – "
            if name in ("mdash",):
                return "—"
            return ""
        s2 = re.sub(r"\{\{([^{}]*)\}\}", rep, s)
        if s2 == s:
            break
        s = s2
    return s


def clean(s):
    s = strip_tags(s)
    s = untemplate(s)
    s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[https?://\S+\s([^\]]*)\]", r"\1", s)
    s = re.sub(r"'{2,}", "", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = (s.replace("&nbsp;", " ").replace("&ndash;", "–").replace("&mdash;", "—")
          .replace("&times;", "×").replace("&amp;", "&"))
    s = re.sub(r"\s+", " ", s).strip(" ,;")
    return s


def row(raw):
    links = " ".join(re.findall(r"\[\[([^\]|]*)", raw))
    txt = clean(raw)
    if (not txt or len(txt) > 140 or re.search(r":\s*[\d,.]+\s*$", txt)
            or re.search(r"\brecord\b", txt, re.I)):
        return None
    m = re.match(r"^(\d+)\s*[×x]\s*(.*)$", txt)
    n, txt = (int(m.group(1)), m.group(2)) if m else (1, txt)
    detail = ""
    m = re.match(r"^(.*?)\s*\((.*)\)\s*$", txt)
    if m:
        txt, detail = m.group(1).strip(), m.group(2).strip()
    if not txt:
        return None
    if NFL_TEXT.search(txt):
        college = False
    elif COLLEGE_TEXT.search(txt):
        college = True
    else:
        college = bool(COLLEGE_LINK.search(links)) and not NFL_LINK.search(links)
    return ["c" if college else "n", n, txt, detail]


def main():
    print("rosters…", file=sys.stderr)
    tpl = {a: "Template:%s roster" % nm for a, nm in TEAMS.items()}
    texts = wiki(list(tpl.values()))
    wplayers = {}
    for a, t in tpl.items():
        if t not in texts:
            print("  no roster template for", a, file=sys.stderr)
            continue
        wplayers[a] = list(roster_players(texts[t]))

    print("ESPN rosters…", file=sys.stderr)
    matched, missed = {}, []
    for a in TEAMS:
        j = get("https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/%s/roster" % a.lower())
        espn = [(it["id"], it.get("displayName") or it.get("fullName", ""))
                for g in j.get("athletes", []) for it in g.get("items", [])]
        by = {}
        for i, nm in espn:
            by.setdefault(key(nm), []).append(i)
            by.setdefault("~" + nosfx(nm), []).append(i)
            by.setdefault(initial(nm), []).append(i)
        # the initial fallback only when that last name and initial is unique on both rosters
        wi = {}
        for nm, _ in wplayers.get(a, []):
            wi[initial(nm)] = wi.get(initial(nm), 0) + 1
        for nm, title in wplayers.get(a, []):
            ids = by.get(key(nm)) or by.get("~" + nosfx(nm)) or (
                by.get(initial(nm)) if initial(nm) and wi[initial(nm)] == 1 else None) or []
            if len(ids) == 1:
                matched[ids[0]] = title
            else:
                missed.append("%s %s" % (a, nm))
        time.sleep(0.3)
    print("  matched %d, unmatched %d" % (len(matched), len(missed)), file=sys.stderr)

    print("player pages…", file=sys.stderr)
    titles = sorted(set(matched.values()))
    pages = {}
    if os.path.exists(CACHE) and time.time() - os.path.getmtime(CACHE) < 3 * 86400:
        with open(CACHE) as f:
            pages = json.load(f)
        print("  %d pages kept from an earlier run" % len(pages), file=sys.stderr)
    todo = [t for t in titles if t not in pages]
    for i in range(0, len(todo), 50):
        batch = todo[i:i + 50]
        got = wiki(batch)
        for t in batch:   # only the top of the page: the infobox is there
            pages[t] = got.get(t, "")[:40000]
        with open(CACHE, "w") as f:
            json.dump(pages, f)
        print("  %d/%d" % (min(i + 50, len(todo)), len(todo)), file=sys.stderr)

    out = {}
    for pid, title in sorted(matched.items(), key=lambda x: int(x[0])):
        text = pages.get(title)
        if not text or "Infobox" not in text:
            continue
        rows = [r for r in (row(x) for x in highlights(text)) if r]
        if rows:
            out[pid] = rows
    with open(OUT, "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print("wrote %s: %d players with honors" % (OUT, len(out)), file=sys.stderr)
    if missed:
        print("unmatched roster names:", ", ".join(missed[:60]),
              "…" if len(missed) > 60 else "", file=sys.stderr)


if __name__ == "__main__":
    main()
