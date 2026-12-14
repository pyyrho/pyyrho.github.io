import test from "node:test";
import assert from "node:assert/strict";
import markdownit from "../vendor/markdown-it.min.js";
import { answerSources, sourcesButton, sourcesPanel } from "../js/sources.js";

globalThis.markdownit = markdownit;
const { renderReply, messageText } = await import("../js/rich-text.js");
const sources = [
  { url: "https://example.org/a", title: "Página A" },
  { url: "https://example.org/b", title: "Página B" },
  { url: "https://github.com/docs", title: "Guia de uso" },
  { url: "https://arxiv.org/", title: "Artigos" },
];

test("Fontes é exclusivo das respostas com referências válidas", () => {
  assert.deepEqual(answerSources({ role: "user", sources }), []);
  assert.deepEqual(answerSources({ role: "assistant", sources: {} }), []);
  assert.equal(sourcesButton("test", []), "");
  const rows = answerSources({
    role: "assistant",
    sources: [
      ...sources,
      { url: sources[0].url + "#top", title: "Duplicada" },
      { url: "javascript:alert(1)", title: "Inválida" },
      { url: "https://localhost/test", title: "Local" },
      null,
    ],
  });
  assert.equal(rows.length, 4);
  const button = sourcesButton('a" onclick="alert(1)', rows);
  assert.doesNotMatch(button, /" onclick=|<img/);
  assert.match(button, /Fontes desta resposta \(4\)/);
  assert.equal(button.match(/class="site-mark"/g).length, 3);
  const panel = sourcesPanel(rows);
  assert.equal(panel.match(/rel="noopener noreferrer"/g).length, 4);
  assert.doesNotMatch(panel, /javascript|Duplicada|localhost/);
  for (const source of sources) assert.ok(panel.includes(source.url));
});

test("oculta citações isoladas, múltiplas, em sequência, com link e com ênfase", () => {
  for (const marker of [
    "[1]",
    "[1, 4]",
    "[1,4]",
    "[1–4]",
    "[1][2]",
    "[1] [3]",
    "[1], [2] e [3]",
    "[1](https://example.org/a)",
    "[[1]](https://example.org/a)",
    "**[2]**",
    "*[1]*",
  ]) {
    assert.equal(
      renderReply("Leia " + marker + " aqui" + marker + ".", sources),
      "<p>Leia aqui.</p>\n",
      marker,
    );
  }
  assert.equal(
    renderReply("PEC 221/2019 [1, 4]. A jornada é de 40 horas [1].", sources),
    "<p>PEC 221/2019. A jornada é de 40 horas.</p>\n",
  );
});

test("preserva a pergunta, texto sem pesquisa, código, índices e intervalos", () => {
  const text = "O que é [1, 4]?";
  assert.equal(messageText({ role: "user", text, sources }), text);
  assert.equal(renderReply(text, []), "<p>" + text + "</p>\n");
  const math = "No intervalo [1, 4] use dados[1] ou x[2].";
  assert.equal(renderReply(math, sources), "<p>" + math + "</p>\n");
  const html = renderReply(
    "`[1]` é código [1].\n\n```js\nconst a = [1, 4];\n```",
    sources,
  );
  assert.match(html, /<code>\[1\]<\/code> é código\./);
  assert.ok(html.includes("const a = [1, 4];"));
});

test("preserva texto descritivo e ativa apenas os links consultados", () => {
  const html = renderReply(
    "[Leia](https://example.org/a) e [compare](https://elsewhere.org/) [3].",
    sources,
  );
  assert.match(html, /href="https:\/\/example.org\/a"/);
  assert.match(html, /Leia<\/a> e compare\./);
  assert.doesNotMatch(html, /elsewhere|\[3\]/);
});

test("evita exibir referências parciais durante a escrita", () => {
  for (const tail of [" [", " [1", " [1, ", " [1, 4", " [1](https://exa"]) {
    assert.equal(renderReply("Texto" + tail, sources, true), "<p>Texto</p>\n");
  }
});

test("citações alternativas e a lista de fontes duplicada ficam no painel", () => {
  const base = "O jogo foi anunciado【1】 e premiado ［2，3］.";
  const refs =
    "\n\n- Fonte 1: “Jogo premiado”【1】.\n- Fonte 2: “Jogo anunciado”【2】.";
  assert.equal(
    renderReply(base + refs, sources),
    "<p>O jogo foi anunciado e premiado.</p>\n",
  );
  assert.equal(renderReply("Resposta 【1", sources, true), "<p>Resposta</p>\n");
  assert.match(renderReply(base + refs, []), /Fonte 1/);
  assert.match(
    renderReply("Use `【1】` no exemplo.", sources),
    /<code>【1】<\/code>/,
  );
  assert.match(
    renderReply(
      "Comparação\n\n- Fonte 1: fala de preço.\n- Fonte 2: discute a data.",
      sources,
    ),
    /discute a data/,
  );
  assert.match(renderReply(refs, sources), /Fonte 1/);
});
