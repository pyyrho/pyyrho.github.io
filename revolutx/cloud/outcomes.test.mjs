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
import { research } from "./search.js";
import { factPlan, evidenceContext } from "../js/research.js";
import { resultPlan, rankOutcomes } from "./outcomes.js";
import { interpret } from "./conversation.js";
const query = "sabe quem ganhou a copa intercontinental desse ano?";
const now = Date.parse("2026-12-18T15:10:00Z");
function rss(headlines, day = "2026-12-16") {
  return new Response(
    "<rss><channel>" +
      headlines
        .map(
          ([title, host], i) =>
            "<item><title>" +
            title +
            "</title><link>https://news.google.com/rss/articles/article" +
            i +
            '</link><source url="https://' +
            host +
            '">' +
            host +
            "</source><pubDate>" +
            new Date(day + "T19:00:00Z").toUTCString() +
            "</pubDate></item>",
        )
        .join("") +
      "</channel></rss>",
  );
}
function frozen(t) {
  t.mock.timers.enable({ apis: ["Date"], now });
}
test("a pergunta coloquial usa a edição certa e duas publicações com o desfecho antes das prévias nos três planos", async (t) => {
  frozen(t);
  const turn = interpret([
    { role: "user", content: "pode me ajudar" },
    { role: "assistant", content: "Sim, posso ajudar." },
    { role: "user", content: query },
  ]);
  assert.equal(turn.intent, "web");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const u = new URL(input);
    calls.push(u.hostname);
    if (u.hostname === "google.serper.dev")
      return Response.json({
        organic: [
          {
            title: "Copa Intercontinental 2026: data da final",
            snippet: "Azul e Verde se enfrentam na decisão.",
            link: "https://www.fifa.com/event",
          },
        ],
      });
    assert.equal(u.searchParams.get("q"), "copa intercontinental 2026 campeão");
    return rss([
      ...Array.from({ length: 20 }, (_, i) => [
        "Copa Intercontinental 2026: favoritos e onde assistir " + i,
        "portal.test",
      ]),
      ["Roxo é campeão da Copa Intercontinental de 2025", "arquivo.test"],
      ["Violeta venceu a semifinal da Copa Intercontinental", "canal.test"],
      ["Floresta vence Copa Intercontinental sub 17", "base.test"],
      ["Copa Intercontinental 2026, quem já foi campeão?", "retro.test"],
      [
        "Azul vence por 2 a 0 e é campeão da Copa Intercontinental",
        "azul.test",
      ],
      [
        "Azul vence por 2 a 0 e é campeão da Copa Intercontinental",
        "copia.test",
      ],
      ["Azul conquista a Copa Intercontinental de 2026", "outro.test"],
    ]);
  });
  for (const tier of ["essential", "prisma", "apex"]) {
    const rows = await research(turn.query, turn.intent, tier, {
      SERPER_API_KEY: "a",
      TAVILY_API_KEY: "b",
    });
    assert.equal(rows.length, 2);
    assert.ok(rows.every((x) => x.title.startsWith("Azul")));
    assert.match(evidenceContext(rows), /outro\.test/);
    assert.ok(rows.every((x) => !Object.hasOwn(x, "publisher")));
  }
  assert.deepEqual(
    calls,
    Array(3).fill(["google.serper.dev", "news.google.com"]).flat(),
  );
});
for (const empty of [false, true])
  test(
    "nova tentativa dirigida ao desfecho se o índice retorna " +
      (empty ? "zero notícias" : "apenas a agenda"),
    async (t) => {
      frozen(t);
      const news = [];
      t.mock.method(globalThis, "fetch", async (input) => {
        const u = new URL(input);
        if (u.hostname !== "news.google.com")
          return new Response(null, { status: 503 });
        news.push(u.searchParams.get("q"));
        if (news.length === 1)
          return rss(
            empty
              ? []
              : [
                  ["Copa Intercontinental, quem será campeão?", "one.test"],
                  [
                    "Copa Intercontinental 2026, Azul e Verde decidem em Doha",
                    "two.test",
                  ],
                ],
          );
        return rss([
          ["Verde conquista a Copa Intercontinental", "jornal.test"],
        ]);
      });
      const rows = await research(query, "web", "essential", {});
      assert.equal(news.length, 2);
      assert.match(news[1], /resultado final/);
      assert.equal(rows.length, 1);
      assert.match(rows[0].title, /Verde conquista/);
    },
  );
test("ano corrente inclui prêmios de outros meses e preserva divergências para o modelo", async (t) => {
  frozen(t);
  const terms = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    terms.push(new URL(url).searchParams.get("q"));
    return rss(
      [
        ["Ada vence o Nobel de Literatura de 2026", "um.test"],
        ["Lia é a vencedora do Nobel de Literatura", "dois.test"],
        ["Prêmio Nobel de Literatura, indicados", "tres.test"],
      ],
      "2026-10-01",
    );
  });
  const result = await research(
    "Quem ganhou o Nobel de Literatura desse ano?",
    "web",
    "essential",
    {},
  );
  assert.deepEqual(terms, ["Nobel de Literatura 2026"]);
  assert.equal(result.length, 2);
});
test("uma data ISO, uma semifinal ou uma notícia sobre outra competição não viram resultado", () => {
  const cases = [
    [
      "Qual foi o placar da final da Copa do Norte desse ano?",
      "Copa do Norte, final em 2026-12-16",
      "Final da Copa do Norte, Sul 2 x 1 Oeste",
    ],
    [
      "Quem venceu a última corrida de Fórmula 1?",
      "Atleta vence corrida da Super Fórmula",
      "Piloto vence a última corrida da F1",
    ],
    [
      "Quem ganhou o GOTY esse ano?",
      "Jogo A é eleito GOTY pela Grand Game Awards",
      "Jogo B vence o GOTY no The Game Awards",
    ],
    [
      "Quem ganhou as eleições de Lisboa em 2026?",
      "Eleições em Lisboa, quem vai vencer?",
      "Elisa vence eleições em Lisboa",
    ],
  ];
  for (const [q, weak, good] of cases) {
    const plan = resultPlan(factPlan(q, now));
    const items = [weak, good].map((title, i) => ({
      title,
      date: "2026-12-16",
      excerpt: "",
      url: "https://portal.test/" + i,
    }));
    const result = rankOutcomes(items, plan, 4, now);
    assert.equal(result.direct, true, q);
    assert.deepEqual(
      result.rows.map((x) => x.title),
      [good],
      q,
    );
  }
});
