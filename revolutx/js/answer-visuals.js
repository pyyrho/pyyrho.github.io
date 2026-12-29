import { chainFrom, controlFrom, illustration } from "./visual-kit.js";
import { esc } from "./icons.js";
import { requestSignal } from "./research.js";
import { workerOrigin } from "./service-config.js";

// Local diagrams, never a URL, markup or command supplied by a model.
const guides = [
  ["workshop", "Inscrever-se na oficina", /\b(steam workshop|workshop (?:da |do )?steam|oficina (?:da |do )?steam)\b/],
  ["manager", "Instalar pelo gerenciador", /\b(gerenciador(?:es)? de mods|mod manager|mod organizer|vortex)\b/],
  ["extract", "Extrair um arquivo ZIP", /\b(zip|extrair tudo|descompactar)\b/],
  ["mods", "Pasta de mods do jogo", /\b(pasta (?:de |dos? )?mods|instalacao manual)\b/],
  ["github", "Baixar um repositório em ZIP", /\bdownload zip\b/],
  ["terminal", "Executar um comando", /\b(terminal|powershell|prompt de comando[s]?)\b/],
];
const fold = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const directive = /\b(acesse|entre|abra|digite|pressione|clique|selecione|toque|confirme|baixe|instale|execute|rode|extraia|copie|descompacte|mova|use|utilize|ative|escolha|inscreva-se|inscrever-se|arraste|cole|coloque|localize|va ate|faca o download)\b/;
const path = id => "./art/guides/" + id + ".svg";
function diagram([id, title]) {
  return '<button type="button" data-act="answer-visual" data-id="' + id +
    '" class="guide-thumb" aria-haspopup="dialog" aria-label="Ampliar ilustração de referência · ' +
    title + '"><img loading="lazy" decoding="async" width="400" height="300" alt="" src="' +
    path(id) + '"></button>';
}
function article(row) {
  const match = /^https:\/\/(pt|en)\.wikipedia\.org\/(?:\?curid=([1-9]\d{0,8})|wiki\/([^?#/]{2,180}))$/.exec(row?.url);
  if (!match || !row.title) return;
  try {
    const title = (match[3] ? decodeURIComponent(match[3]).replaceAll("_"," ") :
      row.title.replace(/\s+[–—-]\s+Wikip[eé]dia.*$/i,"")).trim();
    if (!/^[\p{L}\d][\p{L}\d '’().,-]{2,79}$/u.test(title)) return;
    const key = match[1] + (match[2] ? "/id/" + match[2] : "/page/" + title);
    return { key, title, term: " " + fold(title).replace(/\s+\([^)]*\)$/,"") + " " };
  } catch { return; }
}
function blockText(token) {
  return fold(token?.children?.map(t => t.type === "text" ||
    (t.type === "code_inline" && /^(mods|zip|download zip|powershell)$/i.test(t.content)) ? t.content : " ").join("") || "").trim();
}
function guideFor(text, topic) {
  if (!directive.test(text) || text.length > 640) return;
  if (/\bsteam\b/.test(topic) && /\binscrev(?:a|er)-se\b/.test(text) && !/\b(canal|youtube|newsletter)\b/.test(text) &&
      /\b(?:workshop|oficina)\b/.test(topic)) return guides[0];
  const match = guides.find(([id,,pattern]) => {
    if ((id === "mods" || id === "manager") && !/\bmods?\b/.test(topic)) return false;
    if (id === "extract" && !/\b(extrai\w*|extraia|descompact\w*)\b/.test(text)) return false;
    if (id === "terminal" && (!/\b(comandos?|powershell|terminal|bash)\b/.test(text) ||
        /\b(rodoviario|aeroporto|passageiros|onibus|embarque|desembarque)\b/.test(text))) return false;
    return pattern.test(text);
  });
  if (match?.[0] === "github" && !/\bgithub\b/.test(topic)) return;
  return match;
}
export function addVisuals(state) {
  const {env, tokens, src} = state;
  if (!env.visuals || env.explicit || src.length > 96000) return;
  const photos = (Array.isArray(env.sources) ? env.sources : []).slice(0,10).map(article).filter(Boolean);
  const topic = fold(src).replace(/[`*]/g, "");
  photos.sort((a,b) => b.term.length - a.term.length);
  const seen = new Set();
  for (let i = 0; i < tokens.length && seen.size < 3; i++) {
    const open = tokens[i];
    if (open.type !== "paragraph_open" || open.level > 2) continue;
    const inList = open.level === 2 && tokens[i-1]?.type === "list_item_open";
    if (!inList && open.level !== 0) continue;
    // Lists start with list_open and list_item_open. Read a short label
    // immediately before that list only for its first step.
    const startsList = inList && ["ordered_list_open","bullet_list_open"].includes(tokens[i-2]?.type);
    const prior = startsList ? i-3 : i-1;
    const label = tokens[prior-1];
    const heading = (tokens[prior]?.type === "heading_close" ||
      (inList && tokens[prior]?.type === "paragraph_close")) &&
      label?.type === "inline" && label.content.length <= 84;
    const inline = tokens[i+1];
    if (!inline?.children || inline.children.some(t => t.type === "rx_math")) continue;
    if(!inList && inline.children.length===1 && inline.children[0].type==="text"){
      const chain=chainFrom(inline.children[0].content);
      if(chain){
        open.attrJoin("class","vk-chain");
        inline.children=[Object.assign(new state.Token("html_inline","",0),{content:
          chain.map(s=>"<span>"+esc(s)+"</span>").join(" → ")})];
        seen.add("chain"+i);
        continue;
      }
    }
    const body = blockText(inline);
    const text = (heading ? blockText(label) + " " : "") + body;
    const guide = guideFor(text, topic);
    const words = " " + text.replace(/[^\p{L}\d'’-]+/gu," ") + " ";
    const photo = !guide && photos.find(p => !seen.has(p.key) && words.includes(p.term));
    const step=!guide && !photo && controlFrom(inline);
    const key = guide?.[0] || photo?.key || (step && "control:"+step.name);
    if (!key || seen.has(key) || !body) continue;
    seen.add(key);
    // Only the opaque public reference is looked up, after the reply settles.
    const control = guide ? diagram(guide) : step ?
      `<button type="button" class="guide-thumb vk-thumb" data-act="answer-visual" data-vk-action="${step.action}" data-vk-name="${esc(step.name)}" aria-label="Ampliar ilustração de referência · ${esc(step.name)}" aria-haspopup="dialog">${illustration(step.action,step.name)}</button>` :
      '<span class="guide-slot" data-article="' + esc(key) + '" data-title="' + esc(photo.title) + '"></span>';
    const html = (content, type = "html_block") => Object.assign(
      new state.Token(type, "", 0), {content});
    if (inList) {
      tokens[i-1].attrJoin("class", "guide-item");
      inline.children.unshift(html(control, "html_inline"));
    } else {
      const pair = heading && tokens[prior].tag !== "h1" && (tokens[prior].tag !== "h2" ||
        (guide && guide[2].test(blockText(label))));
      const from = pair ? i-3 : i;
      tokens.splice(i+3, 0, html("</div>\n"));
      tokens.splice(from, 0, html('<div class="guide-step">' + control));
      i += 4;
    }
  }
}

const cache = new Map();
const pictures = new WeakMap();
async function fetchPhoto(key) {
  const res = await fetch(workerOrigin + "/api/illustration?ref=" + encodeURIComponent(key), {
    credentials:"omit", redirect:"error", referrerPolicy:"no-referrer", signal:requestSignal(8500),
  });
  if (res.status !== 200) return;
  const photo = await res.json();
  if (!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(photo.data) ||
      !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(photo.source) ||
      !/^https:\/\/creativecommons\.org\/(?:licenses|publicdomain)\//.test(photo.terms)) return;
  const image = new Image();
  image.src = photo.data;
  await image.decode();
  return photo;
}
async function load(slot) {
  const key = slot.dataset.article;
  if (slot.firstChild || !slot.isConnected || !navigator.onLine) return;
  if (!cache.has(key)) {
    if (cache.size >= 10) cache.delete(cache.keys().next().value);
    const result = fetchPhoto(key).catch(() => undefined);
    cache.set(key, result);
    result.then(value => {
      if (!value) setTimeout(() => { if (cache.get(key) === result) cache.delete(key); }, 60000);
    });
  }
  const photo = await cache.get(key);
  if (!photo || !slot.isConnected || slot.dataset.article !== key || !enabled) return;
  if (fold(photo.title || "") !== fold(slot.dataset.title)) return;
  const title = slot.dataset.title;
  slot.innerHTML = '<button type="button" class="guide-thumb" data-act="answer-visual" aria-haspopup="dialog" aria-label="Ampliar imagem e ver créditos · ' + esc(title) +
    '"><img alt="' + esc(title) + '" src="' + photo.data + '"></button>';
  pictures.set(slot.firstChild, {photo,title});
}
let observer, enabled;
export function watchPhotos(main, allow) {
  observer?.disconnect();
  enabled = allow;
  if (!allow || !navigator.onLine) {
    if (!allow) main.querySelectorAll(".guide-slot:not(:empty)").forEach(slot => slot.replaceChildren());
    return;
  }
  const slots = main.querySelectorAll(".guide-slot:empty");
  if (!slots.length) return;
  if (!globalThis.IntersectionObserver) return slots.forEach(load);
  observer ??= new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      observer.unobserve(e.target);
      if (enabled) void load(e.target);
    }
  }, {rootMargin:"160px"});
  slots.forEach(slot => observer.observe(slot));
}
export function showVisual(target, show) {
  const local = guides.find(g => g[0] === target?.dataset.id);
  if (local) {
    show(local[1], '<img class="guide-detail" alt="' + local[1] + '" src="' + path(local[0]) +
      '"><p class="guide-caption">Ilustração de referência. Os controles podem variar conforme a versão.</p>');
    return;
  }
  if(target?.dataset.vkAction){
    const name=target.dataset.vkName, art=illustration(target.dataset.vkAction,name);
    if(art)show(name,art+'<p class="guide-caption">Ilustração de referência. A aparência e a posição do controle podem variar.</p>');
    return;
  }
  const entry = pictures.get(target);
  if (!entry) return;
  const { photo, title } = entry;
  const link = (url,label) => '<a target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + esc(label) + '</a>';
  show(title, '<img class="guide-detail" alt="' + esc(title) + '" src="' + photo.data +
    '"><p class="guide-caption">' + esc(photo.credit) + ' · ' + link(photo.terms,photo.license) +
    '<br>' + link(photo.source,"Ver original no Wikimedia Commons") + '</p>');
}
