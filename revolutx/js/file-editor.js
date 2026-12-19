import { esc, icon } from "./icons.js";
import {
  parseFiles,
  localCommand,
  fileText,
  pathAllowed,
  inspectFiles,
  changeText,
  textRanges,
  previewPage,
  fileLimit,
  maxWorkspace,
} from "./workspace.js";
import { showSite, runPython } from "./project-sandbox.js";

export function mountFiles(dialog, source, report) {
  const $ = (s) => dialog.querySelector(s);
  const files = parseFiles(source);
  const field = $("#rx-source");
  let index = 0,
    halt = null,
    selectedPage = "";
  const bar = document.createElement("div");
  bar.className = "rx-files";
  bar.innerHTML = `<div><select aria-label="Arquivo em edição"></select><button type="button" data-file="new" aria-label="Adicionar arquivo">${icon("plus")}</button><button type="button" data-file="remove" aria-label="Remover arquivo">${icon("trash")}</button></div><div hidden><input aria-label="Nome do arquivo" placeholder="exemplo.css" maxlength="104" autocapitalize="off" autocomplete="off"><button type="button" data-file="add">Criar</button><button type="button" data-file="cancel" aria-label="Cancelar">${icon("close")}</button></div>`;
  field.before(bar);
  const select = bar.querySelector("select"),
    name = bar.querySelector("input"),
    form = name.parentElement;
  const update = () => {
    select.innerHTML = files
      .map((f, i) => `<option value="${i}">${esc(f.path)}</option>`)
      .join("");
    select.value = String(index);
    field.value = files[index].content;
    field.maxLength = Math.max(
      0,
      maxWorkspace - fileText(files).length + field.value.length,
    );
    bar.querySelector('[data-file="remove"]').disabled = files.length === 1;
    bar.querySelector('[data-file="new"]').disabled = files.length >= fileLimit;
    form.hidden = true;
  };
  const stop = () => {
    halt?.();
    halt = null;
  };
  const edit = () => {
    stop();
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  field.addEventListener("input", () => {
    files[index].content = field.value;
    stop();
  });
  select.onchange = () => {
    index = Number(select.value);
    if (/\.html$/i.test(files[index].path)) selectedPage = files[index].path;
    update();
    edit();
  };
  bar.onclick = (event) => {
    const b = event.target.closest("button");
    if (!b) return;
    const a = b.dataset.file;
    if (a === "new") {
      form.hidden = false;
      name.value = "";
      name.focus();
      return;
    }
    if (a === "cancel") {
      form.hidden = true;
      select.focus();
      return;
    }
    if (a === "remove" && files.length > 1) {
      if (
        !confirm(
          "Remover " +
            files[index].path +
            " desta edição? A versão salva será preservada.",
        )
      )
        return;
      files.splice(index, 1);
      index = Math.min(index, files.length - 1);
    } else if (a === "add") {
      const path = name.value.trim();
      if (
        !pathAllowed(path) ||
        files.some((f) => f.path.toLowerCase() === path.toLowerCase())
      ) {
        report("Use um nome único, como estilo.css ou src/Main.java.", true);
        name.focus();
        return;
      }
      const next = [...files, { path, content: "" }];
      try {
        parseFiles(fileText(next), true);
      } catch (e) {
        report(e.message, true);
        return;
      }
      files.push(next.at(-1));
      index = files.length - 1;
    } else return;
    update();
    edit();
    field.focus();
  };
  name.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      bar.querySelector('[data-file="add"]').click();
    }
  };
  update();
  function editPage(container, box) {
    container.replaceChildren();
    const html = files.find((file) => file.path === selectedPage);
    const fields = html ? textRanges(html.content) : [];
    if (!fields.length) return;
    const area = document.createElement("details");
    area.className = "rx-quick";
    area.innerHTML =
      '<summary>Editar textos da página</summary><select aria-label="Trecho da página"></select><textarea aria-label="Novo texto" maxlength="1000" rows="2"></textarea><button type="button" class="outline">Aplicar na prévia</button><small>Use Salvar para criar uma versão.</small>';
    const options = area.querySelector("select"),
      text = area.querySelector("textarea");
    fields.forEach((f, i) =>
      options.add(new Option(f.name + " · " + f.value.slice(0, 52), String(i))),
    );
    const fill = () => {
      text.value = fields[options.selectedIndex].value;
    };
    options.onchange = fill;
    fill();
    area.querySelector("button").onclick = () => {
      try {
        const current = options.selectedIndex;
        const content = changeText(html.content, fields[current], text.value);
        const proposed = files.map((f) =>
          f === html ? { ...html, content } : f,
        );
        parseFiles(fileText(proposed));
        html.content = content;
        update();
        stop();
        report("Texto aplicado. Salve para manter a versão.");
        showSite(box, previewPage(files, selectedPage));
        editPage(container, box);
        const reopened = container.querySelector("details");
        if (reopened) {
          reopened.open = true;
          const sel = reopened.querySelector("select");
          sel.selectedIndex = Math.min(current, sel.length - 1);
          sel.onchange();
        }
      } catch (error) {
        report(error.message, true);
      }
    };
    container.append(area);
  }
  function mountConsole(out) {
    const panel = document.createElement("details");
    panel.className = "rx-console";
    panel.innerHTML =
      '<summary>Console do projeto</summary><div><small>Apenas arquivos deste projeto e Python básico. Sem rede ou acesso ao sistema.</small><div class="rx-commands"><button type="button">ls</button><button type="button">check</button><button type="button">help</button><button type="button">clear</button></div><pre role="log" aria-label="Saída do console" tabindex="0"></pre><div class="rx-command-line"><input aria-label="Comando do projeto" type="text" maxlength="120" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off" enterkeyhint="go" placeholder="Digite um comando"><button type="button">Executar</button></div></div>';
    const input = panel.querySelector("input"),
      log = panel.querySelector("pre"),
      button = panel.querySelector(".rx-command-line button");
    let running = false;
    const write = (text) => {
      const content = log.textContent;
      log.textContent = (content ? content + "\n" : "") + text;
      if (log.textContent.length > 44000)
        log.textContent = "…\n" + log.textContent.slice(-43000);
      log.scrollTop = log.scrollHeight;
    };
    function submit(line) {
      if (running) return;
      const command = localCommand(line, files);
      if (command.clear) {
        log.textContent = "";
        return;
      }
      write("› " + (line.trim() || "help"));
      if (!command.program) return write(command.text);
      if (halt) {
        write("Há um programa em execução. Pare ou aguarde o término.");
        return;
      }
      running = true;
      input.disabled = true;
      button.textContent = "Parar";
      const program = command.program;
      halt = runPython(
        program.content,
        panel,
        (text) => {
          write(text);
          running = false;
          button.textContent = "Executar";
          input.disabled = false;
          halt = null;
        },
        files.filter((f) => f !== program),
      );
    }
    panel.querySelectorAll(".rx-commands button").forEach((b) => {
      b.onclick = () => submit(b.textContent);
    });
    button.onclick = () => {
      if (running) return stop();
      const line = input.value;
      input.value = "";
      submit(line);
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        button.click();
      }
    };
    out.append(panel);
  }
  function view(out) {
    stop();
    const issues = inspectFiles(files),
      pages = files.filter((f) => /\.html$/i.test(f.path));
    if (!pages.some((f) => f.path === selectedPage))
      selectedPage =
        (pages.find((f) => f.path === "index.html") || pages[0])?.path || "";
    const page = previewPage(files, selectedPage);
    const program = files[index].path.endsWith(".py")
      ? files[index]
      : files.find((f) => f.path === "main.py") ||
        files.find((f) => f.path.endsWith(".py"));
    out.innerHTML = `<div class="rx-checks"><div class="rx-kicker">${icon("folder", 16)} ${files.length} ${files.length === 1 ? "arquivo" : "arquivos"}</div><details ${issues.length ? "open" : ""}><summary>${issues.length ? issues.length + " observações para revisar" : "Conferir arquivos e estrutura"}</summary>${files.map((f) => `<div class="rx-value"><span>${esc(f.path)}</span><span>${fmt(f.content.length)} car.</span></div>`).join("")}${issues.map((t) => "<p>" + esc(t) + "</p>").join("")}<p>Verificação local de nomes, referências HTML, JSON e classes Java. Sem compilação.</p></details></div>`;
    mountConsole(out);
    if (pages.length) {
      const box = document.createElement("div");
      box.className = "rx-filepage";
      const quick = document.createElement("div");
      if (pages.length > 1) {
        const picker = document.createElement("select");
        picker.className = "rx-navpage";
        picker.setAttribute("aria-label", "Página da prévia");
        for (const file of pages) picker.add(new Option(file.path, file.path));
        picker.value = selectedPage;
        picker.onchange = () => {
          selectedPage = picker.value;
          showSite(box, previewPage(files, selectedPage));
          editPage(quick, box);
        };
        out.append(picker);
      }
      out.append(quick, box);
      editPage(quick, box);
      showSite(box, page);
    }
    if (program) {
      const pane = document.createElement("div");
      pane.className = "rx-pyrun";
      pane.innerHTML = `<button type="button" class="outline">${icon("play", 15)} Executar ${esc(program.path)}</button><pre role="status">Python básico · Até 6 s, sem rede. Aceita módulos .py na raiz do projeto.</pre>`;
      const run = pane.querySelector("button"),
        result = pane.querySelector("pre");
      run.onclick = () => {
        if (halt) {
          stop();
          return;
        }
        result.textContent = "Executando…";
        run.textContent = "Parar";
        halt = runPython(
          program.content,
          pane,
          (text) => {
            result.textContent = text;
            run.textContent = "Executar " + program.path;
            halt = null;
          },
          files.filter((f) => f !== program),
        );
      };
      out.append(pane);
    }
    if (!pages.length && !program) {
      const pre = document.createElement("pre");
      pre.textContent = files[index].path + "\n\n" + files[index].content;
      out.append(pre);
    }
  }
  return {
    source: () => fileText(files),
    stop,
    view,
    validate() {
      if (files.some((f) => /^@@file\b/m.test(f.content)))
        throw Error("Retire o marcador reservado @@file do conteúdo.");
    },
  };
}
const fmt = (n) => n.toLocaleString("pt-BR");
