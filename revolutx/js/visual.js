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
  /^(?:gere|gerar|gera|crie|criar|cria|desenhe|faca|faz) (?:(?:uma?|a|o) )?(?:(?:nova|bela) )?(?:imagem|ilustracao|foto|desenho|wallpaper|papel de parede|poster|cartaz|logotipo|logomarca|logo|banner|anuncio (?:visual|em imagem|ilustrado)|arte (?:digital|visual|para|pra|de)|flyer|capa (?:de|para)|thumbnail|infografico|miniatura (?:de|para)|retrato|pintura|convite (?:visual|ilustrado))\b/;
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
  if (stop.test(q) || /^(?:faz|faca|crie|cria|gere|gera) logo\b/.test(q))
    return false;
  if (visualEdit.test(q) && recentArt(history)) return true;
  if (targeted.test(q))
    return Boolean(
      recentArt(history) &&
      (history.at(-1)?.imageId ||
        /\b(?:foto|imagem|arte|banner|cartaz)\b/.test(q)),
    );
  if (create.test(q)) return true;
  if (!revise.test(q)) return false;
  return Boolean(recentArt(history));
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
  if (!revisionRequest(question)) return fromConversation(history, question);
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
    if (revisionRequest(q)) {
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

// New image requests and explicit image edits only. "Escreva um anúncio"
// or "como criar um banner?" remain chat requests.
const visualEdit =
  /^(?:agora[, ]+)?(?:edite|edita|altere|altera|ajuste|ajusta|transforme|transforma|modifique|modifica|refaca|refaz|recrie|recria|melhore|melhora|recorte|recorta|redimensione) (?:(?:a|o|essa|esse|esta|este|minha|meu|ultima|ultimo|a ultima|o ultimo) )?(?:foto|imagem|arte|ilustracao|cartaz|poster|desenho|banner|capa|logotipo|logo|retrato)\b/;
const targeted =
  /^(?:agora[, ]+)?(?:(?:mude|muda|troque|troca|remova|remove|altere|altera|tire|tira|substitua) (?:apenas |so |somente )?(?:o )?fundo\b|(?:remova|retire|tire|adicione|acrescente|troque|mude|muda|altere|coloque) .{1,130}\b(?:d[ae]|n[ao]|dess[ae]|ness[ae]) (?:ultima )?(?:foto|imagem|arte|cartaz|banner)\b)/;
const stop =
  /[?？]$|\b(?:html|css|javascript|svg|fundo d[oa] (?:site|aplicativo|pagina|app)|prompt para|sem gastar|nao consuma)\b|\b(?:nao (?:gere|crie|faca|edite|precisa gerar)|sem (?:gerar|criar|editar)|so (?:o )?(?:texto|prompt|ideia)|apenas (?:o )?(?:texto|prompt))\b/;
export function revisionRequest(text) {
  const q = normalized(text);
  return (
    !stop.test(q) &&
    (revise.test(q) ||
      visualEdit.test(q) ||
      targeted.test(q) ||
      /\b(?:imagem|desenho|foto|ilustracao|arte|banner) anterior\b/.test(q))
  );
}
export function recentArt(history) {
  // Associate only with a completed, paired creation in this thread.
  const completed = history.findLast(
    (m) => m.role === "assistant" && m.imageId && !m.interrupted,
  );
  if (!completed) return "";
  return history.some(
    (m) =>
      m.role === "user" &&
      m.art &&
      m.id === completed.imageId &&
      !m.interrupted,
  )
    ? completed.imageId
    : "";
}
export function attachmentEdit(text) {
  const q = normalized(text);
  return (
    !stop.test(q) &&
    (visualEdit.test(q) ||
      targeted.test(q) ||
      revise.test(q) ||
      /^(?:use|usa|combine|junte|una|misture) (?:ess[ae]s?|as?|os?) (?:duas |tres |quatro |\d )?(?:fotos?|imagens|imagem|referencias?)\b.*\b(?:criar|gerar|montagem|composicao|uma imagem)\b/.test(
        q,
      ) ||
      (create.test(q) &&
        /\b(?:com|usando|basead[ao] (?:em|n[ao])) (?:a |as |essa |essas |esta |estas )?(?:foto|imagem|imagens|anexos?|referencias?)\b/.test(
          q,
        )))
  );
}
// Keep explicit overlay copy verbatim. In-scene signage, names and aesthetic
// references are part of the scene, unless a separate title was requested.
export function lettering(text) {
  const q = normalized(text);
  if (
    /\b(?:sem (?:nenhum )?(?:texto|letras|titulo)|nao (?:escreva|coloque texto))\b/.test(
      q,
    )
  )
    return null;
  const matches = Array.from(text.matchAll(/["“«]([^"”»\n]{1,180})["”»]/gu));
  const lines = matches
    .filter((m) => {
      const before = normalized(text.slice(0, m.index));
      return (
        /\b(?:titulo|subtitulo|chamada|frase|texto|legenda|slogan|preco|cta|escrito|escrita|escreva|headline|title|caption)(?: em (?:cima|baixo|destaque))?\s*[:=]?\s*$/.test(
          before,
        ) ||
        /\b(?:banner|anuncio|poster|cartaz|convite|flyer|panfleto|capa|arte|thumbnail|miniatura)(?: com)?\s*:?\s*$/.test(
          before,
        )
      );
    })
    .map((m) => m[1]);
  const copy = lines.join("\n");
  if (!copy || copy.length > 260 || lines.length > 5) return null;
  return {
    text: copy,
    position: /\b(?:rodape|embaixo|parte inferior|em baixo)\b/.test(q)
      ? "bottom"
      : /\b(?:centralizad[ao]|no centro)\b/.test(q)
        ? "middle"
        : "top",
    color: /\b(?:titulo|texto|letras?) (?:pret[oa]s?|escur[oa]s?)\b/.test(q)
      ? "#111111"
      : "#ffffff",
    size: 8,
    align: "center",
    shade: true,
  };
}
