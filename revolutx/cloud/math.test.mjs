import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import katex from "../vendor/katex/katex.min.js";
import markdownit from "../vendor/markdown-it.min.js";
import { renderQuestion } from "../js/math.js";

Object.assign(globalThis, { katex, markdownit });
const { renderReply } = await import("../js/rich-text.js");
const refs = [{ url: "https://example.org/ref", title: "Referência" }];
const count = (html) => html.match(/<math\b/g)?.length || 0;
const taylor = "\\[\ne^x = \\sum_{n=0}^{\\infty} \\frac{x^n}{n!}.\n\\]";

test("KaTeX local na pergunta, resposta e demonstração", () => {
  const src =
    "Para $x$, $P$ e $R$, prove que \\(e \\notin \\mathbb{Q}\\).\n" + taylor;
  for (const html of [renderQuestion(src), renderReply(src)]) {
    assert.equal(count(html), 5);
    assert.match(html, /class="katex-display"/);
    assert.match(html, /display="block"/);
    assert.match(html, /<mfrac>/);
    assert.match(html, /annotation encoding="application\/x-tex"/);
  }
});
test("fórmulas completas entram durante o fluxo e as demais aguardam fechamento", () => {
  const start = "Seja $P$.\n";
  for (let i = 2; i < taylor.length; i++) {
    const html = renderReply(start + taylor.slice(0, i), refs, true);
    assert.equal(count(html), 1, i + " " + html.slice(-90));
    assert.match(html, /rx-pending/);
    assert.ok(!html.includes("\\sum"));
  }
  assert.equal(count(renderReply(start + taylor, refs, true)), 2);
  assert.match(renderReply("Temos \\(a+b", [], true), /rx-pending/);
  assert.equal(
    count(renderReply("Temos \\(a+b\\). Ainda escrevendo", [], true)),
    1,
  );
  assert.doesNotMatch(renderReply("Incompleto $a+b", []), /rx-pending/);
  assert.match(renderReply("Incompleto $a+b", []), /\$a\+b/);
});
test("blocos multilinha, matrizes, ambientes e listas", () => {
  const input =
    "$$\n\\begin{pmatrix}1 & 2 \\\\ 3 & 4\\end{pmatrix}\n$$\n\n" +
    "\\begin{align}\nx &= 1\\\\\ny &= 2\n\\end{align}\n\n- **Um** $x_1$ e $$x_2$$";
  const html = renderReply(input);
  assert.equal(count(html), 4);
  assert.match(html, /<mtable/);
  assert.match(html, /<strong>Um/);
  assert.match(html, /<ul>/);
});
test("valores monetários, código literal e barras escapadas não viram fórmulas", () => {
  const tick = String.fromCharCode(96);
  const input =
    "R$ 400, R$289, US$20, $5 ou $10. \\$literal\\$.\n\n" +
    tick +
    "$x$" +
    tick +
    "\n\n" +
    tick.repeat(3) +
    "tex\n\\[x\\]\n" +
    tick.repeat(3);
  for (const html of [renderReply(input), renderQuestion(input)]) {
    assert.equal(count(html), 0);
    assert.match(html, /R\$ 400, R\$289/);
  }
  assert.equal(
    count(renderReply("R$ 289 ao multiplicar por $0,85$ e $0,85$.")),
    2,
  );
});
test("o filtro de fontes preserva intervalos e índices em LaTeX", () => {
  const html = renderReply("Se $x \\in [1, 4]$, use \\(a[2]\\) [1].", refs);
  assert.equal(count(html), 2);
  assert.match(html, /\[1, 4\]/);
  assert.match(html, /a\[2\]/);
  assert.doesNotMatch(html, /\[1\]/);
});
test("limites, comandos não confiáveis e saída inválida não criam HTML ativo", () => {
  for (const render of [renderReply, renderQuestion]) {
    const html = render(
      "$\\href{https://example.org}{x}$ e $\\includegraphics{https://example.org/x.jpg}$ e $\\htmlId{teste}{abc}$",
    );
    assert.doesNotMatch(html, /<a\b|<img\b|id="teste"/);
    const bad = render('$\\inexistente{<img src=x onerror="alert(0)">}$ e $x$');
    assert.equal(count(bad), 1);
    assert.ok(bad.includes("&lt;img"));
    assert.equal(count(render("$\\def\\a{\\a}\\a$ e $x$")), 1);
    assert.equal(count(render("$" + "x".repeat(6100) + "$")), 0);
  }
});
test("versão da biblioteca, folhas de estilo e fontes disponíveis no cache offline", async () => {
  const root = new URL("../", import.meta.url);
  const read = (name) => readFile(new URL(name, root), "utf8");
  const sw = await read("sw.js"),
    html = await read("index.html");
  const css = await read("vendor/katex/katex.min.css");
  const fonts = Array.from(
    css.matchAll(/url\(fonts\/KaTeX_([-\w]+)\.woff2\)/g),
    (m) => m[1],
  );
  assert.equal(fonts.length, 20);
  assert.equal(katex.version, "0.19.1");
  for (const file of ["katex.min.js", "katex.min.css"]) {
    assert.ok(html.includes("./vendor/katex/" + file + "?rx="));
    assert.ok(sw.includes('"vendor/katex/' + file + '"'));
  }
  for (const name of fonts) {
    assert.ok(sw.includes(name));
    const data = await readFile(
      new URL("vendor/katex/fonts/KaTeX_" + name + ".woff2", root),
    );
    assert.equal(data.subarray(0, 4).toString(), "wOF2");
  }
});
test("pontuação acompanha a fórmula curta sem alterar o LaTeX copiado", () => {
  for (const render of [renderReply, renderQuestion]) {
    const html = render("Para $P$, seja $Q$.");
    assert.equal(html.match(/class="rx-bound"/g).length, 2);
    assert.match(html, /data-tex="\$P\$"/);
    assert.match(html, /<\/span>,<\/span> seja /);
    assert.match(html, /<\/span>\.<\/span>/);
  }
  assert.doesNotMatch(renderReply("$$x$$"), /rx-bound/);
  assert.match(renderReply("$x$ [1].", refs), /<\/span>\.<\/span>/);
});
