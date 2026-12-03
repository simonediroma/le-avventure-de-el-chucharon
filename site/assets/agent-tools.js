/**
 * Tool per agenti AI de El Chucharon — un'unica definizione usata in due modi:
 *  - WebMCP nel browser (document.modelContext.registerTool), caricato da index.html e dalle pagine storia;
 *  - server MCP remoto https://elchucharon.com/mcp (edge/worker.js importa questo file).
 * ctx = { base: "https://elchucharon.com", fetch }
 */
const API = "https://api.elchucharon.com";

const get = async (ctx, path, as = "text") => {
  const r = await ctx.fetch(new URL(path, ctx.base).href);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return as === "json" ? r.json() : r.text();
};

async function skills(ctx) {
  return (await get(ctx, "/.well-known/agent-skills/index.json", "json")).skills;
}
async function skillText(name, ctx) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error("Invalid skill name");
  return get(ctx, `/.well-known/agent-skills/${name}/SKILL.md`);
}

const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const PROPOSAL = {
  nome_bambino: str("Child's first name", { maxLength: 40 }),
  eta: str("Age, e.g. '8 mesi', '2 anni' (0-18)", { maxLength: 30 }),
  pain_point: str("The small difficulty to overcome, in Italian", { maxLength: 800 }),
  gancio_messico: str("The 'Mexican' sentence a parent says that summons El Chucharon", { maxLength: 500 }),
  genitori: { type: "string", enum: ["Mamma e papà", "Solo mamma", "Solo papà"], description: "Who is with the child" },
  comicita_genitori: str("Why the parents are funny in the scene", { maxLength: 800 }),
  ambientazione: str("Where the scene happens", { maxLength: 120 }),
  aspetto: str("Optional: child's look and clothes", { maxLength: 500 }),
  aspetto_mamma: str("Optional: mum's look", { maxLength: 500 }),
  aspetto_papa: str("Optional: dad's look", { maxLength: 500 }),
  altri_personaggi: str("Optional: grandparents, siblings, pets", { maxLength: 500 }),
  soluzione: str("Optional: how El Chucharito could help", { maxLength: 500 }),
  autore: str("Optional: proposer's public signature (name or nickname)", { maxLength: 60 }),
  accetto_termini: { type: "boolean", const: true, description: "The person explicitly accepted LICENSE-CONTENT.md (publication and sale rights, CC BY-NC 4.0, no personal data of real minors)" },
  agente: str("Name of the agent submitting on behalf of the person", { maxLength: 80 }),
  sostituisce: { type: "integer", description: "Optional: number of a previous proposal marked 'da rivedere' that this one replaces" },
};

export const site = {
  info: {
    name: "elchucharon",
    title: "Le Avventure de El Chucharon",
    version: "1.0.0",
    instructions:
      "Collaborative Italian picture book for children 0-3 about El Chucharon, a flying Mexican pacifier. " +
      "Start with the prompt/skill 'el-chucharon' (get_skill). To read stories use list_stories/get_story. " +
      "To propose a new story for a child follow 'propose-el-chucharon-story': collect the 4 ingredients with the person, " +
      "get their explicit consent, then call propose_story; follow it with get_proposal_status. Production and publication are done by hand by the author.",
  },
  skills,
  skillText,
  tools: [
    {
      name: "list_skills",
      title: "List El Chucharon skills",
      description: "List the agent skills (instructions) that explain the project, how to propose a story and how to get it.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true },
      execute: async (_a, ctx) => (await skills(ctx)).map(({ name, description, url }) => ({ name, description, url: new URL(url, ctx.base).href })),
    },
    {
      name: "get_skill",
      title: "Read a skill",
      description: "Read the full instructions of a skill (Markdown). Start with 'el-chucharon'.",
      inputSchema: { type: "object", properties: { name: str("Skill name, e.g. el-chucharon") }, required: ["name"] },
      annotations: { readOnlyHint: true },
      execute: async ({ name }, ctx) => skillText(name, ctx),
    },
    {
      name: "list_stories",
      title: "List published stories",
      description: "Catalogue of the published stories: slug, title, child, the difficulty it addresses, PDF.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true },
      execute: async (_a, ctx) => (await get(ctx, "/data/chapters.json", "json")).chapters.map((c) => ({
        slug: c.slug, title: c.title, child: c.child, pain_point: c.pain_point, mexico_hook: c.mexico_hook,
        author: c.author, url: `${ctx.base}/storie/${c.slug}/`, pdf: `${ctx.base}/${c.pdf}`,
      })),
    },
    {
      name: "get_story",
      title: "Read a story",
      description: "Full text of a published story in Markdown (Italian).",
      inputSchema: { type: "object", properties: { slug: str("Story slug from list_stories, e.g. cap2-leo") }, required: ["slug"] },
      annotations: { readOnlyHint: true },
      execute: async ({ slug }, ctx) => {
        if (!/^[a-z0-9-]+$/.test(slug || "")) throw new Error("Invalid slug");
        return get(ctx, `/storie/${slug}/index.md`);
      },
    },
    {
      name: "propose_story",
      title: "Propose a new story",
      description: "Submit a new chapter proposal on behalf of a person (becomes a public GitHub issue, validated by Claude, produced and published only after the author's manual review). Read the skill 'propose-el-chucharon-story' first and get the person's explicit consent.",
      inputSchema: {
        type: "object",
        properties: PROPOSAL,
        required: ["nome_bambino", "eta", "pain_point", "gancio_messico", "genitori", "comicita_genitori", "ambientazione", "accetto_termini"],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      execute: async (args, ctx) => {
        if (args.accetto_termini !== true) throw new Error("accetto_termini must be true: ask the person to accept the terms first.");
        const r = await ctx.fetch(`${API}/proposte`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(args) });
        const out = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(out.error || `HTTP ${r.status}`);
        return out;
      },
    },
    {
      name: "get_proposal_status",
      title: "Proposal status",
      description: "Where a proposal is: in_validazione, da_rivedere, approvata, in_coda_produzione, in_produzione, pubblicata, chiusa. Includes the validation result and, once published, links to the story and its PDF.",
      inputSchema: { type: "object", properties: { number: { type: "integer", description: "Proposal number returned by propose_story" } }, required: ["number"] },
      annotations: { readOnlyHint: true },
      execute: async ({ number }, ctx) => {
        const r = await ctx.fetch(`${API}/proposte/${Number(number)}`);
        const out = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(out.error || `HTTP ${r.status}`);
        return out;
      },
    },
  ],
};

/** WebMCP: registra i tool nel browser (document.modelContext, o navigator.modelContext nelle build più vecchie). */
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
