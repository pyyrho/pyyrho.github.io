import test from "node:test";
import assert from "node:assert/strict";
import {
  formats,
  sample,
  detectProject,
  checkSource,
  extractProject,
  projectContext,
  projectSearch,
  cellNumber,
  rowsOf,
  slidesOf,
} from "../js/projects.js";
import { searchTurn } from "../js/research.js";
test("Os modelos de projeto abrem sem uma conta e suportam revisões completas", () => {
  for (const [kind, f] of Object.entries(formats)) {
    const src = sample(kind);
    checkSource(kind, src);
    const block = "```" + f.ext + "\n" + src + "\n```";
    assert.equal(extractProject(kind, block), src);
    assert.equal(extractProject(kind, block.slice(0, -3)), null);
    assert.equal(extractProject(kind, block + "\n" + block), null);
  }
  assert.equal(extractProject("site", "<html><body>Erro"), null);
  assert.equal(extractProject("__proto__", "xxx"), null);
  assert.equal(extractProject("site", sample("site")), sample("site"));
});
test("A intenção do pedido é separada de perguntas e da edição de imagem", () => {
  for (const [request, kind] of [
    ["Crie um site para uma padaria", "site"],
    ["Monta uma apresentação", "slides"],
    ["Pode fazer um relatório?", "document"],
    ["Crie uma planilha de vendas", "sheet"],
    ["Faça um programa Python", "python"],
    ["Como criar um site?", ""],
    ["Crie uma imagem para meu site", ""],
    ["Não faça um site", ""],
    ["Explique o Python", ""],
    ["Edite a foto", ""],
    ["Agora mude a cor", "site"],
    ["altere minha senha", ""],
  ])
    assert.equal(detectProject(request, "site"), kind, request);
});
test("Planilhas mantêm códigos, decimais locais e texto entre aspas", () => {
  assert.deepEqual(
    rowsOf('\uFEFFNome;Preço\r\n"Um; dois";1,50\r\n"Nome ""A""";0'),
    [
      ["Nome", "Preço"],
      ["Um; dois", "1,50"],
      ['Nome "A"', "0"],
    ],
  );
  assert.deepEqual(rowsOf('Nome,Valor\n"com\nquebra",12')[1], [
    "com\nquebra",
    "12",
  ]);
  assert.equal(cellNumber("0001"), null);
  assert.equal(cellNumber("-1,25"), -1.25);
  assert.throws(() => rowsOf('A;B\n"oi;4'));
  assert.throws(() => rowsOf("A;B\nX;5;1"));
  assert.throws(() => rowsOf("A;B\n" + "A;1\n".repeat(1001)));
  assert.throws(() => slidesOf("# ok\n---\n"));
});
test("Alterações simples não acionam a web e o código e as notas ficam fora da consulta", () => {
  const turn = (content) => [
    { role: "system", content: "Revolutx" },
    { role: "user", content },
  ];
  assert.equal(projectSearch(turn("Agora mude o título")), "off");
  assert.equal(projectSearch(turn("Busque notícias recentes"), [{}]), "off");
  const m = turn("Crie uma planilha com a cotação atual do dólar");
  assert.equal(projectSearch(m), "web");
  projectContext(
    m,
    "sheet",
    { projectKind: "sheet", source: "id;segredo\n1;privado" },
    "apenas eu",
  );
  assert(m[1].content.includes("privado"));
  assert(!searchTurn(m, "web").text.match(/privado|segredo|apenas eu/));
  const n = turn("Faça um site");
  projectContext(n, "site", { projectKind: "sheet", source: "outra planilha" });
  assert(!n[1].content.includes("outra planilha"));
  assert.throws(() => projectContext(turn("x".repeat(96000)), "site"));
});

import { miniHTML, miniSpec, visualSpec } from "../js/creative.js";
import { exportsFor } from "../js/projects.js";
test("O editor identifica o tipo pedido sem transformar perguntas comuns em programas", () => {
  for (const [question, kind] of [
    ["Crie um jogo da memória sobre planetas", "mini"],
    ["Faça uma lista de tarefas", "mini"],
    ["Crie um quiz de astronomia", "mini"],
    ["Gere um gráfico interativo", "visual"],
    ["Crie um fluxograma", "visual"],
    ["Monte uma cena 3D", "visual"],
    ["Faça um programa Python usando SciPy", "science"],
    ["Prepare uma verificação em Z3", "logic"],
    ["Crie um relatório de pesquisa", "report"],
    ["O que é uma cena 3D?", ""],
    ["Faça um banner para o quiz", ""],
  ])
    assert.equal(detectProject(question), kind, question);
  for (const key of Object.keys(formats))
    assert(exportsFor(key).every(Boolean));
});
test("O miniapp exportado trata título, tarefas e respostas como dados", () => {
  const src = JSON.stringify({
    type: "tasks",
    title: "</script><script>alert(1)</script>",
    items: ["<img onerror=alert(1)>"],
  });
  const out = miniHTML(src);
  assert.equal(out.match(/<script>/g).length, 1);
  assert.equal(out.match(/<\/script>/g).length, 1);
  assert(!out.includes("<img onerror"));
  assert.throws(() =>
    miniSpec(
      JSON.stringify({ type: "memory", title: "Jogo", items: ["X", "X"] }),
    ),
  );
  assert.throws(() =>
    miniSpec(
      JSON.stringify({
        type: "quiz",
        title: "Jogo",
        items: [{ question: "Qual?", options: ["sol", "lua"], answer: 2 }],
      }),
    ),
  );
  assert.throws(() => miniSpec('{"type":"raw","title":"JS","items":[]}'));
});
test("O laboratório limita formatos, cenas e ações de diagrama", () => {
  assert.equal(visualSpec(sample("visual")).type, "diagram");
  assert.throws(() =>
    visualSpec('flowchart TD\nA-->B\nclick B href "https://example.org"'),
  );
  assert.throws(() => visualSpec("flowchart TD\nA[<script>]"));
  assert.throws(() =>
    visualSpec('{"type":"chart","labels":["A"],"values":[1,2],"title":"T"}'),
  );
  assert.throws(() =>
    visualSpec(
      '{"type":"scene","objects":[{"form":"cube","xyz":[0,0,0],"color":"#abcdef","size":100}]}',
    ),
  );
  assert.throws(() => checkSource("logic", '(include "arquivo")\n(check-sat)'));
  assert.throws(() => checkSource("logic", "(assert true)"));
});
test("A pesquisa do relatório obedece ao bloqueio explícito e resguarda notas, revisões e anexos", () => {
  const question = (content) => [
    { role: "system", content: "x" },
    { role: "user", content },
  ];
  assert.equal(
    projectSearch(question("Transporte público no Brasil"), [], true),
    "web",
  );
  assert.equal(
    projectSearch(question("Transporte público sem internet"), [], true),
    "off",
  );
  assert.equal(projectSearch(question("Corrija o texto"), [], true), "off");
  assert.equal(
    projectSearch(question("Transporte público no Brasil"), [{}], true),
    "off",
  );
  assert.equal(
    projectSearch(
      question("Pesquise artigos científicos sobre Marte"),
      [],
      true,
    ),
    "academic",
  );
  const m = question("Pesquise os dados do metrô");
  projectContext(
    m,
    "report",
    { projectKind: "report", source: "versão particular" },
    "nota pessoal",
  );
  assert(!searchTurn(m, "web").text.match(/versão particular|nota pessoal/));
  assert.deepEqual(exportsFor("report"), ["docx", "md", "pdf"]);
});
