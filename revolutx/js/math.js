import { esc } from "./icons.js";

// Parse before Markdown consumes TeX escapes or emphasis. Matching a single
// dollar is intentionally conservative around currency and literal examples.
const maxLength = 6000;
function delimiters(src, pos) {
  const pair = src.slice(pos, pos + 2);
  if (pair === "\\(") return ["\\(", "\\)", false];
  if (pair === "\\[") return ["\\[", "\\]", true];
  if (pair === "$$") return ["$$", "$$", true];
  if (
    src[pos] === "$" &&
    !/\s/.test(src[pos + 1] || "") &&
    !/[rR]/.test(src[pos - 1] || "") &&
    src[pos - 1] !== "$"
  )
    return ["$", "$", false];
  if (pair === "\\b") {
    const env = src
      .slice(pos, pos + 40)
      .match(
        /^\\begin\{((?:align(?:ed|at)?|equation|gather(?:ed)?|[bpvV]?matrix|cases)\*?)\}/,
      );
    if (env) return [env[0], "\\end{" + env[1] + "}", true, true];
  }
}

function read(src, pos, end, live) {
  const pair = delimiters(src, pos);
  if (!pair) return;
  const [open, close, display, environment] = pair;
  const start = pos + open.length;
  const limit = Math.min(end, start + maxLength + close.length);
  for (let i = start; i < limit; i++) {
    if (src[i] === "\n" && !display) return;
    if (src.startsWith(close, i) && i + close.length <= end) {
      if (
        open === "$" &&
        (/\s/.test(src[i - 1]) || /\d/.test(src[i + 1] || ""))
      )
        return;
      const source = src.slice(pos, i + close.length);
      const tex = (environment ? source : src.slice(start, i)).trim();
      if (!tex) return;
      return { source, tex, display };
    }
    if (src[i] === "\\") i++;
    else if (src.charCodeAt(i) === 96 && open === "$") return;
  }
  if (live && limit === end && (open !== "$" || !/^\d/.test(src[start] || "")))
    return { source: src.slice(pos, end), display, pending: true };
}

// Reuse completed formulas during progressive paint. Cap both entries and
// total markup, and don't share macro definitions between expressions.
const cache = new Map();
let bytes = 0;
function typeset({ source, tex, display, pending }) {
  const cls = display ? "rx-math rx-display" : "rx-math";
  if (pending)
    return '<span class="' + cls + ' rx-pending" aria-hidden="true">…</span>';
  const fallback = () => esc(source);
  if (!globalThis.katex || tex.length > maxLength) return fallback();
  if (cache.has(source)) return cache.get(source);
  let html;
  try {
    const output = globalThis.katex.renderToString(tex, {
      displayMode: display,
      output: "htmlAndMathml",
      trust: false,
      strict: "ignore",
      throwOnError: true,
      maxSize: 12,
      maxExpand: 400,
    });
    if (output.length > 420000) return fallback();
    html =
      '<span class="' +
      cls +
      '" data-tex="' +
      esc(source) +
      '">' +
      output +
      "</span>";
  } catch {
    return fallback();
  }
  const cost = 2 * (source.length + html.length);
  while (cache.size && (cache.size >= 128 || bytes + cost > 1000000)) {
    const oldest = cache.keys().next().value;
    bytes -= 2 * (oldest.length + cache.get(oldest).length);
    cache.delete(oldest);
  }
  bytes += cost;
  cache.set(source, html);
  return html;
}

// WebKit can wrap immediately after an inline scroll box, even before
// a comma. Keep adjacent punctuation with the formula, outside the TeX.
function inlineHtml(part, next) {
  const html = typeset(part);
  if (part.display || !html.startsWith("<span") || !next) return html;
  const match = next.content.match(/^[.,!?:;…%)»”’\]]+/u);
  if (!match) return html;
  next.content = next.content.slice(match[0].length);
  return '<span class="rx-bound">' + html + esc(match[0]) + "</span>";
}

export function installMath(md) {
  md.inline.ruler.before("escape", "rx_math", (state, silent) => {
    const part = read(
      state.src,
      state.pos,
      state.posMax,
      state.env.streaming && state.env.last === state.src,
    );
    if (!part) return false;
    if (!silent) state.push("rx_math", "", 0).meta = part;
    state.pos += part.source.length;
    return true;
  });
  // Standalone displays can span blank lines, Markdown list markers and
  // indentation. Keep them as a single block as tokens stream in.
  md.block.ruler.before(
    "fence",
    "rx_display",
    (state, start, end, silent) => {
      const line = (i) =>
        state.src
          .slice(state.bMarks[i] + state.tShift[i], state.eMarks[i])
          .trimEnd();
      const first = line(start);
      const pair = delimiters(first, 0);
      if (!pair?.[2]) return false;
      const [open, close] = pair;
      let last = start;
      if (first === open) {
        let size = 0;
        while (++last < end) {
          const next = line(last);
          size += next.length + 1;
          if (size > maxLength) return false;
          if (next.endsWith(close)) break;
        }
        if (last === end) {
          if (!state.env.streaming || end !== state.lineMax) return false;
          last--;
        }
      } else if (!first.endsWith(close)) return false;
      const text = state
        .getLines(start, last + 1, state.blkIndent, false)
        .trim();
      const part = read(
        text,
        0,
        text.length,
        state.env.streaming && last + 1 === state.lineMax,
      );
      if (!part || part.source.length !== text.length) return false;
      if (silent) return true;
      const token = state.push("rx_display", "", 0);
      token.meta = part;
      token.map = [start, last + 1];
      state.line = last + 1;
      return true;
    },
    { alt: ["paragraph", "reference", "blockquote", "list"] },
  );
  md.core.ruler.before("inline", "rx_tail", (state) => {
    if (!state.env.streaming) return;
    let i = state.tokens.length;
    while (i && !["inline", "rx_display"].includes(state.tokens[i - 1].type))
      i--;
    const tail = state.tokens[i - 1];
    if (
      tail?.type === "inline" &&
      tail.map?.[1] === state.src.trimEnd().split("\n").length
    )
      state.env.last = tail.content;
  });
  md.renderer.rules.rx_math = (tokens, i) => {
    const next = tokens[i + 1];
    return inlineHtml(tokens[i].meta, next?.type === "text" ? next : null);
  };
  md.renderer.rules.rx_display = (tokens, i) =>
    '<div class="rx-equation">' + typeset(tokens[i].meta) + "</div>\n";
}

// A user's bubble remains plain text, including literal backticks and code.
export function renderQuestion(src = "") {
  if (!/[\\$]/.test(src)) return esc(src);
  let html = "",
    from = 0;
  for (let i = 0; i < src.length; i++) {
    if (src.charCodeAt(i) === 96) {
      let j = i + 1;
      while (src.charCodeAt(j) === 96) j++;
      const end = src.indexOf(src.slice(i, j), j);
      if (end < 0) break;
      i = end + (j - i) - 1;
      continue;
    }
    if (src[i] !== "\\" && src[i] !== "$") continue;
    const part = read(src, i, src.length, false);
    if (!part) {
      if (src[i] === "\\") i++;
      continue;
    }
    const end = i + part.source.length;
    const after = src.slice(end, end + 12);
    const next = { content: after };
    html += esc(src.slice(from, i)) + inlineHtml(part, next);
    from = end + (after.length - next.content.length);
    i = from - 1;
  }
  return html + esc(src.slice(from));
}
