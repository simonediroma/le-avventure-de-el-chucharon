/**
 * A2A (Agent2Agent): Agent Card + endpoint JSON-RPC minimale, stateless. Come MCP, espone istruzioni, non
 * funzionalità: ogni skill della card è un'istruzione del sito e l'agente remoto riceve il testo da applicare.
 *
 *   GET  /.well-known/agent-card.json   Agent Card (anche /.well-known/agent.json, nome delle versioni precedenti)
 *   POST /a2a                           JSON-RPC 2.0: message/send (A2A 0.3) e SendMessage (A2A 1.0)
 *
 * Messaggio → risposta: se il messaggio nomina un'istruzione (metadata.skillId, o il nome nel testo) risponde con
 * quella; altrimenti con il benvenuto e l'elenco. Nessun task, nessuno stream, nessuna memoria tra le chiamate.
 * Nessuna autenticazione richiesta; il Bearer facoltativo (auth.md) viene solo registrato.
 */
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization, A2A-Version, A2A-Extensions" };

export async function agentCard(site, ctx) {
  const base = ctx.base.replace(/\/$/, "");
  const skills = await site.skills(ctx);
  return {
    name: site.info.title,
    description: site.info.instructions + " Over A2A: send a message naming an instruction (or set metadata.skillId) and you receive its text; any other message returns the welcome instruction and the list.",
    version: site.info.version,
    protocolVersion: "0.3.0",
    url: `${base}/a2a`,
    preferredTransport: "JSONRPC",
    supportedInterfaces: [
      { url: `${base}/a2a`, protocolBinding: "JSONRPC", protocolVersion: "1.0" },
      { url: `${base}/a2a`, protocolBinding: "JSONRPC", protocolVersion: "0.3" },
    ],
    additionalInterfaces: [{ url: `${base}/a2a`, transport: "JSONRPC" }],
    provider: { organization: site.info.title, url: `${base}/` },
    documentationUrl: `${base}/.well-known/agent-skills/welcome/SKILL.md`,
    iconUrl: `${base}/favicon.ico`,
    capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/markdown"],
    securitySchemes: {
      optional_oauth: { type: "oauth2", description: `Optional, never required: see ${base}/auth.md`, oauth2MetadataUrl: `${base}/.well-known/oauth-authorization-server` },
    },
    security: [],
    supportsAuthenticatedExtendedCard: false,
    skills: skills.map((s) => ({
      id: s.name,
      name: s.name,
      description: s.description,
      tags: ["instructions", s.name === "welcome" ? "start-here" : "method"],
      examples: [s.name],
      inputModes: ["text/plain"],
      outputModes: ["text/markdown"],
    })),
  };
}

const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const uuid = () => crypto.randomUUID();

/** Testo del messaggio, nei formati 0.3 ({kind:"text",text}) e 1.0 ({text}). */
function textOf(message) {
  return (message?.parts || []).map((p) => (typeof p.text === "string" ? p.text : "")).join("\n").trim();
}

async function answer(message, site, ctx) {
  const skills = await site.skills(ctx);
  const names = skills.map((s) => s.name);
  const wanted = message?.metadata?.skillId;
  const text = textOf(message).toLowerCase();
  let name = names.includes(wanted) ? wanted : names.filter((n) => n !== "welcome").sort((a, b) => b.length - a.length).find((n) => text.includes(n));
  if (!name) {
    const list = skills.map((s) => `- ${s.name}: ${s.description}`).join("\n");
    return [`${await site.skillText("welcome", ctx)}\n\n---\n\n## Instructions available over A2A\n\nSend a message naming one (or set metadata.skillId) to receive it.\n\n${list}\n`, "welcome"];
  }
  return [await site.skillText(name, ctx), name];
}

/** Ritorna [Response, dettaglio per il registro]. */
export async function handleA2A(req, site, ctx) {
  if (req.method === "OPTIONS") return [new Response(null, { status: 204, headers: cors }), "preflight"];
  if (req.method === "GET") return [Response.json(await agentCard(site, ctx), { headers: cors }), "card"];
  if (req.method !== "POST") return [new Response(null, { status: 405, headers: cors }), "bad-method"];
  let msg;
  try { msg = await req.json(); } catch { return [Response.json(rpcError(null, -32700, "Parse error"), { status: 400, headers: cors }), "parse-error"]; }
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return [Response.json(rpcError(msg?.id, -32600, "Invalid Request"), { headers: cors }), "invalid"];
  const { id, method, params = {} } = msg;
  const reply = (result, detail) => [Response.json({ jsonrpc: "2.0", id, result }, { headers: cors }), detail];

  if (method === "message/send" || method === "SendMessage") {
    const m = params.message;
    if (!m || !Array.isArray(m.parts)) return [Response.json(rpcError(id, -32602, "params.message with parts is required"), { headers: cors }), method + ":invalid"];
    const [text, name] = await answer(m, site, ctx);
    const contextId = m.contextId || uuid();
    if (method === "SendMessage")
      return reply({ message: { messageId: uuid(), contextId, role: "ROLE_AGENT", parts: [{ text, mediaType: "text/markdown" }], metadata: { skillId: name } } }, method + ":" + name);
    return reply({ kind: "message", messageId: uuid(), contextId, role: "agent", parts: [{ kind: "text", text }], metadata: { skillId: name } }, method + ":" + name);
  }
  if (method === "tasks/get" || method === "GetTask" || method === "tasks/cancel" || method === "CancelTask")
    return [Response.json(rpcError(id, -32001, "Task not found: this agent answers with messages, it keeps no tasks"), { headers: cors }), method];
  if (method === "message/stream" || method === "SendStreamingMessage" || method.includes("ushNotification") || method.includes("ubscribe"))
    return [Response.json(rpcError(id, -32004, "Unsupported operation: use message/send"), { headers: cors }), method];
  if (method === "agent/getAuthenticatedExtendedCard" || method === "GetExtendedAgentCard")
    return [Response.json(rpcError(id, -32007, "No extended card: the public card is complete"), { headers: cors }), method];
  return [Response.json(rpcError(id, -32601, `Method not found: ${method}`), { headers: cors }), method];
}
