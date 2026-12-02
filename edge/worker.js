/**
 * Worker "edge": sta davanti a GitHub Pages (route <dominio>/*, proxy Cloudflare attivo).
 *
 *  - Link header (RFC 8288) su ogni pagina HTML, per la scoperta da parte degli agenti.
 *  - Accept: text/markdown → serve la versione markdown generata in build (<path>/index.md),
 *    con Content-Type: text/markdown, Vary: Accept e x-markdown-tokens.
 *  - Content-Type corretti per i file degli agenti (llms.txt, .md).
 *  - Tutto il resto passa all'origin invariato.
 *
 * Configurazione in wrangler.toml → [vars] LINKS (righe "url; rel=...").
 */
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const accept = req.headers.get("Accept") || "";

    if ((req.method === "GET" || req.method === "HEAD") && wantsMarkdown(accept) && !hasExtension(url.pathname)) {
      const md = await fetchMarkdown(req, url);
      if (md) return md;
    }

    const res = await fetch(req);
    const type = res.headers.get("Content-Type") || "";
    const headers = new Headers(res.headers);

    if (type.includes("text/html")) {
      const p = url.pathname;
      const page = p.endsWith("/") ? p : hasExtension(p) ? p.replace(/[^/]*$/, "") : p + "/";
      const alt = res.ok ? `<${page}index.md>; rel="alternate"; type="text/markdown"` : "";
      headers.append("Link", [links(env), alt].filter(Boolean).join(", "));
      headers.append("Vary", "Accept");
    } else if (/\.md$/.test(url.pathname) || /^\/llms(-full)?\.txt$/.test(url.pathname)) {
      headers.set("Content-Type", (url.pathname.endsWith(".md") ? "text/markdown" : "text/plain") + "; charset=utf-8");
      headers.set("Access-Control-Allow-Origin", "*");
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  },
};

/** true se il client preferisce markdown a HTML (q-value di text/markdown ≥ text/html). */
export function wantsMarkdown(accept) {
  const q = (type) => {
    for (const part of accept.toLowerCase().split(",")) {
      const [t, ...params] = part.trim().split(";");
      if (t.trim() !== type) continue;
      const p = params.map((x) => x.trim()).find((x) => x.startsWith("q="));
      return p ? parseFloat(p.slice(2)) || 0 : 1;
    }
    return -1;
  };
  const md = q("text/markdown");
  return md > 0 && md >= q("text/html");
}

function hasExtension(path) {
  return /\.[a-z0-9]+$/i.test(path.split("/").pop());
}

async function fetchMarkdown(req, url) {
  const path = url.pathname.endsWith("/") ? url.pathname : url.pathname + "/";
  const mdUrl = new URL(path + "index.md", url);
  const res = await fetch(new Request(mdUrl, { method: req.method, headers: { "User-Agent": req.headers.get("User-Agent") || "" } }));
  if (!res.ok) return null;
  const text = req.method === "HEAD" ? "" : await res.text();
  return new Response(req.method === "HEAD" ? null : text, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Vary": "Accept",
      "x-markdown-tokens": String(Math.ceil(text.length / 4)),
      "Content-Location": mdUrl.pathname,
      "Cache-Control": "public, max-age=600",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

function links(env) {
  return String(env.LINKS || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [u, ...params] = l.split(";");
      return `<${u.trim()}>` + params.map((p) => "; " + p.trim()).join("");
    })
    .join(", ");
}
