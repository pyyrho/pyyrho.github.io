import { esc } from "./icons.js";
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
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, index, ...args) =>
    '<div class="code-block"><button type="button" class="copy-code">Copiar código</button>' +
    fence(tokens, index, ...args) +
    "</div>";
}
export const renderReply = (text) => (md ? md.render(text) : esc(text));
