import { esc, icon, mark } from "./icons.js";

export const tabs = [
  ["inicio", "Início", "house"],
  ["conversas", "Conversas", "chat"],
  ["mais", "Mais", "apps"],
  ["projetos", "Projetos", "folder"],
  ["ajustes", "Ajustes", "settings"],
];
export function tabFor(page) {
  if (["personalizacao", "planos", "sobre", "memoria"].includes(page)) return "ajustes";
  if (["pesquisa", "biblioteca"].includes(page)) return "mais";
  if (page === "chat") return "conversas";
  return page;
}

const quick = (act, label, glyph, key = "") =>
  '<button type="button" class="icon" data-act="' + act + '" data-id="' + esc(key) +
  '" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + icon(glyph, 20) + '</button>';

function recentRow(t) {
  const title = t.title || "Nova conversa";
  return '<div class="recent-item"><button class="mini-thread" data-act="thread" data-id="' +
    esc(t.id) + '" title="' + esc(title) + '">' +
    (t.pinned ? '<span class="thread-pin" role="img" aria-label="Fixada">' + icon("pin", 15) + '</span>' : '') +
    '<span>' + esc(title) + '</span></button>' +
    quick("thread-more", "Opções de " + title, "more", t.id) + '</div>';
}

export function drawer(recent, profile) {
  const account = profile ? profile.label : "Entrar";
  const info = profile?.pending ? account + " · Sincronização pendente" : account;
  return '<div class="side-top"><button class="brand" data-act="go" data-id="inicio" aria-label="RevolutX, início">' +
    mark + '<span>RevolutX</span></button>' + quick("search", "Buscar no estúdio", "search") + '</div>' +
    '<nav class="navitems" aria-label="Atalhos">' +
    '<button class="navitem" data-act="go" data-id="inicio">' + icon("house", 21) + 'Início</button>' +
    '<button class="navitem" data-act="go" data-id="mais">' + icon("apps", 21) + 'Mais</button></nav>' +
    '<section class="side-hint" aria-label="Conversas">' +
    '<button class="side-all" data-act="go" data-id="conversas" title="Ver todas as conversas">Conversas' +
    icon("chevron", 17) + '</button>' +
    (recent === null ? '' : recent.length ?
      '<div class="recent-scroll">' + recent.slice(0, 18).map(recentRow).join("") + '</div>' :
      '<p class="empty-recents">Suas conversas aparecerão aqui.</p>') +
    '</section><div class="side-bottom">' +
    '<button data-act="new" class="side-compose" aria-label="Nova conversa" title="Nova conversa">' + icon("compose",19) + 'Nova conversa</button>' +
    '<button type="button" class="icon side-account' + (profile?.pending ? ' pending' : '') +
    '" data-act="' + (profile ? 'account' : 'login') + '" title="' + esc(info) +
    '" aria-label="' + esc(info) + '">' + (profile ? profile.avatar : icon("user",20)) + '</button>' +
    quick("go", "Ajustes", "gear", "ajustes") + '</div>';
}

// Mark the viewed thread without rebuilding the list or scrolling it to the top.
export function highlightDrawer(aside, page, thread) {
  const current = tabFor(page);
  const active = current === "projetos" ? "mais" : current;
  const row = thread && [...aside.querySelectorAll(".mini-thread")]
    .find(button => button.dataset.id === thread);
  const next = row || [...aside.querySelectorAll(".navitem,.side-all,.side-bottom [data-act=go]")]
    .find(button => button.dataset.id === active);
  const old = aside.querySelector("[aria-current=page]");
  if (old === next) return;
  old?.removeAttribute("aria-current");
  next?.setAttribute("aria-current", "page");
}

const shortcuts = [
  ["go", "projetos", "Projetos", "folder", "sky"],
  ["library", "", "Biblioteca", "library", "gold"],
  ["start-image", "", "Imagens", "image", "rose"],
  ["go", "pesquisa", "Pesquisa", "globe", "aqua"],
];
const creation = [
  ["project-pick", "site", "Sites", "monitor", "blue"],
  ["project-pick", "workspace", "Código", "terminal", "iris"],
  ["project-pick", "document", "Documentos", "file", "mint"],
  ["project-new", "", "Todos os formatos", "layers", "lilac"],
];

function tile([action, key, label, glyph, color], locked = false) {
  const badge = locked
    ? '<small class="hub-lock">' + icon("lock", 12) + ' Prisma+</small>'
    : "";
  return '<button type="button" class="hub-tile hue-' + color + '" data-act="' + action +
    '" data-id="' + key + '"><span>' + icon(glyph, 24) + '</span>' + badge + label + '</button>';
}
export function morePage(paid = false) {
  return '<section class="tool-hub"><header><h1>Mais</h1>' +
    '<button class="outline" data-act="new">' + icon("compose",17) + 'Nova conversa</button></header>' +
    '<div class="hub-grid">' + shortcuts.map(item => tile(item)).join("") + '</div>' +
    '<h2>Criar projeto' + (paid ? '' : ' <small>Prisma e Ápice</small>') + '</h2>' +
    '<div class="hub-grid">' + creation.map(item => tile(item, !paid)).join("") + '</div></section>';
}
