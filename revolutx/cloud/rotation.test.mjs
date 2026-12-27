import test from "node:test";
import assert from "node:assert/strict";
import { externalCompletion, routing, providerModel } from "./providers.js";
import { poolStatus } from "./keypool.js";

const env = {};
for (const [prefix, count] of [["GEMINI", 8], ["GROQ", 7]])
  for (let i = 1; i <= count; i++)
    env[prefix + "_API_KEY" + (i === 1 ? "" : "_" + i)] = prefix + i;
const messages = [{ role: "system", content: "system" }, { role: "user", content: "Oi" }];
const ask = (p, t, data = env, signal = AbortSignal.timeout(2000)) =>
  externalCompletion(p, t, messages, data, signal);
const getKey = opts => opts.headers["x-goog-api-key"] || opts.headers.Authorization.slice(7);

test("15 chaves, sem sobreposição entre planos ou troca de modelo", async t => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    seen.push([getKey(opts), JSON.parse(opts.body).model || url.split("/models/")[1].split(":")[0]]);
    return new Response("ok");
  });
  for (const [tier, google, groq] of [
    ["essential", [1,4,7], [3,6]], ["prisma", [2,5,8], [1,4,7]], ["apex", [3,6], [2,5]]
  ]) {
    for (const [p, slots] of [["gemini", google], ["groq", groq]]) {
      for (const i of [...slots, slots[0]]) {
        await ask(p, tier);
        assert.deepEqual(seen.pop(), [p.toUpperCase() + i, providerModel(p, tier)]);
      }
    }
  }
});

test("numeração descontínua, duplicatas, falha de rede e cancelamento", async t => {
  const cfg = { GROQ_API_KEY_20: "Bearer a", GROQ_API_KEY_21: "a", GROQ_API_KEY_22: "b" };
  assert.deepEqual(routing(cfg, "essential"), ["groq"]);
  const seen = [];
  const abort = new AbortController();
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    seen.push(getKey(opts));
    if (seen.length === 1) throw Error("offline");
    if (seen.length === 3) { abort.abort(); throw Error("cancelled"); }
    return new Response("ok");
  });
  assert.equal(await (await ask("groq", "essential", cfg)).text(), "ok");
  assert.deepEqual(new Set(seen), new Set(["a","b"]));
  await assert.rejects(ask("groq", "essential", cfg, abort.signal), { name: "AbortError" });
  assert.equal(seen.length, 3);
});

test("429 respeita Retry-After, 400 comum não repete, Gemini inválida troca", async t => {
  const cfg = { GEMINI_API_KEY_31: "x", GEMINI_API_KEY_32: "y" };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 1) return Response.json({}, { status: 400 });
    if (calls === 2) return new Response("limit", { status: 429, headers: { "retry-after": "120" } });
    if (calls === 4) return Response.json({error:{details:[{reason:"API_KEY_INVALID"}]}},{status:400});
    return new Response("ok");
  });
  const send = () => ask("gemini", "essential", cfg);
  assert.equal((await send()).status, 400);
  assert.equal(calls, 1);
  assert.equal((await send()).status, 200);
  assert.equal(calls, 3);
  assert.ok(poolStatus({essential_GEMINI_API_KEY_31:"x",essential_GEMINI_API_KEY_32:"y"}, "essential_GEMINI_API_KEY").some(s => s.cooldownSeconds >= 119));
  assert.equal((await send()).status, 503);
  assert.equal((await send()).status, 429);
  assert.equal(calls, 4);
  assert.ok(poolStatus({essential_GEMINI_API_KEY_31:"x",essential_GEMINI_API_KEY_32:"y"}, "essential_GEMINI_API_KEY").some(s => s.cooldownSeconds >= 899));
});

test("timeout do rodízio termina nos cabeçalhos e mantém o limite externo no stream", async t => {
  const timeout = new AbortController(), outer = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => timeout.signal);
  let streamSignal;
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    streamSignal = opts.signal;
    return new Response("data: ok");
  });
  const res = await ask("groq", "apex", env, outer.signal);
  timeout.abort();
  assert.equal(streamSignal.aborted, false);
  assert.equal(await res.text(), "data: ok");
  outer.abort();
  assert.equal(streamSignal.aborted, true);
});
