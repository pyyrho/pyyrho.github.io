import { sensitive } from "./chat-memory.js";

export function generatedImageType(value) {
  if (typeof value !== "string" || value.length > 1600000) return "";
  if (value.startsWith("/9j/")) return "jpeg";
  if (value.startsWith("iVBORw0KGgo")) return "png";
  if (/^UklGR[A-Za-z0-9+/]{6}XRUJQ/.test(value)) return "webp";
  return "";
}

const normalized = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^por favor[, ]+/, "");
const create =
  /^(?:gere|gerar|gera|crie|criar|cria|desenhe|faca|faz) (?:(?:uma?|a|o) )?(?:(?:nova|bela) )?(?:imagem|ilustracao|foto|desenho|wallpaper|papel de parede|poster|cartaz|logotipo|logomarca)\b/;
const revise =
  /^(?:(?:refaca|refaz|refazer|recrie|recria|repita|gere de novo) (?:(?:a|o|essa|esse|esta|este|a mesma|o mesmo) )?|(?:gere|gera|crie|cria|faca|faz) (?:outra|outro|a mesma|o mesmo) )(?:imagem|foto|ilustracao|desenho)\b/;
const refers =
  /\b(?:isso|disso|dessa|desse|deste|dela|dele|delas|deles|essa|esse|nela|nele|mesm[ao]s?|anterior|acima|refaca|outra vez|repita|ele|ela|eles|elas|descrit[oa]|conversamos)\b/;
const usable = (m) =>
  m.text && !m.file && !m.interrupted && !m.memoryEvent && !sensitive(m.text);

// Only a direct request can spend image quota. Revisions must refer to an
// image that actually finished in this conversation.
export function imageRequest(text, history) {
  const q = normalized(text);
  if (q.endsWith("?")) return false;
  if (create.test(q)) return true;
  if (!revise.test(q)) return false;
  return Boolean(visualReference([...history, { text }]));
}

function fromConversation(history, question) {
  if (!refers.test(question)) return "";
  return history
    .filter(
      (m) =>
        !m.imageId && !m.memoryEvent && !m.file && !m.interrupted && m.text,
    )
    .slice(-3)
    .filter(usable)
    .map((m) => m.text.slice(0, 650))
    .join("\n")
    .slice(-1600);
}

export function visualReference(turns) {
  const question = normalized(turns.at(-1)?.text || "");
  const history = turns.slice(0, -1);
  if (
    !revise.test(question) &&
    !/\b(?:imagem|desenho|foto|ilustracao) anterior\b/.test(question)
  )
    return fromConversation(history, question);
  // Follow completed images back to the base description. Ignore unrelated
  // chat between revisions, failed requests and data in attachments.
  const completed = new Set();
  const changes = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role === "assistant" && m.imageId) completed.add(m.imageId);
    if (m.role !== "user" || !m.art || !completed.has(m.id)) continue;
    if (!usable(m)) return "";
    const q = normalized(m.text);
    if (revise.test(q)) {
      changes.push(m.text);
      continue;
    }
    const scene = fromConversation(history.slice(0, i), q);
    const base = [scene, m.text].filter(Boolean).join("\n");
    if (!changes.length) return base.slice(-1600);
    const original = base.slice(-1000);
    const updates = changes.reverse().join("\n");
    return original + "\n" + updates.slice(-(1599 - original.length));
  }
  return "";
}
