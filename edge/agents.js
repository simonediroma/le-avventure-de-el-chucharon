/**
 * Riconoscimento e registro delle richieste degli agenti AI (nessun blocco, nessuna autenticazione:
 * si osserva soltanto). Dati in Workers Analytics Engine, dataset "agent_activity" (binding AGENT_LOG).
 * Niente IP né dati personali: user agent ridotto al nome dell'agente, percorso, tipo di risorsa, paese.
 *
 * Schema del data point (per le query SQL di edge/agent_report.py):
 *   index1  agent      nome dell'agente ("Claude-User", "ChatGPT-User", "unknown-agent", "human"…)
 *   blob1   site       es. "elchucharon.com"
 *   blob2   kind       "agent" | "crawler" | "human"
 *   blob3   agent      come index1
 *   blob4   operator   "Anthropic", "OpenAI"…
 *   blob5   resource   "welcome" | "instruction" | "catalog" | "mcp" | "markdown" | "llms" | "page" | "action" | "file" | "auth" | "a2a" | "search"
 *   blob6   path
 *   blob7   detail     query di ricerca, nome dell'istruzione, metodo MCP + tool/prompt, nome dell'azione
 *   blob8   method
 *   blob9   country
 *   blob10  signals    perché è stato classificato agente (ua, accept-md, agent-path, oauth, web-bot-auth…)
 *   blob11  client     agente identificato con OAuth/auth.md: "nome#agt_…" (vuoto se anonimo)
 *   double1 1 (conteggio)   double2 status HTTP   double3 byte della risposta (se noti)
 */

// [regex sullo user agent, nome, operatore, tipo]. "agent" = agisce per un utente in tempo reale;
// "crawler" = indicizzazione o addestramento.
const KNOWN = [
  [/Claude-User/i, "Claude-User", "Anthropic", "agent"],
  [/Claude-SearchBot/i, "Claude-SearchBot", "Anthropic", "crawler"],
  [/ClaudeBot/i, "ClaudeBot", "Anthropic", "crawler"],
  [/Claude-Code|claude-cli|ClaudeCode/i, "Claude-Code", "Anthropic", "agent"],
  [/ChatGPT-User/i, "ChatGPT-User", "OpenAI", "agent"],
  [/ChatGPT Agent|OpenAI-Operator|Operator\//i, "ChatGPT-Agent", "OpenAI", "agent"],
  [/OAI-SearchBot/i, "OAI-SearchBot", "OpenAI", "crawler"],
  [/GPTBot/i, "GPTBot", "OpenAI", "crawler"],
  [/Perplexity-User/i, "Perplexity-User", "Perplexity", "agent"],
  [/PerplexityBot/i, "PerplexityBot", "Perplexity", "crawler"],
  [/Google-Agent|Google-NotebookLM|Gemini/i, "Google-Agent", "Google", "agent"],
  [/Google-Extended|GoogleOther|Googlebot/i, "Googlebot", "Google", "crawler"],
  [/MistralAI-User/i, "MistralAI-User", "Mistral", "agent"],
  [/DuckAssistBot/i, "DuckAssistBot", "DuckDuckGo", "agent"],
  [/meta-externalagent|meta-externalfetcher|FacebookBot/i, "Meta-Agent", "Meta", "crawler"],
  [/Amazonbot|Novaact/i, "Amazonbot", "Amazon", "crawler"],
  [/Applebot/i, "Applebot", "Apple", "crawler"],
  [/bingbot|BingPreview/i, "Bingbot", "Microsoft", "crawler"],
  [/cohere-ai|cohere-training/i, "Cohere", "Cohere", "crawler"],
  [/Bytespider|TikTokSpider/i, "Bytespider", "ByteDance", "crawler"],
  [/CCBot/i, "CCBot", "Common Crawl", "crawler"],
  [/YouBot/i, "YouBot", "You.com", "crawler"],
  [/OpenClaw|openclaw/i, "OpenClaw", "OpenClaw", "agent"],
  [/Manus|Devin|Cursor|Windsurf|Cline|Goose|AutoGPT|LangChain|llama[-_ ]?index|CrewAI/i, "coding-agent", "other", "agent"],
  [/isitagentready|AgentReadiness/i, "AgentReadiness-Scanner", "Cloudflare", "crawler"],
  [/python-requests|python-httpx|aiohttp|node-fetch|undici|axios|Go-http-client|curl\/|Wget|okhttp|Deno\/|Bun\//i, "http-client", "unknown", "agent"],
  [/HeadlessChrome|Playwright|Puppeteer|PhantomJS|Selenium/i, "headless-browser", "unknown", "agent"],
];

const AGENT_PATHS = /^\/(\.well-known\/(agent-skills|mcp|ai-catalog|api-catalog|openapi|search|agent-card)|llms(-full)?\.txt$|mcp\/?$|a2a$|auth\.md$|agent\/auth|oauth\/)/;

/** Classifica una richiesta. Non blocca mai nulla. */
export function classify(req, url) {
  const ua = req.headers.get("User-Agent") || "";
  const accept = req.headers.get("Accept") || "";
  const signals = [];
  let agent = "human", operator = "", kind = "human";

  const hit = KNOWN.find(([re]) => re.test(ua));
  if (hit) { [, agent, operator, kind] = hit; signals.push("ua"); }
  if (req.headers.get("Signature-Agent") || req.headers.get("Signature-Input")) signals.push("web-bot-auth");
  const vb = req.cf && (req.cf.verifiedBotCategory || (req.cf.botManagement && req.cf.botManagement.verifiedBot && "verified"));
  if (vb) signals.push("cf-verified:" + vb);
  if (/text\/markdown/i.test(accept)) signals.push("accept-md");
  if (AGENT_PATHS.test(url.pathname)) signals.push("agent-path");
  if (!ua) signals.push("no-ua");
  if (ua && !/Mozilla\//.test(ua) && !hit) signals.push("non-browser-ua");

  if (kind === "human" && signals.some((s) => ["web-bot-auth", "accept-md", "agent-path", "no-ua", "non-browser-ua"].includes(s) || s.startsWith("cf-verified"))) {
    kind = "agent"; agent = vb ? "verified-bot" : "unknown-agent"; operator = operator || "unknown";
  }
  return { kind, agent, operator, signals: signals.join(",") };
}

/** Tipo di risorsa e dettaglio (es. nome dell'istruzione letta). */
export function resourceOf(url, req) {
  const p = url.pathname;
  let m;
  if (p === "/auth.md") return ["auth", "auth.md"];
  if ((m = p.match(/^\/\.well-known\/agent-skills\/([a-z0-9-]+)\/SKILL\.md$/))) return [m[1] === "welcome" ? "welcome" : "instruction", m[1]];
  if (/^\/\.well-known\//.test(p)) return ["catalog", p.slice(13)];
  if (/^\/mcp\/?$/.test(p)) return ["mcp", ""];
  if (/^\/llms(-full)?\.txt$/.test(p)) return ["llms", p.slice(1)];
  if (/\.md$/.test(p) || /text\/markdown/i.test(req.headers.get("Accept") || "")) return ["markdown", ""];
  if (/\.(pdf|epub|zip|plugin)$/i.test(p)) return ["file", p.split("/").pop()];
  if (/\.[a-z0-9]{2,5}$/i.test(p) && !/\.html?$/i.test(p)) return [null, ""]; // asset statici: non registrati
  return ["page", ""];
}

/** Scrive un evento. Silenzioso se il binding non c'è (es. sviluppo locale). */
export function logEvent(env, site, who, { resource, path, detail = "", method = "GET", status = 0, bytes = 0, country = "" }) {
  if (!env || !env.AGENT_LOG || !resource) return;
  try {
    env.AGENT_LOG.writeDataPoint({
      indexes: [who.agent.slice(0, 96)],
      blobs: [site, who.kind, who.agent, who.operator, resource, path.slice(0, 200), String(detail).slice(0, 200), method, country, who.signals, who.client || ""],
      doubles: [1, status, bytes],
    });
  } catch { /* il registro non deve mai rompere una risposta */ }
}
