// Text files only. Never unpack paths from the model directly into the host.
export const maxWorkspace = 36000;
export const fileLimit = 12;
export function pathAllowed(path) {
  return (
    typeof path === "string" &&
    path.length <= 104 &&
    /^(?:[a-z0-9][a-z0-9_-]{0,30}\/){0,3}[a-z0-9][\w-]*(?:\.[\w-]+)*\.(?:html|css|js|jsx|ts|tsx|java|py|md|json|txt)$/i.test(
      path,
    ) &&
    !/(?:^|\/)(?:__proto__|constructor|prototype|node_modules|con|prn|aux|nul|com[0-9]|lpt[0-9])(?:[./]|$)/i.test(
      path,
    )
  );
}
export function parseFiles(raw, partial = false) {
  if (
    typeof raw !== "string" ||
    raw.length > maxWorkspace ||
    raw.includes("\0")
  )
    throw Error("O conjunto deve ter até 36.000 caracteres de texto.");
  const files = [],
    seen = new Set();
  const markers = Array.from(raw.matchAll(/^@@file[ \t]+([^\n\r]+)\r?$/gm));
  if (
    !markers.length ||
    markers.length > fileLimit ||
    raw.slice(0, markers[0].index).trim()
  )
    throw Error("Use de 1 a 12 arquivos com nome e conteúdo.");
  for (const [i, m] of markers.entries()) {
    const path = m[1].trim(),
      key = path.toLowerCase();
    if (
      !pathAllowed(path) ||
      seen.has(key) ||
      Array.from(seen).some(
        (p) => p.startsWith(key + "/") || key.startsWith(p + "/"),
      )
    )
      throw Error("Nome de arquivo inválido ou repetido.");
    seen.add(key);
    let content = raw
      .slice(m.index + m[0].length, markers[i + 1]?.index)
      .replace(/^\n/, "");
    if (markers[i + 1]) content = content.replace(/\r?\n$/, "");
    if (/^@@file\b/m.test(content))
      throw Error("Revise as divisões entre os arquivos.");
    files.push({ path, content });
  }
  if (!partial && !files.some((x) => x.content.trim()))
    throw Error("Escreva algo em pelo menos um dos arquivos.");
  return files;
}
export function fileText(files) {
  return files.map((f) => "@@file " + f.path + "\n" + f.content).join("\n");
}
export const workspaceExample = `@@file index.html
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Orla · Estúdio de design</title>
<link rel="stylesheet" href="estilo.css">
</head>
<body>
<header>Orla <span>Design independente</span></header>
<main>
<small>COLEÇÃO 01 &nbsp; / &nbsp; LUZ NATURAL</small>
<h1>Entre o mar<br>e a cidade.</h1>
<details><summary>Sobre a coleção</summary><p>Uma série de estudos sobre a luz do fim da tarde.</p></details>
</main>
</body>
</html>
@@file estilo.css
*{box-sizing:border-box}
body{margin:0;padding:6vw;color:#132f33;background:#efede4;min-height:100vh;font:16px system-ui}
header{display:flex;justify-content:space-between;align-items:center;font-size:24px;font-weight:750;letter-spacing:-1px}
header span,small{font-size:11px;letter-spacing:.05em;font-weight:550}
main{position:relative;isolation:isolate;padding-top:clamp(22px,9vh,68px)}
main:before{content:"";position:absolute;right:1%;top:9vh;width:min(36vw,55vh);aspect-ratio:1;border-radius:50%;background:repeating-linear-gradient(#df8058 0 7px,transparent 8px 12px);z-index:-1}
h1{font:normal clamp(30px,min(9vw,17vh),86px)/.98 Georgia,serif;letter-spacing:-.06em;margin:.42em 0}
summary{cursor:pointer}
@media(max-width:440px){header span,small{font-size:10px}main:before{top:20%;width:31vw}body{padding:5vw}h1{font-size:9.2vw}}
@media(max-height:330px){body{padding-block:4vh}main{padding-top:7vh}h1{margin:.26em 0}}`;
// Inline local styles in source order. Scripts and all remaining URLs are
// discarded by showSite before the preview is mounted.
// Resolve references strictly against the in-memory file list. A parent
// segment is useful for nested pages, but must never leave the project.
function localPath(base, ref) {
  if (!ref || ref.startsWith("/") || !/^[a-z0-9_.\/-]+$/i.test(ref)) return "";
  const parts = base.split("/").slice(0, -1);
  for (const name of ref.split("/")) {
    if (name === "." || !name) continue;
    if (name === "..") {
      if (!parts.length) return "";
      parts.pop();
    } else parts.push(name);
  }
  return parts.join("/");
}
export function previewPage(files, selected = "") {
  const page =
    files.find((f) => f.path === selected && /\.html$/i.test(f.path)) ||
    files.find((f) => f.path === "index.html") ||
    files.find((f) => /\.html$/i.test(f.path));
  if (!page) return "";

  const included = new Set();
  const inline = (f) => {
    included.add(f.path);
    return "<style>" + f.content.replace(/</g, "\\3c ") + "</style>";
  };
  const html = page.content.replace(/<link\b[^>]{1,520}>/gi, (tag) => {
    const path = tag.match(
      /\bhref\s*=\s*["'](?:\.\/)?([\w./-]+\.css)["']/i,
    )?.[1];
    const resolved = localPath(page.path, path);
    const css = resolved && files.find((f) => f.path === resolved);
    return css && !included.has(css.path) ? inline(css) : "";
  });
  return html;
}
export function inspectFiles(files) {
  const notes = [];
  for (const f of files) {
    const name = f.path,
      source = f.content;
    if (!source.trim()) notes.push(name + " está vazio.");
    else if (/\.html$/i.test(name)) {
      if (!/<\/html\s*>/i.test(source) || !/<body\b/i.test(source))
        notes.push(name + " precisa de body e fechamento de html.");
      if (!/name\s*=\s*["']?viewport/i.test(source))
        notes.push(name + " não declara viewport para celular.");

      for (const m of source.matchAll(
        /(?:href|src)\s*=\s*["'](?:\.\/)?([\w./-]+\.(?:css|js|html))["']/gi,
      )) {
        const resolved = localPath(name, m[1]);
        if (!files.some((x) => x.path === resolved))
          notes.push("Referência local ausente em " + name + " · " + m[1]);
        if (notes.length > 8) break;
      }
    } else if (/\.json$/i.test(name)) {
      try {
        JSON.parse(source);
      } catch {
        notes.push(name + " contém JSON inválido.");
      }
    } else if (/\.java$/i.test(name)) {
      const type = source.match(
        /\bpublic\s+(?:final\s+)?(?:class|interface|enum|record)\s+(\w+)/,
      )?.[1];
      if (type && name.split("/").pop() !== type + ".java")
        notes.push(
          "A classe pública " + type + " deve ficar em " + type + ".java.",
        );
    }
  }
  return notes.slice(0, 8);
}
export function partialText(text) {
  if (typeof text !== "string") return "";
  const fence = text.match(/^(?:`{3,}|~{3,})[^\n]*\n/m);
  return (fence ? text.slice(fence.index + fence[0].length) : text)
    .replace(/\n(?:`{3,}|~{3,})[ \t]*$/, "")
    .slice(0, maxWorkspace);
}
export function incomplete(kind, text) {
  if (!text || text.length > maxWorkspace + 1000) return false;
  const raw = partialText(text);
  if (!raw.trim() || raw.length >= maxWorkspace) return false;
  if (kind === "site" && /<html\b/i.test(raw) && !/<\/html\s*>/i.test(raw))
    return true;
  if (
    kind === "workspace" &&
    /^@@file /m.test(raw) &&
    !/\n(?:`{3,}|~{3,})\s*$/.test(text)
  )
    return true;
  const fences = text.match(/^(?:`{3,}|~{3,})/gm);
  return !!(fences?.length % 2);
}
export function isContinuing(text) {
  return /^(?:por favor[, ]+)?(?:continue|continua|retome|retoma|prossiga|continuar|retomar|termine|termina|conclua)(?: ai)?(?: (?:o projeto|a tarefa|o site|o aplicativo|o app|o codigo|o arquivo|(?:o que|oq) (?:voce |vc )?(?:tava|estava) fazendo))?(?: (?:de onde (?:voce |vc )?(?:parou|paramos)|do ponto salvo|daqui|ai))?[!?. ]*$/i.test(
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim(),
  );
}
export function joinDraft(prior, addition) {
  if (!prior) return addition;
  const raw = partialText(prior);
  const start = addition.match(/^\s*(?:`{3,}|~{3,})[\w.+-]+[ \t]*\r?\n/);
  // Some models wrap the continuation in a new fence. Preserve previous
  // files when only the remaining file or the next file was returned.
  if (start && /^@@file /m.test(raw)) {
    const rest = addition.slice(start[0].length);
    const first = raw.match(/^@@file[ \t]+([^\r\n]+)/m)?.[1]?.trim();
    const next = rest.match(/^@@file[ \t]+([^\r\n]+)/)?.[1]?.trim();
    if (!next) return prior + rest;
    if (first !== next) {
      const old = Array.from(prior.matchAll(/^@@file[ \t]+([^\r\n]+)/gm));
      const last = old.at(-1);
      if (last?.[1].trim() === next) return prior.slice(0, last.index) + rest;
      if (!old.some((m) => m[1].trim() === next))
        return prior.trimEnd() + "\n" + rest;
    }
  }
  if (start && /^\s*(?:<!doctype html>|<html\b)/i.test(raw)) {
    const rest = addition.slice(start[0].length);
    if (!/^\s*(?:<!doctype html>|<html\b)/i.test(rest)) addition = rest;
  }
  // A provider can return a full replacement or just the missing suffix.
  if (
    /^\s*(?:```|~~~)[\w.+-]+[ \t]*\r?\n/.test(addition) ||
    /^\s*(?:<!doctype html>|<html\b)/i.test(addition) ||
    (addition.trimStart().startsWith(raw.slice(0, Math.min(95, raw.length))) &&
      raw.length >= 45)
  )
    return addition;
  for (let n = Math.min(512, raw.length, addition.length); n >= 16; n--)
    if (prior.endsWith(addition.slice(0, n))) return prior + addition.slice(n);
  return prior + addition;
}

// Text edits apply to existing plain text only. Avoid reserializing the
// document or using generated HTML in the editor's own DOM.
export function textRanges(source) {
  if (
    source.length > maxWorkspace ||
    /<(?:script|template|iframe|textarea|noscript|xmp|plaintext|svg|math)\b/i.test(
      source,
    )
  )
    return [];
  const pattern =
    /<!--[\s\S]*?(?:-->|$)|<style\b[^>]*>[\s\S]*?(?:<\/style\s*>|$)|<([a-z][\w-]*)(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?>|<[^>]*>/gi;
  const ranges = [];
  for (const tag of source.matchAll(pattern)) {
    if (
      !tag[1] ||
      !/^(h[1-4]|p|button|summary|small|figcaption)$/i.test(tag[1])
    )
      continue;
    const start = tag.index + tag[0].length;
    const content = source
      .slice(start, start + 1050)
      .match(/^((?:[^<]|<br\s*\/?>){1,1000})<\/([a-z1-4]+)\s*>/i);
    if (
      !content ||
      content[2].toLowerCase() !== tag[1].toLowerCase() ||
      !content[1].trim()
    )
      continue;
    const value = content[1]
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(
        /&(lt|gt|amp|quot|#39);/gi,
        (_, x) =>
          ({ lt: "<", gt: ">", amp: "&", quot: '"', "#39": "'" })[
            x.toLowerCase()
          ],
      );
    ranges.push({
      name: tag[1].toUpperCase(),
      start,
      end: start + content[1].length,
      value,
    });
    if (ranges.length >= 32) break;
  }
  return ranges;
}
export function changeText(source, range, value) {
  const newText = value.trim();
  if (!newText || newText.length > 1000 || /\0/.test(newText))
    throw Error("Escreva de 1 a 1.000 caracteres.");
  const actual = textRanges(source).find(
    (item) =>
      item.start === range.start &&
      item.end === range.end &&
      item.value === range.value,
  );
  if (!actual) throw Error("O arquivo mudou. Reabra a prévia.");
  const escaped = newText
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, "<br>");
  if (escaped.length > 1000)
    throw Error("Reduza o texto ou edite pelo código.");
  return source.slice(0, actual.start) + escaped + source.slice(actual.end);
}

// Project-local operations only. An input line is neither a shell command
// nor an address on the host. Python still runs in the separate interpreter.
export function localCommand(line, files) {
  const help =
    "ls · listar arquivos\ncat nome · ler um arquivo\ncheck · conferir a estrutura\npython nome.py · executar Python básico\nclear · limpar o console";
  const input = typeof line === "string" ? line.trim() : "";
  if (!input || input === "help" || input === "ajuda") return { text: help };
  if (input === "clear" || input === "limpar") return { clear: true };
  if (input === "ls" || input === "arquivos") {
    return {
      text: files
        .map(
          (f) =>
            f.path +
            "  ·  " +
            f.content.length.toLocaleString("pt-BR") +
            " car.",
        )
        .join("\n"),
    };
  }
  if (input === "check" || input === "conferir") {
    const notes = inspectFiles(files);
    return {
      text: notes.length
        ? notes.join("\n")
        : "Estrutura conferida. Nenhuma pendência nas verificações locais.",
    };
  }
  const spec = /^(cat|ver|python|python3)[ \t]+([^\s]+)$/.exec(input);
  if (!spec || !pathAllowed(spec[2]))
    return { text: "Use help para ver os comandos disponíveis neste projeto." };
  const file = files.find((f) => f.path === spec[2]);
  if (!file) return { text: "Arquivo ausente. Use ls para conferir os nomes." };
  if (spec[1] === "cat" || spec[1] === "ver")
    return { text: file.content || "(vazio)" };
  if (!file.path.endsWith(".py"))
    return { text: "Escolha um arquivo .py do projeto." };
  return { program: file };
}

export const labSample = workspaceExample.replace('</main>', '<p><a href="colecao.html">Conheça a coleção</a></p></main>')+
'\na{color:inherit;text-underline-offset:4px;font-weight:600}\n'+
'@@file colecao.html\n<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orla · Coleção</title><link rel="stylesheet" href="estilo.css"></head><body><header>Orla <span>02 / Coleção</span></header><main><small>COLEÇÃO 01</small><h1>Luz de<br>dezembro.</h1><p>Quatro estudos no litoral brasileiro.</p><a href="index.html">Início</a></main></body></html>\n'+
'@@file orla.py\ndef area(largura, altura):\n    return largura * altura\n'+
'@@file main.py\nfrom orla import area\nprint("Área da obra:", area(20, 30), "cm²")\n'+
'@@file test_orla.py\nfrom orla import area\nassert area(20, 30) == 600\nassert area(0, 30) == 0\nprint("2 testes passaram.")';
