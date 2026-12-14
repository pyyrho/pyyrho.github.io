import { installMath } from "./math.js";
import { esc } from "./icons.js";
import { trustedUrl } from "./research.js";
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
  md.disable(["image", "hr"]);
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
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, index, ...args) =>
    '<div class="code-block"><button type="button" class="copy-code">Copiar código</button>' +
    fence(tokens, index, ...args) +
    "</div>";
}
export function renderReply(text, sources, streaming = false) {
  const allowed = new Set(
    Array.isArray(sources)
      ? sources.map((x) => trustedUrl(x?.url)).filter(Boolean)
      : [],
  );
  if (!md) return esc(allowed.size ? cleanProse(text) : text);
  return md.render(text, { allowed, streaming });
}
export function messageText(message) {
  if (!message?.text) return "";
  if (message.role !== "assistant" || !message.sources?.length)
    return message.text;
  const template = document.createElement("template");
  template.innerHTML = renderReply(message.text, message.sources);
  const root = template.content;
  // Keep one original source instead of both MathML and visual glyphs.
  root
    .querySelectorAll(".rx-math[data-tex]")
    .forEach((el) => el.replaceWith(el.dataset.tex));
  root.querySelectorAll(".copy-code").forEach((el) => el.remove());
  root
    .querySelectorAll("p, h1, h2, h3, h4, h5, h6, .rx-equation")
    .forEach((el) => el.after("\n"));
  root.querySelectorAll("td, th").forEach((el) => el.append("\t"));
  return root.textContent.trim();
}
