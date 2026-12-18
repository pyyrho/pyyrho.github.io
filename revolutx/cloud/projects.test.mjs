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
test("Os cinco modelos abrem sem uma conta e suportam revisões completas", () => {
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
