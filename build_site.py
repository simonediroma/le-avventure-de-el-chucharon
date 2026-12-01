#!/usr/bin/env python3
"""build_site.py — the book's website (ghost-writer).

  python3 build_site.py --init    write a starter site.yaml (never overwrites)
  python3 build_site.py --check   validate site.yaml, featured ids, files; writes nothing
  python3 build_site.py           build docs/index.html (+ cover, download, episodes, feed.xml)

Standard library + PyYAML. Optional: Pillow (cover resized to 720 px), ffprobe (episode durations).
The page is self-contained: no external fonts, scripts or trackers.
"""
import html
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

try:
    import yaml
except ImportError:
    print("PyYAML is missing: pip install pyyaml")
    sys.exit(2)

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "site.yaml"
GRAPH = ROOT / "graph"
MAX_BYTES = 900 * 1024 * 1024

LABELS = {
    "en": {"book": "The book", "characters": "Characters", "people": "People", "ideas": "Key ideas",
           "podcast": "The podcast", "graph": "Explore the book", "search": "Search…", "all": "All",
           "chapters": "Chapters", "open": "Open points", "cards": "All cards", "rss": "RSS feed",
           "spoiler": "Warning: the graph tells the whole story.", "open_notice": "Questions the text leaves open.",
           "graph_text": "Every character, place and event, linked to the line of the book it comes from.",
           "traits": "Traits", "state": "Over the chapters", "facts": "Facts", "relations": "Relations",
           "not_said": "What the text does not say", "notes": "Notes", "backlinks": "Mentioned by",
           "where": "Where", "involved": "Involved", "after": "Follows", "reported": "Reported, not on stage",
           "chapter": "Chapter", "go_graph": "In the graph →", "download": "Download", "episode": "Episode",
           "made_with": "Made with Ghost Writer", "no_results": "No results.",
           "types": {"characters": "Characters", "places": "Places", "objects": "Objects", "events": "Events",
                     "terms": "Terms", "concepts": "Concepts", "organizations": "Organizations",
                     "people": "People", "sources": "Sources", "theses": "Theses", "procedures": "Procedures",
                     "tools": "Tools"}},
    "it": {"book": "Il libro", "characters": "Personaggi", "people": "Persone", "ideas": "Idee chiave",
           "podcast": "Il podcast", "graph": "Esplora il libro", "search": "Cerca…", "all": "Tutto",
           "chapters": "Capitoli", "open": "Punti aperti", "cards": "Tutte le schede", "rss": "Feed RSS",
           "spoiler": "Attenzione: il grafo racconta tutta la storia.",
           "open_notice": "Domande che il testo lascia aperte.",
           "graph_text": "Ogni personaggio, luogo ed evento, collegato alla riga del libro da cui viene.",
           "traits": "Tratti", "state": "Nei capitoli", "facts": "Fatti", "relations": "Relazioni",
           "not_said": "Cosa il testo non dice", "notes": "Note", "backlinks": "Citato da",
           "where": "Dove", "involved": "Coinvolti", "after": "Segue", "reported": "Raccontato, non in scena",
           "chapter": "Capitolo", "go_graph": "Nel grafo →", "download": "Scarica", "episode": "Episodio",
           "made_with": "Fatto con Ghost Writer", "no_results": "Nessun risultato.",
           "types": {"characters": "Personaggi", "places": "Luoghi", "objects": "Oggetti", "events": "Eventi",
                     "terms": "Parole", "concepts": "Concetti", "organizations": "Organizzazioni",
                     "people": "Persone", "sources": "Fonti", "theses": "Tesi", "procedures": "Procedure",
                     "tools": "Strumenti"}},
}

FEATURED_BY_PRESET = {"fiction": "characters", "fable": "characters", "childrens-book": "characters",
                      "biography": "people", "essay": "ideas", "manual": "ideas"}

SRC_RE = re.compile(r"^c(\d+):(\d+)(?:-(\d+))?$")
E = html.escape


def load_yaml(p, default=None):
    if not p.exists():
        return default
    d = yaml.safe_load(p.read_text(encoding="utf-8"))
    return default if d is None else d


def config():
    p = ROOT / "book.config.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


# ------------------------------------------------------------ init

def cmd_init():
    if SITE.exists():
        print("site.yaml already exists: not overwritten.")
        return
    cfg = config()
    bp = cfg.get("book_profile", {})
    data = {
        "title": cfg.get("title", ""), "subtitle": "", "author": (cfg.get("author") or {}).get("name", ""),
        "kicker": "", "tagline": bp.get("promise", ""),
        "book": {"title": None, "paragraphs": [bp.get("premise", "")], "download": None},
        "featured_title": None, "featured": [],
        "podcast": {"title": None, "text": ""},
        "graph": {"show": True, "up_to_chapter": None, "start": [], "search_placeholder": None},
        "colors": {}, "labels": {}, "output": "docs",
    }
    SITE.write_text(yaml.safe_dump(data, allow_unicode=True, sort_keys=False), encoding="utf-8")
    print("site.yaml written: fill in the texts, then python3 build_site.py --check")


# ------------------------------------------------------------ graph

def load_graph(up_to):
    cards = {}
    if not (GRAPH / "cards").exists():
        return cards, {}
    for p in sorted((GRAPH / "cards").glob("*/*.yaml")):
        d = load_yaml(p, {}) or {}
        d.setdefault("id", p.stem)
        cards[p.stem] = {"type": p.parent.name, "data": d}
    chapters = {int(k): v for k, v in (load_yaml(GRAPH / "chapters.yaml", {}) or {}).items()}
    if up_to is not None:
        chapters = {k: v for k, v in chapters.items() if k <= up_to}
        cards = {cid: c for cid, c in ((cid, limit_card(c, up_to)) for cid, c in cards.items()) if c}
        # drop references to removed cards
        for c in cards.values():
            d = c["data"]
            d["relations"] = [r for r in d.get("relations") or [] if bare(r.get("to")) in cards]
            for k in ("involved", "after"):
                if d.get(k):
                    d[k] = [i for i in d[k] if bare(i) in cards]
            if d.get("where") and bare(d["where"]) not in cards:
                d.pop("where")
    return cards, chapters


def src_chapters(src):
    out = []
    for r in str(src or "").split(","):
        m = SRC_RE.match(r.strip())
        if m:
            out.append(int(m.group(1)))
    return out


def limit_card(c, n):
    d = dict(c["data"])
    if c["type"] == "events" and d.get("chapter") is not None and int(d["chapter"]) > n:
        return None
    keep_any = False
    for k in ("traits", "state", "facts", "relations", "not_said", "open", "notes"):
        items = []
        for e in d.get(k) or []:
            if not isinstance(e, dict):
                continue
            chs = src_chapters(e.get("source"))
            if e.get("chapter") is not None:
                chs.append(int(e["chapter"]))
            if not chs:
                continue  # unsourced open points / notes / not_said are hidden
            if all(x <= n for x in chs):
                items.append(e)
        d[k] = items
        if items and k in ("traits", "state", "facts", "relations"):
            keep_any = True
    if not keep_any and c["type"] != "events":
        return None
    return {"type": c["type"], "data": d}


def bare(i):
    return str(i or "").split("/")[-1]


def card_name(d):
    return d.get("name") or d.get("title") or d.get("id")


def card_chapters(d):
    s = set(d.get("chapters") or [])
    if d.get("chapter") is not None:
        s.add(int(d["chapter"]))
    for k in ("traits", "state", "facts", "relations", "not_said", "open", "notes"):
        for e in d.get(k) or []:
            if isinstance(e, dict):
                s.update(src_chapters(e.get("source")))
                if e.get("chapter") is not None:
                    s.add(int(e["chapter"]))
    return sorted(s)


def edges_of(cards):
    edges = []
    for cid, c in cards.items():
        d = c["data"]
        for r in d.get("relations") or []:
            edges.append((cid, bare(r.get("to")), r.get("type", "")))
        if d.get("where"):
            edges.append((cid, bare(d["where"]), "where"))
        for i in d.get("involved") or []:
            edges.append((cid, bare(i), "involved"))
        for i in d.get("after") or []:
            edges.append((bare(i), cid, "after"))
    return [e for e in edges if e[0] in cards and e[1] in cards]


# ------------------------------------------------------------ rendering

def order_key(d):
    try:
        return [float(x) for x in str(d.get("order", "0")).split(".")]
    except ValueError:
        return [0.0]


def render_src(e, chapters):
    src = e.get("source")
    if not src:
        return ""
    qs = e.get("quote")
    qs = qs if isinstance(qs, list) else [qs]
    parts = []
    for i, r in enumerate([x.strip() for x in str(src).split(",") if x.strip()]):
        q = qs[i] if i < len(qs) and qs[i] else ""
        m = SRC_RE.match(r)
        title = ""
        if m:
            ch = chapters.get(int(m.group(1)), {})
            title = f"{ch.get('title', '')} — «{q}»" if q else ch.get("title", "")
        parts.append(f'<span class="src" title="{E(title)}">{E(r)}</span>')
    return " " + " ".join(parts)


def link(cards, tid):
    t = cards.get(bare(tid))
    if not t:
        return E(str(tid))
    return f'<a href="#card-{E(bare(tid))}" data-go="{E(bare(tid))}">{E(card_name(t["data"]))}</a>'


def render_card(cid, c, cards, chapters, back, L):
    d, t = c["data"], c["type"]
    out = [f'<article class="card" id="card-{E(cid)}" data-id="{E(cid)}" data-type="{E(t)}" '
           f'data-search="{E(" ".join([cid, str(card_name(d))] + [str(a) for a in d.get("aliases") or []]).lower())}">']
    out.append(f'<header><span class="tag t-{E(t)}">{E(L["types"].get(t, t))}</span>'
               f'<h4>{E(str(card_name(d)))}</h4></header>')
    if d.get("aliases"):
        out.append(f'<p class="aliases">{E(", ".join(map(str, d["aliases"])))}</p>')
    if d.get("summary"):
        out.append(f'<p class="summary">{E(str(d["summary"]))}</p>')
    chs = card_chapters(d)
    if chs:
        out.append('<p class="chs">' + " ".join(
            f'<a class="chip" href="#chapter-{n}" title="{E(chapters.get(n, {}).get("title", ""))}">c{n}</a>'
            for n in chs) + "</p>")
    if t == "events":
        rows = []
        if d.get("when"):
            rows.append(f"<li>{E(str(d['when']))}</li>")
        if d.get("where"):
            rows.append(f"<li><b>{E(L['where'])}:</b> {link(cards, d['where'])}</li>")
        if d.get("on_stage") is False:
            rows.append(f"<li><i>{E(L['reported'])}</i></li>")
        if d.get("involved"):
            rows.append(f"<li><b>{E(L['involved'])}:</b> " + ", ".join(link(cards, i) for i in d["involved"]) + "</li>")
        if d.get("after"):
            rows.append(f"<li><b>{E(L['after'])}:</b> " + ", ".join(link(cards, i) for i in d["after"]) + "</li>")
        if rows:
            out.append('<ul class="meta">' + "".join(rows) + "</ul>")
    for k in ("traits", "state", "facts"):
        if d.get(k):
            out.append(f"<h5>{E(L[k])}</h5><ul>")
            for e in d[k]:
                pre = f'<span class="chip">c{e["chapter"]}</span> ' if e.get("chapter") is not None else ""
                out.append(f"<li>{pre}{E(str(e.get('text', '')))}{render_src(e, chapters)}</li>")
            out.append("</ul>")
    if d.get("relations"):
        out.append(f"<h5>{E(L['relations'])}</h5><ul>")
        for e in d["relations"]:
            out.append(f"<li>{E(str(e.get('type', '')))} → {link(cards, e.get('to'))}{render_src(e, chapters)}</li>")
        out.append("</ul>")
    if back.get(cid):
        out.append(f"<h5>{E(L['backlinks'])}</h5><p>" + ", ".join(link(cards, b) for b in sorted(back[cid])) + "</p>")
    for k in ("not_said", "open", "notes"):
        if d.get(k):
            out.append(f'<h5>{E(L[k])}</h5><ul class="{k}">')
            for e in d[k]:
                txt = e.get("text", "") if isinstance(e, dict) else e
                out.append(f"<li>{E(str(txt))}{render_src(e, chapters) if isinstance(e, dict) else ''}</li>")
            out.append("</ul>")
    out.append("</article>")
    return "\n".join(out)


def episodes():
    eps = []
    for mp3 in sorted((ROOT / "podcast" / "episodes").glob("*.mp3")):
        m = re.search(r"(\d+)", mp3.stem)
        n = int(m.group(1)) if m else len(eps) + 1
        script = ROOT / "podcast" / "scripts" / f"episode-{n:02d}.md"
        title, desc = mp3.stem, ""
        if script.exists():
            t = script.read_text(encoding="utf-8")
            fm = re.match(r"^---\n(.*?)\n---\n", t, re.S)
            meta = yaml.safe_load(fm.group(1)) if fm else {}
            title = (meta or {}).get("title", title)
            desc = (meta or {}).get("description", "")
        dur = ""
        if shutil.which("ffprobe"):
            try:
                s = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                                   "-of", "csv=p=0", str(mp3)], text=True).strip())
                dur = f"{int(s // 60)}:{int(s % 60):02d}"
            except Exception:
                pass
        eps.append({"n": n, "file": mp3, "title": title, "desc": desc, "dur": dur})
    return eps


def find_cover():
    for n in ("cover.jpg", "cover.jpeg", "cover.png", "cover.webp"):
        if (ROOT / n).exists():
            return ROOT / n
    return None


# ------------------------------------------------------------ check / build

def gather(write):
    errors, warnings = [], []
    site = load_yaml(SITE)
    if site is None:
        return None, ["site.yaml not found: run python3 build_site.py --init"], []
    cfg = config()
    lang = (cfg.get("language") or "en")[:2]
    L = json.loads(json.dumps(LABELS.get(lang, LABELS["en"])))
    for k, v in (site.get("labels") or {}).items():
        if isinstance(v, dict):
            L.setdefault(k, {}).update(v)
        else:
            L[k] = v
    for k in ("title", "tagline"):
        if not site.get(k):
            errors.append(f"site.yaml: '{k}' has no value")
    up_to = (site.get("graph") or {}).get("up_to_chapter")
    if GRAPH.exists():
        gp = ROOT / "graph.py"
        if gp.exists():
            r = subprocess.run([sys.executable, str(gp), "validate"], capture_output=True, text=True, cwd=ROOT)
            if r.returncode != 0:
                errors.append("graph errors: run python3 graph.py build\n" + r.stdout)
    cards, chapters = load_graph(up_to)
    for f in site.get("featured") or []:
        if f.get("id") and f["id"] not in cards:
            warnings.append(f"featured id '{f['id']}' is not in the graph")
    for s in (site.get("graph") or {}).get("start") or []:
        if s not in cards:
            warnings.append(f"graph.start id '{s}' is not in the graph")
    cover = find_cover()
    if not cover:
        warnings.append("no cover (cover.jpg / cover.png in the book root): the page works, but looks better with one")
    dl = (site.get("book") or {}).get("download") or {}
    if dl.get("file") and not (ROOT / dl["file"]).exists():
        warnings.append(f"download file not found: {dl['file']}")
    eps = episodes()
    if eps and not (cfg.get("podcast") or {}).get("base_url"):
        warnings.append("podcast.base_url is empty in book.config.json: the RSS feed will not work from the site")
    size = sum(e["file"].stat().st_size for e in eps)
    if dl.get("file") and (ROOT / dl["file"]).exists():
        size += (ROOT / dl["file"]).stat().st_size
    if size > MAX_BYTES:
        warnings.append(f"site is {size / 1e6:.0f} MB: GitHub Pages limit is 1 GB")
    return {"site": site, "cfg": cfg, "L": L, "cards": cards, "chapters": chapters, "cover": cover,
            "dl": dl, "eps": eps, "lang": lang,
            "show_graph": (site.get("graph") or {}).get("show", True) is not False}, errors, warnings


CSS = """
:root{--bg:%(bg)s;--fg:%(fg)s;--muted:%(muted)s;--card:%(card)s;--line:%(line)s;--accent:%(accent)s;--accent2:%(accent2)s}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.6 ui-rounded,"SF Pro Rounded","Segoe UI",system-ui,sans-serif}
a{color:var(--accent)}
.wrap{max-width:980px;margin:0 auto;padding:0 16px}
section{padding:56px 0;border-top:1px solid var(--line)}
h2{font-size:1.7rem;margin:0 0 20px;line-height:1.2}
.hero{padding:40px 0 56px;display:grid;gap:28px;align-items:center}
.hero img{width:100%%;max-width:520px;border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.18);justify-self:center}
.kicker{text-transform:uppercase;letter-spacing:.12em;font-size:.8rem;color:var(--accent);font-weight:700;margin:0}
.hero h1{font-size:clamp(2rem,7vw,3.4rem);line-height:1.05;margin:8px 0}
.subtitle{font-size:1.15rem;color:var(--muted);margin:0 0 16px}
.tagline{font-size:1.25rem;margin:0 0 16px}
.author{color:var(--muted);margin:0}
@media(min-width:800px){.hero{grid-template-columns:1fr 1fr}}
.btn{display:inline-block;background:var(--accent);color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:700;margin-top:8px}
.note{color:var(--muted);font-size:.9rem}
.feat{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(230px,1fr))}
.feat div,.card,.ep{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px}
.feat h3{margin:0}.role{color:var(--accent);font-weight:700;font-size:.85rem;margin:2px 0 8px}
.feat p{margin:0 0 8px}
.controls{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
.controls input{flex:1 1 100%%;padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--fg);font:inherit}
.filter{border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:999px;padding:6px 14px;font:inherit;font-size:.9rem;cursor:pointer}
.filter{opacity:.5}.filter.on{opacity:1;border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
#graph{width:100%%;height:480px;background:var(--card);border:1px solid var(--line);border-radius:14px;touch-action:none;display:block}
#graph text{font-size:11px;fill:var(--fg);pointer-events:none}
#graph line{stroke:var(--line);stroke-width:1.2}
#graph line.hi{stroke:var(--accent);stroke-width:2}
#graph circle{cursor:pointer;stroke:var(--bg);stroke-width:2}
#graph g.dim{opacity:.18}
.spoiler{background:var(--card);border-left:4px solid var(--accent);padding:10px 14px;border-radius:8px}
.cards{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));margin-top:16px}
.card header{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.card h4{margin:0;font-size:1.1rem}.card h5{margin:12px 0 4px;font-size:.85rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.card ul{margin:0;padding-left:18px}.card li{margin:2px 0}
.card.target{outline:3px solid var(--accent)}
.summary{margin:8px 0}.aliases{margin:4px 0 0;color:var(--muted);font-style:italic}
.tag{font-size:.72rem;font-weight:700;text-transform:uppercase;padding:2px 8px;border-radius:999px;color:#fff}
.chip{display:inline-block;font-size:.75rem;padding:0 7px;border-radius:999px;border:1px solid var(--line);color:var(--muted);text-decoration:none}
.src{font-size:.72rem;color:var(--muted);border-bottom:1px dotted var(--muted);cursor:help;white-space:nowrap}
.meta{list-style:none;padding:0!important}
.open li{color:var(--accent2)}
details.ch{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin:8px 0}
details.ch summary{cursor:pointer;font-weight:700}
ol.chain{padding-left:22px}ol.chain li{margin:6px 0}
.hidden{display:none!important}
footer{padding:32px 0;color:var(--muted);font-size:.85rem;text-align:center}
"""

JS = r"""
(function(){
var D=JSON.parse(document.getElementById('gdata').textContent);
var svg=document.getElementById('graph');if(!svg)return;
var NS='http://www.w3.org/2000/svg',W=800,H=440,nodes=D.nodes,byId={},adj={};
function size(){W=Math.max(320,svg.clientWidth||800);H=W<600?Math.round(W*1.15):480;svg.style.height=H+'px';svg.setAttribute('viewBox','0 0 '+W+' '+H);}size();
nodes.forEach(function(n,i){byId[n.id]=n;adj[n.id]=new Set();var a=i/nodes.length*Math.PI*2;n.x=W/2+Math.cos(a)*150;n.y=H/2+Math.sin(a)*150;n.vx=0;n.vy=0;});
D.edges.forEach(function(e){adj[e[0]].add(e[1]);adj[e[1]].add(e[0]);});
var visible=new Set(D.start.length?D.start:nodes.slice(0,8).map(function(n){return n.id}));
var types=new Set(D.types),focus=null;
function shown(){var s=new Set();visible.forEach(function(id){if(byId[id]&&types.has(byId[id].type)){s.add(id);}});
 if(focus){s.add(focus);adj[focus].forEach(function(x){if(types.has(byId[x].type))s.add(x)});}return s;}
function layout(S){var ids=Array.from(S),k=Math.sqrt(W*H/Math.max(ids.length,1))*.6;
 ids.forEach(function(a){var A=byId[a];if(!A.placed){A.x=W/2+(Math.random()-.5)*W*.6;A.y=H/2+(Math.random()-.5)*H*.6;A.placed=1;}});
 for(var it=0;it<300;it++){ids.forEach(function(a){var A=byId[a];A.fx=0;A.fy=0;
  ids.forEach(function(b){if(a===b)return;var B=byId[b],dx=A.x-B.x,dy=A.y-B.y,d=Math.max(Math.hypot(dx,dy),1),f=k*k/d/d;A.fx+=dx*f;A.fy+=dy*f;});
  adj[a].forEach(function(b){if(!S.has(b))return;var B=byId[b],dx=A.x-B.x,dy=A.y-B.y,d=Math.max(Math.hypot(dx,dy),1),f=d/k;A.fx-=dx*f*.5;A.fy-=dy*f*.5;});
  A.fx+=(W/2-A.x)*.02;A.fy+=(H/2-A.y)*.02;});
  var t=Math.max(.02,1-it/240)*12;ids.forEach(function(a){var A=byId[a],m=Math.hypot(A.fx,A.fy)||1;A.x+=A.fx/m*Math.min(m,t);A.y+=A.fy/m*Math.min(m,t);
  });}
 var x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;ids.forEach(function(a){var A=byId[a];x0=Math.min(x0,A.x);x1=Math.max(x1,A.x);y0=Math.min(y0,A.y);y1=Math.max(y1,A.y);});
 var mx=W<600?20:40,rx=W-2*mx-(W<600?70:130),ry=H-60;ids.forEach(function(a){var A=byId[a];A.x=mx+(x1>x0?(A.x-x0)/(x1-x0):.5)*rx;A.y=30+(y1>y0?(A.y-y0)/(y1-y0):.5)*ry;});}
function short(t){var m=W<600?18:30;return t.length>m?t.slice(0,m-1)+'…':t;}
function draw(){var S=shown();layout(S);while(svg.firstChild)svg.removeChild(svg.firstChild);
 D.edges.forEach(function(e){if(!S.has(e[0])||!S.has(e[1]))return;var l=document.createElementNS(NS,'line'),a=byId[e[0]],b=byId[e[1]];
  l.setAttribute('x1',a.x);l.setAttribute('y1',a.y);l.setAttribute('x2',b.x);l.setAttribute('y2',b.y);if(focus&&(e[0]===focus||e[1]===focus))l.setAttribute('class','hi');svg.appendChild(l);});
 S.forEach(function(id){var n=byId[id],g=document.createElementNS(NS,'g'),c=document.createElementNS(NS,'circle'),t=document.createElementNS(NS,'text');
  if(focus&&id!==focus&&!adj[focus].has(id))g.setAttribute('class','dim');
  c.setAttribute('cx',n.x);c.setAttribute('cy',n.y);c.setAttribute('r',id===focus?11:6+Math.min(adj[id].size,8));c.setAttribute('fill',D.colors[n.type]||'#888');
  t.setAttribute('x',n.x+12);t.setAttribute('y',n.y+4);t.textContent=(id===focus||n.type!=='events')?n.name:short(n.name);
  var ti=document.createElementNS(NS,'title');ti.textContent=n.name;c.appendChild(ti);
  c.addEventListener('click',function(){select(id,true)});g.appendChild(c);g.appendChild(t);svg.appendChild(g);});}
function select(id,scroll){focus=id;visible.add(id);adj[id].forEach(function(x){visible.add(x)});draw();
 document.querySelectorAll('.card.target').forEach(function(c){c.classList.remove('target')});
 var el=document.getElementById('card-'+id);if(el){el.classList.remove('hidden');el.classList.add('target');if(scroll)el.scrollIntoView({behavior:'smooth',block:'center'});}}
document.addEventListener('click',function(ev){var a=ev.target.closest('[data-go]');if(!a)return;ev.preventDefault();select(a.getAttribute('data-go'),true);});
var q=document.getElementById('q'),cards=document.querySelectorAll('.card'),none=document.getElementById('none');
function filter(){var s=(q.value||'').toLowerCase().trim(),n=0;cards.forEach(function(c){var ok=types.has(c.dataset.type)&&(!s||c.dataset.search.indexOf(s)>=0||c.textContent.toLowerCase().indexOf(s)>=0);c.classList.toggle('hidden',!ok);if(ok)n++;});
 none.classList.toggle('hidden',n>0);if(s){var m=nodes.filter(function(x){return types.has(x.type)&&(x.name.toLowerCase().indexOf(s)>=0||x.id.indexOf(s)>=0)});if(m.length){focus=m[0].id;visible=new Set(m.map(function(x){return x.id}));}}draw();}
q.addEventListener('input',filter);
document.querySelectorAll('.filter').forEach(function(b){b.addEventListener('click',function(){var t=b.dataset.t;
 if(t==='*'){var all=types.size===D.types.length;types=new Set(all?[]:D.types);}else{types.has(t)?types.delete(t):types.add(t);}
 document.querySelectorAll('.filter').forEach(function(x){x.classList.toggle('on',x.dataset.t==='*'?types.size===D.types.length:types.has(x.dataset.t))});filter();});});
window.addEventListener('resize',function(){var w=svg.clientWidth;if(Math.abs(w-W)>40){size();draw();}});
if(location.hash.indexOf('#card-')===0)select(location.hash.slice(6),true);else draw();
})();
"""

TYPE_COLORS = ["#e8742c", "#2f9e8f", "#7b5cd6", "#d94f70", "#3d7dd8", "#a5832f", "#5a8f3c"]


def build(ctx, write=True):
    site, cfg, L, cards, chapters = ctx["site"], ctx["cfg"], ctx["L"], ctx["cards"], ctx["chapters"]
    out = ROOT / (site.get("output") or "docs")
    colors = site.get("colors") or {}
    pal = {"bg": colors.get("background", "#fff8ee"), "fg": colors.get("text", "#2d2420"),
           "muted": colors.get("muted", "#7a6a5e"), "card": colors.get("card", "#ffffff"),
           "line": colors.get("line", "#efdfcc"), "accent": colors.get("accent", "#d9622b"),
           "accent2": colors.get("accent2", "#b23a48")}
    P = []
    title = site.get("title", "")
    P.append(f'<!doctype html><html lang="{E(ctx["lang"])}"><head><meta charset="utf-8">'
             f'<meta name="viewport" content="width=device-width,initial-scale=1">'
             f'<title>{E(title)}</title><meta name="description" content="{E(site.get("tagline", ""))}">'
             f'<meta property="og:title" content="{E(title)}"><meta property="og:description" content="{E(site.get("tagline", ""))}">')
    cover_name = None
    if ctx["cover"]:
        cover_name = "cover.jpg"
        P.append(f'<meta property="og:image" content="{cover_name}">')
    P.append(f"<style>{CSS % pal}</style></head><body>")

    # opening
    P.append('<main><div class="wrap"><header class="hero">')
    if cover_name:
        P.append(f'<img src="{cover_name}" alt="{E(title)}">')
    P.append("<div>")
    if site.get("kicker"):
        P.append(f'<p class="kicker">{E(site["kicker"])}</p>')
    P.append(f"<h1>{E(title)}</h1>")
    if site.get("subtitle"):
        P.append(f'<p class="subtitle">{E(site["subtitle"])}</p>')
    P.append(f'<p class="tagline">{E(site.get("tagline", ""))}</p>')
    if site.get("author"):
        P.append(f'<p class="author">{E(site["author"])}</p>')
    P.append("</div></header>")

    # the book
    book = site.get("book") or {}
    P.append(f'<section id="book"><h2>{E(book.get("title") or L["book"])}</h2>')
    for p in book.get("paragraphs") or []:
        P.append(f"<p>{E(p)}</p>")
    dl = ctx["dl"]
    dl_name = None
    if dl.get("file") and (ROOT / dl["file"]).exists():
        dl_name = Path(dl["file"]).name
        P.append(f'<a class="btn" href="{E(dl_name)}" download>{E(dl.get("label") or L["download"])}</a>')
        if dl.get("note"):
            P.append(f'<p class="note">{E(dl["note"])}</p>')
    P.append("</section>")

    # featured
    feats = site.get("featured") or []
    if feats:
        ft = site.get("featured_title") or L[FEATURED_BY_PRESET.get(cfg.get("preset") or cfg.get("genre"), "characters")]
        P.append(f'<section id="featured"><h2>{E(ft)}</h2><div class="feat">')
        for f in feats:
            name = f.get("name") or (card_name(cards[f["id"]]["data"]) if f.get("id") in cards else f.get("id", ""))
            P.append(f"<div><h3>{E(str(name))}</h3>")
            if f.get("role"):
                P.append(f'<p class="role">{E(f["role"])}</p>')
            P.append(f"<p>{E(f.get('text', ''))}</p>")
            if ctx["show_graph"] and f.get("id") in cards:
                P.append(f'<a href="#card-{E(f["id"])}" data-go="{E(f["id"])}">{E(L["go_graph"])}</a>')
            P.append("</div>")
        P.append("</div></section>")

    # podcast
    eps = ctx["eps"]
    if eps:
        pod = site.get("podcast") or {}
        P.append(f'<section id="podcast"><h2>{E(pod.get("title") or L["podcast"])}</h2>')
        if pod.get("text"):
            P.append(f"<p>{E(pod['text'])}</p>")
        for e in eps:
            P.append(f'<div class="ep"><b>{E(L["episode"])} {e["n"]} — {E(str(e["title"]))}</b>'
                     f'{" · " + E(e["dur"]) if e["dur"] else ""}<p>{E(str(e["desc"]))}</p>'
                     f'<audio controls preload="none" src="episodes/{E(e["file"].name)}"></audio></div>')
        if (ROOT / "podcast" / "feed.xml").exists():
            P.append(f'<p><a href="feed.xml">{E(L["rss"])}</a></p>')
        P.append("</section>")

    # graph
    if cards and ctx["show_graph"]:
        g = site.get("graph") or {}
        types = [t for t in dict.fromkeys(c["type"] for c in cards.values())]
        order = ["characters", "people", "places", "objects", "events", "terms", "concepts", "theses",
                 "organizations", "sources", "procedures", "tools"]
        types.sort(key=lambda t: order.index(t) if t in order else 99)
        tcol = {t: TYPE_COLORS[i % len(TYPE_COLORS)] for i, t in enumerate(types)}
        edges = edges_of(cards)
        back = {}
        for a, b, _ in edges:
            back.setdefault(b, set()).add(a)
            back.setdefault(a, set()).add(b)
        start = [s for s in g.get("start") or [] if s in cards]
        if not start:
            start = sorted(cards, key=lambda c: -len(back.get(c, ())))[:8]
        P.append(f'<section id="graph-section"><h2>{E(g.get("title") or L["graph"])}</h2>')
        P.append(f"<p>{E(g.get('text') or L['graph_text'])}</p>")
        P.append(f'<p class="spoiler">{E(g.get("spoiler") or L["spoiler"])}</p>')
        P.append(f'<div class="controls"><input id="q" type="search" placeholder="{E(g.get("search_placeholder") or L["search"])}">')
        P.append(f'<button class="filter on" data-t="*">{E(L["all"])}</button>')
        for t in types:
            P.append(f'<button class="filter on" data-t="{E(t)}" style="--c:{tcol[t]}">'
                     f'<span style="color:{tcol[t]}">●</span> {E(L["types"].get(t, t))}</button>')
        P.append('</div><svg id="graph" role="img" aria-label="graph"></svg>')

        # chapters with event chains
        P.append(f"<h3>{E(L['chapters'])}</h3>")
        for n, ch in sorted(chapters.items()):
            evs = sorted([(cid, c) for cid, c in cards.items() if c["type"] == "events"
                          and c["data"].get("chapter") is not None and int(c["data"]["chapter"]) == n],
                         key=lambda x: order_key(x[1]["data"]))
            P.append(f'<details class="ch" id="chapter-{n}"><summary>c{n} — {E(str(ch.get("title", "")))}</summary>')
            if evs:
                P.append('<ol class="chain">')
                for cid, c in evs:
                    P.append(f'<li><a href="#card-{E(cid)}" data-go="{E(cid)}">{E(str(card_name(c["data"])))}</a></li>')
                P.append("</ol>")
            touched = [cid for cid, c in cards.items() if n in card_chapters(c["data"]) and c["type"] != "events"]
            if touched:
                P.append("<p>" + ", ".join(link(cards, t) for t in sorted(touched)) + "</p>")
            P.append("</details>")

        # open points
        opens = [(cid, e) for cid, c in cards.items() for e in c["data"].get("open") or []]
        if opens:
            P.append(f'<details class="ch"><summary>{E(L["open"])} ({len(opens)})</summary>'
                     f'<p class="note">{E(g.get("open_notice") or L["open_notice"])}</p><ul>')
            for cid, e in opens:
                txt = e.get("text", "") if isinstance(e, dict) else e
                P.append(f"<li>{link(cards, cid)}: {E(str(txt))}</li>")
            P.append("</ul></details>")

        P.append(f'<h3>{E(L["cards"])}</h3><p id="none" class="note hidden">{E(L["no_results"])}</p><div class="cards">')
        for t in types:
            for cid, c in sorted(((cid, c) for cid, c in cards.items() if c["type"] == t),
                                 key=lambda x: order_key(x[1]["data"]) if t == "events" else [str(card_name(x[1]["data"])).lower()]):
                P.append(render_card(cid, c, cards, chapters, back, L))
        P.append("</div></section>")
        data = {"nodes": [{"id": cid, "type": c["type"], "name": str(card_name(c["data"]))} for cid, c in cards.items()],
                "edges": [[a, b] for a, b, _ in edges], "start": start, "types": types, "colors": tcol}
        P.append('<script id="gdata" type="application/json">' +
                 json.dumps(data, ensure_ascii=False).replace("</", "<\\/") + "</script>")
        P.append(f"<script>{JS}</script>")
        P.append(f"<style>{''.join(f'.t-{t}{{background:{c}}}' for t, c in tcol.items())}</style>")

    P.append(f'</div></main><footer>{E(title)} · {E(site.get("author", ""))} · {E(L["made_with"])}</footer></body></html>')
    page = "\n".join(P)
    left = re.findall(r"\{\{\s*\w+\s*\}\}", page)
    if left:
        print("Template placeholders without a value: " + ", ".join(sorted(set(left))))
        sys.exit(1)
    if not write:
        return
    out.mkdir(parents=True, exist_ok=True)
    (out / "index.html").write_text(page, encoding="utf-8")
    (out / ".nojekyll").write_text("", encoding="utf-8")
    if ctx["cover"]:
        try:
            from PIL import Image
            im = Image.open(ctx["cover"]).convert("RGB")
            im.thumbnail((720 * 2, 720 * 2)) if max(im.size) > 1440 else None
            if min(im.size) > 720:
                r = 720 / min(im.size)
                im = im.resize((round(im.size[0] * r), round(im.size[1] * r)), Image.LANCZOS)
            im.save(out / cover_name, "JPEG", quality=86, optimize=True)
        except ImportError:
            shutil.copy(ctx["cover"], out / cover_name)
    if dl_name:
        shutil.copy(ROOT / dl["file"], out / dl_name)
    if eps:
        (out / "episodes").mkdir(exist_ok=True)
        for e in eps:
            shutil.copy(e["file"], out / "episodes" / e["file"].name)
        if (ROOT / "podcast" / "feed.xml").exists():
            shutil.copy(ROOT / "podcast" / "feed.xml", out / "feed.xml")
    size = sum(f.stat().st_size for f in out.rglob("*") if f.is_file())
    print(f"Site built: {out.relative_to(ROOT)}/index.html · {len(cards)} cards · {len(eps)} episodes · "
          f"{size / 1e6:.1f} MB")


def main():
    args = sys.argv[1:]
    if "--init" in args:
        cmd_init()
        return
    ctx, errors, warnings = gather(write="--check" not in args)
    for w in warnings:
        print("warning: " + w)
    if errors:
        for e in errors:
            print("error: " + e)
        sys.exit(1)
    if "--check" in args:
        build(ctx, write=False)
        print("site.yaml OK.")
        return
    build(ctx)


if __name__ == "__main__":
    main()
