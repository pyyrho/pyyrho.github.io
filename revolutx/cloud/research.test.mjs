import test from "node:test";
import assert from "node:assert/strict";
import { outgoingSearch } from "../js/research.js";
import { interpret } from "./conversation.js";
import { research } from "./search.js";
import {
  factPlan,
  evidenceContext,
  routeSearch,
  relevantDates,
} from "../js/research.js";
import { assess } from "../js/evidence.js";
import { context } from "../js/engine.js";
import { availableTools, toolContext } from "./capabilities.js";
import { generateArt } from "./media.js";
import { generatedImageType } from "../js/visual.js";

const goty = "Quem ganhou o GOTY de games esse ano?";
const ask = (...texts) =>
  interpret([
    { role: "system", content: "preferências" },
    ...texts.map((content) => ({ role: "user", content })),
  ]);
const now = Date.parse("2026-12-14T00:05:00Z");
const env = { TAVILY_API_KEY: "test-only", SERPER_API_KEY: "test-other" };
const record = (host, title, excerpt, date) => ({
  url: "https://" + host + "/a",
  title,
  excerpt,
  date,
});
const official = record(
  "thegameawards.com",
  "Game of the Year 2026",
  "Winner: jogo de teste",
);
const current = record(
  "teste.example",
  "GOTY 2026: título X venceu",
  "Jogo de teste ganhou em dezembro.",
  "2026-12-11",
);
const outdated = record(
  "antigo.example",
  "Vencedor do GOTY 2025",
  "Edição anterior",
  "2026-12-12",
);
const forecast = record(
  "rumor.example",
  "GOTY 2026: favoritos",
  "Ninguém sabe quem vai vencer.",
  "2026-12-05",
);
const apiResult = (r) => ({ ...r, content: r.excerpt, published_date: r.date });
const freeze = (t) => t.mock.timers.enable({ apis: ["Date"], now });

test("busca atual funciona sem um pedido explícito, preservando tarefas locais", () => {
  for (const q of [
    goty,
    "Já saiu o jogo novo?",
    "Quem levou o Oscar?",
    "Quanto ficou o jogo ontem?",
    "Saiu o novo iPhone?",
    "Who won Game of the Year this year?",
    "Qual o placar ao vivo?",
    "Quem é o CEO da empresa?",
  ])
    assert.equal(ask(q).intent, "web", q);
  for (const q of [
    "Traduza: " + goty,
    "Crie uma história sobre quem ganhou o GOTY.",
    "Não pesquise. " + goty,
    goty + " Sem acessar a internet.",
    "Você consegue pesquisar na internet?",
    "Tu consegue gerar imagem hoje?",
    "Qual é a data de hoje?",
    "O que é um número primo?",
  ])
    assert.equal(ask(q).intent, "off", q);
  assert.equal(routeSearch(goty, "off"), "off");
  assert.equal(routeSearch(goty + " Sem pesquisar.", "web"), "off");
});
test("a data depende de Brasília, não do ano do treinamento ou do ano UTC", () => {
  assert.match(
    factPlan(goty, Date.parse("2027-01-01T02:59:59Z")).main,
    /Game Awards 2026/,
  );
  assert.match(
    factPlan(goty, Date.parse("2027-01-01T03:00:00Z")).main,
    /Game Awards 2027/,
  );
  assert.equal(factPlan("Quem ganhou em 2024 e 2025?", now).year, "");
  assert.equal(
    factPlan("Quem ganhou o Golden Joystick de jogo do ano?", now).goty,
    false,
  );
  assert.equal(
    factPlan("Quem ganhou melhor direção no The Game Awards?", now).goty,
    false,
  );
  assert.equal(
    relevantDates(
      [{ date: "2026-12-14T00:03:00Z" }, { date: "2026-12-13T23:00:00Z" }],
      "últimos 5 minutos",
      now,
    ).length,
    1,
  );
});
test("continuações seguem o tema recente e não enviam a resposta sugerida nem detalhes privados", (t) => {
  freeze(t);
  for (const [q, year] of [
    ["E no ano passado?", "2025"],
    ["E em 2023?", "2023"],
    ["Foi o jogo Z mesmo?", "2026"],
  ]) {
    const x = ask(goty, q);
    assert.equal(x.intent, "web");
    assert.equal(factPlan(x.query).year, year);
    assert.match(x.query, /goty/i);
    assert.doesNotMatch(x.query, /jogo Z/i);
  }
  assert.equal(
    factPlan(ask(goty, "E em 2024?", "Tem certeza?").query).year,
    "2024",
  );
  assert.doesNotMatch(
    ask(goty, "Descreva um pássaro", "E em 2024?").query,
    /goty/i,
  );
  assert.doesNotMatch(
    ask("Quem ganhou o GOTY? Meu nome é Fulano", "E em 2024?").query,
    /Fulano/,
  );
  assert.doesNotMatch(
    ask("Sem pesquisar, " + goty, "E em 2024?").query,
    /goty/i,
  );
  assert.doesNotMatch(
    ask(goty + "\n\nAnexos da mensagem\n\nPDF privado", "E em 2025?").query,
    /privado/,
  );
});
test("a seleção rejeita outra edição republicada e separa palpite de resultado", () => {
  const plan = factPlan(goty, now);
  const other = {
    ...current,
    title: "GOTY 2026: os vencedores",
    url: "https://teste.example/b",
  };
  const selected = assess(
    [outdated, forecast, current, other, official],
    plan,
    2,
    now,
  );
  assert.equal(selected.enough, true);
  assert.deepEqual(selected.rows, [official, current]);
  assert.equal(assess([outdated], plan, 4, now).rows.length, 0);
  assert.equal(assess([forecast], plan, 4, now).enough, false);
  assert.equal(
    assess([current], factPlan("Qual o placar do jogo agora?", now), 4, now)
      .rows.length,
    0,
  );
});
test("todos os planos consultam o Google antes de recorrer a uma única busca básica", async (t) => {
  freeze(t);
  let calls = 0;
  const order = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (/tavily|serper|news.google/.test(url))
      order.push(new URL(url).hostname);
    if (url !== "https://api.tavily.com/search")
      return new Response(null, { status: 503 });
    calls++;
    assert.equal(url, "https://api.tavily.com/search");
    const input = JSON.parse(init.body);
    assert.match(input.query, /Game Awards 2026/);
    assert.equal(input.search_depth, "basic");
    assert.equal(input.include_published_date, true);
    return Response.json({
      results: [outdated, forecast, official, current].map(apiResult),
    });
  });
  for (const tier of ["essential", "prisma", "apex"]) {
    const rows = await research(goty, "web", tier, env);
    assert.deepEqual(
      rows.map((x) => x.url),
      [official.url, current.url],
    );
    const data = evidenceContext(rows);
    assert.match(data, /thegameawards.com/);
    assert.doesNotMatch(data, /test-only|2025|favoritos/);
  }
  assert.equal(calls, 3);
  for (let i = 0; i < order.length; i += 3)
    assert.deepEqual(order.slice(i, i + 3), [
      "google.serper.dev",
      "news.google.com",
      "api.tavily.com",
    ]);
});
test("reformula consulta fraca e usa alternativas sem repassar credenciais", async (t) => {
  freeze(t);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const dest = new URL(url);
    requests.push(dest.hostname);
    if (dest.hostname === "api.tavily.com")
      return Response.json({ results: [outdated, forecast].map(apiResult) });
    if (dest.hostname === "google.serper.dev") {
      assert.match(JSON.parse(init.body).q, /2026 Game of the Year winner/);
      assert.doesNotMatch(init.body, /vencedor/);
      return Response.json({
        organic: [
          {
            link: current.url,
            snippet: current.excerpt,
            title: current.title,
            date: current.date,
          },
        ],
      });
    }
    assert.doesNotMatch(
      JSON.stringify(init.headers) || "",
      /test-only|test-other/,
    );
    assert.equal(init.redirect, "manual");
    return new Response(null, { status: 503 });
  });
  const rows = await research(goty, "web", "essential", env);
  assert.deepEqual(
    rows.map((x) => x.url),
    [current.url],
  );
  assert.ok(requests.includes("api.gdeltproject.org"));
  assert.equal(requests.filter((x) => x === "api.tavily.com").length, 1);
  assert.equal(requests.filter((x) => x === "google.serper.dev").length, 1);
});
test("sem chave ou com falha do índice, lê trechos de bases públicas", async (t) => {
  freeze(t);
  t.mock.method(globalThis, "fetch", async (url) => {
    const dest = new URL(url);
    if (dest.hostname === "en.wikipedia.org") {
      assert.equal(dest.searchParams.get("gsrsearch"), "The Game Awards 2026");
      return Response.json({
        query: {
          pages: [
            {
              pageid: 41,
              title: "The Game Awards 2026",
              extract: "A game won Game of the Year.",
            },
          ],
        },
      });
    }
    return new Response(null, { status: 429 });
  });
  for (const keys of [{}, env]) {
    const rows = await research(goty, "web", "essential", keys);
    assert.equal(rows[0].via, "Wikipédia");
    assert.match(rows[0].excerpt, /Game of the Year/);
  }
});
test("desligar ou restringir o domínio não permite consultas paralelas fora da escolha", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response(null, { status: 500 });
  });
  for (const [text, mode] of [
    [goty, "off"],
    ["Procure algo na SEP", "academic"],
    ["Opiniões no Reddit", "community"],
    ["Minha senha é secreta", "web"],
  ])
    assert.deepEqual(await research(text, mode, "essential", {}), []);
  assert.equal(calls, 0);
});
test("Europe PMC devolve o resumo e a publicação, sem confundir a data de consulta", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const dest = new URL(url);
    if (dest.hostname === "api.crossref.org")
      return Response.json({ message: { items: [] } });
    assert.equal(dest.hostname, "www.ebi.ac.uk");
    assert.equal(dest.searchParams.get("resultType"), "core");
    return Response.json({
      resultList: {
        result: [
          {
            source: "MED",
            id: "1234",
            title: "Teste",
            abstractText: "Resumo.",
            firstPublicationDate: "2023-08-03",
          },
        ],
      },
    });
  });
  const rows = await research(
    "Artigos sobre diabetes",
    "academic",
    "essential",
    {},
  );
  assert.equal(rows[0].url, "https://europepmc.org/article/MED/1234");
  assert.equal(rows[0].date, "2023-08-03");
  assert.equal(rows[0].excerpt, "Resumo.");
});
test("estado real do servidor e cotas orientam as capacidades", () => {
  const usage = { image: { limit: 5, used: 4 }, audio: { limit: 20, used: 8 } };
  const tools = { ...env, AI: {}, GEMINI_API_KEY: "dummy-key" };
  const text = toolContext(tools, "prisma", "auto", "web", usage, false);
  assert.equal(availableTools(tools).image, true);
  assert.match(text, /Revolutx Prisma/);
  assert.match(text, /restante hoje 1\./);
  assert.match(text, /vídeo indisponível/);
  assert.doesNotMatch(text, /dummy-key|test-only/);
  assert.match(
    toolContext({}, "essential", "off", "off", usage, false),
    /desligada pela pessoa/,
  );
});
test("contexto longo recupera instruções pertinentes sem recuperar anexos ou dados sensíveis", () => {
  const history = [
    { role: "user", text: "Projeto Andorinha tem fundo cinza." },
    { role: "user", text: "Projeto Andorinha senha secreta." },
    { role: "user", text: "Projeto Andorinha anexado.", file: { name: "a" } },
    { role: "assistant", text: "x".repeat(84000) },
    { role: "assistant", text: "z".repeat(3200) },
    { role: "user", text: "Qual a cor do projeto Andorinha?" },
  ];
  const messages = context(history, [], "geral", false);
  assert.match(messages[0].content, /fundo cinza/);
  assert.doesNotMatch(messages[0].content, /secreta|anexado/);
  assert.equal(interpret(messages).query, history.at(-1).text);
});
test("formato vertical ou horizontal usa uma geração, o padrão conserva o modelo anterior", async () => {
  let calls = [];
  const AI = {
    run: async (model, opts) => {
      if (opts.multipart) {
        const data = await new Response(opts.multipart.body, {
          headers: { "Content-Type": opts.multipart.contentType },
        }).formData();
        calls.push([model, data.get("width"), data.get("height")]);
      } else calls.push([model, opts.steps]);
      return { image: "/9j/test" };
    },
  };
  for (const q of ["Foto vertical 9:16", "Cena em 16:9", "Uma xícara"])
    await generateArt({ AI }, "essential", q, "");
  assert.deepEqual(
    calls.map((c) => c.slice(1)),
    [["432", "768"], ["768", "432"], [4]],
  );
  assert.match(calls[0][0], /flux-2-klein-4b/);
  assert.match(calls[2][0], /flux-1-schnell/);
  assert.equal(generatedImageType("data:text/html,oi"), "");
  assert.equal(generatedImageType("UklGRnp6enpXRUJQ"), "webp");
});
test("o aplicativo envia web no modo automático para fatos recentes e mantém os controles explícitos", () => {
  const conversation = (...lines) => [
    { role: "system", content: "contexto" },
    ...lines.map((content) => ({ role: "user", content })),
  ];
  const first = conversation(goty);
  assert.equal(outgoingSearch(first, "auto"), "web");
  assert.equal(outgoingSearch(first, "off"), "off");
  assert.equal(outgoingSearch(first, "academic"), "academic");
  assert.equal(outgoingSearch(first, "auto", [{}]), "off");
  assert.equal(
    outgoingSearch(conversation(goty + "\n\nAnexos da mensagem\ntexto")),
    "off",
  );
  assert.equal(outgoingSearch(conversation(goty + " Sem pesquisar")), "off");
  assert.equal(outgoingSearch(conversation("Traduza: " + goty)), "auto");
  assert.equal(outgoingSearch(conversation("Quanto é 2 + 3?")), "auto");
  const follow = conversation(goty, "E no ano passado?");
  const setting = outgoingSearch(follow);
  assert.equal(setting, "web");
  assert.match(interpret(follow, setting).query, /goty.*ano passado/);
  assert.equal(first.at(-1).content, goty);
});
