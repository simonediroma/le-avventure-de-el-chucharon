/**
 * Server MCP minimale (Streamable HTTP, stateless, risposte JSON) per il Worker edge.
 * Espone gli stessi tool del sito usati da WebMCP (site → agent-tools.js), le skill come
 * prompt MCP e come risorse. Nessuna sessione: ogni POST è una richiesta JSON-RPC indipendente.
 */
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export async function handleMcp(req, site, ctx) {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Authorization",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method === "GET") {
    // Niente stream SSE lato server: informazioni per chi apre l'URL nel browser.
    return Response.json({ name: site.info.name, transport: "streamable-http", usage: "POST JSON-RPC 2.0 messages here", card: "/.well-known/mcp/server-card.json" },
      { status: 405, headers: { ...cors, Allow: "POST, OPTIONS" } });
  }
  if (req.method !== "POST") return new Response(null, { status: 405, headers: cors });

  let body;
  try { body = await req.json(); } catch { return Response.json(rpcError(null, -32700, "Parse error"), { status: 400, headers: cors }); }
  const batch = Array.isArray(body);
  const out = [];
  for (const msg of batch ? body : [body]) {
    const res = await dispatch(msg, site, ctx);
    if (res) out.push(res);
  }
  if (!out.length) return new Response(null, { status: 202, headers: cors });
  return Response.json(batch ? out : out[0], { headers: cors });
}

async function dispatch(msg, site, ctx) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(msg?.id ?? null, -32600, "Invalid Request");
  const { id, method, params = {} } = msg;
  ctx.onCall?.(method + (params.name ? ":" + params.name : params.uri ? ":" + String(params.uri).split("/").slice(-2, -1)[0] : ""));
  if (id === undefined) return null; // notifica
  try {
    return { jsonrpc: "2.0", id, result: await call(method, params, site, ctx) };
  } catch (e) {
    return rpcError(id, e.code || -32603, e.message || "Internal error");
  }
}

async function call(method, params, site, ctx) {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: {}, prompts: {}, resources: {} },
        serverInfo: { name: site.info.name, title: site.info.title, version: site.info.version, websiteUrl: ctx.base },
        instructions: site.info.instructions,
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: site.tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) };
    case "tools/call": {
      const tool = site.tools.find((t) => t.name === params.name);
      if (!tool) throw Object.assign(new Error(`Unknown tool: ${params.name}`), { code: -32602 });
      try {
        const r = await tool.execute(params.arguments || {}, ctx);
        return { content: [{ type: "text", text: typeof r === "string" ? r : JSON.stringify(r, null, 2) }] };
      } catch (e) {
        return { content: [{ type: "text", text: String(e.message || e) }], isError: true };
      }
    }
    case "prompts/list": {
      const skills = await site.skills(ctx);
      return { prompts: skills.map((s) => ({ name: s.name, description: s.description })) };
    }
    case "prompts/get": {
      const skills = await site.skills(ctx);
      const s = skills.find((x) => x.name === params.name);
      if (!s) throw Object.assign(new Error(`Unknown prompt: ${params.name}`), { code: -32602 });
      const text = await site.skillText(s.name, ctx);
      return { description: s.description, messages: [{ role: "user", content: { type: "text", text: `Follow this skill.\n\n${text}` } }] };
    }
    case "resources/list": {
      const skills = await site.skills(ctx);
      return { resources: skills.map((s) => ({ uri: new URL(s.url, ctx.base).href, name: s.name, description: s.description, mimeType: "text/markdown" })) };
    }
    case "resources/read": {
      const uri = String(params.uri || "");
      if (!uri.startsWith(ctx.base)) throw Object.assign(new Error("Unknown resource"), { code: -32602 });
      const r = await ctx.fetch(uri);
      if (!r.ok) throw Object.assign(new Error("Resource not found"), { code: -32602 });
      return { contents: [{ uri, mimeType: "text/markdown", text: await r.text() }] };
    }
    default:
      throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}
