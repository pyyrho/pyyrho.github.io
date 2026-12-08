import { esc } from "./icons.js";
import { trustedUrl } from "./research.js";
const md = window.markdownit?.({
  html: false,
  breaks: true,
  linkify: false,
  typographer: false,
});
if (md) {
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
  md.core.ruler.after("inline", "research_citations", (state) => {
    if (!state.env?.sources?.length) return;
    const sources = state.env.sources;
    const allowed = new Set(
      sources.map((x) => trustedUrl(x.url)).filter(Boolean),
    );
    for (const token of state.tokens) {
      if (!token.children) continue;
      let link = false,
        hide = false;
      for (const child of token.children) {
        if (child.type === "link_open") {
          link = true;
          hide = !allowed.has(trustedUrl(child.attrGet("href")));
          if (hide) {
            child.type = "text";
            child.content = "";
          }
          continue;
        }
        if (child.type === "link_close") {
          if (hide) {
            child.type = "text";
            child.content = "";
          }
          link = false;
          hide = false;
          continue;
        }
        if (child.type === "text" && !link && /\[\d+\]/.test(child.content))
          child.type = "source_ref";
      }
    }
  });
  md.renderer.rules.source_ref = (tokens, index, opts, env) =>
    esc(tokens[index].content).replace(/\[(\d+)\]/g, (original, n) => {
      const url = trustedUrl(env.sources[Number(n) - 1]?.url);
      return url
        ? '<a class="citation" href="' +
            esc(url) +
            '" target="_blank" rel="noopener noreferrer" aria-label="Fonte ' +
            n +
            '">' +
            original +
            "</a>"
        : "[referência não verificada]";
    });
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, index, ...args) =>
    '<div class="code-block"><button type="button" class="copy-code">Copiar código</button>' +
    fence(tokens, index, ...args) +
    "</div>";
}
export const renderReply = (text, sources = []) =>
  md ? md.render(text, { sources }) : esc(text);
