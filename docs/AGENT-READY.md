# Agent Ready: elchucharon.com

Obiettivo: **livello 5/5 (Agent-Native)** su [isitagentready.com](https://isitagentready.com) (Cloudflare) con tutti i
check non-commerce in `pass`, e **agenti in grado di proporre (e far pubblicare) nuove storie**.

## Stato attuale (scansione 2026-12-02)

Livello **0 – Not Ready**. Tutti i check falliscono (robots.txt e sitemap assenti). Commerce: neutral (corretto, non
è un e-commerce). Web Bot Auth: neutral (informativo, riguarda i bot che firmano le richieste, non il sito).

Vincolo tecnico: il sito è su **GitHub Pages** e il record DNS è *DNS-only* (nuvola grigia). GitHub Pages non permette
header personalizzati né content negotiation → serve **Cloudflare davanti al sito**.

## Architettura

```
agente / browser
   │
   ▼
Cloudflare (proxy attivo, zona elchucharon.com)
   │
   ├─ Worker "chucharon-edge" (route elchucharon.com/*)
   │    ├─ aggiunge Link header (RFC 8288)
   │    ├─ Accept: text/markdown → serve /…/index.md generato in build
   │    ├─ /.well-known/search?q=  → ricerca su site/data/search.json
   │    ├─ /mcp                    → MCP server (streamable HTTP)
   │    ├─ /a2a                    → A2A JSON-RPC
   │    ├─ /oauth/*, /.well-known/oauth-* → OAuth 2.1 (login GitHub)
   │    └─ tutto il resto          → fetch dell'origin GitHub Pages
   │
   └─ origin: GitHub Pages (site/, invariato)
```

Il Worker esistente `chucharon-proposte` (api.elchucharon.com) resta e viene **riusato** dal tool `propose_chapter`
(stessa validazione campi, stessa issue `proposta`).

## Requisiti per check

| # | Check | Livello | Implementazione |
|---|---|---|---|
| 1 | robots.txt | 1 | `site/robots.txt` statico |
| 2 | Sitemap | 1 | `site/sitemap.xml` generato da `publish.py` (home + una pagina per storia) |
| 3 | Link headers | 1 | Worker: `Link: </.well-known/api-catalog>; rel="api-catalog", </.well-known/mcp/server-card.json>; rel="mcp-server-card", </llms.txt>; rel="describedby"; type="text/plain", </.well-known/ai-catalog.json>; rel="ai-catalog"` |
| 4 | AI bot rules | 2 | robots.txt con `User-agent` espliciti: GPTBot, OAI-SearchBot, ClaudeBot, Claude-SearchBot, PerplexityBot, Google-Extended |
| 5 | Content Signals | 2 | robots.txt: `Content-Signal: search=yes, ai-input=yes, ai-train=no` (testi CC BY-NC → niente training) |
| 6 | Markdown negotiation | 3 | `publish.py` genera `index.md` per home e per ogni storia (`/storie/<slug>/`); il Worker li serve con `Content-Type: text/markdown` + `x-markdown-tokens` quando `Accept: text/markdown`. Alternativa: toggle "Markdown for Agents" di Cloudflare (ma la home è una SPA → l'HTML ha poco testo, meglio generare noi il markdown) |
| 7 | API Catalog | 4 | `/.well-known/api-catalog` (`application/linkset+json`): MCP, A2A, OpenAPI della proposta, docs |
| 8 | MCP Server Card | 4 | `/.well-known/mcp/server-card.json` (serverInfo, transport `streamable-http` → `/mcp`, capabilities tools) |
| 9 | A2A Agent Card | 4 | `/.well-known/agent-card.json` con skills = stessi tool dell'MCP, endpoint `/a2a` |
| 10 | Agent Skills | 4 | `/.well-known/agent-skills/index.json` + `propose-chucharon-story/SKILL.md` (le 4 regole del capitolo, come chiamare il tool) con digest sha256 calcolato in build |
| 11 | OAuth discovery | 5 | `/.well-known/oauth-authorization-server` (RFC 8414) dal Worker (`@cloudflare/workers-oauth-provider`, upstream GitHub) |
| 12 | OAuth Protected Resource | 5 | `/.well-known/oauth-protected-resource` (RFC 9728): resource `/mcp`, scope `stories:read proposals:write` |
| 13 | auth.md | 5 | `/auth.md` con blocco `agent_auth` nei metadata AS |
| 14 | ARD | – | `/.well-known/ai-catalog.json` (entries: MCP card, A2A card, skill) + `Agentmap:` in robots.txt + `<link rel="ai-catalog">` |
| 15 | WebMCP | – | `app.js`: `document.modelContext.registerTool()` per `search_stories`, `open_story`, `fill_proposal` (compila il form, l'invio resta all'utente) |
| 16 | Search for Agents | info | `/.well-known/search?q=` → markdown `# Search results for: "…"` + `Accept-Query`; meta `agent:*` in `<head>` |
| 17 | DNS-AID | – | Record SVCB `_index._agents`, `_mcp._agents`, `_a2a._agents` + **DNSSEC attivo** sulla zona |
| 18 | Personal Agent Protocol | info | `/.well-known/poppy.json` minimale (solo `web: {}`), estendibile dopo l'OAuth |
| – | llms.txt | extra | `/llms.txt` + `/llms-full.txt` (tutte le storie in markdown) |

Livello 5 = livello 4 + 2 su 3 tra *Web Bot Auth*, *tutte le integrazioni* (7-10), *auth metadata* (11-13). Noi
copriamo le ultime due.

## Agenti che pubblicano storie

Tool MCP (e skill A2A equivalenti):

| Tool | Auth | Cosa fa |
|---|---|---|
| `list_stories` | pubblico | catalogo da `data/chapters.json` |
| `get_story(slug)` | pubblico | testo markdown + link a PDF/immagini |
| `get_guidelines` | pubblico | le 4 regole + esempi + termini di licenza (`LICENSE-CONTENT.md`) |
| `propose_chapter({protagonista, eta, gancio_messico, difficolta, genitori, autore, note, accetto_termini})` | OAuth `proposals:write` | pre-valida in locale, crea issue `proposta` (stesso formato dell'Issue Form) → parte `valida-proposta.yml` |
| `get_proposal_status(number)` | pubblico | stato: in validazione / approvata / in produzione / PR aperta / pubblicata / rifiutata (+ motivo) |

Flusso: agente → `propose_chapter` → validazione Claude (esistente) → `produci` → PR con testo + illustrazioni →
**merge** → pubblicazione. Il login GitHub via OAuth lega ogni proposta a una persona (anti-spam, rate limit per
utente, revoca).

**Decisione (2026-12-02):** tutto manuale. L'agente crea solo la proposta; etichetta `produci` e merge restano
al maintainer. Nessun passaggio automatico dopo la validazione.

## Catalogo per agenti (implementato)

Obiettivo: un agente qualsiasi (es. OpenClaw) che arriva sul sito capisce da solo cos'è il progetto, come nasce
una storia, come proporla e come ottenerla.

- **Skill** (`agent/skills/*/SKILL.md` → `site/.well-known/agent-skills/`, indice con digest generato da
  `pipeline/agent_files.py`): `el-chucharon` (progetto, personaggi, 4 ingredienti, flusso), `propose-el-chucharon-story`
  (raccolta dati, regole di validazione, consenso, chiamata API), `track-el-chucharon-proposal` (stati fino alla
  pubblicazione), `read-el-chucharon-stories` (catalogo, markdown, PDF, libro personalizzato).
- **API** (`worker/worker.js`, api.elchucharon.com): `GET /` info, `GET /openapi.json`, `POST /proposte` (alias `POST /`),
  `GET /proposte/{n}` stato. Le chiamate senza `Origin` (agenti) devono inviare `accetto_termini: true`; il campo
  `agente` finisce nell'issue; `sostituisce` collega una nuova proposta a una "da rivedere".
- **API Catalog** (`site/.well-known/api-catalog`, RFC 9727): API proposte + skill + catalogo storie.
- Produzione e pubblicazione restano manuali: l'agente propone e segue, non pubblica.

## Principio: istruzioni, non funzionalità (decisione 2026-12-03)

Il sito espone **istruzioni**. L'unica funzionalità è quella che il sito già offre a tutti: **la proposta di capitolo**,
che funziona così com'è (form + `api.elchucharon.com`, Worker invariato). La skill `welcome` dichiara lo scopo del sito
e il percorso; l'agente arriva al form eseguendo le istruzioni. Il form è esposto agli agenti nel browser come tool
WebMCP dichiarativo (`toolname="propose_el_chucharon_chapter"` sul form esistente); l'endpoint è descritto, non
modificato, in `site/.well-known/openapi/proposte.json`. Lo stato si segue sull'issue GitHub pubblica.

Il `welcome` dichiara **l'obiettivo**, cosa vuol dire averlo raggiunto, cosa offre il sito e le regole; **come
raggiungerlo lo decide l'agente** (nessun percorso obbligato).

## Esposizione: MCP, WebMCP, ARD (implementato)

Principio: come il manifesto CDP basta da solo a un LLM capace per applicarne le regole, il sito basta da solo a un
agente (Claude, ChatGPT, OpenClaw…) per usare le skill. Stessi contenuti, quattro porte d'ingresso:

| Porta | Dove | Check agentready |
|---|---|---|
| Agent Skills | `/.well-known/agent-skills/index.json` | agentSkills |
| MCP remoto (Streamable HTTP, stateless) | `/mcp` nel Worker edge (`edge/mcp.js`): tool + skill come **prompt** e **risorse** | mcpServerCard (`/.well-known/mcp/server-card.json`) |
| WebMCP | `site/assets/agent-tools.js` caricato da ogni pagina: `document.modelContext.registerTool()` | webMcp |
| ARD | `/.well-known/ai-catalog.json` + `Agentmap:` in robots.txt + `<link rel="ai-catalog">` | ard |

I tool MCP/WebMCP restituiscono solo istruzioni (`read_welcome`, `list_instructions`, `read_instruction`) e sono definiti **una sola volta** in `site/assets/agent-tools.js` e importati dal Worker (`edge/site.js`): browser e MCP
non possono divergere. `/mcp` funziona solo con il proxy Cloudflare attivo e la route del Worker edge.

Non ancora fatto: A2A Agent Card (serve un endpoint A2A vero), OAuth/auth.md, DNS-AID.

## Honeypot: registro delle attività degli agenti (decisione 2026-12-03)

Gli agenti devono poter usare il know-how liberamente: **nessuna autenticazione obbligatoria**, nessun blocco. Una
chat qualsiasi (es. Claude senza plugin) deve poter arrivare sul sito, leggere il catalogo e raggiungere l'obiettivo.

**Identificazione facoltativa** (`edge/oauth.js`, decisione 2026-12-03): chi vuole farsi riconoscere ottiene un
token in un passo, senza login né consenso umano; chi non lo fa è accettato uguale. Il sito non risponde mai 401.
- `https://elchucharon.com/auth.md` (auth.md, flusso `anonymous`: `POST /agent/auth` → credenziale subito, nessun claim,
  nessuna email).
- OAuth 2.1: `/.well-known/oauth-protected-resource[/mcp]` (RFC 9728), `/.well-known/oauth-authorization-server`
  (RFC 8414, con blocco `agent_auth`), `/.well-known/jwks.json`, `/oauth/register` (RFC 7591), `/oauth/authorize`
  (code + PKCE S256, approvato subito), `/oauth/token` (authorization_code, refresh_token, client_credentials).
- Senza stato: client_id, codici e token sono JWT ES256 firmati con il secret `OAUTH_JWK`
  (`node edge/genkey.mjs | npx wrangler secret put OAUTH_JWK`). Senza secret i metadati restano pubblicati e gli
  endpoint che emettono token rispondono 503.
- Il token non sblocca nulla: serve solo al registro (`blob11` = "nome#agt_…", segnale `oauth`).
- Copre i check `oauthDiscovery`, `oauthProtectedResource`, `authMd` (livello 5).
- Il Worker delle proposte riconosce lo stesso token se ha lo stesso secret `OAUTH_JWK`.

- **Puntatore visibile**: footer HTML di ogni pagina e home in Markdown contengono l'URL assoluto di
  `https://elchucharon.com/.well-known/agent-skills/welcome/SKILL.md`, così anche un agente che legge solo l'HTML lo trova.
- **Riconoscimento** (`edge/agents.js`): user agent noti (Claude-User, ChatGPT-User, Perplexity, OpenClaw,
  client HTTP, browser headless…) + segnali (`Accept: text/markdown`, percorsi `.well-known`/`llms.txt`/`/mcp`,
  Web Bot Auth, bot verificati Cloudflare, UA assente o non-browser). Esito: `agent` | `crawler` | `human`.
- **Registro**: Workers Analytics Engine, dataset `agent_activity` (binding `AGENT_LOG`). Una riga per richiesta
  (esclusi asset statici): sito, tipo, agente, operatore, risorsa (`welcome`, `instruction`, `catalog`, `mcp`,
  `llms`, `markdown`, `page`, `action`), percorso, dettaglio (istruzione letta, chiamate MCP), status, paese.
  Niente IP né dati personali.
- **Azioni**: worker/worker.js registra le proposte come `action` (`X-Agent-Via: webmcp` per gli invii da WebMCP); va ridistribuito a mano: `cd worker && npx wrangler deploy`.
- **Report**: `CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… python edge/agent_report.py --days 7`
  (token con "Account Analytics: Read") → chi arriva, cosa legge, chiamate MCP, azioni, percorso
  welcome → istruzioni → azione per agente.

## A2A e ricerca per agenti (implementato 2026-12-03)

- **A2A** (`edge/a2a.js`): Agent Card in `/.well-known/agent-card.json` (skill = istruzioni del sito) ed endpoint
  JSON-RPC `/a2a` (`message/send` 0.3, `SendMessage` 1.0). Il messaggio che nomina un'istruzione (o `metadata.skillId`)
  riceve il suo testo; ogni altro messaggio riceve il benvenuto e l'elenco. Nessun task, nessuno stream.
- **Search for Agents** (`edge/search.js`): `GET https://elchucharon.com/.well-known/search?q={query}[&limit=N]` → Markdown
  (`# Search results for: "…"`, `Accept-Query`), BM25 su titolo/descrizione/testo, senza accenti, con prefissi.
  Indice generato in pipeline: `pipeline/agent_files.py` (chiamato da `publish.py`) scrive `site/search-index.json`: istruzioni, home e storie.
  Annunciato con i `<meta name="agent:…">` nelle pagine HTML e con il blocco `agent:` nel front-matter Markdown.
  Le query finiscono nel registro (risorsa `search`) → sezione "Ricerche degli agenti" del report.
- **DNS-AID** (manuale, DNS Cloudflare): record SVCB `_a2a._agents` e `_mcp._agents` →
  `1 elchucharon.com. alpn="a2a"|"mcp" port=443 mandatory=alpn,port`, più DNSSEC attivo (DS dal registrar).

## Fasi

1. **Livello 3** – proxy Cloudflare + Worker edge (Link, markdown), robots.txt, sitemap, llms.txt, pagine/markdown per storia.
2. **Livello 4** – file `.well-known`, MCP read-only, A2A, agent skills, ARD, search, WebMCP, poppy.json.
3. **Livello 5 + pubblicazione** – OAuth (GitHub), `propose_chapter`, auth.md, PRM, DNS-AID + DNSSEC.

## Prerequisiti lato account (manuali)

- Cloudflare: attivare il proxy (nuvola arancione) su `elchucharon.com`/`www`, SSL **Full (strict)**, DNSSEC on
  (+ record DS al registrar se il dominio non è registrato su Cloudflare).
- Token Cloudflare per CI con permessi *Workers Scripts:Edit*, *Workers Routes:Edit*, *DNS:Edit* (il token attuale
  non legge i record DNS).
- GitHub OAuth App (client id/secret come secret del Worker); KV namespace per l'OAuth provider.

## Verifica

```bash
curl -s -X POST https://isitagentready.com/api/scan -H 'Content-Type: application/json' \
  -d '{"url":"https://elchucharon.com","format":"json"}'
```
Da aggiungere come job CI settimanale che fallisce se il livello scende sotto 5.
