// Offline, parameterized behavior checks. No user chats, provider calls or scores for model prose.
import assert from "node:assert/strict";
import { interpret } from "./conversation.js";
import { calculate, evaluateJobs } from "./workbench.js";
import { routeSearch, searchQuery, trustedUrl } from "../js/research.js";
import { chooseNotes } from "../js/chat-memory.js";
import { instantGreeting } from "../js/greeting.js";
import { detectProject } from "../js/projects.js";
import { pathAllowed, inspectFiles } from "../js/workspace.js";
import { specFrom, visualHint, widget } from "../js/adaptive.js";
let total = 0;
function suite(label, count, run) {
  let ok = 0;
  const seen = new Set();
  run((name, test) => {
    assert(!seen.has(name), name);
    seen.add(name);
    try {
      test();
      ok++;
    } catch (err) {
      throw new Error(label + " · " + name, { cause: err });
    }
  });
  assert.equal(ok, count);
  total += ok;
  console.log(label, ok);
}
const ask = (prior, question) =>
  interpret([
    { role: "system", content: "linguagem clara" },
    { role: "user", content: prior },
    { role: "assistant", content: "Dado anterior sem valor de prova" },
    { role: "user", content: question },
  ]);
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
const topics = [
  "ZFC",
  "HoTT",
  "MLTT",
  "validade",
  "economia",
  "evolução",
  "desenho",
  "Java",
  "integrais",
  "geometria",
];
suite("Interpretação e contexto", 200, (t) => {
  for (const name of [
    "GOTY",
    "Oscar",
    "Grammy",
    "Campeonato Mundial",
    "Copa do Mundo",
    "Brasileirão",
    "The Game Awards",
    "Prêmio de literatura",
    "Copa do Brasil",
    "Festival de Cinema",
  ]) {
    for (const n of range(10)) {
      const year = 2012 + n;
      t(name + year, () => {
        const a = ask(
          "Quem venceu o " + name + " em 2024?",
          "E em " + year + "?",
        );
        assert.equal(a.intent, "web");
        assert(a.query.includes(String(year)));
        assert(!a.query.includes("2024"));
        assert(!a.query.includes("Dado anterior"));
      });
    }
  }
  for (const topic of topics)
    for (const next of [
      "E se eu mudar a definição?",
      "Qual a diferença entre eles?",
      "Agora sem símbolos",
      "Nesse caso, por quê?",
      "O segundo.",
    ]) {
      t(topic + next, () => {
        const a = ask("Compare duas abordagens de " + topic + ".", next);
        assert(a.guidance.includes("última comparação"));
        assert.equal(a.intent, "off");
      });
    }
  for (const [key, aliases] of Object.entries({
    ZFC: ["MLTT", "HoTT", "univalência", "conjuntista", "fundamentos"],
    Android: ["apk", "smartphone", "celular", "webview", "Android"],
    programação: ["código", "compilador", "depurar", "sintaxe", "debug"],
    cálculo: ["integrais", "limites", "derivada", "Taylor", "integral"],
    frontend: ["HTML", "css", "react", "layout", "responsivo"],
    lógica: ["inferência", "premissas", "predicados", "semântica", "dedução"],
    backend: ["Flask", "Django", "servidor", "express", "endpoints"],
    geometria: [
      "polígonos",
      "circunferência",
      "ângulos",
      "euclidiana",
      "triângulos",
    ],
    livros: ["obra", "autor", "capítulo", "leitura", "edição"],
    estudo: ["questões", "vestibular", "provas", "revisar", "exercícios"],
  })) {
    for (const q of aliases)
      t(key + q, () => {
        const m = chooseNotes(
          [
            { text: "cinema", enabled: true },
            { text: q, enabled: false },
            { text: key, enabled: true },
          ],
          q,
          key.length,
        );
        assert.equal(m, key);
      });
  }
});
suite("Conversação e saudações", 150, (t) => {
  for (const first of [
    "Oi",
    "Olá",
    "Opa",
    "E aí",
    "Bom dia",
    "Boa tarde",
    "Boa noite",
    "Oie",
    "Oii",
    "Olá!",
  ])
    for (const last of ["", " chat", " Revolutx", " tudo bem?", " como vai?"]) {
      const q = first + last;
      t("receber " + q, () => assert(instantGreeting(q)));
      t("histórico " + q, () =>
        assert.equal(
          instantGreeting(q, [{ role: "user", text: "Uma questão" }]),
          "",
        ),
      );
      t("pedido " + q, () =>
        assert.equal(instantGreeting(q + ", pode me ajudar a estudar?"), ""),
      );
    }
});
suite("Pesquisa e atualidades", 150, (t) => {
  for (const k of topics)
    for (const [prefix, mode] of Object.entries({
      "Pesquise sobre ": "web",
      "Verifique na web ": "web",
      "Quais as últimas notícias sobre ": "web",
      "Há novidades sobre ": "web",
      "Procure no Reddit sobre ": "community",
      "Artigos sobre ": "academic",
      "Pesquise no arXiv sobre ": "academic",
      "Consulte o OpenAlex sobre ": "academic",
      "Pesquise no Semantic Scholar sobre ": "academic",
      "Procure no PubMed sobre ": "academic",
      "Consulte a SEP sobre ": "academic",
      "Sem pesquisar, explique ": "off",
      "Traduza para espanhol: ": "off",
      "Não use internet. Explique ": "off",
      "Sem fontes, defina ": "off",
    })) {
      const q = prefix + k;
      t(q, () => assert.equal(routeSearch(q), mode));
    }
});
suite("Matemática e lógica", 150, (t) => {
  for (const i of range(25)) {
    for (const [expr, result] of [
      [i + "+3*2", i + 6],
      ["(" + i + "+4)*3", (i + 4) * 3],
      [i + "^2", i * i],
      [i + ",5+0,5", i + 1],
    ])
      t(expr, () => assert.equal(calculate(expr), String(result)));
    for (const q of [
      "A proposição P" + i + " é verdadeira em todas as interpretações?",
      "O argumento com premissas P" + i + " e Q é válido?",
    ])
      t(q, () =>
        assert(
          ask("Considere lógica clássica.", q).guidance.includes(
            "contraexemplo",
          ) && ask("", "" + q).guidance.includes("interpretação"),
        ),
      );
  }
});
suite("Programação e projetos", 100, (t) => {
  for (const verb of [
    "Crie",
    "Cria",
    "Faça",
    "Faz",
    "Monte",
    "Prepare",
    "Escreva",
    "Desenvolva",
    "Gere",
    "Construa",
  ])
    for (const [what, kind] of Object.entries({
      "um site": "site",
      "uma landing page": "site",
      "um projeto em Java": "workspace",
      "uma página web em React": "workspace",
      "um site com vários arquivos": "workspace",
      "um programa em Python": "python",
      "um script Python com NumPy": "science",
      "uma planilha": "sheet",
      "uma apresentação": "slides",
      "um documento": "document",
    })) {
      const q = verb + " " + what;
      t(q, () => assert.equal(detectProject(q), kind));
    }
});
suite("Ferramentas", 100, (t) => {
  for (const i of range(20)) {
    t("datas " + i, () =>
      assert.equal(
        evaluateJobs([
          {
            op: "days",
            start: "2024-02-01",
            end: "2024-02-" + String(i + 1).padStart(2, "0"),
          },
        ])[0].dias,
        i,
      ),
    );
    t("arquivo " + i, () =>
      assert(
        inspectFiles([
          { path: "Main.java", content: "public class A" + i + " {}" },
        ]).length,
      ),
    );
    t("json " + i, () =>
      assert.equal(
        inspectFiles([
          { path: "dados.json", content: JSON.stringify({ n: i }) },
        ]).length,
        0,
      ),
    );
    t("gráfico " + i, () =>
      assert(visualHint("Gráfico da função f(x)=x+" + i).includes("curve")),
    );
    t("simulação " + i, () =>
      assert(
        visualHint("Custo total de " + i + " unidades a R$ 3").includes("cost"),
      ),
    );
  }
});
suite("Privacidade e validação de entradas", 100, (t) => {
  for (const k of topics) {
    for (const first of ["senha", "token", "chave privada", "password", "cpf"])
      t(first + k, () => assert.equal(searchQuery(first + " = " + k), ""));
    for (const prefix of ["../", "/", "C:/"])
      t(prefix + k, () => assert(!pathAllowed(prefix + k + ".js")));
    for (const host of ["http://example.org/", "https://127.0.0.1/"])
      t(host + k, () => assert(!trustedUrl(host + k)));
  }
});
suite("Renderização visual", 50, (t) => {
  for (const title of topics) {
    for (const data of [
      { type: "chart", labels: ["A", "B"], values: [-1, 3] },
      { type: "curve", a: -1, b: 2, c: -3 },
      { type: "cost", price: 5, quantity: 2, max: 10 },
      {
        type: "study",
        items: [
          { question: "A?", options: ["sim", "não"], answer: 2, why: "B" },
        ],
      },
      {
        type: "cards",
        items: [
          { name: "A", detail: "x" },
          { name: "B", detail: "y" },
        ],
      },
    ])
      t(title + data.type, () => {
        const o = specFrom(
          JSON.stringify({ title: "<" + title + ">", ...data }),
        );
        assert(o);
        const html = widget(o);
        assert(html.includes("&lt;" + title + "&gt;"));
        assert(!html.includes("<" + title + ">"));
      });
  }
});
assert.equal(total, 1000);
console.log("Total de cenários locais", total);
