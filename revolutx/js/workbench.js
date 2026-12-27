import { celebrate } from "./gestures.js";
import { deskView, resumable } from "./project-progress.js";
import { mountFiles } from "./file-editor.js";
import { mountComputer, supportsComputer } from "./computer.js";
import { esc, icon } from "./icons.js";
import {
  formats,
  exportsFor,
  sample,
  validKind,
  rowsOf,
  cellNumber,
  slidesOf,
  maxSource,
  checkSource,
} from "./projects.js";
import { download } from "./project-files.js";
import { showMini, repairHTML, visualSpec } from "./creative.js";
import { runLab } from "./lab.js";
const executable = (k) => ["python", "logic", "science", "visual"].includes(k);
import { runPython, showSite } from "./project-sandbox.js";
import { answerSources, sourcesPanel } from "./sources.js";
import { renderReply } from "./rich-text.js";

const btn = (action, label, symbol, key = "", cls = "outline") =>
  '<button type="button" class="' +
  cls +
  '" data-act="project-' +
  action +
  '" data-id="' +
  esc(key) +
  '">' +
  (symbol ? icon(symbol, 17) : "") +
  esc(label) +
  "</button>";
export function isVersion(m) {
  return (
    m?.role === "assistant" &&
    !m.interrupted &&
    validKind(m.projectKind) &&
    typeof m.source === "string" &&
    !!m.source.trim() &&
    m.source.length <= maxSource
  );
}
function tile(m, title, detail, draft = false) {
  const f = formats[m.projectKind];
  return (
    '<button type="button" class="rx-tile" data-act="project-' +
    (draft ? "chat" : "open") +
    '" data-id="' +
    esc(draft ? m.thread : m.id) +
    '"><span>' +
    icon(f.icon, 22) +
    "</span><span><strong>" +
    esc(title) +
    "</strong><small>" +
    esc(detail) +
    "</small></span>" +
    icon("chevron", 18) +
    "</button>"
  );
}
export function projectMessage(m) {
  const f = formats[m.projectKind];
  return (
    deskView(m.projectKind, m.source) +
    tile(m, f.name + (supportsComputer(m.projectKind) ? " · Abrir computador" : " · Abrir projeto"), f.label)
  );
}
export function projectMenu() {
  return (
    '<p class="help">Descreva seu projeto no chat ou abra um exemplo no dispositivo sem gastar mensagens.</p><div class="rx-choices">' +
    Object.entries(formats)
      .map(
        ([k, f]) =>
          '<div><button type="button" class="rx-tile" data-act="project-pick" data-id="' +
          k +
          '"><span>' +
          icon(f.icon, 20) +
          "</span><span><strong>" +
          f.name +
          "</strong><small>" +
          f.label +
          "</small></span>" +
          icon("chevron", 15) +
          "</button>" +
          btn("sample", "Modelo", "", k) +
          "</div>",
      )
      .join("") +
    '</div><p class="help">Cada pedido à IA conta para o limite diário de mensagens. A publicação é manual.</p>'
  );
}
export function projectBar(m, selected) {
  if (selected)
    return (
      '<div class="rx-chip">' +
      btn(
        "cancel",
        formats[selected].name +
          " · " +
          (m?.projectKind === selected ? "Editar com IA" : "Criar com IA"),
        "close",
      ) +
      "</div>"
    );
  if (!m) return "";
  return (
    '<div class="rx-chip">' +
    btn("open", formats[m.projectKind].name, "folder", m.id) +
    btn("pick", "Pedir alteração", "pen", m.projectKind) +
    "</div>"
  );
}
export function projectGallery(threads, all, guest, runningId) {
  const latest = new Map(),
    recent = new Map();
  for (const m of all) {
    if (!m.manual && m.id !== runningId) {
      const pair = recent.get(m.thread) || [];
      pair.push(m);
      pair.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
      if (pair.length > 2) pair.shift();
      recent.set(m.thread, pair);
    }
    if (!isVersion(m)) continue;
    const old = latest.get(m.thread);
    if (!old || old.time < m.time || (old.time === m.time && old.id < m.id))
      latest.set(m.thread, m);
  }
  const cards = threads
    .filter((t) => latest.has(t.id) || resumable(recent.get(t.id) || []))
    .map((t) => {
      const draft = resumable(recent.get(t.id) || []);
      const saved = latest.get(t.id);
      const m = draft || saved;
      return (
        '<div class="rx-project">' +
        tile(
          m,
          t.title,
          formats[m.projectKind].name +
            " · " +
            (draft
              ? "Rascunho interrompido"
              : new Date(m.time).toLocaleDateString("pt-BR")),
          !!draft,
        ) +
        "<div>" +
        (draft && saved
          ? btn("open", "Última versão", "folder", saved.id, "textlink")
          : btn(
              "chat",
              draft ? "Ver rascunho" : "Conversa",
              "chat",
              t.id,
              "textlink",
            )) +
        btn("options", "Opções", "more", t.id, "textlink") +
        "</div></div>"
      );
    });
  return (
    '<div class="rx-launch">' +
    btn("new", "Criar projeto", "plus", "", "outline") +
    '<p class="help">' +
    (guest
      ? "Entre para acessar os projetos da sua conta."
      : "Seus projetos ficam salvos nas conversas da sua conta.") +
    " Ao excluir uma conversa, você também exclui as versões do projeto associado.</p></div>" +
    (cards.length
      ? '<div class="rx-grid">' + cards.join("") + "</div>"
      : '<section class="rx-starters"><h2>Nenhum projeto salvo</h2><p class="help">Crie um projeto no chat para acessar aqui a conversa de origem e o histórico de versões.</p></section>')
  );
}

export function readProject(m, title, show, notice) {
  const kind = m.projectKind;
  const fileTypes = exportsFor(kind).filter(x => x !== "pdf");
  show(title, '<p class="help">Você pode ler e baixar este projeto. A edição e a execução estão disponíveis nos planos Prisma e Ápice.</p><pre class="pc-readonly" tabindex="0">' +
    esc(m.source) + '</pre><div class="dialog-foot">' +
    fileTypes.map(x=>'<button type="button" class="outline" data-copy-file="'+x+'">Baixar .'+x+'</button>').join("") +
    '<button class="primary" data-act="go" data-id="planos">Ver planos</button></div>');
  for (const button of document.querySelectorAll("#dialog [data-copy-file]"))
    button.onclick = async () => {
      try {await download(kind,m.source,button.dataset.copyFile,title,answerSources(m));}
      catch {notice("Não foi possível baixar este arquivo.");}
    };
}

function tableView(out, source, preferred) {
  const [head, ...rows] = rowsOf(source);
  const columns = head
    .map((_, i) => i)
    .filter((i) => i && rows.some((r) => cellNumber(r[i]) !== null));
  const graph = columns.length
    ? '<div class="rx-chart"><label>Gráfico por coluna <select aria-label="Coluna do gráfico">' +
      columns
        .map(
          (i) =>
            '<option value="' +
            i +
            '" ' +
            (i === preferred ? "selected" : "") +
            ">" +
            esc(head[i]) +
            "</option>",
        )
        .join("") +
      "</select></label><div></div></div>"
    : "";
  out.innerHTML =
    graph +
    '<div class="rx-table" tabindex="0"><table><thead><tr>' +
    head.map((v) => '<th scope="col">' + esc(v) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((v) => "<td>" + esc(v) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>";
  const select = out.querySelector("select");
  if (!select) return;
  const chart = () => {
    const data = rows
      .map((r) => [r[0], cellNumber(r[select.value])])
      .filter((r) => r[1] !== null);
    const max = Math.max(...data.map((r) => Math.abs(r[1]))) || 1;
    const fmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 10 });
    select.parentElement.nextElementSibling.innerHTML =
      '<p class="help">' +
      data.length +
      " valores · Total " +
      fmt.format(data.reduce((n, r) => n + r[1], 0)) +
      (data.length > 30 ? " · Primeiros 30 no gráfico" : "") +
      "</p>" +
      data
        .slice(0, 30)
        .map(
          ([label, n]) =>
            '<div class="rx-bar"><span>' +
            esc(label) +
            '</span><span><i style="width:' +
            (Math.abs(n) / max) * 100 +
            '%" class="' +
            (n < 0 ? "negative" : "") +
            '"></i></span><b>' +
            fmt.format(n) +
            "</b></div>",
        )
        .join("");
  };
  select.onchange = chart;
  chart();
}
function draw(out, kind, source, sources) {
  checkSource(kind, source);
  switch (kind) {
    case "mini":
      showMini(out, source);
      break;
    case "site":
      showSite(out, source);
      break;
    case "sheet":
      tableView(out, source, Number(out.querySelector("select")?.value));
      break;
    case "slides": {
      const pages = slidesOf(source);
      out.innerHTML = pages
        .map(
          ([title, ...lines], i) =>
            '<section class="rx-slide"><small>' +
            String(i + 1).padStart(2, "0") +
            " / " +
            String(pages.length).padStart(2, "0") +
            "</small><h2>" +
            esc(title) +
            "</h2>" +
            lines.map((l) => "<p>" + esc(l) + "</p>").join("") +
            "</section>",
        )
        .join("");
      break;
    }
    case "report":
    case "document":
      out.innerHTML =
        '<article class="msg assistant"><div class="msg-text">' +
        renderReply(source, sources) +
        "</div></article>" +
        (sources.length ? "<h3>Fontes</h3>" + sourcesPanel(sources) : "");
      break;
  }
}
const control = (action, label, sym = "", cls = "outline") =>
  '<button type="button" data-work="' +
  action +
  '" class="' +
  cls +
  '">' +
  (sym ? icon(sym, 17) : "") +
  esc(label) +
  "</button>";
const date = (t) =>
  new Date(t).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
let active;
export function guardEditor(scope, exists) {
  if (active && (active.scope !== scope || !exists(active.thread)))
    active.close();
}
export function openEditor({ scope, version, title, history, save, ask }) {
  if (active) return;
  const dialog = document.createElement("dialog");
  dialog.className = "rx-work";
  dialog.setAttribute("aria-label", "Projeto · " + title);
  document.body.append(dialog);
  const $ = (s) => dialog.querySelector(s);
  let current = version,
    fileEditor,
    computer,
    pane = "",
    timer,
    stop,
    busy = false;
  const dirty = () =>
    !!$("#rx-source") &&
    (fields().source !== current.source ||
      $("#rx-notes").value !== (current.notes || ""));
  const confirmLeave = () =>
    !dirty() || confirm("Descartar as alterações que ainda não foram salvas?");
  function before(e) {
    if (dirty()) {
      e.preventDefault();
      e.returnValue = "";
    }
  }
  function close() {
    clearTimeout(timer);
    computer?.stop();
    fileEditor?.stop();
    stop?.();
    window.removeEventListener("beforeunload", before);
    dialog.close();
    dialog.remove();
    active = null;
  }
  active = { scope, thread: version.thread, close };
  window.addEventListener("beforeunload", before);
  dialog.oncancel = (e) => {
    e.preventDefault();
    if (!busy && confirmLeave()) close();
  };
  dialog.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void action("save");
    }
    e.stopPropagation();
  });
  const report = (s, error = false) => {
    const el = $(".rx-status");
    if (!el) return;
    el.textContent = s;
    el.classList.toggle("error", error);
  };
  const fields = () => ({
    source: fileEditor ? fileEditor.source() : $("#rx-source").value,
    notes: $("#rx-notes").value,
  });
  const preview = () => {
    clearTimeout(timer);
    if (executable(current.projectKind)) return;
    const out = $(".rx-preview");
    try {
      if (fileEditor) {
        fileEditor.view(out);
        return;
      }
      draw(out, current.projectKind, fields().source, answerSources(current));
    } catch (e) {
      out.textContent = e.message;
    }
  };
  function switchPane(name) {
    clearTimeout(timer);
    if (pane === "computer" && name !== pane) computer?.stop();
    if (name === "computer") {
      stop?.();
      fileEditor?.stop();
      if (computer) computer.show();
      else computer = mountComputer($(".pc-host"), {
        kind: current.projectKind,
        read: () => fields().source,
        initial: current.source,
        replace: (raw, entry) => {
          if (fileEditor) fileEditor.replace(raw, entry);
          else {
            $("#rx-source").value = raw;
            $("#rx-source").dispatchEvent(new Event("input", {bubbles:true}));
          }
        },
        report
      });
    }
    pane = name;
    dialog.dataset.pane = name;
    dialog
      .querySelectorAll(".rx-tabs button")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(name === b.dataset.work)),
      );
    if (name === "history") {
      fileEditor?.stop();
      const all = history();
      $(".rx-versions").innerHTML =
        '<h3>Histórico de versões</h3><p class="help">Selecione uma versão para visualizá-la. A restauração cria uma cópia e preserva o histórico.</p>' +
        all
          .map(
            (m, i) =>
              '<button type="button" class="rx-tile" data-work="version" data-key="' +
              esc(m.id) +
              '"><span>' +
              icon(formats[m.projectKind].icon) +
              "</span><span><strong>" +
              formats[m.projectKind].name +
              " · " +
              (m.manual ? "Edição local" : "RevolutX") +
              (i === 0 ? " · Mais recente" : "") +
              "</strong><small>" +
              date(m.time) +
              " · " +
              m.source.length +
              " caracteres</small></span>" +
              icon(m.id === current.id ? "check" : "chevron") +
              "</button>",
          )
          .join("");
    } else if (name === "preview" || name === "edit") preview();
  }
  function mount() {
    clearTimeout(timer);
    computer?.stop();
    computer = null;
    stop?.();
    fileEditor?.stop();
    fileEditor = null;
    const k = current.projectKind,
      f = formats[k],
      python = executable(k);
    const help = {
      workspace:
        "Prévia de HTML e CSS sem rede ou scripts. Para compilar Java ou React, revise e baixe o ZIP. O Python aceita módulos .py na raiz e roda isolado ao tocar em Executar.",
      mini: "Edite o JSON. O miniapp funciona offline. A prévia reinicia ao editar o arquivo.",
      science:
        "Pyodide · Até 30 s por execução. O primeiro uso baixa as bibliotecas necessárias (até 42 MB).",
      logic:
        "Z3 · Até 30 s. Primeiro uso de até 24 MB. sat indica solução, unsat indica incompatibilidade e unknown é inconclusivo.",
      visual:
        "Mermaid, Plotly ou Three.js · Até 3 MB no primeiro uso. A cena 3D exige WebGL 2. Arraste para girar.",
      report:
        "Informe o tema ao pedir à IA. A consulta segue as opções de pesquisa. As fontes usadas ficam no fim do relatório.",
      site: "Prévia isolada, sem scripts nem rede. Revise o código antes de abrir o HTML exportado.",
      python:
        "O Python básico funciona sem internet por até 6 segundos por execução. O primeiro uso de SymPy, NumPy, SciPy ou mpmath requer um download de até 42 MB.",
      document:
        "Markdown e LaTeX. Para preservar as fórmulas renderizadas, imprima em PDF.",
      sheet:
        "A primeira coluna dá nome às barras. Use ponto e vírgula para separar os campos.",
      slides: "Use # para o título e --- em uma linha separada entre slides.",
    };
    dialog.dataset.kind = k;
    dialog.innerHTML =
      "<header><div>" +
      icon(f.icon, 22) +
      "<div><strong>" +
      esc(title) +
      "</strong><small>" +
      f.name +
      " · " +
      date(current.time) +
      '</small></div></div><button aria-label="Fechar projeto" type="button" data-work="close" class="icon">' +
      icon("close", 20) +
      "</button></header>" +
      '<div class="rx-toolbar"><div class="rx-tabs">' +
      (supportsComputer(k)
        ? control("computer","Computador","monitor") +
          (k==="workspace" ? control("preview","Textos") : "") +
          control("edit",k==="workspace"?"Arquivos":"Ajustes")
        : control("preview", python ? "Saída" : "Prévia") + control("edit","Editar")) +
      control("history", "Versões") +
      "</div>" +
      (["mini", "workspace"].includes(k)
        ? control("phone", "Celular", "smartphone")
        : "") +
      (python && !supportsComputer(k) ? control("run", "Executar", "play", "primary") : "") +
      '<details class="rx-download"><summary>' +
      icon("install", 16) +
      " Baixar</summary><div>" +
      exportsFor(k)
        .map((x) =>
          control("export-" + x, x === "pdf" ? "Imprimir / PDF" : "." + x),
        )
        .join("") +
      "</div></details></div>" +
      '<div class="rx-panels"><div class="rx-edit"><label for="rx-source">' +
      (k === "workspace"
        ? "Arquivos do projeto"
        : k === "logic"
          ? "Fórmula SMT-LIB"
          : k === "mini"
            ? "Configuração JSON"
            : k === "visual"
              ? "Mermaid ou JSON"
              : ["python", "science"].includes(k)
                ? "Código Python"
                : k === "sheet"
                  ? "Dados CSV"
                  : k === "site"
                    ? "Código HTML"
                    : "Texto Markdown") +
      "</label>" +
      (k === "site"
        ? control("repair", "Corrigir estrutura HTML", "code")
        : "") +
      (k === "visual" || k === "mini"
        ? '<select aria-label="Exemplo do editor" class="rx-example"><option value="">Inserir exemplo…</option>' +
          (k === "visual"
            ? '<option value="diagram">Fluxograma</option><option value="chart">Gráfico</option><option value="scene">Cena 3D</option>'
            : '<option value="tasks">Lista de tarefas</option><option value="quiz">Quiz</option><option value="memory">Jogo da memória</option>') +
          "</select>"
        : "") +
      '<textarea spellcheck="false" autocapitalize="off" autocorrect="off" id="rx-source" maxlength="' +
      maxSource +
      '"></textarea>' +
      '<details><summary>Instruções do projeto</summary><textarea aria-label="Instruções do projeto" id="rx-notes" rows="3" maxlength="1200" placeholder="O que manter nas próximas edições com IA?"></textarea></details></div>' +
      '<div class="rx-preview" tabindex="0" aria-label="Prévia do projeto">' +
      (python
        ? '<pre role="status">Revise o código e toque em Executar para ver o resultado aqui.</pre>'
        : "") +
      '</div><div class="rx-versions"></div><div class="pc-host"></div></div>' +
      '<p class="rx-hint">' +
      help[k] +
      '</p><footer><span class="rx-status" role="status"></span><div>' +
      control(
        "save",
        history()[0]?.id === current.id ? "Salvar" : "Restaurar",
        "check",
      ) +
      control("ask", "Pedir à IA", "chat", "primary") +
      "</div></footer>";
    if (k === "workspace")
      fileEditor = mountFiles(dialog, current.source, report);
    else $("#rx-source").value = current.source;
    $("#rx-notes").value = current.notes || "";
    switchPane(supportsComputer(k) ? "computer" : python ? "edit" : "preview");
  }
  async function action(a, key) {
    if (busy) return;
    if (a !== "download") $(".rx-download").open = false;
    const k = current.projectKind;
    try {
      if (a === "close") {
        if (confirmLeave()) close();
        return;
      }
      if (a === "version") {
        const item = history().find((v) => v.id === key);
        if (item && confirmLeave()) {
          current = item;
          mount();
        }
        return;
      }
      if (["preview", "edit", "history", "computer"].includes(a)) {
        switchPane(a);
        return;
      }
      if (a === "phone") {
        const on = dialog.toggleAttribute("data-phone");
        const b = $('[data-work="phone"]');
        b.innerHTML = icon("smartphone", 17) + (on ? "Ampliar" : "Celular");
        b.setAttribute("aria-pressed", String(on));
        switchPane("preview");
        return;
      }
      if (a === "run" && stop) {
        stop();
        return;
      }
      const { source, notes } = fields();
      if (a === "repair") {
        const fixed = repairHTML(source);
        if (fixed.length > maxSource)
          throw Error("Reduza o HTML antes da correção.");
        const field = $("#rx-source");
        field.value = fixed;
        field.dispatchEvent(new Event("input", { bubbles: true }));
        report("Estrutura revisada. Confira e salve a nova versão.");
        return;
      }
      fileEditor?.validate();
      checkSource(k, source);
      if (a === "run") {
        const out = $(".rx-preview"),
          b = $('[data-work="run"]');
        switchPane("preview");
        out.querySelector("iframe")?.remove();
        out.querySelector("pre").hidden = false;
        out.querySelector("pre").textContent = "Executando…";
        b.textContent = "Parar";
        const handle = (result) => {
          out.querySelector("pre").textContent = result;
          b.innerHTML = icon("play", 17) + "Executar";
          stop = null;
        };
        stop =
          k === "python" &&
          !/\b(?:import|from)\s+(?:sympy|scipy|numpy|mpmath)\b/.test(source)
            ? runPython(source, out, handle)
            : runLab(
                k === "python" ? "science" : k,
                source,
                out,
                handle,
                k === "visual" ? visualSpec(source) : undefined,
              );
        return;
      }
      busy = true;
      if (a.startsWith("export-")) {
        const ext = a.slice(7);
        if (ext === "pdf") {
          switchPane("preview");
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          );
          await document.fonts.ready;
        }
        if (dialog.open)
          await download(k, source, ext, title, answerSources(current));
        return;
      }
      if (a === "save" || a === "ask") {
        const recent = history()[0];
        if (!recent) throw Error("Este projeto foi excluído.");
        if (dirty() || recent.id !== current.id) {
          if (
            recent.id !== current.id &&
            !confirm(
              "Criar uma nova versão a partir desta edição? A mais recente continuará no histórico.",
            )
          )
            return;
          const next = await save(current, { source, notes });
          if (!dialog.open) return;
          if (!next)
            throw Error("Volte à conversa para sincronizar o projeto.");
          current = next;
          computer?.saved(source);
          celebrate("saved", $('[data-work="save"]'));
          $('[data-work="save"]').innerHTML = icon("check", 17) + "Salvar";
          $("header small").textContent =
            formats[k].name + " · " + date(next.time);
          if (pane === "history") switchPane("history");
        }
        report("Versão salva.");
        if (a === "ask") {
          close();
          ask(current, pane === "computer" ? computer?.issues() : null);
        }
      }
    } catch (e) {
      report(e.message || "Não foi possível concluir.", true);
    } finally {
      busy = false;
    }
  }
  dialog.addEventListener("click", (e) => {
    const b = e.target.closest("[data-work]");
    if (b) {
      e.preventDefault();
      void action(b.dataset.work, b.dataset.key);
    } else if (!e.target.closest(".rx-download"))
      $(".rx-download").open = false;
  });
  dialog.onchange = (e) => {
    if (!e.target.matches(".rx-example") || !e.target.value) return;
    const key = e.target.value;
    e.target.value = "";
    if (dirty() && !confirm("Substituir o rascunho pelo exemplo?")) return;
    const examples = {
      chart: {
        type: "chart",
        style: "bar",
        title: "Horas por etapa",
        labels: ["Estudo", "Prática", "Revisão"],
        values: [4, 7, 2],
      },
      scene: {
        type: "scene",
        objects: [
          { form: "sphere", color: "#F59D63", xyz: [0, 0, 0], size: 1 },
          { form: "ring", color: "#F9DCAD", xyz: [0, 0, 0], size: 1 },
          {
            form: "sphere",
            color: "#A6BDD9",
            xyz: [1.46, 0.57, -0.3],
            size: 0.22,
          },
        ],
      },
      quiz: {
        type: "quiz",
        title: "Astronomia",
        items: [
          {
            question: "Qual é a estrela mais próxima da Terra?",
            options: ["Sol", "Sirius", "Vega"],
            answer: 0,
          },
          {
            question: "Qual é o maior planeta do Sistema Solar?",
            options: ["Marte", "Júpiter", "Saturno"],
            answer: 1,
          },
        ],
      },
      tasks: {
        type: "tasks",
        title: "Plano de estudo",
        items: [
          "Reler as anotações",
          "Resolver três exercícios",
          "Revisar os erros",
        ],
      },
    };
    const field = $("#rx-source");
    field.value = examples[key]
      ? JSON.stringify(examples[key], null, 2)
      : sample(current.projectKind);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  dialog.oninput = (e) => {
    if (!e.target.matches("textarea")) return;
    report(dirty() ? "Alterações pendentes" : "");
    if (e.target.id !== "rx-source") return;
    if (executable(current.projectKind)) {
      stop?.();
      $(".rx-preview iframe")?.remove();
      $(".rx-preview pre").hidden = false;
      $(".rx-preview pre").textContent =
        "O código mudou. Execute para atualizar a saída.";
    } else if (pane === "edit" && matchMedia("(min-width:880px)").matches) {
      clearTimeout(timer);
      timer = setTimeout(preview, 350);
    }
  };
  mount();
  dialog.showModal();
}
