import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { interpret } from "./conversation.js";
import { catalogRequest, searchCatalog } from "./catalogs.js";
import { research } from "./search.js";
import { routeSearch } from "../js/research.js";
import { context } from "../js/engine.js";
import { chooseNotes } from "../js/chat-memory.js";
import { widget, visualHint, specFrom } from "../js/adaptive.js";
import { textRanges, changeText } from "../js/workspace.js";
const lookup = (query, mode) =>
  worker.fetch(
    new Request("https://studio.example/api/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, mode }),
    }),
    {
      LIMITER: { limit: async () => ({ success: true }) },
      TAVILY_API_KEY: "private",
      SERPER_API_KEY: "private",
    },
  );
test("Consulta acadêmica pelo servidor usa índice público, sem chaves nem anexos", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push([String(url), !!opts.headers?.Authorization]);
    return Response.json({
      message: {
        items: [{ title: ["Introdução à lógica"], DOI: "10.1012/teste" }],
      },
    });
  });
  const data = await (
    await lookup(
      "Introdução à lógica\n\nAnexo de texto\nconteúdo confidencial",
      "academic",
    )
  ).json();
  assert.equal(data.mode, "academic");
  assert.equal(data.sources[0].url, "https://doi.org/10.1012/teste");
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], false);
  assert(!calls[0][0].includes("confidencial"));
  assert.equal(new URL(calls[0][0]).hostname, "api.crossref.org");
});
test("Catálogos públicos respeitam as opções de pesquisa e descartam modos inexistentes", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return Response.json({});
  });
  for (const [q, mode] of [
    ["uma referência", "outro"],
    ["Minha senha é privada", "github"],
    ["Sem pesquisa, explique isso", "math"],
  ])
    assert.equal((await lookup(q, mode)).status, 400);
  assert.deepEqual(
    await searchCatalog("Exemplo", "https://example.com", undefined),
    [],
  );
  assert.equal(calls, 0);
});
test("Só repositórios públicos com nome válido e endereço canônico entram na lista", async (t) => {
  let inspected = false;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url.origin, "https://api.github.com");
    assert.equal(url.pathname, "/search/repositories");
    assert.equal(url.searchParams.get("q"), "estudos");
    assert.equal(opts.redirect, "manual");
    assert.deepEqual(Object.keys(opts.headers).sort(), [
      "Accept",
      "User-Agent",
    ]);
    assert(!Object.hasOwn(opts, "credentials"));
    inspected = true;
    return Response.json({
      items: [
        {
          private: false,
          full_name: "test/simples",
          html_url: "https://example.com",
          description: "<p>livros</p>",
        },
        { private: true, full_name: "test/secreto" },
        { full_name: "test/a" },
        { private: false, full_name: "test/.." },
      ],
    });
  });
  const { sources } = await (await lookup("estudos", "github")).json();
  assert(inspected);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].url, "https://github.com/test/simples");
  assert.equal(sources[0].excerpt, "livros");
});
test("As duas comunidades são distintas e a identificação de perguntas é numérica", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.hostname, "api.stackexchange.com");
    return Response.json({
      items: [
        { question_id: 21, title: "P &amp; Q", tags: ["logic"] },
        { question_id: "x", title: "outra" },
      ],
    });
  });
  for (const key of ["math", "stackoverflow"]) {
    const { sources } = await (await lookup("Logic", key)).json();
    assert.equal(sources.length, 1);
    assert.equal(
      sources[0].url,
      "https://" +
        (key === "math" ? "math.stackexchange" : "stackoverflow") +
        ".com/questions/21",
    );
    assert.equal(sources[0].title, "P & Q");
  }
});
test("Cada catálogo recusa redirecionamento sem repassar dados da requisição", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, init });
    return new Response(
      JSON.stringify({
        items: [
          { private: false, full_name: "a/b", title: "x", question_id: 12 },
        ],
      }),
      { status: 307, headers: { Location: "https://example.invalid/" } },
    );
  });
  for (const mode of ["github", "math", "stackoverflow"]) {
    const res = await lookup("series", mode);
    assert.deepEqual((await res.json()).sources, []);
  }
  assert.equal(calls.length, 3);
  for (const { url, init } of calls) {
    assert(["api.github.com", "api.stackexchange.com"].includes(url.hostname));
    assert.equal(init.redirect, "manual");
    assert.deepEqual([...new Headers(init.headers).keys()].sort(), [
      "accept",
      "user-agent",
    ]);
    assert.equal(init.body, undefined);
    assert(!Object.hasOwn(init, "credentials"));
  }
});
test("Falha, excesso de dados ou indisponibilidade do catálogo não inventam fonte", async (t) => {
  let step = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      [
        new Response("erro", { status: 503 }),
        new Response("a".repeat(400001)),
        new Response("formato ausente"),
      ][step++],
  );
  for (let i = 0; i < 3; i++)
    assert.deepEqual(
      (await (await lookup("cálculo", "math")).json()).sources,
      [],
    );
});
test("Edição visual preserva estilos, quebra de linha e o restante da página", () => {
  const html =
    '<style>/* <p>ignore</p> */</style><!-- <h1>não</h1> --><main><h1 class="top">Um<br>título</h1><p>Olá</p></main>';
  const fields = textRanges(html);
  assert.equal(fields.length, 2);
  assert.equal(fields[0].value, "Um\ntítulo");
  assert.equal(
    changeText(html, fields[0], "A & B\n<c>"),
    html.replace("Um<br>título", "A &amp; B<br>&lt;c&gt;"),
  );
  assert.throws(() => changeText(" " + html, fields[0], "teste"));
  assert.deepEqual(textRanges("<script>const t='<p>não</p>'</script>"), []);
});
test("Modo de estudo rejeita alternativas repetidas, gabaritos inválidos e elementos livres", () => {
  const item = {
    question: "2+3?",
    options: ["4", "5"],
    answer: 2,
    why: "Somar.",
  };
  const parse = (a) =>
    specFrom(
      JSON.stringify({
        title: "Tema",
        type: "study",
        items: [{ ...item, ...a }],
      }),
    );
  assert(!parse({ answer: 0 }));
  assert(!parse({ answer: 3 }));
  assert(!parse({ options: [" A", "a"] }));
  assert(!parse({ why: "" }));
  assert(!widget(parse({ options: ["<button>", "B"] })).includes("<button>"));
  assert(!visualHint("Me teste sem gabarito"));
  assert.match(visualHint("Teste meus conhecimentos de cálculo"), /study/);
});
test("Ajustar parâmetros da função mantém controles de teclado e discrimina tipos de curva", () => {
  const draw = (a, b, c) => widget({ type: "curve", title: "f", a, b, c });
  assert.match(draw(1, 0, -2), /Δ = 8/);
  assert.match(draw(1, 2, 1), /raiz real dupla/);
  assert.match(draw(0, 0, 0), /constante/);
  assert.match(draw(0, -1, 3), /decrescente/);
  assert.match(draw(1, 0, 5), /Sem raízes reais/);
  assert.match(draw(2, 2, 3), /Coeficiente a/);
});
test("O contexto recupera o tema mesmo com termos diferentes e exclui rascunhos ou dados sensíveis", () => {
  const input = [
    { role: "user", text: "Tínhamos escolhido ZFC como base" },
    { role: "user", text: "ZFC e minha senha privada" },
    { role: "user", text: "ZFC texto anexo", file: { name: "nota" } },
    { role: "assistant", text: "a".repeat(84000) },
    { role: "user", text: "E se usarmos HoTT?" },
  ];
  const a = context(input, [], "geral", false);
  assert(a[0].content.includes("escolhido ZFC"));
  assert(!a[0].content.includes("senha privada"));
  assert(!a[0].content.includes("texto anexo"));
  assert.equal(
    chooseNotes(
      [
        { enabled: false, text: "MLTT" },
        { enabled: true, text: "senha" },
        { enabled: true, text: "ZFC" },
      ],
      "HoTT",
    ),
    "ZFC",
  );
});
test("Dicas e mudanças de notação não exigem busca externa", () => {
  const next = (s) =>
    interpret([
      { role: "system", content: "pt" },
      { role: "user", content: "Demonstre o teorema." },
      { role: "user", content: s },
    ]);
  assert.equal(next("Agora sem símbolos").intent, "off");
  assert.match(next("Agora sem símbolos").guidance, /só com palavras/);
  assert.match(next("Me dê só uma dica").guidance, /próxima pista/);
  assert.match(next("E se eu usar MLTT?").guidance, /fundamentos/);
  assert.equal(routeSearch("Há novidades sobre matemática?"), "web");
});
test("O chat usa o catálogo solicitado sem chamar outro índice quando a lista já está disponível", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push({ url: new URL(url), opts });
    const repo = url.hostname === "api.github.com";
    return Response.json({
      items: Array.from({ length: 5 }, (_, i) =>
        repo
          ? {
              private: false,
              full_name: "grupo/estudo-" + i,
              language: "Python",
            }
          : { title: "Questão " + i, question_id: 1000 + i },
      ),
    });
  });
  const sent = [
    [
      "Pesquise no GitHub repositórios de geometria computacional",
      "github",
      "geometria computacional",
    ],
    [
      "Encontre repositórios públicos sobre lógica no GitHub?",
      "github",
      "lógica",
    ],
    [
      "Procure no Stack Overflow perguntas sobre pandas merge",
      "stackoverflow",
      "pandas merge",
    ],
    [
      "Busque no Mathematics Stack Exchange questões sobre Taylor series",
      "math",
      "Taylor series",
    ],
  ];
  for (const [question, site, topic] of sent) {
    const a = interpret([
      { role: "system", content: "pt" },
      { role: "user", content: question },
    ]);
    assert.notEqual(a.intent, "off");
    const before = calls.length;
    const rows = await research(a.query, a.intent, "essential", {
      TAVILY_API_KEY: "test",
      SERPER_API_KEY: "test",
    });
    assert.equal(calls.length, before + 1);
    assert.equal(rows.length, 4);
    const { url, opts } = calls.at(-1);
    assert(!Object.hasOwn(opts, "credentials"));
    assert.equal(opts.redirect, "manual");
    assert.equal(opts.headers.Authorization, undefined);
    assert.equal(
      url.searchParams.get(site === "github" ? "q" : "intitle"),
      topic,
    );
    if (site !== "github") assert.equal(url.searchParams.get("site"), site);
  }
});
test("Uma lista de títulos não substitui uma resposta técnica ou uma pesquisa desativada", async (t) => {
  for (const q of [
    "Como resolver um erro no GitHub?",
    "Pesquise no GitHub o conteúdo do README",
    "Busque no Stack Overflow a resposta aceita",
    "Pesquise no GitHub meus repositórios privados",
    "Pesquise no GitHub repositórios de teste com minha senha",
    "Pesquise no GitHub repositórios de teste sem pesquisa externa",
  ])
    assert.equal(catalogRequest(q), undefined);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    return Response.json({});
  });
  assert.deepEqual(
    await research(
      "Pesquise no GitHub repositórios de vetores",
      "off",
      "essential",
      {},
    ),
    [],
  );
  assert.deepEqual(
    await research(
      "Procure meus repositórios privados no GitHub",
      "web",
      "essential",
      { TAVILY_API_KEY: "test" },
    ),
    [],
  );
  assert.deepEqual(
    await research(
      "Não pesquise no GitHub repositórios de vetores",
      "web",
      "essential",
      {},
    ),
    [],
  );
  assert.equal(calls.length, 0);
});
test("Se o catálogo falha, a busca de apoio só aceita o domínio solicitado", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push(new URL(url).hostname);
    if (calls.length === 1) return new Response("ocupado", { status: 503 });
    return Response.json({
      results: [
        {
          title: "Outro site",
          url: "https://github.com.example.org/resultado",
        },
        {
          title: "Repositório",
          url: "https://github.com/autor/roteiro",
          content: "Python",
        },
      ],
    });
  });
  const rows = await research(
    "Procure no GitHub projetos em Python",
    "web",
    "prisma",
    { TAVILY_API_KEY: "test" },
  );
  assert.deepEqual(calls, ["api.github.com", "api.tavily.com"]);
  assert.deepEqual(
    rows.map((x) => x.url),
    ["https://github.com/autor/roteiro"],
  );
});

test("Diagnóstico das comunidades não usa a conta, não repete a consulta e obedece ao limite", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const probes = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    probes.push([String(url), init.headers]);
    if (probes.length === 1)
      return new Response("sensitive upstream detail", { status: 403 });
    if (probes.length === 2)
      return Response.json({ items: [{ question_id: 25, title: "Example" }] });
    return new Response("", { status: 429, headers: { "Retry-After": "430" } });
  });
  const status = async (params = "", allowed = true) => {
    const r = await worker.fetch(
      new Request("https://studio.example/api/status" + params),
      { LIMITER: { limit: async () => ({ success: allowed }) } },
    );
    return [r.status, (await r.json()).community];
  };
  const check = "?verify=community&query=personal";
  assert.deepEqual(await status(), [200, undefined]);
  assert.deepEqual(await status(check, false), [429, undefined]);
  assert.equal(probes.length, 0);
  assert.deepEqual(await status(check), [
    200,
    { state: "unavailable", status: 403 },
  ]);
  assert.deepEqual(await status(check), [
    200,
    { state: "unavailable", status: 403 },
  ]);
  assert.equal(probes.length, 1);
  assert(!JSON.stringify(probes).includes("personal"));
  now += 301000;
  assert.deepEqual(await status(check), [
    200,
    { state: "available", status: 200 },
  ]);
  now += 301000;
  assert.deepEqual(await status(check), [
    200,
    { state: "limited", status: 429 },
  ]);
  assert.deepEqual(await searchCatalog("numpy", "stackoverflow"), []);
  now += 301000;
  assert.deepEqual(await status(check), [200, { state: "limited" }]);
  assert.equal(probes.length, 3);
});
