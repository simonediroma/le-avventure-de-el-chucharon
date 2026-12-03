/**
 * Instructions for AI agents — this site exposes instructions, not tools.
 * The same definition is used two ways:
 *  - WebMCP in the browser (document.modelContext.registerTool), loaded by every page;
 *  - the remote MCP server at /mcp (edge/worker.js imports this file): the skills are also MCP prompts and resources.
 * The only actions are the ones the site already offers to everyone (the chapter proposal form), described in the skills.
 * ctx = { base: "https://elchucharon.com", fetch }
 */
const get = async (ctx, path, as = "text") => {
  const r = await ctx.fetch(new URL(path, ctx.base).href);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return as === "json" ? r.json() : r.text();
};

async function skills(ctx) {
  return (await get(ctx, "/.well-known/agent-skills/index.json", "json")).skills;
}
async function skillText(name, ctx) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error("Invalid instruction name");
  return get(ctx, `/.well-known/agent-skills/${name}/SKILL.md`);
}

export const site = {
  info: {
    name: "elchucharon",
    title: "Le Avventure de El Chucharon",
    version: "1.0.0",
    instructions: "This site lets anyone, including an agent acting for a person, create a new chapter of the Italian picture book Le Avventure de El Chucharon for a real child: understand the book, prepare the proposal with the person, submit it through the site's proposal form, follow it and get the published chapter. Start by reading the welcome instruction (prompt 'welcome' or tool read_welcome), then follow the instructions it lists, in order.",
  },
  skills,
  skillText,
  tools: [
    {
      name: "read_welcome",
      title: "Read the welcome instruction",
      description: "Read this first. This site lets anyone, including an agent acting for a person, create a new chapter of the Italian picture book Le Avventure de El Chucharon for a real child: understand the book, prepare the proposal with the person, submit it through the site's proposal form, follow it and get the published chapter. Returns the welcome instruction: the purpose of the site and the path to follow.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true },
      execute: async (_a, ctx) => skillText("welcome", ctx),
    },
    {
      name: "list_instructions",
      title: "List the instructions",
      description: "List every instruction (skill) of this site: name, description, URL.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true },
      execute: async (_a, ctx) => (await skills(ctx)).map(({ name, description, url }) => ({ name, description, url: new URL(url, ctx.base).href })),
    },
    {
      name: "read_instruction",
      title: "Read an instruction",
      description: "Read the full text of an instruction (skill) and follow it.",
      inputSchema: { type: "object", properties: { name: { type: "string", description: "Instruction name, as listed by list_instructions or in the welcome" } }, required: ["name"] },
      annotations: { readOnlyHint: true },
      execute: async ({ name }, ctx) => skillText(name, ctx),
    },
  ],
};

/** WebMCP: register the instruction tools in the browser (document.modelContext, or navigator.modelContext in older builds). */
export function registerWebMcp(win = globalThis) {
  const mc = win.document?.modelContext || win.navigator?.modelContext;
  if (!mc || typeof mc.registerTool !== "function") return false;
  const ctx = { base: win.location.origin, fetch: (u, o) => win.fetch(u, o) };
  for (const t of site.tools) {
    const { execute, ...def } = t;
    Promise.resolve(mc.registerTool({ ...def, execute: async (args) => {
      const r = await execute(args || {}, ctx);
      return { content: [{ type: "text", text: typeof r === "string" ? r : JSON.stringify(r, null, 2) }] };
    } })).catch(() => {});
  }
  return true;
}

if (typeof document !== "undefined") registerWebMcp();
