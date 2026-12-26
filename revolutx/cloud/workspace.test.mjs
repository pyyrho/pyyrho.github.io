import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { tabs, morePage } from "../js/navigation.js";
import { icon, esc } from "../js/icons.js";
import {
  detectProject,
  extractProject,
  sample,
  formats,
  projectContext,
  checkSource,
} from "../js/projects.js";
import {
  fileText,
  parseFiles,
  previewPage,
  inspectFiles,
  workspaceExample,
  isContinuing,
  joinDraft,
  incomplete,
} from "../js/workspace.js";
import { specFrom, visualHint, widget } from "../js/adaptive.js";
import { outgoingSearch } from "../js/research.js";

test("Estúdio de código disponível no Android e no site", async () => {
  const read = (name) =>
    readFile(new URL("../" + name, import.meta.url), "utf8");
  const [native, app, workbench, page, cache] = await Promise.all([
    "android/src/StudioControls.java", "js/app.js", "js/workbench.js", "index.html", "sw.js"
  ].map(read));
  const nativeRoutes = native.match(/String\[\] routes = (\{[^}]+\})/)[1];
  assert.deepEqual(JSON.parse("[" + nativeRoutes.slice(1,-1) + "]"), tabs.map(([id]) => id));
  assert.match(native, /a.send\("tab", "value", routes\[n\]\)/);
  assert.equal(tabs[2][0], "mais");
  assert.match(app, /mais: morePage/);
  assert.match(morePage(), /data-act="project-new"/);
  assert.match(app, /case "project-new":\s*if \(premiumAccess\(\)\) show\("Criar no chat", projectMenu\(\)\)/);
  // The native menu and browser now use the same renderer and format catalog.
  const source = workbench.slice(workbench.indexOf("function projectMenu()"),workbench.indexOf("export function projectBar"));
  const html = runInNewContext(source + "\nprojectMenu()", { formats, icon, esc, btn: () => "" });
  for (const [key, value] of Object.entries(formats)) {
    assert.ok(html.includes('data-act="project-pick" data-id="' + key + '"'));
    assert.ok(html.includes(value.name));
    assert.ok(html.includes(value.label));
  }
  for (const f of [
    "navigation",
    "workspace",
    "adaptive",
    "project-progress",
    "file-editor",
  ]) {
    assert(page.includes("./js/" + f + ".js?rx="));
    assert(cache.includes(" " + f + " "));
  }
  assert(page.includes("workspace.css?rx=") && cache.includes("workspace.css"));
});

test("O tipo de entrega prevalece sobre o assunto", () => {
  for (const [q, key] of [
    ["Crie um site em React", "workspace"],
    ["Faça um aplicativo em Java", "workspace"],
    ["Crie um site em Python com Flask", "workspace"],
    ["Faça um site com vários arquivos HTML e CSS", "workspace"],
    ["Crie uma apresentação sobre React", "slides"],
    ["Crie um documento sobre Java", "document"],
    ["Crie um quiz sobre Java", "mini"],
    ["Crie um site com várias páginas", "workspace"],
    ["Faça um resumo de React", ""],
    ["Como criar um site em React?", ""],
    ["Crie uma imagem de uma aula de Java", ""],
    ["Crie um programa Python", "python"],
  ])
    assert.equal(detectProject(q), key, q);
});
test("Os arquivos exportados conservam ordem, conteúdo, nomes e pastas", () => {
  const files = [
    {
      path: "src/App.jsx",
      content: "export default function App(){return <main>Oi</main>}",
    },
    { path: "src/Main.java", content: "public class Main {}" },
    { path: "package.json", content: '{"private":true}' },
    { path: "README.md", content: "# Teste\nRodar localmente." },
  ];
  assert.deepEqual(parseFiles(fileText(files)), files);
  assert.deepEqual(inspectFiles(files), []);
  assert.equal(sample("workspace"), workspaceExample);
  assert.equal(previewPage(files), "");
  assert(!!previewPage(parseFiles(workspaceExample)).match(/<style>/));
  assert.throws(() =>
    checkSource("workspace", "@@file index.html\n" + "b".repeat(36001)),
  );
  assert.throws(() =>
    parseFiles(
      fileText(
        Array.from({ length: 13 }, (_, i) => ({
          path: i + ".txt",
          content: "texto",
        })),
      ),
    ),
  );
});
test("Nomes ambíguos, reservados e fora da pasta são recusados", () => {
  for (const p of [
    "../a.js",
    "/index.html",
    "CON.txt",
    "src/aux.py",
    "a\\b.js",
    "a.html/b.css",
    "ambiente.env",
    "bin/a.exe",
    "a/b/c/d/foo.ts",
    ".env",
    "node_modules/a.js",
    "a\0b.txt",
  ])
    assert.throws(() => parseFiles("@@file " + p + "\nabc"), p);
  assert.throws(() => parseFiles("@@file a.js\n1\n@@file A.js\n2"));
});
test("Prévia entre páginas resolve CSS local apenas dentro do projeto", () => {
  const files = [
    { path: "index.html", content: "<html><body>Início</body></html>" },
    {
      path: "pages/sobre.html",
      content: '<html><link href="../css/site.css"><body>Sobre</body></html>',
    },
    { path: "css/site.css", content: "h1 {color:red}" },
  ];
  assert.match(previewPage(files), /Início/);
  assert.match(
    previewPage(files, "pages/sobre.html"),
    /<style>h1 \{color:red\}<\/style><body>Sobre/,
  );
  assert(!inspectFiles(files).some((n) => n.includes("ausente")));
  files[1].content = files[1].content.replace("../css", "../../css");
  assert(!previewPage(files, "pages/sobre.html").includes("color:red"));
  assert(inspectFiles(files).some((n) => n.includes("ausente")));
});
test("Arquivos incompletos não geram uma versão truncada", () => {
  const one = "```html\n<html><body>Oi</body></html>\n```\n";
  const partial = one + "```css\nh1 {";
  assert.equal(extractProject("workspace", partial), null);
  assert(incomplete("workspace", partial));
  const result = extractProject(
    "workspace",
    joinDraft(partial, "color: red}\n```"),
  );
  assert.deepEqual(
    parseFiles(result).map((f) => f.path),
    ["index.html", "estilo.css"],
  );
  assert(!incomplete("workspace", one + "```css\nh1 {}\n```"));
});
test("Retomar reaproveita o texto, ignora sobreposição e aceita uma nova versão completa", () => {
  const pending =
    "```html\n<html><body><h1>Projeto de exemplo</h1><p>Uma ideia";
  const suffix = "de exemplo</h1><p>Uma ideia</p></body></html>\n```";
  assert.equal(
    extractProject("site", joinDraft(pending, suffix)),
    "<html><body><h1>Projeto de exemplo</h1><p>Uma ideia</p></body></html>",
  );
  const fresh = "```html\n<html><body>Nova versão</body></html>\n```";
  assert.equal(joinDraft(pending, fresh), fresh);
  for (const question of [
    "Continue de onde parou.",
    "Retome o projeto",
    "Continua aí",
    "Continue de onde você parou",
    "Termine o código",
  ])
    assert(isContinuing(question), question);
  assert(!isContinuing("Continue a conversa sobre o jogo"));
});
test("Rascunhos e instruções de edição ficam fora da busca automática", () => {
  const msgs = [
    { role: "system", content: "Estúdio" },
    { role: "user", content: "Mude a cor do título" },
  ];
  projectContext(
    msgs,
    "workspace",
    { projectKind: "workspace", source: workspaceExample },
    "Regra confidencial",
  );
  assert(msgs.at(-1).content.includes("Orla"));
  assert.equal(outgoingSearch(msgs, "off", []), "off");
});
test("Componentes aceitam somente dados válidos e mantêm os textos como texto", () => {
  const parse = (o) => specFrom(JSON.stringify({ title: "Meu painel", ...o }));
  assert(!parse({ type: "html", html: "<b>oi</b>" }));
  assert(!parse({ type: "chart", labels: ["A", "B"], values: [100] }));
  assert(!parse({ type: "cost", max: 10, price: -2, quantity: 3 }));
  assert(!parse({ type: "curve", a: 9999, b: 0, c: 0 }));
  assert(!parse({ type: "flow", items: [{ name: "A", detail: "B" }] }));
  const cards = parse({
    type: "cards",
    items: [
      { name: "<b>oi</b>", detail: "Primeiro", source: 2 },
      { name: "B", detail: "Segundo", source: 1 },
    ],
  });
  const html = widget(cards, ["https://example.org/pagina"]);
  assert(!html.includes("<b>oi</b>"));
  assert.equal(html.match(/href=/g).length, 1);
  assert(!visualHint("Dê a comparação apenas em código Python"));
  assert(visualHint("Faça um gráfico de f(x) = x²").includes("curve"));
  assert(visualHint("Monte um simulador de custo").includes("cost"));
  assert(visualHint("Explique o processo de criação").includes("flow"));
});
test("O pedido que atingiu a cota não descarta o rascunho nem mistura conversas", async () => {
  globalThis.document = { querySelector: () => ({ content: "test" }) };
  const { resumable } = await import("../js/project-progress.js");
  const pending = {
    role: "assistant",
    thread: "t",
    id: "one",
    interrupted: true,
    projectKind: "workspace",
    text: "@@file a.py\nprint(",
  };
  const retry = {
    role: "user",
    thread: "t",
    resumeOf: "one",
    creation: "workspace",
  };
  assert.equal(resumable([pending]), pending);
  assert.equal(resumable([pending, retry]), pending);
  assert.equal(resumable([pending, { ...retry, thread: "other" }]), null);
  assert.equal(resumable([pending, { ...retry, resumeOf: "wrong" }]), null);
  assert.equal(
    resumable([pending, retry, { role: "assistant", text: "ok" }]),
    null,
  );
  delete globalThis.document;
});

test("A continuação cercada mantém os arquivos que já chegaram", () => {
  const prior =
    "```text\n@@file index.html\n<html><body>Oi</body></html>\n@@file estilo.css\nh1 {";
  const rest = "```text\n@@file estilo.css\nh1 {color: red}\n```";
  const files = parseFiles(extractProject("workspace", joinDraft(prior, rest)));
  assert.deepEqual(
    files.map((f) => f.path),
    ["index.html", "estilo.css"],
  );
  assert.equal(files[1].content, "h1 {color: red}");
  assert.deepEqual(
    parseFiles(fileText([{ path: "main.py", content: "print(2)\n" }])),
    [{ path: "main.py", content: "print(2)\n" }],
  );
});

test("A gravação local termina antes da resposta e respeita troca de conta ou exclusão", async () => {
  globalThis.document = Object.assign(new EventTarget(), {
    querySelector: () => ({ content: "test" }),
  });
  globalThis.window = new EventTarget();
  try {
    const { persistProgress } = await import("../js/project-progress.js");
    const writes = [];
    let finish,
      exists = true;
    const store = {
      scope: "perfil-1",
      own: () => exists,
      all: () => [],
      write: (kind, id, data, local) => {
        writes.push({ kind, id, data, local });
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    };
    const req = {
      scope: store.scope,
      creation: "workspace",
      session: "resposta",
      cid: "conversa",
      text: "@@file index.html\n<h1>",
    };
    persistProgress(req, store);
    req.checkpoint();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].local, true);
    assert.equal(writes[0].data.interrupted, true);
    req.text += "Texto";
    window.dispatchEvent(new Event("pagehide"));
    assert.equal(writes.length, 1);
    finish();
    await new Promise((r) => setImmediate(r));
    assert.equal(writes[1].data.text, req.text);
    req.text += "</h1>";
    store.scope = "perfil-2";
    finish();
    await new Promise((r) => setImmediate(r));
    req.checkpoint(true);
    store.scope = "perfil-1";
    exists = false;
    req.checkpoint(true);
    await req.flushDraft();
    exists = true;
    req.checkpoint(true);
    assert.equal(writes.length, 2);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});

test("Recuperação segue o pedido certo, sem aplicar duas vezes o prefixo interrompido", async () => {
  globalThis.document = { querySelector: () => ({ content: "test" }) };
  try {
    const { recoveryTarget, recoverText, pauseView } =
      await import("../js/project-progress.js");
    const time = Date.now(),
      turn = { role: "user", thread: "a", id: "u", creation: "site", time };
    const first = "\x60\x60\x60html\n<html><body>Teste";
    const draft = {
      role: "assistant",
      thread: "a",
      id: "d",
      turnId: "u",
      projectKind: "site",
      text: first,
      interrupted: true,
      pauseReason: "stream",
      time,
    };
    const completed = first + "</body></html>\n\x60\x60\x60";
    assert.equal(recoveryTarget([turn]).turn, turn);
    assert.equal(recoveryTarget([turn, draft], time + 900000), null);
    assert.equal(recoveryTarget([turn, { ...draft, thread: "outro" }]), null);
    assert.equal(recoveryTarget([turn, { ...draft, turnId: "outro" }]), null);
    assert.equal(
      recoveryTarget([turn, { ...draft, pauseReason: "length" }]),
      null,
    );
    const t = recoveryTarget([turn, draft]);
    assert.equal(
      recoverText(t, completed).source,
      "<html><body>Teste</body></html>",
    );
    assert.equal(recoverText(t, first), null);
    assert.equal(recoverText(t, "sem projeto"), null);
    const next = { ...turn, id: "u2", resumeOf: "d" };
    assert.equal(
      recoverText(
        recoveryTarget([turn, draft, next]),
        completed.slice(first.length),
      ).text,
      completed,
    );
    assert.equal(recoveryTarget([turn, draft, { ...next, thread: "b" }]), null);
    assert.match(pauseView(draft, true), /index.html/);
    assert(isContinuing("continua oq vc tava fazendo"));
    assert(isContinuing("Termina aí o projeto"));
    assert(!isContinuing("continua o que vc tava fazendo e troca a cor"));
  } finally {
    delete globalThis.document;
  }
});

test("Console consulta apenas o conjunto aberto e encaminha só Python para execução", async () => {
  const { localCommand } = await import("../js/workspace.js");
  const files = [
    { path: "index.html", content: "<h1>Oi</h1>" },
    { path: "main.py", content: "print(2)" },
  ];
  assert.match(localCommand("ls", files).text, /main.py/);
  assert.match(localCommand("check", files).text, /viewport/);
  assert.equal(localCommand("cat index.html", files).text, files[0].content);
  assert.equal(localCommand("python main.py", files).program, files[1]);
  assert.equal(localCommand("clear", files).clear, true);
  for (const input of [
    "python ../main.py",
    "python index.html",
    "python main.py arg",
    "node main.py",
    "python main.py\nls",
    "cat /etc/teste",
    "python https://example.org/main.py",
  ]) {
    const result = localCommand(input, files);
    assert(!result.program);
    assert(!result.text.includes(files[0].content));
  }
});
