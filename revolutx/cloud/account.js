import { plans } from "../js/plan-catalog.js";
import { Billing, ServiceError, canBill } from "./billing.js";

const dayMs = 86400000,
  offset = 3 * 3600000,
  leaseMs = 135000;
export function quotaDay(now) {
  return Math.floor((now - offset) / dayMs);
}
const models = {
  essential: { id: "openai/gpt-oss-20b", effort: "low", tokens: 1400 },
  prisma: { id: "openai/gpt-oss-120b", effort: "high", tokens: 3600 },
};
function requestCompletion(tier, messages, env) {
  const gemini = tier === "prisma" && Boolean(env.PRISMA_GEMINI_API_KEY);
  const model = models[tier];
  const options = gemini
    ? { model: "gemini-3.8-flash", reasoning_effort: "high", max_tokens: 4800 }
    : {
        model: model.id,
        reasoning_effort: model.effort,
        include_reasoning: false,
        max_completion_tokens: model.tokens,
      };
  return fetch(
    gemini
      ? "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
      : "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(110000),
      headers: {
        "Content-Type": "application/json",
        Authorization:
          "Bearer " + (gemini ? env.PRISMA_GEMINI_API_KEY : env.GROQ_API_KEY),
      },
      body: JSON.stringify({ ...options, messages, stream: true }),
    },
  );
}
const encode = new TextEncoder();
const sse = (value) =>
  encode.encode(
    "data: " + (value === "[DONE]" ? value : JSON.stringify(value)) + "\n\n",
  );

export class Ledger {
  constructor(sql) {
    this.sql = sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS turns (id TEXT PRIMARY KEY, day INTEGER NOT NULL, started INTEGER NOT NULL, state TEXT NOT NULL, tier TEXT NOT NULL, answer TEXT)",
    );
    sql.exec("CREATE INDEX IF NOT EXISTS turns_by_day ON turns(day)");
  }
  clean(now) {
    this.sql.exec(
      "DELETE FROM turns WHERE day < ? OR (state='pending' AND started < ?)",
      quotaDay(now) - 1,
      now - leaseMs,
    );
    this.sql.exec(
      "UPDATE turns SET answer=NULL WHERE answer IS NOT NULL AND started < ?",
      now - 15 * 60000,
    );
  }
  usage(tier, now = Date.now()) {
    this.clean(now);
    const day = quotaDay(now),
      limit = plans[tier].daily;
    const used = this.sql
      .exec("SELECT count(*) AS n FROM turns WHERE day=?", day)
      .toArray()[0].n;
    return {
      tier,
      used,
      limit,
      remaining: Math.max(0, limit - used),
      resetsAt: (day + 1) * dayMs + offset,
    };
  }
  reserve(id, tier, now = Date.now()) {
    const usage = this.usage(tier, now);
    const prior = this.sql
      .exec("SELECT state,answer,tier FROM turns WHERE id=?", id)
      .toArray()[0];
    if (prior) {
      if (prior.state === "done" && prior.answer)
        return { replay: prior.answer, tier: prior.tier };
      throw new ServiceError(
        409,
        "duplicate",
        prior.state === "pending"
          ? "Esta mensagem já está sendo processada."
          : "Essa mensagem já recebeu uma resposta e foi contabilizada.",
      );
    }
    if (usage.remaining === 0)
      throw Object.assign(
        new ServiceError(
          429,
          "quota",
          "Você atingiu o limite de mensagens do seu plano.",
        ),
        { usage },
      );
    this.sql.exec(
      "INSERT INTO turns VALUES(?,?,?,'pending',?,NULL)",
      id,
      quotaDay(now),
      now,
      tier,
    );
    return { tier };
  }
  finish(id, started, text) {
    this.sql.exec(
      "UPDATE turns SET state='done',answer=? WHERE id=? AND started=? AND state='pending'",
      text,
      id,
      started,
    );
  }
  refund(id, started) {
    this.sql.exec(
      "DELETE FROM turns WHERE id=? AND started=? AND state='pending'",
      id,
      started,
    );
  }
}
export function errorReply(err) {
  return Response.json(
    {
      code: err.code || "unavailable",
      error:
        err instanceof ServiceError
          ? err.message
          : "Serviço temporariamente indisponível. Tente novamente.",
      ...(err.usage ? { usage: err.usage } : {}),
    },
    { status: err instanceof ServiceError ? err.status : 503 },
  );
}
async function* streamParts(response) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += value || "";
      const lines = buffer.split("\n");
      buffer = lines.pop();
      if (done && buffer) {
        lines.push(buffer);
        buffer = "";
      }
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        if (raw === "[DONE]") return;
        const part = JSON.parse(raw);
        if (part.error) throw new Error("provider");
        const text = part.choices?.[0]?.delta?.content;
        if (typeof text === "string" && text) yield text;
      }
      if (done) throw new Error("incomplete");
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
export class RevolutxAccount {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.ledger = new Ledger(ctx.storage.sql);
    this.billing = new Billing(ctx.storage, env, ctx.id.toString());
  }
  async alarm() {
    this.ledger.clean(Date.now());
    const next = this.ctx.storage.sql
      .exec("SELECT min(started) AS oldest FROM turns WHERE answer IS NOT NULL")
      .toArray()[0].oldest;
    if (next != null) await this.ctx.storage.setAlarm(next + 15 * 60000 + 1000);
  }
  async fetch(request) {
    try {
      const path = new URL(request.url).pathname;
      if (path === "/api/checkout")
        return Response.json(await this.billing.checkout());
      if (path === "/api/portal")
        return Response.json(await this.billing.portal());
      const membership = await this.billing.membership();
      if (path === "/api/account")
        return Response.json({
          ...this.ledger.usage(membership.tier),
          billing: canBill(this.env),
          manage: Boolean(membership.customer),
          existing: Boolean(membership.existing),
          paidThrough: membership.paidThrough,
          ending: membership.ending,
        });
      if (path !== "/api/chat")
        throw new ServiceError(404, "missing", "Rota indisponível.");
      const { id, messages } = await request.json();
      const now = Date.now();
      const entry = this.ctx.storage.transactionSync(() =>
        this.ledger.reserve(id, membership.tier, now),
      );
      const headers = {
        "Content-Type": "text/event-stream",
        "X-Revolutx-Plan": entry.tier,
      };
      if (entry.replay)
        return new Response(
          new Blob([sse({ response: entry.replay }), sse("[DONE]")]).stream(),
          { headers },
        );
      let upstream;
      try {
        upstream = await requestCompletion(entry.tier, messages, this.env);
        if (!upstream.ok)
          throw new ServiceError(
            upstream.status === 429 ? 429 : 503,
            "provider",
            "O motor está ocupado ou indisponível. Sua mensagem não consumiu a cota.",
          );
      } catch (err) {
        this.ledger.refund(id, now);
        throw err;
      }
      // Finish accounting even if the tab closes. The same message ID can recover a completed reply.
      let detached = false;
      const stream = new ReadableStream({
        start: (controller) => {
          const emit = (value) => {
            if (!detached) controller.enqueue(sse(value));
          };
          this.ctx.waitUntil(
            (async () => {
              let answer = "";
              try {
                for await (const text of streamParts(upstream)) {
                  answer += text;
                  if (answer.length > 128000) throw new Error("oversize");
                  emit({ response: text });
                }
                if (!answer.trim()) throw new Error("empty");
                if ((await this.ctx.storage.getAlarm()) === null)
                  await this.ctx.storage.setAlarm(now + 15 * 60000 + 1000);
                this.ledger.finish(id, now, answer);
                emit("[DONE]");
              } catch {
                this.ledger.refund(id, now);
                emit({
                  error: "A resposta foi interrompida. Tente novamente.",
                });
              } finally {
                if (!detached) controller.close();
              }
            })(),
          );
        },
        cancel() {
          detached = true;
        },
      });
      return new Response(stream, { headers });
    } catch (err) {
      return errorReply(err);
    }
  }
}
