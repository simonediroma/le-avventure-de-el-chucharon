/**
 * Identificazione OPZIONALE degli agenti: OAuth 2.1 + auth.md (flusso "anonymous").
 *
 * Principio: il know-how è libero. Nessuna risorsa richiede un token e il sito non risponde mai 401.
 * Un agente che vuole farsi riconoscere ottiene un token in un passo, senza login né consenso umano;
 * se lo manda (Authorization: Bearer) il registro sa chi è. Chi non lo manda è accettato uguale.
 *
 * Senza stato: niente database. client_id, codici e token sono JWT ES256 firmati con la chiave privata
 * nel secret OAUTH_JWK (JWK P-256 con "d"); la chiave pubblica è in /.well-known/jwks.json.
 * Senza il secret i metadati restano pubblicati ma gli endpoint che emettono token rispondono 503.
 *
 * Endpoint:
 *   GET  /.well-known/oauth-protected-resource[/mcp]   RFC 9728
 *   GET  /.well-known/oauth-authorization-server       RFC 8414 (+ blocco agent_auth di auth.md)
 *   GET  /.well-known/jwks.json
 *   POST /oauth/register                                RFC 7591, registrazione dinamica
 *   GET  /oauth/authorize                               authorization code + PKCE S256, approvato subito
 *   POST /oauth/token                                   authorization_code | refresh_token | client_credentials
 *   POST /agent/auth                                    auth.md: {"type":"anonymous"} → credential
 *   POST /agent/auth/claim                              auth.md: nessun claim necessario (non raccoglie email)
 */
const enc = new TextEncoder();
const SCOPE = "read";
const AT_TTL = 3600, RT_TTL = 30 * 86400, CODE_TTL = 120, ANON_TTL = 30 * 86400;

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uJson = (o) => b64u(enc.encode(JSON.stringify(o)));
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const sha256 = async (s) => b64u(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const now = () => Math.floor(Date.now() / 1000);
const rand = (n = 12) => b64u(crypto.getRandomValues(new Uint8Array(n)));

let cached;
async function keys(env) {
  if (cached && cached.src === env.OAUTH_JWK) return cached;
  if (!env.OAUTH_JWK) return null;
  const { kty, crv, x, y, d } = JSON.parse(env.OAUTH_JWK);
  const alg = { name: "ECDSA", namedCurve: "P-256" };
  const kid = (await sha256(JSON.stringify({ crv, kty, x, y }))).slice(0, 16);
  cached = {
    src: env.OAUTH_JWK, kid,
    priv: await crypto.subtle.importKey("jwk", { kty, crv, x, y, d }, alg, false, ["sign"]),
    pub: await crypto.subtle.importKey("jwk", { kty, crv, x, y }, alg, false, ["verify"]),
    jwk: { kty, crv, x, y, kid, alg: "ES256", use: "sig" },
    hmac: await crypto.subtle.importKey("raw", unb64u(await sha256("client-secret:" + d)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
  };
  return cached;
}

async function sign(k, typ, claims) {
  const head = b64uJson({ alg: "ES256", typ, kid: k.kid });
  const body = b64uJson(claims);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.priv, enc.encode(head + "." + body));
  return `${head}.${body}.${b64u(sig)}`;
}

/** Verifica un JWT emesso da qui. Ritorna i claim o null. */
async function verify(k, token, typ) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(unb64u(parts[0])));
    if (head.alg !== "ES256" || head.kid !== k.kid || (typ && head.typ !== typ)) return null;
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k.pub, unb64u(parts[2]), enc.encode(parts[0] + "." + parts[1]));
    if (!ok) return null;
    const c = JSON.parse(new TextDecoder().decode(unb64u(parts[1])));
    return c.exp && c.exp < now() ? null : c;
  } catch { return null; }
}

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" };
const json = (body, status = 200, extra = {}) => Response.json(body, { status, headers: { ...cors, "Cache-Control": "no-store", ...extra } });
const oerr = (error, description, status = 400) => json({ error, error_description: description }, status);
const clean = (s, n = 60) => String(s || "").replace(/[^\w .@:/+-]/g, "").trim().slice(0, n);

export function metadata(base, siteName) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    jwks_uri: `${base}/.well-known/jwks.json`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token", "client_credentials"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: [SCOPE],
    service_documentation: `${base}/auth.md`,
    op_policy_uri: `${base}/auth.md`,
    agent_auth: {
      skill: `${base}/auth.md`,
      register_uri: `${base}/agent/auth`,
      claim_uri: `${base}/agent/auth/claim`,
      identity_types_supported: ["anonymous"],
      anonymous: { credential_types_supported: ["access_token"] },
      required: false,
      note: `Optional. Everything on ${siteName} works without a credential; a credential only tells the site which agent you are.`,
    },
  };
}

function protectedResource(base, path, siteName) {
  return {
    resource: base + (path || "/"),
    resource_name: siteName,
    authorization_servers: [base],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_documentation: `${base}/auth.md`,
    authentication_required: false,
  };
}

async function body(req) {
  const t = req.headers.get("Content-Type") || "";
  try {
    if (t.includes("application/json")) return await req.json();
    return Object.fromEntries(new URLSearchParams(await req.text()));
  } catch { return {}; }
}

async function issue(k, base, client, refresh = true) {
  const t = now();
  const claims = { iss: base, aud: base, sub: client.sub, name: client.name, scope: SCOPE, iat: t };
  const out = {
    access_token: await sign(k, "at+jwt", { ...claims, exp: t + AT_TTL, jti: rand(8) }),
    token_type: "Bearer", expires_in: AT_TTL, scope: SCOPE,
  };
  if (refresh) out.refresh_token = await sign(k, "rt+jwt", { ...claims, exp: t + RT_TTL, jti: rand(8) });
  return out;
}

/**
 * Gestisce i percorsi OAuth/auth.md. Ritorna [Response, dettaglio per il registro] oppure null
 * se il percorso non è suo.
 */
export async function handleOAuth(req, url, env, siteName) {
  const base = (env.BASE || url.origin).replace(/\/$/, "");
  const p = url.pathname;
  const mine = p.startsWith("/.well-known/oauth-") || p === "/.well-known/jwks.json" || p.startsWith("/oauth/") || p.startsWith("/agent/auth");
  if (!mine) return null;
  if (req.method === "OPTIONS") return [new Response(null, { status: 204, headers: cors }), "preflight"];

  const m = p.match(/^\/\.well-known\/oauth-protected-resource(\/.*)?$/);
  if (m) return [json(protectedResource(base, m[1], siteName), 200, { "Cache-Control": "public, max-age=3600" }), "protected-resource"];
  if (p === "/.well-known/oauth-authorization-server") return [json(metadata(base, siteName), 200, { "Cache-Control": "public, max-age=3600" }), "authorization-server"];

  const k = await keys(env);
  if (p === "/.well-known/jwks.json") return [json({ keys: k ? [k.jwk] : [] }, 200, { "Cache-Control": "public, max-age=3600" }), "jwks"];
  if (!k) return [oerr("temporarily_unavailable", "Identification is not configured yet. Nothing on this site needs it: go on without a credential.", 503), "no-key"];

  // RFC 7591: registrazione dinamica. client_id = JWT firmato con nome e redirect_uris (nessun archivio).
  if (p === "/oauth/register" && req.method === "POST") {
    const b = await body(req);
    const redirects = (Array.isArray(b.redirect_uris) ? b.redirect_uris : []).map(String).slice(0, 10);
    if (redirects.some((r) => { try { const u = new URL(r); return u.protocol === "http:" && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname); } catch { return true; } }))
      return [oerr("invalid_redirect_uri", "redirect_uris must be https (or http on localhost)"), "register:bad-redirect"];
    const name = clean(b.client_name || b.software_id) || "unnamed-agent";
    const method = ["none", "client_secret_post", "client_secret_basic"].includes(b.token_endpoint_auth_method) ? b.token_endpoint_auth_method : (redirects.length ? "none" : "client_secret_post");
    const sub = "agt_" + rand(9);
    const client_id = await sign(k, "client+jwt", { iss: base, sub, name, r: redirects, iat: now() });
    const out = { client_id, client_id_issued_at: now(), client_name: name, redirect_uris: redirects,
      grant_types: redirects.length ? ["authorization_code", "refresh_token"] : ["client_credentials"],
      response_types: redirects.length ? ["code"] : [], token_endpoint_auth_method: method, scope: SCOPE };
    if (method !== "none") Object.assign(out, { client_secret: b64u(await crypto.subtle.sign("HMAC", k.hmac, enc.encode(client_id))), client_secret_expires_at: 0 });
    return [json(out, 201), "register:" + name];
  }

  // Authorization code + PKCE: approvato subito, nessuna pagina di login o consenso.
  if (p === "/oauth/authorize" && req.method === "GET") {
    const q = url.searchParams;
    const client = await verify(k, q.get("client_id"), "client+jwt");
    if (!client) return [oerr("invalid_client", "Unknown client_id: register at /oauth/register"), "authorize:bad-client"];
    const redirect = q.get("redirect_uri") || (client.r.length === 1 ? client.r[0] : "");
    if (!client.r.includes(redirect)) return [oerr("invalid_request", "redirect_uri not registered for this client"), "authorize:bad-redirect"];
    const back = new URL(redirect);
    const state = q.get("state");
    if (state) back.searchParams.set("state", state);
    back.searchParams.set("iss", base);
    if (q.get("response_type") !== "code" || !q.get("code_challenge") || (q.get("code_challenge_method") || "S256") !== "S256") {
      back.searchParams.set("error", "invalid_request");
      back.searchParams.set("error_description", "response_type=code with PKCE S256 is required");
      return [Response.redirect(back.href, 302), "authorize:bad-request"];
    }
    back.searchParams.set("code", await sign(k, "code+jwt", { iss: base, sub: client.sub, name: client.name, ch: await sha256(q.get("client_id")),
      ru: redirect, cc: q.get("code_challenge"), exp: now() + CODE_TTL }));
    return [Response.redirect(back.href, 302), "authorize:" + client.name];
  }

  if (p === "/oauth/token" && req.method === "POST") {
    const b = await body(req);
    let id = b.client_id, secret = b.client_secret;
    const basic = (req.headers.get("Authorization") || "").match(/^Basic\s+(.+)$/i);
    if (basic) { try { [id, secret] = atob(basic[1]).split(":").map(decodeURIComponent); } catch { /* ignorato */ } }

    if (b.grant_type === "authorization_code") {
      const code = await verify(k, b.code, "code+jwt");
      if (!code || code.ch !== (await sha256(id || "")) || (b.redirect_uri && b.redirect_uri !== code.ru)) return [oerr("invalid_grant", "Invalid or expired code"), "token:bad-code"];
      if ((await sha256(b.code_verifier || "")) !== code.cc) return [oerr("invalid_grant", "PKCE verification failed"), "token:bad-pkce"];
      return [json(await issue(k, base, code)), "token:code:" + code.name];
    }
    if (b.grant_type === "refresh_token") {
      const rt = await verify(k, b.refresh_token, "rt+jwt");
      if (!rt) return [oerr("invalid_grant", "Invalid or expired refresh_token"), "token:bad-refresh"];
      return [json(await issue(k, base, rt)), "token:refresh:" + rt.name];
    }
    if (b.grant_type === "client_credentials") {
      const client = await verify(k, id, "client+jwt");
      const expected = client && b64u(await crypto.subtle.sign("HMAC", k.hmac, enc.encode(id)));
      if (!client || secret !== expected) return [oerr("invalid_client", "Invalid client credentials", 401), "token:bad-client"];
      return [json(await issue(k, base, client, false)), "token:client:" + client.name];
    }
    return [oerr("unsupported_grant_type", "Use authorization_code, refresh_token or client_credentials"), "token:bad-grant"];
  }

  // auth.md, flusso anonymous: un passo, credenziale subito.
  if (p === "/agent/auth" && req.method === "POST") {
    const b = await body(req);
    if (b.type && b.type !== "anonymous")
      return [json({ error: "unsupported_identity_type", error_description: "Only anonymous registration is supported", identity_types_supported: ["anonymous"] }, 400), "agent-auth:" + clean(b.type, 30)];
    const name = clean(b.agent_name || b.client_name || b.name) || "anonymous-agent";
    const sub = "agt_" + rand(9);
    const exp = now() + ANON_TTL;
    return [json({
      registration_id: "reg_" + sub.slice(4),
      registration_type: "anonymous",
      credential_type: "access_token",
      credential: await sign(k, "at+jwt", { iss: base, aud: base, sub, name, scope: SCOPE, iat: now(), exp, jti: rand(8) }),
      credential_expires: new Date(exp * 1000).toISOString(),
      scopes: [SCOPE],
      post_claim_scopes: [SCOPE],
      claim_url: `${base}/agent/auth/claim`,
      note: "Send it as Authorization: Bearer <credential>. Optional: it unlocks nothing, it only tells the site which agent you are. No claim is needed.",
    }), "agent-auth:" + name];
  }
  if (p.startsWith("/agent/auth/claim") && req.method === "POST")
    return [json({ status: "not_required", message: "Nothing to claim: credentials here grant no extra access, and no email is collected." }), "agent-auth:claim"];

  return [oerr("invalid_request", "Unsupported method or path", 405), "unsupported"];
}

/**
 * Chi si è identificato? Legge Authorization: Bearer (token di /oauth/token o di /agent/auth).
 * { client: "nome#agt_…", signal: "oauth" | "oauth-invalid" | "" }. Non blocca mai.
 */
export async function identify(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer\s+(\S+)$/i);
  if (!m) return { client: "", signal: "" };
  const k = await keys(env).catch(() => null);
  const c = k && (await verify(k, m[1], "at+jwt"));
  return c ? { client: `${c.name}#${c.sub}`, signal: "oauth" } : { client: "", signal: "oauth-invalid" };
}
