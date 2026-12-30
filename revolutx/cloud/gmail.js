// The sender authorizes this client once. Customer logins never request Gmail access.
import { digest, googleIdentity, random } from "./identity.js";
import { logoPng } from "./mail-logo.js";
import { workerOrigin } from "../js/service-config.js";

const sender = "revolutx.ai@gmail.com";
const callback = workerOrigin + "/api/gmail/callback";
const permission = "https://www.googleapis.com/auth/gmail.send";
const encoder = new TextEncoder();
const base64 = data => btoa(String.fromCharCode(...new Uint8Array(data)));
const base64url = data => base64(data).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const cookie = "__Host-rx-gmail";
const valid = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const configured = env => Boolean(env.ACCOUNTS && env.GMAIL_CLIENT_ID &&
  env.GMAIL_CLIENT_ID !== env.GOOGLE_CLIENT_ID && env.GMAIL_CLIENT_SECRET?.length >= 16);
const useGoogle = env => Boolean(env.GMAIL_CLIENT_ID || env.GMAIL_CLIENT_SECRET);

// Only this named Durable Object stores the sealed grant or sends through Gmail.
// No public route accepts a recipient, message, refresh token or arbitrary URL.
function internal(env, action, body) {
  const service = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("gmail:official:v1"));
  return service.fetch("https://account.internal/gmail/" + action, {
    method: "POST", body: JSON.stringify(body),
  });
}
export async function mailReady(env) {
  if (!useGoogle(env)) return Boolean(env.RESEND_API_KEY && env.RECOVERY_FROM);
  if (!configured(env)) return false;
  try {
    return (await internal(env, "ready")).status === 204;
  } catch {
    return false;
  }
}
export async function sendMail(env, email, subject, text, html, logoId) {
  // Send to exactly one address. Never interpret a list or a display name as an address.
  if (typeof email !== "string" || email.length > 254 ||
      !/^[a-z0-9!#$%&'*+/=?^_{}|~-]+(?:\.[a-z0-9!#$%&'*+/=?^_{}|~-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email))
    throw Error("mail");
  if (logoId !== undefined && (!/^[a-f0-9-]{36}@pyyrho\.github\.io$/.test(logoId) ||
      !html?.includes('src="cid:' + logoId + '"'))) throw Error("mail");
  const result = useGoogle(env)
    ? await internal(env, "send", { email, subject, text, html, logoId })
    : await fetch("https://api.resend.com/emails", {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(8000),
        headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: env.RECOVERY_FROM, to: [email], reply_to: sender, subject, text, html,
          ...(logoId ? { attachments: [{
            filename: "revolutx.png", content: logoPng, content_type: "image/png", content_id: logoId,
          }] } : {}),
        }),
      });
  if (!result.ok) throw Error("mail");
}

const wrap = encoded => encoded.match(/.{1,76}/g)?.join("\r\n") || "";

function message(email, subject, text, html, logoId) {
  const boundary = "rx_" + crypto.randomUUID();
  const part = (type, value) => [
    "Content-Type: text/" + type + "; charset=UTF-8",
    "Content-Transfer-Encoding: base64", "",
    wrap(base64(encoder.encode(value.replace(/\r?\n/g, "\r\n")))),
  ];
  // Keep text/plain as the first alternative. Only the HTML part references the PNG.
  const related = "rx_img_" + crypto.randomUUID();
  const rich = () => !logoId ? part("html", html) : [
    'Content-Type: multipart/related; type="text/html";',
    ' boundary="' + related + '"', "",
    "--" + related, ...part("html", html),
    "--" + related,
    "Content-Type: image/png; name=\"revolutx.png\"",
    "X-Attachment-Id: " + logoId,
    "Content-ID: <" + logoId + ">",
    'Content-Disposition: inline; filename="revolutx.png"',
    "Content-Transfer-Encoding: base64", "",
    wrap(logoPng),
    "--" + related + "--",
  ];
  const mime = [
    "From: RevolutX <" + sender + ">",
    "To: <" + email + ">",
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"),
    "Message-ID: <" + crypto.randomUUID() + "@pyyrho.github.io>",
    "Auto-Submitted: auto-generated",
    "Subject: =?UTF-8?B?" + base64(encoder.encode(subject)) + "?=",
    "MIME-Version: 1.0",
    ...(html ? [
      'Content-Type: multipart/alternative; boundary="' + boundary + '"', "",
      "--" + boundary, ...part("plain", text),
      "--" + boundary, ...rich(),
      "--" + boundary + "--",
    ] : part("plain", text)),
    "",
  ].join("\r\n");
  return base64url(encoder.encode(mime));
}

async function token(env, params) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET, ...params,
    }),
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) {
    if (data.error === "invalid_client") throw Error("client");
    if (data.error === "invalid_grant") throw Error("revoked");
    throw Error("oauth");
  }
  // A refresh may omit scope if it is unchanged from the original grant.
  if ((params.grant_type === "authorization_code" || data.scope !== undefined) &&
      !data.scope?.split(" ").includes(permission)) throw Error("scope");
  return data;
}
async function grantKey(env) {
  const bytes = await crypto.subtle.digest("SHA-256",
    encoder.encode("rx-gmail-storage-v1:" + env.GMAIL_CLIENT_SECRET));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const params = (env, iv) => ({
  name: "AES-GCM", iv, additionalData: encoder.encode(sender + ":" + env.GMAIL_CLIENT_ID),
});
async function seal(env, refresh, expiry) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(params(env, iv), await grantKey(env), encoder.encode(refresh));
  return { iv, bytes, expiry };
}
async function unseal(env, grant) {
  if (!grant || grant.expiry <= Date.now()) throw Error("expired");
  const bytes = await crypto.subtle.decrypt(params(env, grant.iv), await grantKey(env), grant.bytes);
  return new TextDecoder().decode(bytes);
}
const result = status => new Response(null, { status });
const cacheAccess = (a, data) => {
  a.gmailAccess = { value: data.access_token, until: Date.now() + (Number(data.expires_in) - 90) * 1000 };
};

// Only fixed categories cross the internal boundary. Never forward the provider's
// response, the OAuth code, the identity token or the client credentials.
function failedGrant(reason) {
  return new Response(null, { status: 400, headers: { "X-RX-Gmail": reason } });
}
async function connectToken(env, fields) {
  try {
    return await token(env, fields);
  } catch (error) {
    if (error.message === "client") return failedGrant("client");
    if (error.message === "scope") return failedGrant("permission");
    if (error.message === "revoked" && fields.grant_type === "authorization_code")
      return failedGrant("code");
    return failedGrant(fields.grant_type === "refresh_token" ? "renew" : "exchange");
  }
}

// Invoked only through the internal namespace, serialized by RevolutxAccount.fetch.
export async function gmailAction(a, action, request) {
  const { env, ctx: { storage } } = a;
  if (!configured(env)) return result(503);
  if (action === "connect") {
    const { code, verifier, nonce } = await request.json();
    const data = await connectToken(env, {
      grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: callback,
    });
    if (data instanceof Response) return data;
    const owner = await googleIdentity(data.id_token, env.GMAIL_CLIENT_ID, nonce).catch(() => null);
    if (!owner) return failedGrant("identity");
    if (owner.email.toLowerCase() !== sender || owner.issuedAt * 1000 < Date.now() - 600000)
      return result(403);
    if (!data.refresh_token) return failedGrant("offline");
    const expiry = data.refresh_token_expires_in
      ? Date.now() + Number(data.refresh_token_expires_in) * 1000 : Number.MAX_SAFE_INTEGER;
    // Verify offline access before enabling login. A failed reconnect leaves the prior grant intact.
    const fresh = await connectToken(env, { grant_type: "refresh_token", refresh_token: data.refresh_token });
    if (fresh instanceof Response) return fresh;
    try {
      await storage.put("gmailGrant", await seal(env, fresh.refresh_token || data.refresh_token, expiry));
    } catch {
      return failedGrant("storage");
    }
    cacheAccess(a, fresh);
    return result(204);
  }
  if (!["ready", "send"].includes(action)) return result(404);
  let refresh;
  const grant = await storage.get("gmailGrant");
  try {
    refresh = await unseal(env, grant);
  } catch {
    return result(503);
  }
  if (action === "ready") return result(204);
  const { email, subject, text, html, logoId } = await request.json();
  const raw = message(email, subject, text, html, logoId);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!(a.gmailAccess?.until > Date.now())) {
      try {
        const data = await token(env, { grant_type: "refresh_token", refresh_token: refresh });
        if (data.refresh_token) {
          refresh = data.refresh_token;
          await storage.put("gmailGrant", await seal(env, refresh, grant.expiry));
        }
        cacheAccess(a, data);
      } catch (error) {
        if (error.message === "revoked" || error.message === "scope")
          await storage.delete("gmailGrant");
        return result(503);
      }
    }
    const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + a.gmailAccess.value, "Content-Type": "application/json" },
      body: JSON.stringify({ raw }),
    });
    await res.body?.cancel().catch(() => {});
    if (res.status !== 401) return result(res.ok ? 204 : 503);
    a.gmailAccess = null;
  }
  return result(503);
}

function setupPage(title, info, status = 200, connect = false) {
  const html = '<!doctype html><html lang="pt-BR"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>RevolutX · Gmail</title>' +
    '<style>body{margin:0;background:#0e0e13;color:#fafaff;font:1rem/1.55 system-ui}' +
    'main{max-width:30rem;margin:12vh auto;padding:1.6rem}header{color:#bcb5ff;font-weight:700}' +
    'h1{line-height:1.18;font-size:1.7rem}p{color:#d5d5e0}a{color:#ccc6ff}' +
    'button{font:inherit;font-weight:600;color:#19162c;background:#ccc6ff;border:0;' +
    'border-radius:1rem;padding:.8rem 1.2rem;cursor:pointer}</style><main><header>RevolutX</header>' +
    '<h1>' + title + '</h1><p>' + info + '</p>' +
    (connect ? '<form method="post" action="/api/gmail/connect"><button>Autorizar no Google</button></form>' : '') +
    '</main></html>';
  return new Response(html, { status, headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
    // A form navigation under no-referrer sends Origin: null, even to this Worker.
    // Preserve the origin only for our own POST. The redirect and callback stay private.
    "Referrer-Policy": connect ? "same-origin" : "no-referrer",
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://accounts.google.com",
    "Set-Cookie": cookie + "=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax",
  } });
}
const tryAgain = '<a href="/api/gmail/connect">Voltar à autorização</a>';
const issues = {
  client: "O Google não reconheceu as credenciais de envio. Confira se o ID e o segredo salvos na Cloudflare pertencem ao mesmo cliente OAuth.",
  code: "O Google não aceitou o código de autorização. Inicie uma nova conexão sem recarregar a página de retorno.",
  permission: "Faltou permitir o envio de e-mails. Ao conectar o Gmail oficial, marque a opção de enviar e-mails em seu nome.",
  exchange: "O servidor não conseguiu trocar o código de autorização com o Google. Tente novamente em instantes.",
  identity: "Não foi possível validar a identidade da conta Google. Inicie a conexão novamente com o Gmail oficial.",
  offline: "O Google não concedeu acesso para envio em segundo plano. Autorize novamente o Gmail oficial.",
  renew: "Não foi possível renovar o acesso ao Gmail. Tente conectar a conta novamente.",
  storage: "O servidor não conseguiu salvar a autorização do Gmail. Tente novamente em instantes.",
  callback: "O Google não retornou um código de autorização válido. Inicie a conexão novamente.",
  service: "O serviço de conexão do RevolutX está indisponível. Tente novamente em instantes.",
};
function denied(reason) {
  const issue = Object.hasOwn(issues, reason) ? reason : "service";
  return setupPage("Autorização não concluída", issues[issue] +
    " <small>(GMAIL-" + issue.toUpperCase() + ")</small></p><p>" + tryAgain, 400);
}

// The OAuth verifier never leaves the browser's HttpOnly cookie except over TLS
// to this origin and, in the back-channel token request, to Google.
export async function gmailSetup(request, env) {
  const url = new URL(request.url);
  const connect = url.pathname === "/api/gmail/connect";
  if (url.origin !== workerOrigin || (!connect && url.href.split("?")[0] !== callback))
    return result(404);
  if (!["GET", "POST"].includes(request.method) || (!connect && request.method !== "GET"))
    return result(405);
  if (!configured(env))
    return setupPage("Configuração pendente", "Cadastre o cliente de envio do Gmail no servidor do RevolutX antes de autorizar o remetente.", 503);
  if (connect && request.method === "GET")
    return setupPage("Conectar o Gmail do RevolutX",
      "Use a conta <strong>" + sender + "</strong> para autorizar o envio de códigos de entrada e recuperação. O RevolutX confirma o endereço e solicita permissão para enviar mensagens, sem ler a caixa de entrada. A autorização permanece no servidor e pode ser revogada na sua Conta Google.", 200, true);
  if (!(await env.LIMITER.limit({ key: "gmail:" + (request.headers.get("CF-Connecting-IP") || "unknown") })).success)
    return setupPage("Aguarde um instante", "Tente novamente em um minuto.", 429);
  if (connect) {
    if (request.headers.get("Origin") !== workerOrigin)
      return setupPage("Não foi possível confirmar a origem",
        "Abra esta página diretamente no Chrome ou no Safari e toque em Autorizar no Google. " + tryAgain, 403);
    const verifier = random();
    const challenge = base64url(await crypto.subtle.digest("SHA-256", encoder.encode(verifier)));
    const query = new URLSearchParams({
      client_id: env.GMAIL_CLIENT_ID, redirect_uri: callback, response_type: "code",
      access_type: "offline", prompt: "consent", login_hint: sender,
      scope: "openid email " + permission, nonce: await digest("nonce:" + verifier),
      state: await digest("state:" + verifier), code_challenge: challenge, code_challenge_method: "S256",
    });
    return new Response(null, { status: 303, headers: {
      Location: "https://accounts.google.com/o/oauth2/v2/auth?" + query,
      "Set-Cookie": cookie + "=" + verifier + "; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax",
      "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    } });
  }
  const verifier = (request.headers.get("Cookie") || "").split(/;\s*/)
    .find(x => x.startsWith(cookie + "="))?.slice(cookie.length + 1);
  const code = url.searchParams.get("code");
  if (!valid(verifier) || url.searchParams.get("state") !== await digest("state:" + verifier))
    return setupPage("Sessão de autorização inválida",
      "Recomece no mesmo navegador, com os cookies ativados, e conclua em até 10 minutos. " + tryAgain, 400);
  if (url.searchParams.get("error") === "access_denied")
    return setupPage("O Google não concedeu a permissão",
      "Use " + sender + " e permita o envio de e-mails. Se o projeto estiver em teste, confira se esse endereço consta nos usuários de teste do cliente de envio. " + tryAgain, 400);
  if (url.searchParams.has("error") || !code || code.length > 4096) return denied("callback");
  try {
    const response = await internal(env, "connect", { code, verifier, nonce: await digest("nonce:" + verifier) });
    if (response.status === 403)
      return setupPage("Conta diferente", "Selecione " + sender + " para continuar. " + tryAgain, 403);
    if (response.status !== 204) return denied(response.headers.get("X-RX-Gmail"));
    return setupPage("Gmail conectado", "O envio de códigos foi autorizado. Reabra o RevolutX e teste a entrada com um e-mail já cadastrado.");
  } catch {
    return denied("service");
  }
}
