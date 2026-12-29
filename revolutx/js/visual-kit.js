// Replies only supply labels, bounded values and relationships. The renderer
// owns the controls, layout, icons, event handlers and navigation.
import { esc, icon } from "./icons.js";
import { trustedUrl } from "./research.js";

export const safeLabel = (value, max = 86) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value);
const actions = [
  "tap",
  "search",
  "toggle",
  "open",
  "type",
  "save",
  "move",
  "check",
];
const icons = [
  "arrow",
  "search",
  "sliders",
  "file",
  "pen",
  "install",
  "layers",
  "check",
];
const sourceId = (n) => (Number.isInteger(n) && n >= 1 && n <= 10 ? n : 0);

export function stepsSpec(o) {
  const { type, title, items } = o;
  const diagram = type === "diagram";
  if (
    (!diagram && type !== "guide") ||
    !Array.isArray(items) ||
    items.length < 2 ||
    items.length > (diagram ? 9 : 6)
  )
    return;
  const clean = [];
  for (const [i, item] of items.entries()) {
    if (!item || !safeLabel(item.name, 48) || !safeLabel(item.detail, 250))
      return;
    const row = {
      name: item.name.trim(),
      detail: item.detail.trim(),
      source: sourceId(item.source),
    };
    if (diagram) {
      // The first item is the only root. Parents precede children, so
      // cycles, disconnected components and out-of-bounds edges are impossible.
      row.parent = item.parent === undefined ? i : item.parent;
      if (
        !Number.isInteger(row.parent) ||
        row.parent > i ||
        row.parent < (i ? 1 : 0)
      )
        return;
      if (
        item.edge !== undefined &&
        item.edge !== "" &&
        !safeLabel(item.edge, 25)
      )
        return;
      row.edge = i ? item.edge || "" : "";
    } else {
      if (!actions.includes(item.action)) return;
      row.action = item.action;
    }
    clean.push(row);
  }
  return { type, title, items: clean };
}
function source(row, urls) {
  const url = row.source && trustedUrl(urls[row.source - 1]);
  return url
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(new URL(url).hostname)} ↗</a>`
    : "";
}

function branch(items, parent, urls) {
  const children = items.flatMap((it, i) => (it.parent === parent ? [i] : []));
  if (!children.length) return "";
  const split = children.length > 1;
  const columns =
    split &&
    children.length <= 3 &&
    children.every(
      (i) => items.filter((it) => it.parent === i + 1).length <= 1,
    );
  return (
    `<ol class="vk-tree${split ? " vk-fork" : ""}${columns ? " vk-cols" : ""}">` +
    children
      .map((i) => {
        const row = items[i];
        const badge = row.edge
          ? `<span class="vk-edge">${esc(row.edge)}</span>`
          : "";
        return `<li>${badge}<details class="vk-node"><summary><span>${i + 1}</span>${esc(row.name)}${icon("down", 16)}</summary><div>${esc(row.detail)}${source(row, urls)}</div></details>${branch(items, i + 1, urls)}</li>`;
      })
      .join("") +
    "</ol>"
  );
}

export function illustration(action, name) {
  if (!actions.includes(action) || !safeLabel(name, 48)) return "";
  const mark = icon(icons[actions.indexOf(action)] || "arrow", 22);
  return (
    `<span class="vk-sketch vk-${action}" aria-hidden="true"><span class="vk-chrome"><i></i><i></i><i></i></span><span class="vk-control">${mark}<strong>${esc(name)}</strong>${action === "toggle" ? '<i class="vk-switch"></i>' : ""}</span>` +
    (action === "tap"
      ? '<svg viewBox="0 0 24 26" class="vk-click"><path d="M2 2l5 21 4-7 6 8 4-3-6-8 8-1z" fill="currentColor" stroke="var(--surface)" stroke-width="1.7"/></svg>'
      : "") +
    "</span>"
  );
}
export function stepsView(o, urls) {
  if (o.type === "diagram")
    return `<div class="vk-map"><button type="button" data-vk-expand aria-expanded="false">Expandir tudo</button>${branch(o.items, 0, urls)}</div>`;
  const n = o.items.length;
  return (
    `<div class="vk-guide" data-no-swipe><div class="vk-pages" aria-live="polite">` +
    o.items
      .map(
        (row, i) =>
          `<div class="vk-page"${i ? " hidden" : ""}>${illustration(row.action, row.name)}<div class="vk-note">Ilustração · Passo ${i + 1} de ${n}</div><b>${esc(row.name)}</b><div>${esc(row.detail)}${source(row, urls)}</div></div>`,
      )
      .join("") +
    `</div><div class="vk-nav"><button type="button" data-vk-move="-1" aria-label="Passo anterior" disabled>${icon("back", 19)}</button><progress aria-label="Passo atual" value="1" max="${n}"></progress><button type="button" data-vk-move="1" aria-label="Próximo passo">${icon("chevron", 19)}</button></div></div>`
  );
}
export function stepText(o) {
  return o.items
    .map((row, i) => {
      const from = row.parent
        ? o.items[row.parent - 1].name +
          (row.edge ? " (" + row.edge + ")" : "") +
          " → "
        : "";
      return i + 1 + ". " + from + row.name + " · " + row.detail;
    })
    .join("\n");
}

export function activateSteps(doc) {
  doc.addEventListener("click", ({ target }) => {
    const expand = target.closest("[data-vk-expand]");
    if (expand) {
      const nodes = [...expand.closest(".vk-map").querySelectorAll(".vk-node")];
      const open = nodes.some((n) => !n.open);
      for (const n of nodes) n.open = open;
      expand.textContent = open ? "Recolher tudo" : "Expandir tudo";
      expand.setAttribute("aria-expanded", String(open));
      return;
    }
    const b = target.closest("button[data-vk-move]");
    if (!b) return;
    const root = b.closest(".vk-guide"),
      pages = [...root.querySelectorAll(".vk-page")];
    const next = pages.findIndex((el) => !el.hidden) + Number(b.dataset.vkMove);
    if (!pages[next]) return;
    pages.forEach((el, i) => (el.hidden = i !== next));
    root.querySelector("progress").value = next + 1;
    const buttons = root.querySelectorAll("[data-vk-move]");
    buttons[0].disabled = next === 0;
    buttons[1].disabled = next === pages.length - 1;
    if (b.disabled) buttons[next === 0 ? 1 : 0].focus({ preventScroll: true });
  });
  doc.addEventListener(
    "toggle",
    ({ target }) => {
      if (!target.matches?.(".vk-node")) return;
      const root = target.closest(".vk-map");
      if (!root) return;
      const button = root.querySelector("[data-vk-expand]");
      const all = !root.querySelector(".vk-node:not([open])");
      button.textContent = all ? "Recolher tudo" : "Expandir tudo";
      button.setAttribute("aria-expanded", String(all));
    },
    true,
  );
}

// Infer a diagram only from an explicit, short arrow chain. Keep prose,
// formulas, code, links, headings and table cells as the author wrote them.
export function chainFrom(line) {
  if (typeof line !== "string" || line.length > 300 || !line.includes("→"))
    return;
  const parts = line.trim().split(/\s*→\s*/);
  if (
    parts.length < 3 ||
    parts.length > 7 ||
    parts.some((s) => !/^[\p{L}][\p{L}\p{N} ’'()\-]{1,37}$/u.test(s)) ||
    new Set(parts).size !== parts.length
  )
    return;
  return parts;
}

// A labelled control in an actual instruction, never a general keyword
// like "settings" by itself. The text stays in the answer and in copies.
export function controlFrom(inline) {
  if (!inline?.children || inline.content.length > 380) return;
  const plain = inline.children
    .map((c) => (c.type === "text" ? c.content : ""))
    .join("");
  const match =
    /\b(toque|clique|selecione|abra|acesse|procure|busque|pesquise|digite|ative|habilite|salve|baixe|arraste|mova|marque|confirme)\s+(?:(?:em|no|na|por|o|a|a opção|o botão)\s+){0,2}(?:\*\*([^*\n]{2,36})\*\*|[“"]([^”"\n]{2,36})[”"])/iu.exec(
      inline.content,
    );
  if (
    !match ||
    !plain.includes(match[2] || match[3]) ||
    /\b(?:não|nao|nunca|evite|jamais)\b/i.test(plain)
  )
    return;
  const name = (match[2] || match[3]).trim(),
    verb = match[1].toLowerCase();
  if (!safeLabel(name, 36) || /[<>{}\/\\$`@=]|\d{5}/.test(name)) return;
  const action =
    {
      abra: "open",
      acesse: "open",
      busque: "search",
      pesquise: "search",
      procure: "search",
      digite: "type",
      ative: "toggle",
      habilite: "toggle",
      salve: "save",
      baixe: "save",
      mova: "move",
      arraste: "move",
      marque: "check",
      confirme: "check",
    }[verb] || "tap";
  return { action, name };
}
