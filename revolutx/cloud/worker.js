import { ServiceError, canBill } from "./billing.js";
import { errorReply } from "./account.js";
export { RevolutxAccount } from "./account.js";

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
    redirect: "error",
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
async function chatBody(request) {
  if (
    !request.body ||
    !request.headers.get("Content-Type")?.startsWith("application/json")
  )
    throw new ServiceError(415, "format", "Envie uma conversa em JSON.");
  const reader = request.body.getReader(),
    chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 410000) {
      await reader.cancel();
      throw new ServiceError(
        413,
        "large",
        "A mensagem excede o limite de tamanho.",
      );
    }
    chunks.push(value);
  }
  let data;
  try {
    data = JSON.parse(await new Blob(chunks).text());
  } catch {}
  const messages = data?.messages;
  if (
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
  return JSON.stringify({
    id: data.id,
    messages: messages.map(({ role, content }) => ({ role, content })),
  });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const origin = request.headers.get("Origin");
    const allowed = [
      url.origin,
      ...(env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()),
    ];
    const headers = {
      "Cache-Control": "no-store",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Expose-Headers": "X-Revolutx-Plan",
    };
    let res;
    try {
      if (origin && !allowed.includes(origin))
        throw new ServiceError(403, "origin", "Origem inválida.");
      if (origin) headers["Access-Control-Allow-Origin"] = origin;
      if (request.method === "OPTIONS")
        return new Response(null, { status: 204, headers });
      const ready = Boolean(env.GROQ_API_KEY && env.ACCOUNTS);
      if (url.pathname === "/api/status" && request.method === "GET")
        res = Response.json({
          service: "revolutx-ai",
          version: 3,
          ready,
          billing: canBill(env),
        });
      else {
        if (
          ![
            "/api/chat",
            "/api/account",
            "/api/checkout",
            "/api/portal",
          ].includes(url.pathname)
        )
          throw new ServiceError(404, "missing", "Rota indisponível.");
        const method = url.pathname === "/api/account" ? "GET" : "POST";
        if (request.method !== method)
          throw new ServiceError(405, "method", "Método inválido.");
        if (
          !ready &&
          url.pathname !== "/api/portal" &&
          url.pathname !== "/api/account"
        )
          throw new ServiceError(
            503,
            "setup",
            "O estúdio ainda não ativou esse serviço.",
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
        const uuid = await identity(request);
        const body =
          url.pathname === "/api/chat" ? await chatBody(request) : undefined;
        const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("puter:" + uuid));
        res = await stub.fetch("https://account.internal" + url.pathname, {
          method,
          body,
        });
      }
    } catch (error) {
      res = errorReply(error);
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
    return out;
  },
};
