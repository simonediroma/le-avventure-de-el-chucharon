/**
 * Cloudflare Worker — riceve le proposte dal sito (anche da chi non ha GitHub)
 * e le trasforma in un'issue "proposta" con lo stesso formato dell'Issue Form.
 *
 * Secrets/vars (wrangler):
 *   GITHUB_TOKEN      fine-grained PAT con permesso Issues: Read & Write sul solo repo
 *   GITHUB_REPO       es. "simonediroma/le-avventure-de-el-chucharon"
 *   ALLOWED_ORIGIN    origini ammesse separate da virgola, es. "https://elchucharon.com,https://www.elchucharon.com"
 *   TURNSTILE_SECRET  (facoltativo) secret Cloudflare Turnstile anti-spam
 *
 * Nota: l'evento creato con un PAT attiva regolarmente il workflow di validazione.
 *
 * API (anche per agenti AI, vedi https://elchucharon.com/.well-known/agent-skills/index.json):
 *   GET  /                 descrizione del servizio e link
 *   GET  /openapi.json     specifica OpenAPI
 *   POST /                 crea una proposta (alias: POST /proposte)
 *   GET  /proposte/{n}     stato di una proposta (validazione, produzione, pubblicazione)
 * Le richieste senza header Origin (agenti, script) devono inviare "accetto_termini": true.
 */
const FIELDS = {
  nome_bambino: ["Nome del bambino o della bambina", 40, true],
  eta: ["Età", 30, true],
  aspetto: ["Com'è fatto/a (aspetto e vestiti)", 500, false],
  pain_point: ["La piccola difficoltà da superare", 800, true],
  gancio_messico: ["Il gancio con il Messico", 500, true],
  genitori: ["Chi accompagna il bambino", 30, true],
  aspetto_mamma: ["Com'è la mamma (facoltativo)", 500, false],
  aspetto_papa: ["Com'è il papà (facoltativo)", 500, false],
  altri_personaggi: ["Altri personaggi (facoltativo)", 500, false],
  comicita_genitori: ["La scena comica dei genitori", 800, true],
  ambientazione: ["Dove si svolge la scena", 120, true],
  soluzione: ["Come lo aiuta El Chucharito (facoltativo)", 500, false],
  autore: ["Firma dell'autore della proposta", 60, false],
};
const PARENTS = ["Mamma e papà", "Solo mamma", "Solo papà"];

export default {
  async fetch(req, env) {
    const allowed = (env.ALLOWED_ORIGIN || "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
    const origin = req.headers.get("Origin") || "";
    // Le intestazioni CORS ci sono SEMPRE, anche sugli errori: così il sito mostra il messaggio
    // invece del generico "Failed to fetch".
    const cors = {
      "Access-Control-Allow-Origin": origin || "*",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (allowed.length && origin && !allowed.includes(origin)) {
      console.log("Origine rifiutata:", origin, "ammesse:", allowed);
      return json({ error: `Origine non ammessa (${origin})` }, 403);
    }
    const path = new URL(req.url).pathname.replace(/\/+$/, "") || "/";
    if (req.method === "GET" && path === "/") return json(serviceInfo());
    if (req.method === "GET" && path === "/openapi.json") return json(OPENAPI);
    const m = path.match(/^\/proposte\/(\d+)$/);
    if (req.method === "GET" && m) {
      if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return json({ error: "Worker non configurato" }, 500);
      try { return await status(Number(m[1]), env, json); }
      catch (err) { console.log("Errore stato:", err && err.stack || err); return json({ error: "Errore interno" }, 500); }
    }
    if (req.method !== "POST" || !["/", "/proposte"].includes(path)) return json({ error: "Metodo o percorso non consentito", docs: DOCS }, 405);
    if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return json({ error: "Worker non configurato (GITHUB_TOKEN / GITHUB_REPO)" }, 500);

    try {
      return await handle(req, env, json, !origin);
    } catch (err) {
      console.log("Errore worker:", err && err.stack || err);
      return json({ error: "Errore interno, riprova più tardi" }, 500);
    }
  },
};

async function handle(req, env, json, isAgent) {
    let data;
    try { data = await req.json(); } catch { return json({ error: "JSON non valido" }, 400); }

    if (env.TURNSTILE_SECRET) {
      const form = new FormData();
      form.append("secret", env.TURNSTILE_SECRET);
      form.append("response", String(data.turnstile || ""));
      form.append("remoteip", req.headers.get("CF-Connecting-IP") || "");
      const v = await (await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form })).json();
      if (!v.success) return json({ error: "Verifica anti-spam fallita" }, 403);
    }

    // Gli agenti (richieste senza Origin) devono confermare esplicitamente i termini per conto del proponente.
    if (isAgent && data.accetto_termini !== true) {
      return json({ error: "Serve \"accetto_termini\": true: il proponente accetta i termini di LICENSE-CONTENT.md", terms: TERMS }, 400);
    }
    const agente = String(data.agente ?? "").replace(/[@#\n\r]/g, " ").trim().slice(0, 80);
    const sostituisce = Number.isInteger(data.sostituisce) && data.sostituisce > 0 ? data.sostituisce : null;

    const clean = {};
    for (const [key, [, max, required]] of Object.entries(FIELDS)) {
      // niente markdown attivo: rimuove intestazioni "###" e menzioni @ che altererebbero il parsing
      const v = String(data[key] ?? "").replace(/^#+\s*/gm, "").replace(/@/g, "@​").trim().slice(0, max);
      if (required && !v) return json({ error: `Campo obbligatorio mancante: ${FIELDS[key][0]}` }, 400);
      clean[key] = v;
    }
    if (!PARENTS.includes(clean.genitori)) return json({ error: "Valore 'genitori' non valido" }, 400);

    const body = Object.entries(FIELDS)
      .map(([k, [title]]) => `### ${title}\n\n${clean[k] || "_No response_"}`)
      .join("\n\n") +
      (sostituisce ? `\n\n### Sostituisce la proposta\n\n#${sostituisce}` : "") +
      (isAgent ? `\n\n### Inviata da un agente\n\n${agente || "agente non dichiarato"} (via API)` : "") +
      "\n\n### Consenso\n\n- [X] Accettati i termini per le proposte (LICENSE-CONTENT.md) " + (isAgent ? "via API, per conto del proponente" : "dal form del sito");

    const gh = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "chucharon-proposals-worker",
      },
      body: JSON.stringify({ title: `Proposta: ${clean.nome_bambino}`, body, labels: ["proposta"] }),
    });
    if (!gh.ok) {
      console.log("GitHub API", gh.status, await gh.text());
      return json({ error: `Impossibile registrare la proposta (GitHub ${gh.status}), riprova più tardi` }, 502);
    }
    const issue = await gh.json();
    return json({ ok: true, url: issue.html_url, number: issue.number, status_url: `${API}/proposte/${issue.number}` });
}

const SITE = "https://elchucharon.com";
const API = "https://api.elchucharon.com";
const DOCS = `${SITE}/.well-known/agent-skills/el-chucharon/SKILL.md`;
const TERMS = "https://github.com/simonediroma/le-avventure-de-el-chucharon/blob/master/LICENSE-CONTENT.md";

function serviceInfo() {
  return {
    name: "El Chucharon — proposte di nuovi capitoli",
    description: "Proponi una nuova avventura de El Chucharon (libro illustrato per bambini). La proposta viene validata da Claude, prodotta e pubblicata solo dopo revisione umana.",
    docs: DOCS,
    openapi: `${API}/openapi.json`,
    skills: `${SITE}/.well-known/agent-skills/index.json`,
    terms: TERMS,
    endpoints: { create: `POST ${API}/proposte`, status: `GET ${API}/proposte/{numero}` },
  };
}

/** Stato di una proposta: issue GitHub + catalogo del sito (capitoli pubblicati). */
async function status(n, env, json) {
  const gh = (path) => fetch(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "chucharon-proposals-worker" },
  });
  const r = await gh(`/issues/${n}`);
  if (r.status === 404) return json({ error: "Proposta non trovata" }, 404);
  if (!r.ok) return json({ error: `GitHub ${r.status}` }, 502);
  const issue = await r.json();
  const labels = (issue.labels || []).map((l) => (typeof l === "string" ? l : l.name));
  if (issue.pull_request || !labels.includes("proposta")) return json({ error: "Proposta non trovata" }, 404);

  let published = null;
  try {
    const cat = await (await fetch(`${SITE}/data/chapters.json`, { cf: { cacheTtl: 300 } })).json();
    const ch = (cat.chapters || []).find((c) => Number(c.issue) === n);
    if (ch) published = { title: ch.title, url: `${SITE}/storie/${ch.slug}/`, markdown: `${SITE}/storie/${ch.slug}/index.md`, pdf: `${SITE}/${ch.pdf}` };
  } catch { /* catalogo non raggiungibile: lo stato resta quello dell'issue */ }

  const comments = await (await gh(`/issues/${n}/comments?per_page=100`)).json().catch(() => []);
  const validation = [...(Array.isArray(comments) ? comments : [])].reverse().find((c) => /Esito validazione/.test(c.body || ""));

  const [stage, next] = published ? ["pubblicata", "La storia è online."]
    : labels.includes("pubblicata") ? ["pubblicata", "La storia è online o lo sarà al prossimo aggiornamento del sito."]
    : labels.includes("in-produzione") ? ["in_produzione", "Testo e illustrazioni sono pronti e in revisione dall'autore del libro (pull request)."]
    : labels.includes("produci") ? ["in_coda_produzione", "La produzione di testo e illustrazioni sta partendo."]
    : labels.includes("approvata") ? ["approvata", "Approvata dalla validazione automatica: la produzione viene avviata a mano dall'autore del libro."]
    : labels.includes("da-rivedere") ? ["da_rivedere", "Segui i suggerimenti della validazione e invia una nuova proposta con \"sostituisce\": " + n + "."]
    : issue.state === "closed" ? ["chiusa", "La proposta è stata chiusa senza pubblicazione."]
    : ["in_validazione", "La validazione automatica richiede di solito pochi minuti."];

  return json({
    number: n, stage, next, labels, state: issue.state, url: issue.html_url,
    created_at: issue.created_at, updated_at: issue.updated_at,
    validation: validation ? validation.body : null, published,
  });
}

const FIELD_SCHEMA = Object.fromEntries(Object.entries(FIELDS).map(([k, [title, max]]) => [k, { type: "string", maxLength: max, description: title }]));
FIELD_SCHEMA.genitori = { type: "string", enum: PARENTS, description: FIELDS.genitori[0] };

const OPENAPI = {
  openapi: "3.1.0",
  info: {
    title: "El Chucharon — API delle proposte",
    version: "1.0.0",
    description: "Proponi un nuovo capitolo de \"Le Avventure de El Chucharon\" e seguine lo stato. Prima di proporre leggi la skill: " + DOCS,
    license: { name: "Codice MIT; contenuti CC BY-NC 4.0", url: TERMS },
  },
  servers: [{ url: API }],
  paths: {
    "/proposte": {
      post: {
        operationId: "proponiCapitolo",
        summary: "Crea una proposta di capitolo (diventa un'issue GitHub con etichetta 'proposta').",
        requestBody: {
          required: true,
          content: { "application/json": { schema: {
            type: "object",
            required: ["nome_bambino", "eta", "pain_point", "gancio_messico", "genitori", "comicita_genitori", "ambientazione", "accetto_termini"],
            properties: {
              ...FIELD_SCHEMA,
              accetto_termini: { type: "boolean", const: true, description: "Il proponente accetta i termini di LICENSE-CONTENT.md (obbligatorio senza header Origin)" },
              agente: { type: "string", maxLength: 80, description: "Nome dell'agente che invia la proposta per conto del proponente" },
              sostituisce: { type: "integer", description: "Numero di una proposta precedente 'da rivedere' che questa sostituisce" },
            },
          } } },
        },
        responses: {
          200: { description: "Proposta creata", content: { "application/json": { schema: { type: "object", properties: {
            ok: { type: "boolean" }, number: { type: "integer" }, url: { type: "string" }, status_url: { type: "string" } } } } } },
          400: { description: "Campo mancante o non valido" },
        },
      },
    },
    "/proposte/{numero}": {
      get: {
        operationId: "statoProposta",
        summary: "Stato della proposta: in_validazione, da_rivedere, approvata, in_coda_produzione, in_produzione, pubblicata, chiusa.",
        parameters: [{ name: "numero", in: "path", required: true, schema: { type: "integer" } }],
        responses: { 200: { description: "Stato, esito della validazione e, se pubblicata, link a storia, markdown e PDF" }, 404: { description: "Non trovata" } },
      },
    },
  },
};
