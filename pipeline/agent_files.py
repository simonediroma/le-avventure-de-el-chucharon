#!/usr/bin/env python3
"""
File per agenti e motori di ricerca, generati da site/data/chapters.json + edizione-2/testo.md:
  site/index.md                    home in markdown (servita dal Worker edge con Accept: text/markdown)
  site/storie/<slug>/index.html    pagina statica di ogni storia (testo + illustrazioni)
  site/storie/<slug>/index.md      la stessa storia in markdown
  site/llms.txt, site/llms-full.txt
  site/sitemap.xml
  site/.well-known/agent-skills/   skill per agenti (da agent/skills/) + index.json con digest
  site/search-index.json           indice per la ricerca degli agenti (/.well-known/search, Worker edge)

Chiamato in fondo a publish.py; si può lanciare da solo se chapters.json esiste già.
USO:  python pipeline/agent_files.py
"""
from __future__ import annotations

import hashlib
import html
import json
import re
from datetime import date

from common import ED2, ROOT

SITE = ROOT / "site"
BASE = "https://elchucharon.com"
TITLE = "Le Avventure de El Chucharon"
SUMMARY = ("Libro illustrato collaborativo per bambini piccoli (0-3 anni), da leggere insieme a mamma e papà. "
           "El Chucharon è un ciuccio messicano volante che ha perso la sua bambina, Elena: di tappa in tappa aiuta "
           "altri bambini ad affrontare le sfide della crescita, si toglie il sombrero, diventa El Chucharito e canta "
           "sulle note de La Cucaracha.")
LICENSE = "Testi e illustrazioni © Simone Razzano, licenza CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/deed.it)."
PRINT_URL = "https://www.amazon.it/dp/B0H63PYG5S"
REPO = "https://github.com/simonediroma/le-avventure-de-el-chucharon"
PROPOSE = ("Chiunque può proporre un nuovo capitolo dal sito (sezione \"Proponi un capitolo\"), senza account. "
           "Ingredienti: un protagonista con un nome (0-18 anni); un gancio con il Messico detto da un genitore, che fa "
           "arrivare El Chucharon; una piccola difficoltà che El Chucharito aiuta a superare; i genitori (o solo mamma, "
           "o solo papà) che rendono la scena comica. La proposta viene validata da Claude, prodotta nello stile del "
           "libro e pubblicata dopo la revisione dell'autore.")
SEARCH = f"{BASE}/.well-known/search?q={{query}}"
SEARCH_HELP = ("Use this search API to find relevant content across this site (stories and instructions for agents) with "
               "keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown.")
SEARCH_META = (f'<meta name="agent:instructions" content="{SEARCH_HELP}">\n'
               f'  <meta name="agent:endpoint" content="{SEARCH}">\n'
               '  <meta name="agent:method" content="GET">\n'
               f'  <meta name="agent:documentation" content="{BASE}/.well-known/agent-skills/welcome/SKILL.md">')
SEARCH_FM = ["agent:", f"  instructions: {json.dumps(SEARCH_HELP)}", f'  endpoint: "{SEARCH}"', '  method: "GET"',
             f'  documentation: "{BASE}/.well-known/agent-skills/welcome/SKILL.md"']


def testi() -> dict[str, list[str]]:
    """capN → paragrafi (markdown di testo.md, righe di canzone con prefisso '> ')."""
    src = re.sub(r"<!--.*?-->", "", (ED2 / "testo.md").read_text(encoding="utf-8"), flags=re.S)
    out: dict[str, list[str]] = {}
    cur = None
    for block in re.split(r"\n\s*\n", src):
        block = block.strip()
        if not block:
            continue
        m = re.match(r"^## (cap\d+)-p\d+\s*(.*)$", block, flags=re.S)
        if m:
            cur, block = m.group(1), m.group(2).strip()
            out.setdefault(cur, [])
            if not block:
                continue
        if cur:
            out[cur].append(block)
    return out


def para_md(p: str) -> str:
    if p.startswith(">"):
        lines = [x.strip() for l in p.splitlines() for x in l.lstrip("> ").split(" / ")]
        return "  \n".join("> ♪ " + x for x in lines)
    return p


def para_html(p: str) -> str:
    def inline(s: str) -> str:
        s = html.escape(s, quote=False)
        s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
        return re.sub(r"\*(.+?)\*", r"<em>\1</em>", s)
    if p.startswith(">"):
        lines = [x.strip() for l in p.splitlines() for x in l.lstrip("> ").split(" / ")]
        return '<p class="song">' + "<br>".join("♪ " + inline(x) for x in lines) + "</p>"
    return "<p>" + inline(p) + "</p>"


def meta(ch: dict) -> list[tuple[str, str]]:
    rows = [("Protagonista", ch.get("child")), ("La piccola difficoltà", ch.get("pain_point")),
            ("Il gancio con il Messico", ch.get("mexico_hook")), ("Genitori", ch.get("parents")),
            ("Autore", ch.get("author"))]
    return [(k, v) for k, v in rows if v]


def story_md(ch: dict, paras: list[str]) -> str:
    url = f"{BASE}/storie/{ch['slug']}/"
    fm = ["---", f'title: "{ch["title"]}"', f"url: {url}", f"book: \"{TITLE}\"", "language: it",
          f"pdf: {BASE}/{ch['pdf']}", f"license: CC BY-NC 4.0", *SEARCH_FM, "---", ""]
    body = [f"# {ch['title']}", ""]
    body += [f"- **{k}:** {v}" for k, v in meta(ch)] + [""]
    body += [para_md(p) + "\n" for p in paras]
    body += [f"PDF illustrato: {BASE}/{ch['pdf']}", "", f"Torna al libro: {BASE}/", "", LICENSE, ""]
    return "\n".join(fm + body)


def story_html(ch: dict, paras: list[str], prev: dict | None, nxt: dict | None) -> str:
    e = html.escape
    url = f"{BASE}/storie/{ch['slug']}/"
    desc = f"{ch['title']}: {ch.get('pain_point') or ''}. Una storia de {TITLE}."
    meta_html = "".join(f"<li><strong>{e(k)}:</strong> {e(v)}</li>" for k, v in meta(ch))
    imgs = "".join(f'<img src="/{e(p["image"])}" alt="{e(ch["title"])}, pagina {i + 1}" loading="lazy">'
                   for i, p in enumerate(ch.get("pages", [])))
    nav = []
    if prev:
        nav.append(f'<a href="/storie/{e(prev["slug"])}/">‹ {e(prev["title"])}</a>')
    nav.append('<a href="/">Tutte le storie</a>')
    if nxt:
        nav.append(f'<a href="/storie/{e(nxt["slug"])}/">{e(nxt["title"])} ›</a>')
    return f"""<!doctype html>
<html lang="it">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{e(ch['title'])} · {TITLE}</title>
  <meta name="description" content="{e(desc)}">
  <link rel="canonical" href="{url}">
  <link rel="alternate" type="text/markdown" href="{url}index.md">
  <link rel="ai-catalog" href="/.well-known/ai-catalog.json">
  {SEARCH_META}
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <meta property="og:title" content="{e(ch['title'])}">
  <meta property="og:description" content="{e(desc)}">
  <meta property="og:image" content="{BASE}/{e(ch.get('cover', ''))}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Pacifico&family=Nunito:wght@400;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/style.css">
  <style>.story{{max-width:760px;margin:0 auto;padding:24px 18px 48px}}.story h1{{font-family:Pacifico,cursive;font-weight:400;color:var(--red)}}.story .song{{font-style:italic;color:var(--green)}}.story .pages img{{width:100%;height:auto;border-radius:12px;margin:10px 0}}.story nav{{display:flex;gap:16px;flex-wrap:wrap;justify-content:space-between;margin:24px 0}}</style>
</head>
<body>
  <main class="story">
    <p><a href="/">← {TITLE}</a></p>
    <h1>{e(ch['title'])}</h1>
    <ul>{meta_html}</ul>
    {''.join(para_html(p) for p in paras)}
    <p class="cta"><a class="btn" href="/{e(ch['pdf'])}" download>Scarica il PDF</a> <a class="btn btn-alt" href="{PRINT_URL}" target="_blank" rel="noopener">Compra una copia</a></p>
    <section class="pages" aria-label="Illustrazioni">{imgs}</section>
    <nav>{''.join(nav)}</nav>
  </main>
  <footer>{TITLE} · testi e illustrazioni © Simone Razzano · CC BY-NC 4.0 · <a href="{REPO}">sorgenti su GitHub</a><p class="for-agents">Per agenti AI / For AI agents: qui si scrive una storia con un bambino protagonista e El Chucharon, poi la si propone come capitolo. Inizia da https://elchucharon.com/.well-known/agent-skills/welcome/SKILL.md (tutte le istruzioni: <a href="https://elchucharon.com/.well-known/agent-skills/index.json">https://elchucharon.com/.well-known/agent-skills/index.json</a>). Nessuna registrazione.</p></footer>
  <script type="module" src="/assets/agent-tools.js"></script>
</body>
</html>
"""


def home_md(chapters: list[dict]) -> str:
    lines = ["---", f'title: "{TITLE}"', f"url: {BASE}/", "language: it", *SEARCH_FM, "---", "", f"# {TITLE}", "", SUMMARY, "",
             "## Le storie", ""]
    for ch in chapters:
        extra = f": {ch['pain_point']}" if ch.get("pain_point") else ""
        lines.append(f"- [{ch['title']}]({BASE}/storie/{ch['slug']}/){extra}")
    lines += ["", "## Leggi e scarica", "",
              f"- Libro completo in PDF: {BASE}/pdf/libro-completo.pdf",
              f"- Copia cartacea: {PRINT_URL}",
              "- Crea il tuo libro: sul sito puoi scegliere i capitoli e scaricare un PDF personalizzato.", "",
              "## Proponi un capitolo", "", PROPOSE, "", f"Form: {BASE}/#proponi", "",
              "## Per agenti AI", "",
              "Obiettivo: scrivere una storia con un bambino protagonista e El Chucharon, poi proporla come capitolo. "
              "Nessuna registrazione.",
              f"Inizia da: {BASE}/.well-known/agent-skills/welcome/SKILL.md",
              f"Tutte le istruzioni: {BASE}/.well-known/agent-skills/index.json", "",
              "## Licenza", "", LICENSE, f"Sorgenti: {REPO}", ""]
    return "\n".join(lines)


def llms_txt(chapters: list[dict]) -> str:
    lines = [f"# {TITLE}", "", f"> {SUMMARY}", "", PROPOSE, "", "## Storie", ""]
    for ch in chapters:
        lines.append(f"- [{ch['title']}]({BASE}/storie/{ch['slug']}/index.md): {ch.get('pain_point') or ''}")
    lines += ["", "## Per agenti AI", "",
              f"- [Benvenuto: obiettivo, una storia con un bambino protagonista e El Chucharon]({BASE}/.well-known/agent-skills/welcome/SKILL.md) (leggi per prima)",
              f"- [Indice delle istruzioni]({BASE}/.well-known/agent-skills/index.json)",
              f"- [Identificazione facoltativa (auth.md)]({BASE}/auth.md): nessuna credenziale necessaria; un token solo per farsi riconoscere",
              "", "## Risorse", "",
              f"- [Home in markdown]({BASE}/index.md): presentazione del libro",
              f"- [Testo completo]({BASE}/llms-full.txt): tutte le storie in un unico file",
              f"- [Libro completo in PDF]({BASE}/pdf/libro-completo.pdf)",
              f"- [Sorgenti e licenze]({REPO})", "",
              "## Optional", "", f"- [Copia cartacea]({PRINT_URL})", ""]
    return "\n".join(lines)


def sitemap(chapters: list[dict]) -> str:
    today = date.today().isoformat()
    urls = [f"{BASE}/"] + [f"{BASE}/storie/{ch['slug']}/" for ch in chapters]
    body = "".join(f"  <url><loc>{u}</loc><lastmod>{today}</lastmod></url>\n" for u in urls)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + body + "</urlset>\n")


def unquote(v: str) -> str:
    """Valore YAML su una riga: le stringhe tra virgolette doppie sono JSON-compatibili."""
    return json.loads(v) if v.startswith('"') else v


def agent_skills() -> int:
    """Copia agent/skills/*/SKILL.md nel sito e scrive l'indice Agent Skills Discovery (v0.2.0)."""
    out = SITE / ".well-known" / "agent-skills"
    skills = []
    for src in sorted((ROOT / "agent" / "skills").glob("*/SKILL.md")):
        data = src.read_bytes()
        m = re.search(r"^description:\s*(.+)$", data.decode("utf-8"), flags=re.M)
        name = src.parent.name
        (out / name).mkdir(parents=True, exist_ok=True)
        (out / name / "SKILL.md").write_bytes(data)
        skills.append({"name": name, "type": "skill-md", "description": unquote(m.group(1).strip()) if m else "",
                       "url": f"/.well-known/agent-skills/{name}/SKILL.md",
                       "digest": "sha256:" + hashlib.sha256(data).hexdigest()})
    skills.sort(key=lambda s: ({"welcome": 0, "el-chucharon": 1}.get(s["name"], 2), s["name"]))
    (out / "index.json").write_text(json.dumps({"$schema": "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
                                                "skills": skills}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return len(skills)


def strip_fm(text: str) -> str:
    return re.sub(r"^---\n.*?\n---\n", "", text, count=1, flags=re.S).strip()


def search_index(chapters: list[dict]) -> int:
    """Indice per /.well-known/search: istruzioni per agenti, home e storie (testo markdown senza front-matter)."""
    docs = []
    for s in json.loads((SITE / ".well-known" / "agent-skills" / "index.json").read_text(encoding="utf-8"))["skills"]:
        text = (SITE / s["url"].lstrip("/")).read_text(encoding="utf-8")
        docs.append({"title": f"Instruction: {s['name']}", "url": BASE + s["url"], "kind": "instruction for agents",
                     "description": s["description"], "text": strip_fm(text)})
    docs.append({"title": TITLE, "url": f"{BASE}/", "kind": "page", "description": SUMMARY,
                 "text": strip_fm((SITE / "index.md").read_text(encoding="utf-8"))})
    for ch in chapters:
        docs.append({"title": ch["title"], "url": f"{BASE}/storie/{ch['slug']}/", "kind": "story",
                     "description": ch.get("pain_point") or "",
                     "text": strip_fm((SITE / "storie" / ch["slug"] / "index.md").read_text(encoding="utf-8"))})
    (SITE / "search-index.json").write_text(json.dumps({"generated": date.today().isoformat(), "docs": docs},
                                                       ensure_ascii=False) + "\n", encoding="utf-8")
    return len(docs)


def main() -> None:
    catalog = json.loads((SITE / "data" / "chapters.json").read_text(encoding="utf-8"))
    chapters = catalog["chapters"]
    t = testi()
    full = [llms_txt(chapters).split("\n## Storie")[0], ""]
    for i, ch in enumerate(chapters):
        paras = t.get(ch["id"], [])
        d = SITE / "storie" / ch["slug"]
        d.mkdir(parents=True, exist_ok=True)
        md = story_md(ch, paras)
        (d / "index.md").write_text(md, encoding="utf-8")
        (d / "index.html").write_text(story_html(ch, paras, chapters[i - 1] if i else None,
                                                 chapters[i + 1] if i + 1 < len(chapters) else None), encoding="utf-8")
        full.append(md.split("---\n", 2)[2])
    (SITE / "index.md").write_text(home_md(chapters), encoding="utf-8")
    (SITE / "llms.txt").write_text(llms_txt(chapters), encoding="utf-8")
    (SITE / "llms-full.txt").write_text("\n".join(full), encoding="utf-8")
    (SITE / "sitemap.xml").write_text(sitemap(chapters), encoding="utf-8")
    n = agent_skills()
    d = search_index(chapters)
    print(f"✓ file per agenti: {len(chapters)} storie, index.md, llms.txt, llms-full.txt, sitemap.xml, {n} skill, "
          f"search-index.json ({d} documenti)")


if __name__ == "__main__":
    main()
