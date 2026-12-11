import { plans, isPaid } from "../js/plan-catalog.js";
import { credential } from "./providers.js";
import { ServiceError } from "./billing.js";
export const mediaLimits = Object.fromEntries(
  Object.entries(plans).map(([tier, { image, audio }]) => [
    tier,
    { image, audio },
  ]),
);
export const audioTypes = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
};
export const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const retention = 900000;
export function initMedia(sql) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS media_counts(id TEXT PRIMARY KEY,kind TEXT,day INTEGER,started INTEGER,result TEXT,done INTEGER DEFAULT 0)",
  );
}
export function cleanMedia(sql, now, day) {
  sql.exec(
    "DELETE FROM media_counts WHERE day < ? OR (done=0 AND started<?)",
    day - 1,
    now - 140000,
  );
  sql.exec(
    "UPDATE media_counts SET result=NULL WHERE done=1 AND started<=? AND result IS NOT NULL",
    now - retention,
  );
}
export function mediaUsage(sql, tier, day) {
  const rows = sql
    .exec(
      "SELECT kind,count(*) AS n FROM media_counts WHERE day=? GROUP BY kind",
      day,
    )
    .toArray();
  return Object.fromEntries(
    Object.entries(mediaLimits[tier]).map(([kind, limit]) => [
      kind,
      { used: rows.find((r) => r.kind === kind)?.n || 0, limit },
    ]),
  );
}
export async function handleMedia(request, kind, account, tier, day) {
  const { ctx, env } = account,
    sql = ctx.storage.sql;
  const id = request.headers.get("X-Request-Id") || "",
    now = Date.now();
  if (!uuidPattern.test(id))
    throw new ServiceError(400, "invalid", "Identificador de envio inválido.");
  let prompt, audio, type;
  if (kind === "image") {
    if (!env.AI)
      throw new ServiceError(
        503,
        "setup",
        "A criação de imagens ainda não foi ativada.",
      );
    prompt = (await request.json()).prompt;
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 2048)
      throw new ServiceError(
        400,
        "prompt",
        "Descreva a imagem em até 2048 caracteres.",
      );
  } else {
    type = request.headers.get("Content-Type")?.split(";")[0];
    if (!audioTypes[type])
      throw new ServiceError(415, "format", "Formato de áudio incompatível.");
    audio = await request.blob();
    if (!audio.size || audio.size > 6 * 1024 * 1024)
      throw new ServiceError(413, "size", "Envie um áudio de até 6 MB.");
  }
  const replay = ctx.storage.transactionSync(() => {
    cleanMedia(sql, now, day);
    const prior = sql
      .exec("SELECT kind,done,result FROM media_counts WHERE id=?", id)
      .toArray()[0];
    if (prior) {
      if (prior.kind === kind && prior.done && prior.result)
        return JSON.parse(prior.result);
      throw new ServiceError(409, "duplicate", "Este pedido já foi recebido.");
    }
    const { used, limit } = mediaUsage(sql, tier, day)[kind];
    if (used >= limit)
      throw new ServiceError(
        429,
        "media_quota",
        "Você usou a cota diária desta ferramenta. Ela renova à meia-noite de Brasília.",
      );
    sql.exec(
      "INSERT INTO media_counts(id,kind,day,started) VALUES (?,?,?,?)",
      id,
      kind,
      day,
      now,
    );
    return null;
  });
  if (replay) return Response.json(replay);
  try {
    let result;
    if (kind === "image") {
      const { image } = await env.AI.run(
        "@cf/black-forest-labs/flux-1-schnell",
        { prompt: prompt.trim(), steps: isPaid(tier) ? 8 : 4 },
        { signal: AbortSignal.timeout(90000) },
      );
      if (
        typeof image !== "string" ||
        image.length > 1600000 ||
        !image.startsWith("/9j/")
      )
        throw Error();
      result = { image };
    } else {
      let text;
      if (credential(env, "groq")) {
        const form = new FormData();
        form.append("file", audio, "audio." + audioTypes[type]);
        form.append("model", "whisper-large-v3-turbo");
        form.append("response_format", "json");
        const res = await fetch(
          "https://api.groq.com/openai/v1/audio/transcriptions",
          {
            method: "POST",
            redirect: "manual",
            headers: { Authorization: "Bearer " + credential(env, "groq") },
            body: form,
            signal: AbortSignal.timeout(80000),
          },
        );
        if (!res.ok) throw Error();
        text = (await res.json()).text;
      } else {
        const bytes = new Uint8Array(await audio.arrayBuffer());
        const parts = [];
        for (let i = 0; i < bytes.length; i += 12288)
          parts.push(
            btoa(String.fromCharCode(...bytes.subarray(i, i + 12288))),
          );
        const result = await env.AI.run(
          "@cf/openai/whisper-large-v3-turbo",
          { audio: parts.join(""), task: "transcribe" },
          { signal: AbortSignal.timeout(80000) },
        );
        text = result.text;
      }
      if (typeof text !== "string" || !text.trim() || text.length > 18000)
        throw Error();
      result = { text: text.trim() };
    }
    const alarm = await ctx.storage.getAlarm();
    if (alarm === null || alarm > now + retention + 1000)
      await ctx.storage.setAlarm(now + retention + 1000);
    sql.exec(
      "UPDATE media_counts SET done=1,result=? WHERE id=? AND started=?",
      JSON.stringify(result),
      id,
      now,
    );
    return Response.json(result);
  } catch {
    sql.exec(
      "DELETE FROM media_counts WHERE id=? AND started=? AND done=0",
      id,
      now,
    );
    throw new ServiceError(
      503,
      "media_error",
      "O provedor não concluiu o pedido. A cota desta ferramenta foi devolvida.",
    );
  }
}
