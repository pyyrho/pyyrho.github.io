const model = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const maxBytes = 384000;
function valid(messages) {
  return (
    Array.isArray(messages) &&
    messages.length > 1 &&
    messages.length <= 200 &&
    messages[0]?.role === "system" &&
    messages.at(-1)?.role === "user" &&
    messages.every(
      (m, i) =>
        m &&
        typeof m.content === "string" &&
        m.content.length > 0 &&
        (i === 0 || ["assistant", "user"].includes(m.role)),
    ) &&
    messages.reduce((n, m) => n + m.content.length, 0) <= 96000
  );
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const origin = request.headers.get("origin");
    const allowed = [
      url.origin,
      ...(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()),
    ];
    const headers = {
      "Cache-Control": "no-store",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type",
    };
    const json = (data, status = 200) =>
      Response.json(data, { status, headers });
    if (origin && !allowed.includes(origin))
      return json({ error: "Origem inválida" }, 403);
    if (origin) headers["Access-Control-Allow-Origin"] = origin;
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    if (url.pathname === "/api/status" && request.method === "GET")
      return json({ service: "revolutx-ai", model: "Llama 3.3 70B" });
    if (url.pathname !== "/api/chat")
      return json({ error: "Rota inválida" }, 404);
    if (request.method !== "POST")
      return json({ error: "Método inválido" }, 405);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return json({ error: "Formato inválido" }, 415);
    if (!origin || Number(request.headers.get("content-length")) > maxBytes)
      return json({ error: "Pedido inválido" }, 400);
    const { success } = await env.LIMITER.limit({
      key: request.headers.get("CF-Connecting-IP") || "unknown",
    });
    if (!success) return json({ error: "Limite atingido" }, 429);
    let messages;
    try {
      const reader = request.body.getReader(),
        chunks = [];
      let length = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > maxBytes) {
          await reader.cancel();
          return json({ error: "Pedido grande demais" }, 413);
        }
        chunks.push(value);
      }
      messages = JSON.parse(await new Blob(chunks).text()).messages;
    } catch {
      return json({ error: "Pedido inválido" }, 400);
    }
    if (!valid(messages)) return json({ error: "Conversa inválida" }, 400);
    try {
      const stream = await env.AI.run(model, {
        messages,
        max_tokens: 1200,
        stream: true,
      });
      return new Response(stream, {
        headers: { ...headers, "Content-Type": "text/event-stream" },
      });
    } catch (error) {
      return json(
        { error: "Motor indisponível" },
        /quota|limit|capacity|neuron/i.test(String(error)) ? 429 : 503,
      );
    }
  },
};
