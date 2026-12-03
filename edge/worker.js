/**
 * Worker "edge": sta davanti a GitHub Pages (route <dominio>/*, proxy Cloudflare attivo).
 *
 *  - Link header (RFC 8288) su ogni pagina HTML, per la scoperta da parte degli agenti.
 *  - Accept: text/markdown → serve la versione markdown generata in build (<path>/index.md),
 *    con Content-Type: text/markdown, Vary: Accept e x-markdown-tokens.
 *  - Content-Type e CORS corretti per i file degli agenti (llms.txt, .md, /.well-known/*).
 *  - Tutto il resto passa all'origin invariato.
 *
 *  - /.well-known/search?q= → ricerca per agenti in Markdown (search.js) sull'indice generato in build.
 *  - /a2a e /.well-known/agent-card.json → A2A (a2a.js): le stesse istruzioni via Agent2Agent.
 *  - /mcp → server MCP (Streamable HTTP) con i tool del sito definiti in site.js (gli stessi di WebMCP).
 *  - Registro: ogni richiesta (tranne gli asset statici) viene classificata — agente, crawler o persona — e
 *    scritta in Analytics Engine (agents.js). Solo osservazione: nessun blocco.
 *  - Identificazione opzionale (oauth.js): OAuth 2.1 + auth.md "anonymous". Chi manda un token valido viene
 *    registrato con il suo nome; chi non lo manda è accettato uguale. Mai 401.
 *
 * Configurazione in wrangler.toml → [vars] BASE, LINKS (righe "url; rel=...").
 */
import { classify, logEvent, resourceOf } from "./agents.js";
import { handleA2A } from "./a2a.js";
import { handleMcp } from "./mcp.js";
import { handleSearch } from "./search.js";
import { handleOAuth, identify } from "./oauth.js";
import { site } from "./site.js";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const who = classify(req, url);
    const id = await identify(req, env);
    if (id.signal) {
      who.signals = [who.signals, id.signal].filter(Boolean).join(",");
      who.client = id.client;
      if (id.client && who.kind === "human") Object.assign(who, { kind: "agent", agent: "oauth-agent", operator: "unknown" });
    }
    const host = new URL(env.BASE || url.origin).host;
    const log = (res, resource, detail = "") => {
      logEvent(env, host, who, { resource, detail, path: url.pathname, method: req.method, status: res.status,
        bytes: Number(res.headers.get("Content-Length")) || 0, country: (req.cf && req.cf.country) || "" });
      return res;
    };

    const auth = await handleOAuth(req, url, env, site.info.title);
    if (auth) return log(auth[0], "auth", auth[1]);

    if (url.pathname === "/.well-known/search") {
      const [res, q] = await handleSearch(req, url, { base: env.BASE || url.origin, fetch: (u, o) => fetch(u, o) }, site.info.title);
      return log(res, "search", q);
    }

    if (url.pathname === "/a2a" || url.pathname === "/.well-known/agent-card.json" || url.pathname === "/.well-known/agent.json") {
      const [res, detail] = await handleA2A(req, site, { base: env.BASE || url.origin, fetch: (u, o) => fetch(u, o) });
      return log(res, url.pathname === "/a2a" ? "a2a" : "catalog", detail);
    }

    if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
      const calls = [];
      const res = await handleMcp(req, site, { base: env.BASE || url.origin, fetch: (u, o) => fetch(u, o), onCall: (c) => calls.push(c) });
      return log(res, "mcp", calls.join(" ") || req.method);
    }
    const [resource, detail] = resourceOf(url, req);
    const accept = req.headers.get("Accept") || "";

    if ((req.method === "GET" || req.method === "HEAD") && wantsMarkdown(accept) && !hasExtension(url.pathname)) {
      const md = await fetchMarkdown(req, url);
      if (md) return log(md, "markdown", url.pathname);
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
    } else if (res.ok) {
      const t = agentType(url.pathname);
      if (t) headers.set("Content-Type", t);
      if (t || url.pathname.startsWith("/.well-known/")) headers.set("Access-Control-Allow-Origin", "*");
    }
    return log(new Response(res.body, { status: res.status, statusText: res.statusText, headers }), resource, detail);
  },
};

/** Content-Type corretti per i file degli agenti (GitHub Pages li servirebbe come octet-stream o text/plain). */
export function agentType(path) {
  if (path === "/.well-known/api-catalog") return "application/linkset+json";
  if (path.startsWith("/.well-known/") && path.endsWith(".json")) return "application/json";
  if (path.endsWith(".md")) return "text/markdown; charset=utf-8";
  if (/^\/llms(-full)?\.txt$/.test(path)) return "text/plain; charset=utf-8";
  return "";
}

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
