import { passkeyLogin } from "./passkeys.js";
import { illustration } from "./illustration.js";
import { publicCatalogs, searchCatalog, verifyCommunity } from "./catalogs.js";
import { research } from "./search.js";
import { routeSearch, searchQuery } from "../js/research.js";
import { exchangeAndroid } from "./android-login.js";
import { modeKey, toneKey } from "../js/response-options.js";
import { availableTools } from "./capabilities.js";
import { configured, routing, verifyProviders } from "./providers.js";
import { digest, googleIdentity } from "./identity.js";
import { sandboxReady, verifyCheckout } from "./security.js";
import { mailReady, gmailSetup } from "./gmail.js";
import { ServiceError, canBill } from "./billing.js";
import { errorReply } from "./account.js";
export { RevolutxAccount } from "./account.js";

import { validAudio, validateFiles, chatLimit } from "./uploads.js";
import { audioTypes, uuidPattern } from "./media.js";
import { discoverCloudflareAccounts } from "./images.js";
import { googleImages } from "./art-direction.js";
import { plans } from "../js/plan-catalog.js";

// Read configuration only. Never disclose credentials, identifiers or pool size.
function imageDiagnostics(env) {
  const accounts = discoverCloudflareAccounts(env);
  return {
    imageRotationConfigured: !googleImages(env) &&
      new Set(accounts.map(item => item.account.toLowerCase())).size > 1 &&
      new Set(accounts.map(item => item.token)).size > 1,
    dailyImages: Object.fromEntries(Object.entries(plans).map(([tier, plan]) => [tier, plan.image])),
  };
}
async function identity(request) {
  const token = request.headers.get("Authorization") || "";
  if (!/^Bearer [^\s]{8,8192}$/.test(token))
    throw new ServiceError(
      401,
      "login",
      "Entre na sua conta para usar o plano.",
    );
  const res = await fetch("https://api.puter.com/whoami", {
    headers: { Authorization: token },
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
  });
  if (res.status === 401 || res.status === 403)
    throw new ServiceError(401, "login", "Entre novamente para continuar.");
  if (!res.ok)
    throw new ServiceError(
      503,
      "identity",
      "Não foi possível confirmar a conta agora.",
    );
  const user = await res.json();
  if (
    user.is_temp === true ||
    typeof user.uuid !== "string" ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(user.uuid)
  )
    throw new ServiceError(401, "login", "A conta não pôde ser confirmada.");
  return user.uuid.toLowerCase();
}
async function limitedBody(request, max) {
  if (!request.body) throw new ServiceError(400, "empty", "Pedido vazio.");
  const reader = request.body.getReader(),
    chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new ServiceError(
        413,
        "large",
        "A mensagem excede o limite de tamanho.",
      );
    }
    chunks.push(value);
  }
  return new Blob(chunks);
}
async function chatBody(request) {
  if (
    !request.body ||
    !request.headers.get("Content-Type")?.startsWith("application/json")
  )
    throw new ServiceError(415, "format", "Envie uma conversa em JSON.");
  let data;
  try {
    data = JSON.parse(await (await limitedBody(request, chatLimit)).text());
  } catch (e) {
    if (e instanceof ServiceError) throw e;
  }
  const messages = data?.messages;
  if (
    typeof data?.id!=="string" ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(data?.id || "") ||
    !Array.isArray(messages) ||
    messages.length < 2 ||
    messages.length > 200 ||
    messages[0]?.role !== "system" ||
    messages.at(-1)?.role !== "user" ||
    !messages.every(
      (m, i) =>
        typeof m?.content === "string" &&
        m.content.length > 0 &&
        (i === 0 || ["user", "assistant"].includes(m.role)),
    ) ||
    messages.reduce((n, m) => n + m.content.length, 0) > 96000
  )
    throw new ServiceError(
      400,
      "invalid",
      "Conversa inválida ou extensa demais.",
    );
  if (request.headers.get("X-RX-Temporary")==="1") {
    data.search="off";
    data.memoryEnabled=false;
  }
  return JSON.stringify({
    id: data.id,
    ...(data.files !== undefined ? { files: validateFiles(data.files) } : {}),
    ...(data.creation ? { creation: true } : {}),
    ...(typeof data.memoryEnabled === "boolean"
      ? { memoryEnabled: data.memoryEnabled }
      : {}),
    ...(data.effort ? { effort: modeKey(data.effort) } : {}),
    ...(data.tone ? { tone: toneKey(data.tone) } : {}),
    ...(["natural", "prose", "structured"].includes(data.format)
      ? { format: data.format }
      : {}),
    ...(["academic", "web", "community", "off", "auto"].includes(data.search)
      ? { search: data.search }
      : {}),
    messages: messages.map(({ role, content }) => ({ role, content })),
  });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (url.pathname.startsWith("/api/gmail/")) return gmailSetup(request, env);
    const origin = request.headers.get("Origin");
    const allowed = [
      url.origin,
      ...(env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()),
    ];
    const headers = {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
      "Strict-Transport-Security": "max-age=31536000",
      "X-Permitted-Cross-Domain-Policies": "none",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, X-Request-Id, X-Audio-Language, X-RX-Temporary",
      "Access-Control-Expose-Headers": "X-Revolutx-Plan",
    };
    let res;
    try {
      if (origin && !allowed.includes(origin))
        throw new ServiceError(403, "origin", "Origem inválida.");
      if (origin) headers["Access-Control-Allow-Origin"] = origin;
      if (request.method === "OPTIONS")
        return new Response(null, { status: 204, headers });
      const ready = Boolean(env.ACCOUNTS && routing(env, "essential").length);
      if (url.pathname === "/api/illustration" && request.method === "GET") {
        // No model or image-generation quota, and a separate limiter so
        // older messages loading pictures cannot starve a chat request.
        const key = "illustration:" + (request.headers.get("CF-Connecting-IP") || "unknown");
        if (!(await env.LIMITER.limit({key})).success)
          throw new ServiceError(429, "busy", "Aguarde um instante.");
        const photo = await illustration(url.searchParams.get("ref"), limitedBody).catch(() => null);
        res = photo ? Response.json(photo) : new Response(null, {status:204});
      } else if (url.pathname === "/api/status" && request.method === "GET") {
        const verify = url.searchParams.get("verify") === "1";
        const payments = url.searchParams.get("verify") === "payments";
        const search = url.searchParams.get("verify") === "search";
        const community = url.searchParams.get("verify") === "community";
        if (
          (verify || payments || search || community) &&
          !(
            await env.LIMITER.limit({
              key:
                "catalog:" +
                (request.headers.get("CF-Connecting-IP") || "unknown"),
            })
          ).success
        )
          throw new ServiceError(
            429,
            "busy",
            "Aguarde um instante para verificar novamente.",
          );
        const emailEnabled = await mailReady(env);
        res = Response.json({
          service: "revolutx-ai",
          version: 4,
          securityVersion: 2,
          passkeys: !!env.ACCOUNTS,
          temporaryChat: !!env.ACCOUNTS,
          releaseAlerts: true,
          ...(payments ? { payments: await verifyCheckout(env) } : {}),
          ...(verify ? { catalog: await verifyProviders(env), ...imageDiagnostics(env) } : {}),
          ...(community ? { community: await verifyCommunity() } : {}),
          // Configuration only. No search credits spent and no keys returned.
          ...(search
            ? {
                search: {
                  googleNews: true,
                  googleWebConfigured: configured(env).serper,
                },
              }
            : {}),
          googleClientId: env.GOOGLE_CLIENT_ID || "",
          ready,
          researchVersion: 6,
          projectReply: true,
          calendarVersion: 2,
          agentVersion: 2,
          androidLogin: Boolean(env.GOOGLE_CLIENT_ID && env.ACCOUNTS),
          tools: availableTools(env),
          recoveryEmail: emailEnabled,
          emailLogin: emailEnabled,
          sandbox: sandboxReady(env),
          billing: canBill(env),
          billingApex: canBill(env, "apex"),
        });
      } else {
        if (
          ![
            "/api/auth/passkey-options",
            "/api/auth/passkey",
            "/api/passkeys",
            "/api/auth/android-start",
            "/api/auth/android-finish",
            "/api/chat",
            "/api/project-reply",
            "/api/release-alerts",
            "/api/lookup",
            "/api/image",
            "/api/audio",
            "/api/account",
            "/api/owner-plan",
            "/api/security",
            "/api/sandbox",
            "/api/profile",
            "/api/checkout",
            "/api/auth/code-request",
            "/api/auth/code-login",
            "/api/auth/recover",
            "/api/auth/reset",
            "/api/auth/register",
            "/api/auth/login",
            "/api/auth/google",
            "/api/auth/logout",
            "/api/sync",
            "/api/video",
            "/api/portal",
          ].includes(url.pathname)
        )
          throw new ServiceError(404, "missing", "Rota indisponível.");
        const method =
          url.pathname === "/api/account" ||
          (url.pathname === "/api/profile" && request.method === "GET")
            ? "GET"
            : "POST";
        if (request.method !== method)
          throw new ServiceError(405, "method", "Método inválido.");
        if (
          method === "POST" &&
          request.body &&
          url.pathname !== "/api/audio" &&
          !/^application\/json(?:\s*;|$)/i.test(
            request.headers.get("Content-Type") || "",
          )
        )
          throw new ServiceError(415, "format", "Use o formato JSON.");
        if (!ready && url.pathname === "/api/chat")
          throw new ServiceError(
            503,
            "setup",
            "Este serviço está indisponível no momento.",
          );
        if (
          !(
            await env.LIMITER.limit({
              key: request.headers.get("CF-Connecting-IP") || "unknown",
            })
          ).success
        )
          throw new ServiceError(
            429,
            "busy",
            "Muitos pedidos em sequência. Aguarde um instante.",
          );
        if (url.pathname === "/api/auth/passkey-options" || url.pathname === "/api/auth/passkey") {
          const issue = url.pathname.endsWith("-options");
          const body = await limitedBody(request,issue ? 512 : 16000);
          const form = await body.text().then(JSON.parse).catch(()=>null);
          res = await passkeyLogin(env,form,issue);
        } else if (url.pathname === "/api/lookup") {
          // Public search is subject to the same request limiter. Never
          // attach user state or give this endpoint access to provider keys.
          const body = await limitedBody(request, 2048);
          const input = await body
            .text()
            .then(JSON.parse)
            .catch(() => null);
          const q =
            typeof input?.query === "string" ? searchQuery(input.query) : "";
          if (!q || routeSearch(q, "web") === "off")
            throw new ServiceError(400, "query", "Informe um assunto público.");
          const mode = input?.mode ?? "web";
          if (!["web", "academic", ...publicCatalogs].includes(mode))
            throw new ServiceError(
              400,
              "mode",
              "Selecione uma base de pesquisa.",
            );
          const sources = publicCatalogs.includes(mode)
            ? await searchCatalog(q, mode, AbortSignal.timeout(7000)).catch(
                () => [],
              )
            : await research(q, mode, "essential", {});
          res = Response.json({ mode, sources });
        } else if (
          url.pathname === "/api/auth/android-start" ||
          url.pathname === "/api/auth/android-finish"
        ) {
          let input;
          try {
            input = JSON.parse(
              await (await limitedBody(request, 16000)).text(),
            );
          } catch {
            throw new ServiceError(
              400,
              "invalid",
              "Dados de acesso inválidos.",
            );
          }
          res = await exchangeAndroid(
            env,
            input,
            url.pathname.endsWith("-start"),
          );
        } else {
          let owner,
            body,
            forwardHeaders = {};
          const path = url.pathname,
            authorization = request.headers.get("Authorization");
          if (
            [
              "/api/auth/code-request",
              "/api/auth/code-login",
              "/api/auth/recover",
              "/api/auth/reset",
              "/api/auth/register",
              "/api/auth/login",
              "/api/auth/google",
            ].includes(path)
          ) {
            let form;
            try {
              form = JSON.parse(
                await (await limitedBody(request, 16000)).text(),
              );
            } catch {
              throw new ServiceError(
                400,
                "invalid",
                "Dados de acesso inválidos.",
              );
            }
            let login;
            if (path.endsWith("/google")) {
              login = await googleIdentity(
                form?.credential,
                env.GOOGLE_CLIENT_ID,
              );
              login.email = login.email.trim().toLowerCase();
              if (form?.expectedEmail && form.expectedEmail !== login.email)
                throw new ServiceError(
                  400,
                  "email",
                  "Escolha a conta Google com o mesmo e-mail do seu perfil.",
                );
              login.googleLogin = true;
              login.linkPassword =
                typeof form?.linkPassword === "string"
                  ? form.linkPassword
                  : null;
              login.separate = form?.separate === true;
            } else {
              const email = String(form?.email || "")
                  .trim()
                  .toLowerCase(),
                byCode = path.endsWith('/code-request') || path.endsWith('/code-login'),
                password = byCode ? undefined : form?.password;
              if (
                email.length > 254 ||
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
                (!byCode && !path.endsWith("/recover") &&
                  (typeof password !== "string" ||
                    !password.length ||
                    password.length > 256 ||
                    (!path.endsWith("/login") && password.length < 10)))
              )
                throw new ServiceError(
                  400,
                  "invalid",
                  "Informe um e-mail válido. Para criar conta, use uma senha de 10 a 256 caracteres.",
                );
              login = {
                id: await digest("email:" + email),
                email,
                password,
                code: typeof form?.code === "string" ? form.code : "",
              };
              if (path.endsWith("/reset") && form?.credential) {
                const google = await googleIdentity(
                  form.credential,
                  env.GOOGLE_CLIENT_ID,
                );
                if (
                  !email.endsWith("@gmail.com") ||
                  google.email.trim().toLowerCase() !== email ||
                  google.issuedAt < Date.now() / 1000 - 300
                )
                  throw new ServiceError(
                    400,
                    "confirmation",
                    "Confirme o mesmo endereço Gmail ou use o código de recuperação.",
                  );
                login.gmailProof = google.id;
              }
            }
            owner = "native:" + login.id;
            body = JSON.stringify(login);
          } else if (authorization?.startsWith("Bearer rx1.")) {
            const match = /^Bearer rx1\.([0-9a-f]{64})\.([0-9a-f]{64})$/.exec(
              authorization,
            );
            if (!match)
              throw new ServiceError(
                401,
                "login",
                "Entre novamente para continuar.",
              );
            owner = "native:" + match[1];
            forwardHeaders["X-Session"] = match[2];
            forwardHeaders["X-Native-Id"] = match[1];
          } else if (
            path === "/api/chat" &&
            !authorization &&
            request.headers.get("CF-Connecting-IP")
          ) {
            forwardHeaders["X-RX-Guest"] = "1";
            owner =
              "guest:" +
              (await digest(request.headers.get("CF-Connecting-IP")));
          } else {
            if (
              path === "/api/passkeys" ||
              path === "/api/security" ||
              path === "/api/project-reply" ||
              path === "/api/release-alerts" ||
              path === "/api/sandbox" ||
              path === "/api/profile" ||
              path === "/api/owner-plan" ||
              path === "/api/sync" ||
              path === "/api/video" ||
              path.startsWith("/api/auth/")
            )
              throw new ServiceError(
                401,
                "login",
                "Entre na sua conta RevolutX.",
              );
            owner = "puter:" + (await identity(request));
          }
          if (path === "/api/passkeys") body=await limitedBody(request,32000);
          if (path === "/api/security") {
            let data;
            try {
              data = JSON.parse(
                await (await limitedBody(request, 16000)).text(),
              );
            } catch {
              throw new ServiceError(
                400,
                "invalid",
                "Confira os dados enviados.",
              );
            }
            const proof = data?.credential
              ? await googleIdentity(data.credential, env.GOOGLE_CLIENT_ID)
              : null;
            body = JSON.stringify({
              action: data?.action,
              password: data?.password,
              next: data?.next,
              confirmation: data?.confirmation,
              verified:
                !!proof &&
                owner === "native:" + proof.id &&
                Number(proof.issuedAt) >= Date.now() / 1000 - 300,
              accountId: owner.slice(7),
            });
          }
          if (path === "/api/sandbox") body = await limitedBody(request, 512);
          if (path === "/api/owner-plan")
            body = await limitedBody(request, 512);
          if (path === "/api/checkout") {
            let tier;
            if (request.body) {
              try {
                const pick = JSON.parse(
                  await (await limitedBody(request, 512)).text(),
                );
                if (Object.keys(pick).length !== 1) throw Error();
                tier = pick.tier;
              } catch {
                throw new ServiceError(
                  400,
                  "invalid",
                  "Escolha um plano válido.",
                );
              }
            }
            if (tier !== "prisma" && tier !== "apex")
              throw new ServiceError(
                400,
                "invalid",
                "Escolha um plano válido.",
              );
            body = JSON.stringify({ tier });
          }
          if (path === "/api/sync" || path === "/api/video")
            body = await limitedBody(
              request,
              path === "/api/sync" ? 550000 : 10000,
            );
          if (path === "/api/profile" && method === "POST")
            body = await limitedBody(request, 105000);
          if(path === "/api/release-alerts") body=await limitedBody(request,2400);
          if (url.pathname === "/api/chat") body = await chatBody(request);
          if (path === "/api/project-reply") {
            const input = await (
              await limitedBody(request, 192)
            )
              .text()
              .then(JSON.parse)
              .catch(() => null);
            if (typeof input?.id !== "string" || !uuidPattern.test(input.id))
              throw new ServiceError(400, "invalid", "Identificador inválido.");
            body = JSON.stringify({ id: input.id });
          }
          if (["/api/image", "/api/audio"].includes(url.pathname)) {
            const mediaId = request.headers.get("X-Request-Id") || "";
            if (!uuidPattern.test(mediaId))
              throw new ServiceError(400, "invalid", "Identificador inválido.");
            const type = request.headers.get("Content-Type")?.split(";")[0];
            if (
              url.pathname === "/api/audio"
                ? !Object.hasOwn(audioTypes, type)
                : type !== "application/json"
            )
              throw new ServiceError(415, "format", "Formato incompatível.");
            const blob = await limitedBody(
              request,
              url.pathname === "/api/audio" ? 6 * 1024 * 1024 : 1960000,
            );
            if (url.pathname === "/api/image") {
              try {
                const value = JSON.parse(await blob.text());
                if (typeof value?.prompt !== "string") throw Error();
                body = JSON.stringify({
                  prompt: value.prompt,
                  ...(value.references !== undefined
                    ? { references: value.references }
                    : {}),
                  ...(value.overlay === true ? { overlay: true } : {}),
                  context:
                    typeof value.context === "string"
                      ? value.context.slice(-1600)
                      : "",
                });
              } catch {
                throw new ServiceError(400, "invalid", "Descrição inválida.");
              }
            } else {
              if (!(await validAudio(type, blob)))
                throw new ServiceError(
                  415,
                  "format",
                  "O áudio não corresponde ao formato enviado.",
                );
              body = blob;
            }
            forwardHeaders = {
              ...forwardHeaders,
              "X-Request-Id": mediaId,
              "X-Audio-Language":
                request.headers.get("X-Audio-Language") === "auto"
                  ? "auto"
                  : "pt",
              "Content-Type": type,
            };
          }
          // Only permit the client to opt out of replay storage. Never accept
          // a client-supplied account, role, session or billing header.
          if (["/api/chat","/api/audio","/api/image"].includes(path) &&
              request.headers.get("X-RX-Temporary")==="1")
            forwardHeaders["X-RX-Temporary"]="1";
          const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName(owner));
          res = await stub.fetch("https://account.internal" + url.pathname, {
            method,
            body,
            headers: forwardHeaders,
          });
          const alias = res.headers.get("X-RX-Route");
          if (
            alias &&
            [
              "/api/auth/login",
              "/api/auth/code-request",
              "/api/auth/code-login",
              "/api/auth/recover",
              "/api/auth/reset",
            ].includes(path) &&
            /^[0-9a-f]{64}$/.test(alias)
          ) {
            const next = env.ACCOUNTS.get(
              env.ACCOUNTS.idFromName("native:" + alias),
            );
            res = await next.fetch("https://account.internal" + path, {
              method,
              body: JSON.stringify({ ...JSON.parse(body), id: alias }),
            });
          }
        }
      }
    } catch (error) {
      res = errorReply(error);
    }
    // Bounded event vocabulary. Never record a path, header, user identifier,
    // IP address, token, attachment or message. Alerts are configured externally.
    if (
      env.SECURITY_EVENTS === "on" &&
      ([401, 403, 413, 415, 429].includes(res.status) || res.status >= 500)
    ) {
      console.warn(
        JSON.stringify({
          event: "rx_guard",
          status: res.status,
          area: url.pathname.startsWith("/api/auth/")
            ? "auth"
            : ["/api/checkout", "/api/portal"].includes(url.pathname)
              ? "billing"
              : "api",
        }),
      );
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
    return out;
  },
};
