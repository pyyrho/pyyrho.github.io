import { addVisuals } from "./answer-visuals.js";
import { specFrom, widget, plainWidgets, summary } from "./adaptive.js";
import { tableSpec } from "./plots.js";
import { installMath } from "./math.js";
import { esc } from "./icons.js";
import { trustedUrl } from "./research.js";
const visualBlock = /^[ \t]*(?:`{3,}|~{3,})[ \t]*rx-ui[ \t]*\r?$/im;
const md = globalThis.markdownit?.({
  html: false,
  breaks: true,
  linkify: false,
  typographer: false,
});

// Citation ids are metadata. Keep the original for the model's context, but
// don't print it, copy it or read it aloud. Only process sourced prose.
const ids = String.raw`[1-9]\d?(?:[ \t]*[,;–—-][ \t]*[1-9]\d?)*`;
const ref = String.raw`\[[ \t]*${ids}[ \t]*\]`;
const looseEmphasis = new RegExp(
  String.raw`(\*{1,2})(${ref})\1(?=[.,;:!?]|$)`,
  "g",
);
const marker = new RegExp(
  String.raw`[ \t]*${ref}(?:[ \t]*(?:[,;e][ \t]*)?${ref})*`,
  "g",
);
const linkedId = new RegExp(String.raw`^\[?[ \t]*${ids}[ \t]*\]?$`);
const partial =
  /[ \t]*[\[【［](?:[ \t]*[1-9]\d?[ \t]*[,;–—-])*[ \t]*\d{0,2}[ \t]*$/;

// Don't confuse an interval, expression or array index with a footnote.
function literal(prefix, token, suffix) {
  return (
    (!/^\s/.test(token) &&
      /(?:\b(?:[a-z_]|arr|array|dados|itens|lista|items|vetor)|\])$/i.test(
        prefix,
      )) ||
    /(?:[=+*/^_{<>∈]|\b(?:intervalo|vetor|matriz|lista|array|índice|conjunto|segmento|domínio|coordenadas?)\s*(?:é|:|de)?)\s*$/iu.test(
      prefix,
    ) ||
    (/[,;–—-]/.test(token) &&
      /\b(?:em|no|de|a|entre|para)\s*$/i.test(prefix)) ||
    /^[ \t]*(?:[=+*/^_]|\\(?:times|cdot))/.test(suffix)
  );
}
function cleanProse(text) {
  // Some providers use East Asian brackets for the same source metadata.
  text = text.replace(
    /[ \t]*[【［][ \t]*[1-9]\d?(?:[ \t]*[,;，、–—-][ \t]*[1-9]\d?)*(?:†L\d+(?:-L?\d+)?)?[ \t]*[】］]/g,
    "",
  );
  if (!text.includes("[")) return text;
  // Asterisks attached to a word are left unparsed by Markdown.
  text = text.replace(looseEmphasis, "$2");
  return text.replace(marker, (item, at) => {
    const before = text.slice(0, at),
      after = text.slice(at + item.length);
    if (literal(before, item, after)) return item;
    return /^\s/.test(item) && before && /^[\p{L}\p{N}]/u.test(after)
      ? " "
      : "";
  });
}
function removeReference(tokens, start, end) {
  // Drop emphasis around a standalone reference along with the reference.
  while (
    start > 0 &&
    end + 1 < tokens.length &&
    /^(?:strong|em|s)_open$/.test(tokens[start - 1].type) &&
    tokens[start - 1].tag === tokens[end + 1].tag &&
    tokens[end + 1].nesting === -1
  ) {
    start--;
    end++;
  }
  tokens.splice(start, end - start + 1);
  const prev = tokens[start - 1];
  if (prev?.type === "text") prev.content = prev.content.trimEnd();
  if (!prev && tokens[start]?.type === "text")
    tokens[start].content = tokens[start].content.trimStart();
  return start - 1;
}
// A model may append an entire duplicate bibliography even when the UI
// already supplies it. Only collapse a trailing list of attributed quotes
// with matching source IDs, never code, a comparison or a standalone list.
function removeDuplicateSources(blocks, count, streaming) {
  const close = blocks.at(-1);
  if (!/^(?:bullet|ordered)_list_close$/.test(close?.type)) return;
  let start = blocks.length - 2;
  while (start > 0 && blocks[start].level > 0) start--;
  if (!start || blocks[start].tag !== close.tag) return;
  const list = blocks.slice(start + 1, -1);
  if (list.some((t) => t.level > 3 || /^(?:fence|code_block)$/.test(t.type)))
    return;
  const lines = list.filter((t) => t.type === "inline");
  if (
    !lines.length ||
    !lines.some((t) => /["“”«»]/.test(t.content)) ||
    !blocks.slice(0, start).some((t) => t.type === "inline" && t.content.trim())
  )
    return;
  const referencing = lines.every((t) => {
    const match = t.content.match(
      /^\s*(?:\*\*)?(?:fonte|source)\s+(\d{1,2})\s*[:：]/i,
    );
    if (!match || !Number(match[1]) || Number(match[1]) > count) return false;
    const end = t.content.match(/[\[【［](\d{1,2})[\]】］][.!]?\s*$/);
    return (end && match[1] === end[1]) || (streaming && t === lines.at(-1));
  });
  if (referencing) blocks.splice(start);
}
function researchTokens(state) {
  const allowed = state.env?.allowed;
  if (!allowed?.size) return;
  removeDuplicateSources(state.tokens, allowed.size, state.env.streaming);
  let last = null;
  if (state.env.streaming) {
    for (let i = state.tokens.length - 1; i >= 0; i--) {
      if (state.tokens[i].type === "rx_display") break;
      if (state.tokens[i].type === "inline") {
        last = state.tokens[i];
        break;
      }
    }
  }
  for (const block of state.tokens) {
    const tokens = block.children;
    if (!tokens) continue;
    for (let i = 0; i < tokens.length; i++) {
      const child = tokens[i];
      if (child.type === "link_open") {
        let end = i + 1;
        while (end < tokens.length && tokens[end].type !== "link_close") end++;
        const label = tokens
          .slice(i + 1, end)
          .map((t) => t.content)
          .join("");
        if (linkedId.test(label)) {
          i = removeReference(tokens, i, end);
        } else if (!allowed.has(trustedUrl(child.attrGet("href")))) {
          // Keep descriptive link text, never turn an unverified URL into a link.
          tokens.splice(end, 1);
          tokens.splice(i, 1);
          i--;
        } else i = end;
        continue;
      }
      if (child.type !== "text") continue;
      if (block === last && i === tokens.length - 1)
        child.content = child.content
          .replace(partial, "")
          .replace(/[ \t]*\[\[?\d{1,2}\]\]?\([^)]*$/, "");
      const cleaned = cleanProse(child.content);
      if (!cleaned.trim() && child.content.includes("[")) {
        i = removeReference(tokens, i, i);
        continue;
      }
      child.content = cleaned;
      if (i === 0 && block.content.trimStart().startsWith("["))
        child.content = child.content.trimStart();
    }
  }
}
if (md) {
  installMath(md);
  // Parse thematic breaks with Markdown's block grammar, including inside
  // quotes. Keep the paragraph boundary without printing a decorative line.
  md.disable("image");
  md.renderer.rules.hr = () => "";
  md.validateLink = (url) => /^(https?:\/\/|mailto:)/i.test(url);
  const link = md.renderer.rules.link_open;
  md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
    tokens[idx].attrSet("target", "_blank");
    tokens[idx].attrSet("rel", "noopener noreferrer");
    return link
      ? link(tokens, idx, opts, env, self)
      : self.renderToken(tokens, idx, opts);
  };
  md.core.ruler.after("inline", "research_citations", researchTokens);
  md.core.ruler.after("research_citations", "answer_visuals", addVisuals);
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, index, options, env, self) => {
    const t = tokens[index];
    if (t.info.trim().toLowerCase() === "rx-ui") {
      if (env.drawn++) return "";
      const spec = specFrom(t.content);
      if (spec && !env.streaming)
        return env.plainOnly
          ? '<div class="vk-plain">' +
              esc(spec.title + "\n" + summary(spec, env.links)) +
              "</div>"
          : widget(spec, env.links);
      // Never flash protocol fragments while the card is streaming.
      return env.streaming
        ? '<small class="rx-loading" role="status">Preparando visualização…</small>'
        : '<small class="rx-loading">Não foi possível montar a visualização.</small>';
    }
    const lang = t.info.trim().toLowerCase().split(/\s+/)[0];
    const python = ["python", "py", "python3"].includes(lang);
    const preview =
      !env.streaming &&
      !env.plainOnly &&
      !env.previewed &&
      t.content.trim() &&
      t.content.length <= 40000 &&
      (python || lang === "html");
    if (preview) env.previewed = true;
    return (
      '<div class="code-block"><button type="button" class="copy-code">Copiar código</button>' +
      fence(tokens, index, options, env, self) +
      (preview
        ? `<div class="vk-code"><button type="button" data-vk-code="${python ? "python" : "html"}" aria-expanded="false">${python ? "Executar Python" : "Prévia HTML"}</button><div hidden role="status"></div></div>`
        : "") +
      "</div>"
    );
  };
  // Keep a normal table readable even if the model has no UI
  // support. Offer a chart only for simple quantities with matching units.
  md.renderer.rules.table_close = (tokens, index, options, env, self) => {
    const end = self.renderToken(tokens, index, options);
    if (env.streaming || env.plainOnly || env.drawn || env.explicit) return end;
    let begin = index;
    while (
      begin > 0 &&
      index - begin < 520 &&
      tokens[begin].type !== "table_open"
    )
      begin--;
    const block = tokens.slice(begin, index);
    const cols = block.filter((t) => t.type === "th_open").length;
    const cells = block.filter((t) => t.type === "inline");
    if (
      tokens[begin].type !== "table_open" ||
      cols < 2 ||
      cols > 4 ||
      cells.length % cols ||
      cells.some(
        (c) => c.children.length !== 1 || c.children[0].type !== "text",
      )
    )
      return end;
    const flat = cells.map((c) => c.children[0].content.trim());
    const rows = [];
    for (let i = cols; i < flat.length; i += cols)
      rows.push(flat.slice(i, i + cols));
    const o = tableSpec(flat.slice(0, cols), rows);
    if (!o) return end;
    env.drawn++;
    return (
      end +
      '<details class="rx-table-toggle"><summary>Explorar gráfico</summary>' +
      widget(o) +
      "</details>"
    );
  };
}
export function renderReply(
  text,
  sources,
  streaming = false,
  visuals = false,
  plainOnly = false,
  question = "",
) {
  const allowed = new Set(
    Array.isArray(sources)
      ? sources.map((x) => trustedUrl(x?.url)).filter(Boolean)
      : [],
  );
  if (!md) return esc(allowed.size ? cleanProse(text) : text);
  const env = {
    allowed,
    plainOnly,
    visuals: visuals && !streaming && !plainOnly,
    sources,
    streaming,
    drawn: 0,
    explicit: visualBlock.test(text),
    links: Array.isArray(sources)
      ? sources.slice(0, 10).map((r) => trustedUrl(r?.url))
      : [],
  };
  const result = md.render(text, env);
  if (
    !env.visuals ||
    env.drawn ||
    env.explicit ||
    !question ||
    env.previewed ||
    /\b(?:desculp|indisponível|não posso|não consigo|qual molécula)/i.test(text)
  )
    return result;
  // A short, unambiguous request can use an offline model even if the provider
  // only returned prose. Require the same subject in the answer.
  const norm = (s) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const q = norm(question),
    a = norm(text);
  if (
    q.length > 300 ||
    /\b(?:nao|sem|codigo|python|html|quiz|crie uma imagem)\b/.test(q)
  )
    return result;
  if (/\btabela periodica\b/.test(q) && a.includes("tabela periodica"))
    return result + widget({ type: "elements", title: "Tabela periódica" });
  if (/\b(?:3d|modelo molecular|simulacao do sistema solar)\b/.test(q)) {
    const models = [
      ["water", /\b(?:agua|h2o|h₂o)\b/, "Água"],
      ["solar", /\bsistema solar\b/, "Sistema Solar"],
      [
        "carbonDioxide",
        /(?:co₂|\bco2\b|dioxido de carbono)/,
        "Dióxido de carbono",
      ],
      ["methane", /(?:ch₄|\bch4\b|metano)/, "Metano"],
    ].filter(([, p]) => p.test(q) && p.test(a));
    if (models.length === 1)
      return (
        result +
        widget({ type: "scene", model: models[0][0], title: models[0][2] })
      );
  }
  return result;
}
export function messageText(message) {
  if (!message?.text) return "";
  if (message.role !== "assistant") return message.text;
  if (!message.sources?.length && !visualBlock.test(message.text)) {
    const text = message.text;
    if (!md || !/^[ \t>]*[-_*][ \t]*[-_*][ \t]*[-_*]/m.test(text)) return text;
    // Preserve original Markdown when copying, including literal code and
    // table delimiters. Only strip lines identified as thematic breaks.
    const lines = text.split("\n");
    for (const token of md.parse(text, {})) {
      if (token.type === "hr" && token.map) lines[token.map[0]] = null;
    }
    return lines.filter((line) => line !== null).join("\n");
  }
  const template = document.createElement("template");
  template.innerHTML = renderReply(message.text, message.sources);
  const root = template.content;
  root
    .querySelectorAll(".rx-table-toggle,.rx-loading")
    .forEach((el) => el.remove());
  plainWidgets(
    root,
    (message.sources || []).map((r) => r?.url),
  );
  // Keep one original source instead of both MathML and visual glyphs.
  root
    .querySelectorAll(".rx-math[data-tex]")
    .forEach((el) => el.replaceWith(el.dataset.tex));
  root.querySelectorAll(".copy-code,.vk-code").forEach((el) => el.remove());
  root
    .querySelectorAll("p, h1, h2, h3, h4, h5, h6, .rx-equation")
    .forEach((el) => el.after("\n"));
  root.querySelectorAll("td, th").forEach((el) => el.append("\t"));
  return root.textContent.trim();
}
