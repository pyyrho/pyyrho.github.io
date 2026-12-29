import test from "node:test";
import assert from "node:assert/strict";
import markdownit from "../vendor/markdown-it.min.js";
import { specFrom, summary, visualHint, widget } from "../js/adaptive.js";
import { calculate } from "../js/response-tools.js";
import { tableSpec } from "../js/plots.js";
import { projectRequested } from "../js/project-intent.js";
import { routeSearch, declinesVisuals } from "../js/research.js";
globalThis.markdownit = markdownit;
const { renderReply } = await import("../js/rich-text.js");
const parse = (o) => specFrom(JSON.stringify({ title: "Teste", ...o }));
const block = (o) => "```rx-ui\n" + JSON.stringify(o) + "\n```";
const sample = parse({
  type: "chart",
  labels: ["A", "B"],
  values: [12, -5],
  unit: "%",
});
const render = (s) => renderReply(s, [], false, true);
const row = { name: "Início", detail: "Texto de referência" };
const scene = { type: "scene", title: "Água", model: "water" };

test("o chat usa formatos específicos só em perguntas compatíveis", () => {
  for (const [q, kind] of [
    ["Simule juros compostos", "simulator"],
    ["Compare f(x) e g(x)", "curve"],
    ["Faça um painel interativo", "panel"],
    ["Crie um fluxograma de vendas", "diagram"],
    ["Como configurar o wi-fi?", "guide"],
    ["Quero um mapa de Portugal", "map"],
    ["Monte um modelo 3D da água", "scene"],
    ["Abra a tabela periódica", "elements"],
    ["Escreva um convite", "writing"],
    ["Linha do tempo de Roma", "timeline"],
    ["Receita de pão", "recipe"],
    ["Mostre a cotação do euro", "finance"],
    ["Dê as notícias de hoje", "news"],
    ["Placar do jogo", "sports"],
    ["Previsão do tempo no Rio", "weather"],
    ["Onde comprar café?", "shopping"],
  ])
    assert(visualHint(q).includes('"type":"' + kind + '"'), q);
  for (const q of [
    "Olá!",
    "Crie um gráfico com Python",
    "Apenas texto, explique a tabela periódica",
    "Compare sem ilustrações",
  ])
    assert.equal(visualHint(q), "", q);
});
test("a escolha de exibir o gráfico no chat preserva o acesso ao editor", () => {
  for (const q of [
    "Crie um fluxograma",
    "Faça um gráfico interativo",
    "Monte uma cena 3D",
  ])
    assert.equal(projectRequested(q, false), false);
  for (const q of [
    "Crie um fluxograma em Mermaid",
    "Crie um diagrama como projeto",
    "Crie um site",
  ])
    assert.equal(projectRequested(q, false), true);
  assert(projectRequested("Crie um diagrama", true));
});
test("valores atuais acionam pesquisa respeitando as preferências", () => {
  for (const q of [
    "Tempo em Salvador",
    "Histórico da ação PETR4",
    "Melhores preços de celular",
    "Classificação do Brasileirão",
    "Manchetes do dia",
  ]) {
    assert.equal(routeSearch(q), "web", q);
    assert.equal(routeSearch(q, "off"), "off");
    assert.equal(routeSearch(q + " sem pesquisa"), "off");
  }
  assert(declinesVisuals("sem gráficos"));
});
test("um único bloco válido aparece depois do streaming e tem modo textual", () => {
  const s = block(sample);
  assert.match(render(s + "\n" + s), /vk-chart/);
  assert.equal(render(s + "\n" + s).match(/data-rx-view/g).length, 1);
  assert.doesNotMatch(renderReply(s, [], true, true), /vk-chart|series|labels/);
  const plain = renderReply(s, [], false, true, true);
  assert.match(plain, /12 %/);
  assert.doesNotMatch(plain, /button|data-rx-view|rx-ui/);
  assert.doesNotMatch(render("```rx-ui\n{bad:1}\n```"), /bad:1/);
});
test("tabelas só geram comparações para unidades coerentes", () => {
  const head = ["Dia", "A", "B"];
  assert.equal(
    tableSpec(head, [
      ["a", "1", "2"],
      ["b", "2", "3"],
    ]),
    undefined,
  );
  assert.equal(
    tableSpec(head, [
      ["a", "1 kg", "2 kg"],
      ["b", "2 kg", "3 L"],
    ]),
    undefined,
  );
  assert.deepEqual(
    tableSpec(head, [
      ["a", "R$ 1.200,37", "R$ 2"],
      ["b", "R$ 20", "R$ 3"],
    ]).series[0].values,
    [1200.37, 20],
  );
  assert.match(
    render("|Dia|A|B|\n|---|---|---|\n|a|2 kg|4 kg|\n|b|3 kg|8 kg|"),
    /data-vk-series/,
  );
  assert.doesNotMatch(
    renderReply("|A|B|\n|-|-|\n|a|2|\n|b|3|", [], false, true, true),
    /vk-chart/,
  );
  assert(
    !parse({
      ...sample,
      series: [
        { name: "x", values: [1, 2] },
        { name: "x", values: [1, 2] },
      ],
    }),
  );
  assert(!parse({ ...sample, series: [{ name: "x", values: [1, null] }] }));
  assert.match(summary(sample), /B · -5 %/);
});
test("funções usam a mesma escala e recusam coeficientes inválidos", () => {
  const eq = {
    type: "curve",
    a: 1,
    b: 0,
    c: 0,
    compare: { a: 0, b: 2, c: -3 },
  };
  assert.equal(widget(parse(eq)).match(/<polyline/g).length, 2);
  assert.match(summary(parse(eq)), /g\(x\) = 2x − 3/);
  assert(!parse({ ...eq, compare: { a: 1, b: 0, c: null } }));
});
test("calculadoras respeitam taxas efetivas, unidades e limites", () => {
  assert.match(calculate("compound", [1000, 10, 2, 0])[0], /1\.210,00/);
  assert.match(calculate("compound", [500, 0, 1, 100])[0], /1\.700,00/);
  assert.equal(calculate("percent", [200, -10])[0], "180");
  assert.equal(calculate("motion", [5, -1, 3])[0], "10,5 m");
  assert.equal(calculate("area", [4, 5])[0], "20 m²");
  assert(!calculate("compound", [1, 2, 3.5, 0]));
  assert(!calculate("constructor", [1, 2]));
  assert(!parse({ type: "simulator", model: "percent", values: [-1, 10] }));
});
test("ilustrações reconhecem rótulos em outros aplicativos e preservam o texto", () => {
  assert.match(render("Clique em **Preferências**."), /vk-thumb/);
  assert.match(render("Ative a opção **Economia de bateria**."), /vk-switch/);
  assert.match(render("Entrada → Análise → Saída"), /vk-chain/);
  for (const s of [
    "Nunca clique em **Instalar**.",
    "Não toque em **Enviar**.",
    "`Clique em **Salvar**`",
    "```txt\nEntrada → Revisão → Saída\n```",
    "Use a palavra **Preferências**.",
  ])
    assert.doesNotMatch(render(s), /vk-thumb|vk-chain/, s);
});
test("diagramas são acíclicos e guias só aceitam ações visuais fixas", () => {
  const diagram = {
    type: "diagram",
    items: [row, { ...row, parent: 1 }, { ...row, parent: 1, edge: "Não" }],
  };
  assert.match(widget(parse(diagram)), /vk-fork/);
  assert(!parse({ ...diagram, items: [row, { ...row, parent: 2 }] }));
  assert(!parse({ ...diagram, items: [row, { ...row, parent: 0 }] }));
  assert(
    !parse({
      type: "guide",
      items: [
        { ...row, action: "tap" },
        { ...row, action: "script" },
      ],
    }),
  );
});
test("conteúdo datado sem fonte resolvida fica fora do cartão e da cópia", () => {
  const series = [
    { ...row, name: "09h", value: "21 °C", source: 1 },
    { ...row, name: "10h", value: "22 °C", source: 2 },
  ];
  for (const type of ["weather", "finance", "sports", "news", "shopping"]) {
    const spec = parse({ type, items: series });
    assert(!parse({ type, items: [row] }));
    assert(!widget(spec, ["javascript:alert(1)"]).includes("<details"));
    assert.equal(summary(spec, []), "");
    assert.doesNotMatch(summary(spec, ["https://example.org/"]), /10h/);
    assert.match(
      widget(spec, ["https://example.org/"]),
      /href="https:\/\/example.org\//,
    );
  }
  assert.match(
    widget(parse({ type: "weather", items: series }), [
      "https://a.example.org",
      "https://b.example.org",
    ]),
    /vk-trend/,
  );
});
test("painéis têm tamanho limitado e não introduzem HTML, eventos ou links", () => {
  const text = '</textarea><img src=x onerror="alert(1)">';
  const writing = { type: "writing", title: "Documento", text };
  const panel = {
    type: "panel",
    title: "Guia",
    blocks: [sample, scene, writing],
  };
  const html = widget(parse(panel));
  assert(!html.includes("<img"));
  assert.match(html, /&lt;img/);
  assert(!parse({ ...panel, blocks: [scene, panel] }));
  assert(!parse({ ...panel, blocks: [scene, scene, scene, scene] }));
  assert(
    !parse({
      ...panel,
      blocks: [scene, { type: "html", title: "Teste", text }],
    }),
  );
  assert.match(summary(parse(panel)), /Documento/);
});
test("globos e mapas limitam coordenadas e estruturas", () => {
  const point = { xyz: [0, 0, 1], name: "H", size: 0.2 };
  assert(parse({ ...scene, model: "custom", points: [point] }));
  assert(
    !parse({ ...scene, model: "custom", points: [{ ...point, parent: 1 }] }),
  );
  assert(
    !parse({
      ...scene,
      model: "custom",
      points: [{ ...point, xyz: [1, 2, 1e9] }],
    }),
  );
  assert(!parse({ type: "map", points: [{ name: "A", lat: 120, lon: 0 }] }));
  assert.match(
    renderReply(
      "A molécula de água é angular.",
      [],
      false,
      true,
      false,
      "Mostre a água em 3D.",
    ),
    /Explorar em 3D/,
  );
  assert.doesNotMatch(
    renderReply(
      "A molécula de água é angular.",
      [],
      false,
      true,
      true,
      "Mostre a água em 3D.",
    ),
    /Explorar em 3D/,
  );
});
test("prévia é opt-in e nunca executa exemplos ao gerar a resposta", () => {
  for (const lang of ["html", "python"]) {
    const code = "```" + lang + "\n<script>abc</script>\n```";
    assert.match(render(code), /data-vk-code/);
    assert.doesNotMatch(render(code), /<iframe|<script>/);
    assert.doesNotMatch(renderReply(code, [], true), /data-vk-code/);
  }
  assert.doesNotMatch(render("```javascript\nalert('x')\n```"), /data-vk-code/);
});
