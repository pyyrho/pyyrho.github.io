import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";

test("o diagnóstico diferencia o Google Notícias do índice geral, sem revelar chaves ou fazer buscas", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected");
  });
  for (const [key, enabled] of [
    ["", false],
    ["  ", false],
    ["test-api", true],
  ]) {
    const env = {
      TAVILY_API_KEY: "dummy-search",
      GOOGLE_CLIENT_ID: "public-id",
      SERPER_API_KEY: key,
      LIMITER: { limit: async () => ({ success: true }) },
    };
    const read = async (suffix) =>
      (
        await worker.fetch(
          new Request("https://example.org/api/status" + suffix),
          env,
        )
      ).json();
    const data = await read("?verify=search");
    assert.deepEqual(data.search, {
      googleNews: true,
      googleWebConfigured: enabled,
    });
    assert.doesNotMatch(JSON.stringify(data), /dummy-search|test-api/);
    assert.equal((await read("")).search, undefined);
  }
  assert.equal(spy.mock.callCount(), 0);
});
