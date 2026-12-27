import { ServiceError } from "./billing.js";
const model = "alibaba/wan-v2.7-t2v";
async function gateway(env, action, body) {
  const response = await fetch(
    "https://ai-gateway.vercel.sh/v4/ai/video-model/" + action,
    {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(18000),
      headers: {
        Authorization: "Bearer " + env.AI_GATEWAY_API_KEY,
        "Content-Type": "application/json",
        "ai-gateway-protocol-version": "0.0.1",
        "ai-gateway-auth-method": "api-key",
        "ai-video-model-specification-version": "4",
        "ai-model-id": model,
      },
      body: JSON.stringify(body),
    },
  );
  if (!response.ok)
    throw new ServiceError(
      response.status === 429 ? 429 : 503,
      "video_provider",
      [402, 429].includes(response.status)
        ? "O crédito ou o limite do serviço de vídeo foi atingido."
        : "O serviço de vídeo não aceitou o pedido agora.",
    );
  return await response.json();
}
export async function videoJob(sql, env, request, tier, day) {
  if (!env.AI_GATEWAY_API_KEY)
    throw new ServiceError(
      503,
      "setup",
      "A criação de vídeos está indisponível no momento.",
    );
  const { id, prompt, aspect, action } = await request.json();
  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
  )
    throw new ServiceError(400, "invalid", "Identificador inválido.");
  sql.exec(
    "CREATE TABLE IF NOT EXISTS videos (id TEXT PRIMARY KEY, day INTEGER, state TEXT, operation TEXT, url TEXT, started INTEGER)",
  );
  const row = sql.exec("SELECT * FROM videos WHERE id=?", id).toArray()[0];
  if (row) {
    if (row.state === "done")
      return Response.json({ status: "done", url: row.url });
    if (row.state === "failed" || Date.now() - row.started > 3600000)
      throw new ServiceError(
        422,
        "video_failed",
        "Este vídeo não foi concluído. Você pode começar um novo pedido.",
      );
    if (!row.operation || action !== "status")
      return Response.json({ status: "pending" });
    const reply = await gateway(env, "status", {
      operation: JSON.parse(row.operation),
    });
    if (reply.status === "completed") {
      const url = reply.videos?.find(
        (v) =>
          v.type === "url" &&
          typeof v.url === "string" &&
          v.url.startsWith("https://"),
      )?.url;
      if (url) {
        sql.exec("UPDATE videos SET state='done',url=? WHERE id=?", url, id);
        return Response.json({ status: "done", url });
      }
    } else if (!["error", "cancelled"].includes(reply.status))
      return Response.json({ status: "pending" });
    sql.exec("UPDATE videos SET state='failed' WHERE id=?", id);
    throw new ServiceError(
      422,
      "video_failed",
      "Não foi possível reproduzir o vídeo gerado. Tente novamente.",
    );
  }
  if (
    action !== "start" ||
    !["16:9", "9:16"].includes(aspect) ||
    typeof prompt !== "string" ||
    !prompt.trim() ||
    prompt.length > 1500
  )
    throw new ServiceError(400, "invalid", "Descrição ou formato inválido.");
  const used = sql
    .exec(
      "SELECT count(*) AS n FROM videos WHERE day=? AND state!='failed'",
      day,
    )
    .toArray()[0].n;
  if (used >= (tier === "essential" ? 1 : 2))
    throw new ServiceError(
      429,
      "video_limit",
      "Você atingiu a cota diária de vídeos.",
    );
  sql.exec(
    "INSERT INTO videos VALUES(?,?,'pending',NULL,NULL,?)",
    id,
    day,
    Date.now(),
  );
  try {
    const reply = await gateway(env, "start", {
      prompt: prompt.trim(),
      n: 1,
      aspectRatio: aspect,
      resolution: aspect === "16:9" ? "1280x720" : "720x1280",
      duration: 4,
    });
    if (!reply.operation) throw Error();
    sql.exec(
      "UPDATE videos SET operation=? WHERE id=?",
      JSON.stringify(reply.operation),
      id,
    );
    return Response.json({ status: "pending" });
  } catch (err) {
    sql.exec("UPDATE videos SET state='failed' WHERE id=?", id);
    throw err;
  }
}
