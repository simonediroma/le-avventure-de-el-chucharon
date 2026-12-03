/**
 * Search for Agents: GET /.well-known/search?q=<query>[&limit=N] → risultati in Markdown.
 *
 * L'indice è generato in build dalla pipeline del sito (/search-index.json: istruzioni, pagine, storie o libri,
 * ciascuno con titolo, URL, tipo, descrizione e testo) e tenuto in memoria dal Worker per 5 minuti.
 * Punteggio: BM25 semplificato su titolo (×6), descrizione (×2) e testo, con prefissi e senza accenti, così
 * "finale" trova "final" e "perché" trova "perche". Nessuna dipendenza, nessun servizio esterno.
 */
const TTL = 300_000;
const STOP = new Set(("a an and are as at be by can could do does did get me my our we us should would will for from how i in is it of on or the this to what when where which who why with you your " +
  "il lo la i gli le un una uno di da del della dei delle e ed o che chi come cosa per con su tra fra non si mi ti ci al alla ai " +
  "agli alle nel nella nei è sono ho hai ha").split(" "));
const cors = { "Access-Control-Allow-Origin": "*" };
let cache = { at: 0, base: "", index: null };

export const tokens = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));

async function load(ctx) {
  if (cache.index && cache.base === ctx.base && Date.now() - cache.at < TTL) return cache.index;
  const r = await ctx.fetch(new URL("/search-index.json", ctx.base).href);
  if (!r.ok) return null;
  const data = await r.json();
  const docs = (data.docs || []).map((d) => {
    const fields = { title: tokens(d.title), desc: tokens(d.description), text: tokens(d.text) };
    return { ...d, fields, len: fields.text.length + 1 };
  });
  const avg = docs.reduce((n, d) => n + d.len, 0) / (docs.length || 1);
  cache = { at: Date.now(), base: ctx.base, index: { docs, avg } };
  return cache.index;
}

/** Quante volte il termine (o una parola che inizia con il termine, o di cui il termine è un'estensione) compare. */
function count(list, term) {
  let n = 0;
  for (const t of list) if (t === term || (term.length >= 4 && (t.startsWith(term) || (t.length >= 4 && term.startsWith(t))))) n++;
  return n;
}

export function search(index, q, limit = 8) {
  const terms = [...new Set(tokens(q))];
  if (!terms.length) return [];
  const N = index.docs.length;
  const df = Object.fromEntries(terms.map((t) => [t, index.docs.filter((d) => count(d.fields.title, t) + count(d.fields.desc, t) + count(d.fields.text, t) > 0).length]));
  const scored = index.docs.map((d) => {
    let score = 0, matched = 0;
    for (const t of terms) {
      if (!df[t]) continue;
      const tf = 6 * count(d.fields.title, t) + 2 * count(d.fields.desc, t) + count(d.fields.text, t);
      if (!tf) continue;
      matched++;
      const idf = Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5));
      score += idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * d.len / index.avg));
    }
    return { d, score: score * (matched / terms.length) ** 0.5 };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(({ d, score }) => ({ ...d, score, excerpt: excerpt(d.text, terms) }));
}

function excerpt(text, terms, size = 320) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  const plain = flat.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  let at = -1;
  for (const t of terms) { const i = plain.indexOf(t.length >= 5 ? t.slice(0, -1) : t); if (i >= 0 && (at < 0 || i < at)) at = i; }
  const start = Math.max(0, (at < 0 ? 0 : at) - 80);
  return (start ? "…" : "") + flat.slice(start, start + size).trim() + (start + size < flat.length ? "…" : "");
}

const md = (body, status = 200, extra = {}) => new Response(body, { status, headers: {
  "Content-Type": "text/markdown; charset=utf-8", "Accept-Query": "text/plain", "Cache-Control": status === 200 ? "public, max-age=300" : "no-store", ...cors, ...extra } });

/** Ritorna [Response, query per il registro]. */
export async function handleSearch(req, url, ctx, siteName) {
  if (req.method === "OPTIONS") return [new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" } }), ""];
  if (req.method !== "GET" && req.method !== "HEAD") return [md("# Search\n\nUse GET /.well-known/search?q={query}\n", 405, { Allow: "GET, HEAD" }), ""];
  const q = (url.searchParams.get("q") || "").trim().slice(0, 300);
  const limit = Math.min(20, Math.max(1, parseInt(url.searchParams.get("limit"), 10) || 8));
  if (!q) return [md(`# Search results for: ""\n\nMissing query. Use \`GET ${ctx.base}/.well-known/search?q={query}\` with keywords or a question.\n`, 400), ""];
  const index = await load(ctx).catch(() => null);
  if (!index) return [md(`# Search results for: "${q}"\n\nThe search index is not available right now. Retry later, or start from ${ctx.base}/.well-known/agent-skills/welcome/SKILL.md\n`, 503, { "Retry-After": "300" }), q];

  const results = search(index, q, limit);
  const out = [`# Search results for: "${q.replace(/"/g, "'")}"`, "", `${results.length} result${results.length === 1 ? "" : "s"} on ${siteName}.`, ""];
  if (!results.length) out.push(`Nothing matched. Try other keywords, or start from the welcome instruction: ${ctx.base}/.well-known/agent-skills/welcome/SKILL.md`, "");
  results.forEach((r, i) => {
    out.push(`## ${i + 1}. [${r.title}](${r.url})`, "", `Type: ${r.kind}${r.description ? " — " + r.description : ""}`, "", `> ${r.excerpt}`, "");
  });
  if (results.length) out.push("---", "", "Read a result in full by fetching its URL (pages also answer to `Accept: text/markdown`).", "");
  return [md(req.method === "HEAD" ? "" : out.join("\n")), q];
}
