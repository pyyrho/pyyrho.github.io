import { esc, icon } from "./icons.js";
import {
  formats,
  validKind,
  rowsOf,
  cellNumber,
  slidesOf,
  maxSource,
  checkSource,
} from "./projects.js";
import { exportsFor, download } from "./project-files.js";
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
function tile(m, title, detail) {
  const f = formats[m.projectKind];
  return (
    '<button type="button" class="rx-tile" data-act="project-open" data-id="' +
    esc(m.id) +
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
  return tile(m, f.name + " · Abrir projeto", f.label);
}
export function projectMenu() {
  return (
    '<p class="help">Escolha o que criar com a IA ou abra um modelo para editar de graça, mesmo offline.</p><div class="rx-choices">' +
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
    '</div><p class="help">Cada pedido à IA usa a cota normal do seu plano. Nada é publicado automaticamente.</p>'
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
export function projectGallery(threads, all, guest) {
  const latest = new Map();
  for (const m of all) {
    if (!isVersion(m)) continue;
    const old = latest.get(m.thread);
    if (!old || old.time < m.time || (old.time === m.time && old.id < m.id))
      latest.set(m.thread, m);
  }
  const cards = threads
    .filter((t) => latest.has(t.id))
    .map((t) => {
      const m = latest.get(t.id);
      return (
        '<div class="rx-project">' +
        tile(
          m,
          t.title,
          formats[m.projectKind].name +
            " · " +
            new Date(m.time).toLocaleDateString("pt-BR"),
        ) +
        "<div>" +
        btn("chat", "Conversa", "chat", t.id, "textlink") +
        btn("options", "Opções", "more", t.id, "textlink") +
        "</div></div>"
      );
    });
  return (
    '<div class="rx-launch">' +
    btn("new", "Criar projeto", "plus", "", "primary") +
    '<p class="help">' +
    (guest
      ? "Seus projetos ficam neste dispositivo."
      : "Os projetos acompanham o histórico da sua conta.") +
    " Excluir a conversa também exclui suas versões.</p></div>" +
    (cards.length
      ? '<div class="rx-grid">' + cards.join("") + "</div>"
      : '<section class="rx-starters"><h2>Comece com um modelo</h2><p class="help">Abra, edite e baixe sem gastar mensagens.</p>' +
        Object.entries(formats)
          .map(
            ([k, f]) =>
              '<button type="button" class="rx-tile" data-act="project-sample" data-id="' +
              k +
              '"><span>' +
              icon(f.icon, 21) +
              "</span><span><strong>" +
              f.name +
              "</strong><small>" +
              f.label +
              "</small></span>" +
              icon("chevron", 17) +
              "</button>",
          )
          .join("") +
        "</section>")
  );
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
    pane = "",
    timer,
    stop,
    busy = false;
  const dirty = () =>
    !!$("#rx-source") &&
    ($("#rx-source").value !== current.source ||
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
    source: $("#rx-source").value,
    notes: $("#rx-notes").value,
  });
  const preview = () => {
    clearTimeout(timer);
    if (current.projectKind === "python") return;
    const out = $(".rx-preview");
    try {
      draw(out, current.projectKind, fields().source, answerSources(current));
    } catch (e) {
      out.textContent = e.message;
    }
  };
  function switchPane(name) {
    pane = name;
    dialog.dataset.pane = name;
    dialog
      .querySelectorAll(".rx-tabs button")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(name === b.dataset.work)),
      );
    if (name === "history") {
      const all = history();
      $(".rx-versions").innerHTML =
        '<h3>Histórico de versões</h3><p class="help">Abra uma versão para conferir. Restaurar cria uma cópia e mantém todo o histórico.</p>' +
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
              (m.manual ? "Edição local" : "Revolutx") +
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
    stop?.();
    const k = current.projectKind,
      f = formats[k],
      python = k === "python";
    const help = {
      site: "Prévia isolada, sem scripts nem rede. Revise o código antes de abrir o HTML exportado.",
      python:
        "Python básico com Skulpt · Sem rede ou pacotes externos · Até 6 s",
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
      control("preview", python ? "Saída" : "Prévia") +
      control("edit", "Editar") +
      control("history", "Versões") +
      "</div>" +
      (k === "site" ? control("phone", "Celular", "smartphone") : "") +
      (python ? control("run", "Executar", "play", "primary") : "") +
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
      (k === "python"
        ? "Código Python"
        : k === "sheet"
          ? "Dados CSV"
          : k === "site"
            ? "Código HTML"
            : "Texto Markdown") +
      '</label><textarea spellcheck="false" autocapitalize="off" autocorrect="off" id="rx-source" maxlength="' +
      maxSource +
      '"></textarea>' +
      '<details><summary>Instruções do projeto</summary><textarea aria-label="Instruções do projeto" id="rx-notes" rows="3" maxlength="1200" placeholder="O que manter nas próximas edições com IA?"></textarea></details></div>' +
      '<div class="rx-preview" tabindex="0" aria-label="Prévia do projeto">' +
      (python
        ? '<pre role="status">Revise o código e toque em Executar para ver o resultado aqui.</pre>'
        : "") +
      '</div><div class="rx-versions"></div></div>' +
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
    $("#rx-source").value = current.source;
    $("#rx-notes").value = current.notes || "";
    switchPane(python ? "edit" : "preview");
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
      if (["preview", "edit", "history"].includes(a)) {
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
      checkSource(k, source);
      if (a === "run") {
        const out = $(".rx-preview"),
          b = $('[data-work="run"]');
        switchPane("preview");
        out.querySelector("pre").textContent = "Executando…";
        b.textContent = "Parar";
        stop = runPython(source, out, (result) => {
          out.querySelector("pre").textContent = result;
          b.innerHTML = icon("play", 17) + "Executar";
          stop = null;
        });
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
          $('[data-work="save"]').innerHTML = icon("check", 17) + "Salvar";
          $("header small").textContent =
            formats[k].name + " · " + date(next.time);
          if (pane === "history") switchPane("history");
        }
        report("Versão salva.");
        if (a === "ask") {
          close();
          ask(current);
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
  dialog.oninput = (e) => {
    if (!e.target.matches("textarea")) return;
    report(dirty() ? "Alterações pendentes" : "");
    if (e.target.id !== "rx-source") return;
    if (current.projectKind === "python") {
      stop?.();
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
