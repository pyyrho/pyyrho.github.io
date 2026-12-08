import { icon, mark, esc } from "./icons.js";
import { modes, templates } from "./catalog.js";
import * as db from "./store.js";
import { context, generate, sdk } from "./engine.js";

import {
  settingValue,
  validChoice,
  applyPreferences,
  preferencesPage,
  writingPreferences,
} from "./preferences.js";
import { searchModes, uniqueSources } from "./research.js";
import { toolReady, mediaRequest } from "./hosting.js";
import {
  sourceList,
  searchSettings,
  researchPage,
  lookup,
  imageMarkup,
  loadArt,
  makeArt,
  eraseArt,
  startVoice,
  stopVoice,
  closeVoice,
  recordingAvailable,
  readAloud,
  speechAvailable,
} from "./studio-tools.js";
import { currentFreeModel } from "./free-models.js";
import { playIntro } from "./intro.js";
import { renderReply } from "./rich-text.js";
import {
  discoverWorker,
  hasHostedEngine,
  hasPlanBackend,
  accountInfo,
  billingLink,
} from "./hosting.js";
import { planContents } from "./plans.js";

const $ = (s) => document.querySelector(s),
  main = $("#main"),
  modal = $("#dialog");
const pages = {
  inicio: ["Visão geral", "home"],
  conversas: ["Conversas", "chat"],
  biblioteca: ["Biblioteca", "library"],
  memoria: ["Memória", "memory"],
  personalizacao: ["Personalização", "sliders"],
  pesquisa: ["Pesquisa", "globe"],
  planos: ["Planos e uso", "layers"],
  ajustes: ["Configurações", "settings"],
  sobre: ["Sobre o estúdio", "spark"],
  nova: ["Nova conversa", "chat"],
  chat: ["Conversa", "chat"],
};
const id = () => crypto.randomUUID();
const date = (t) =>
  new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(t);
const memory = () => db.all("memory").sort((a, b) => b.time - a.time);
const msgs = (cid) =>
  db
    .all("msg")
    .filter((m) => m.thread === cid)
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
const threads = () =>
  db
    .all("thread")
    .map((t) => ({ ...t, last: msgs(t.id).at(-1)?.time || t.time }))
    .sort(
      (a, b) =>
        Number(b.pinned || false) - Number(a.pinned || false) ||
        b.last - a.last,
    );
const smallButton = (action, label, ico, arg = "") =>
  '<button class="icon" data-act="' +
  action +
  '" data-id="' +
  esc(arg) +
  '" title="' +
  esc(label) +
  '" aria-label="' +
  esc(label) +
  '">' +
  icon(ico) +
  "</button>";
const button = (action, label, ico = "", style = "outline", arg = "") =>
  '<button class="' +
  style +
  '" data-act="' +
  action +
  '" data-id="' +
  esc(arg) +
  '">' +
  (ico ? icon(ico, 16) : "") +
  esc(label) +
  "</button>";
const toggle = (action, label, on, arg = "") =>
  '<button type="button" class="switch ' +
  (on ? "on" : "") +
  '" role="switch" aria-label="' +
  esc(label) +
  '" aria-checked="' +
  !!on +
  '" data-act="' +
  action +
  '" data-id="' +
  esc(arg) +
  '"><span></span></button>';
const nav = (action, label, ico, active) =>
  '<button class="navitem ' +
  (active ? "active" : "") +
  '" data-act="go" data-id="' +
  action +
  '" ' +
  (active ? 'aria-current="page"' : "") +
  ">" +
  icon(ico) +
  label +
  "</button>";
const safeStorage = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
  del(k) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};
let page = "inicio",
  cid = "",
  mode = "geral",
  user = null,
  job = null,
  draft = "",
  attachment = null,
  installEvent = null,
  category = "all",
  libQuery = "",
  historyQuery = "",
  pinsOnly = false,
  toastTimer,
  authPurpose = "",
  syncState = "ok",
  localConsent = false,
  draftKey = "",
  resumeSend = false;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const moves = () => db.pref("motion", !reduced.matches) && !reduced.matches;
function engine() {
  const choice = db.pref("engine", "auto");
  if (choice === "local") return "local";
  if (choice === "hosted" || (choice === "auto" && hasHostedEngine()))
    return "hosted";
  return "cloud";
}
const engineLabel = () =>
  ({
    local: "No dispositivo",
    cloud: "Nuvem gratuita",
    hosted: "Nuvem do estúdio",
  })[engine()];
function launchIntro() {
  const frequency = settingValue("opening");
  if (!moves() || frequency === "never") return;
  try {
    if (
      frequency === "session" &&
      sessionStorage.getItem("rx-intro:" + db.scope)
    )
      return;
    sessionStorage.setItem("rx-intro:" + db.scope, "1");
  } catch {}
  void playIntro();
}
function notice(text) {
  $("#toast").textContent = text;
  $("#toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 3800);
}
function dismiss() {
  if (modal.open) modal.close();
}
function show(title, body, focus = "") {
  const already = modal.open;
  $("#dialog-body").innerHTML =
    '<div class="dialog-head"><h2 id="dialog-title">' +
    esc(title) +
    "</h2>" +
    smallButton("close", "Fechar", "close") +
    "</div>" +
    body;
  modal.setAttribute("aria-labelledby", "dialog-title");
  if (!already) modal.showModal();
  if (focus) requestAnimationFrame(() => $(focus)?.focus());
}
function menuAccess() {
  const phone = matchMedia("(max-width:735px)").matches;
  const open = document.body.classList.contains("menu-open");
  $("#sidebar").inert = phone && !open;
  $(".shell").inert = phone && open;
}
function openMenu(on) {
  document.body.classList.toggle("menu-open", on);
  menuAccess();
  $(".topmenu")?.setAttribute("aria-expanded", String(on));
}
function route(p, arg = "") {
  openMenu(false);
  dismiss();
  const hash = p + (arg ? "/" + arg : "");
  if (location.hash.slice(1) === hash) {
    readRoute();
  } else location.hash = hash;
}
function changeDraft(key) {
  if (draftKey === key) return;
  imageMode = false;
  draftKey = key;
  draft = safeStorage.get("rx-draft:" + db.scope + ":" + key) || "";
  attachment = null;
}
function setDraft(v) {
  draft = v;
  safeStorage.set("rx-draft:" + db.scope + ":" + draftKey, v);
}
function readRoute() {
  const [raw, arg] = location.hash.slice(1).split("/");
  page = Object.hasOwn(pages, raw)
    ? raw
    : !raw
      ? settingValue("landing")
      : "inicio";
  cid = page === "chat" ? arg || "" : "";
  if (page === "chat" && !db.own("thread", cid)) {
    page = "conversas";
    cid = "";
  }
  if (page === "biblioteca" && arg) {
    category = Object.hasOwn(modes, arg) ? arg : "all";
  }
  if (page === "nova" || page === "inicio" || page === "chat")
    changeDraft(cid || "new");
  if (cid) mode = db.own("thread", cid)?.mode || "geral";
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
}
function side() {
  const last = settingValue("recent") === "yes" ? threads().slice(0, 3) : [];
  $("#sidebar").innerHTML =
    '<a class="brand" href="#inicio" aria-label="Revolutx, início">' +
    mark +
    "<span>Revolutx</span></a>" +
    button("new", "Nova conversa", "plus", "new") +
    '<div class="navlabel">Estúdio</div><nav class="navitems">' +
    [
      "inicio",
      "conversas",
      "biblioteca",
      "pesquisa",
      "memoria",
      "personalizacao",
      "planos",
    ]
      .map((key) =>
        nav(
          key,
          pages[key][0],
          pages[key][1],
          page === key || (key === "conversas" && page === "chat"),
        ),
      )
      .join("") +
    "</nav>" +
    (last.length
      ? '<div class="side-hint"><p>Recentes</p>' +
        last
          .map(
            (t) =>
              '<button class="mini-thread" data-act="thread" data-id="' +
              esc(t.id) +
              '">' +
              icon("chat", 14) +
              "<span>" +
              esc(t.title) +
              "</span></button>",
          )
          .join("") +
        "</div>"
      : "") +
    '<div class="side-bottom">' +
    nav("sobre", "Sobre o estúdio", "spark", page === "sobre") +
    nav("ajustes", "Configurações", "settings", page === "ajustes") +
    '<button class="navitem" data-act="install">' +
    icon("smartphone") +
    'Instalar aplicativo</button><button class="side-account" data-act="' +
    (user ? "account" : "login") +
    '"><span class="avatar">' +
    icon("user", 18) +
    '</span><span class="account-info"><strong>' +
    esc(user?.username || "Espaço pessoal") +
    "</strong><small>" +
    esc(
      user
        ? syncState === "ok"
          ? "Conta conectada"
          : "Sincronização pendente"
        : "Neste dispositivo",
    ) +
    "</small></span>" +
    icon("down", 14) +
    "</button></div>";
}
function header() {
  $("#topbar").innerHTML =
    '<div class="breadcrumbs"><button class="icon topmenu" data-act="menu" aria-expanded="false" aria-controls="sidebar" aria-label="Abrir menu">' +
    icon("menu") +
    '</button><a class="mobile-brand" href="#inicio">' +
    mark +
    'Revolutx</a><span class="deskcrumb">Estúdio</span><span class="slash deskcrumb">/</span><b class="deskcrumb">' +
    pages[page][0] +
    '</b></div><div class="head-actions"><button class="search-top" data-act="search" aria-label="Buscar no estúdio">' +
    icon("search", 16) +
    '<span>Buscar</span><kbd>Ctrl K</kbd></button><i class="rule"></i><span class="online"><i class="dot ' +
    (navigator.onLine ? "" : "off") +
    '"></i>' +
    (navigator.onLine ? "Online" : "Offline") +
    '</span><button class="login" data-act="' +
    (user ? "account" : "login") +
    '">' +
    icon("user", 15) +
    esc(user?.username || "Entrar") +
    "</button></div>";
}
function layoutTitle(tag, title, desc) {
  return (
    '<div class="page-head"><div class="eyebrow">' +
    tag +
    "</div><h1>" +
    esc(title) +
    "</h1><p>" +
    esc(desc) +
    "</p></div>"
  );
}
function empty(ico, title, desc, action = "", label = "") {
  return (
    '<div class="empty"><span class="tile-icon">' +
    icon(ico) +
    "</span><div><h3>" +
    esc(title) +
    "</h3><p>" +
    esc(desc) +
    "</p></div>" +
    (action ? button(action, label, "", "textlink") : "") +
    "</div>"
  );
}
let imageMode = false,
  audioPending = false,
  voiceCycle = 0;
function composer() {
  const isJob =
    !!job && (cid === job.cid || page === "inicio" || page === "nova");
  return (
    '<form class="composer" id="composer"><label class="compose-label" for="prompt">' +
    icon("spark", 16) +
    (imageMode
      ? "Descreva a imagem"
      : page === "chat"
        ? "Sua mensagem"
        : "Console de conversa") +
    "</label>" +
    '<textarea id="prompt" maxlength="18000" rows="1" placeholder="' +
    (page === "chat"
      ? "Continue a conversa…"
      : "Pergunte, crie ou explore uma ideia…") +
    '">' +
    esc(draft) +
    '</textarea><div id="attached">' +
    fileChip() +
    '</div><div class="composer-foot"><div class="compose-tools"><button type="button" class="toolbutton" data-act="studio-tools" aria-label="Ferramentas de conversa">' +
    icon("plus") +
    '<span>Ferramentas</span></button><button type="button" class="toolbutton mic-tool" data-act="voice-tools" aria-label="Áudio e ditado">' +
    icon("mic") +
    '</button><button type="button" class="toolbutton" data-act="modes" aria-label="Alterar modo de conversa">' +
    icon(modes[mode].icon) +
    "Modo " +
    esc(modes[mode].name.toLowerCase()) +
    icon("down", 12) +
    '</button></div><div class="send-tools"><span class="keyhint">' +
    (settingValue("sendKey") === "modifier"
      ? "Ctrl ou Cmd + Enter para enviar"
      : "Enter para enviar") +
    "</span>" +
    (isJob
      ? '<button type="button" class="send" data-act="stop" aria-label="Interromper resposta"><span class="stop-icon">' +
        icon("stop") +
        "</span></button>"
      : '<button class="send" type="submit" aria-label="Enviar mensagem">' +
        icon("send") +
        "</button>") +
    "</div></div></form>"
  );
}
function fileChip() {
  return attachment
    ? '<span class="filechip">' +
        icon("file", 14) +
        esc(attachment.name) +
        smallButton("unfile", "Remover anexo", "close") +
        "</span>"
    : "";
}
function cards() {
  return (
    '<div class="cards">' +
    Object.entries(modes)
      .filter(([, m]) => m.art)
      .map(
        ([key, m]) =>
          '<button class="mode-card" data-act="category" data-id="' +
          key +
          '"><img src="./art/' +
          m.art +
          '.webp" style="view-transition-name:art-' +
          m.art +
          '" alt=""><span class="tag">' +
          icon(m.icon, 13) +
          m.name +
          "</span><h3>" +
          m.title +
          "</h3><p>" +
          m.caption +
          "</p></button>",
      )
      .join("") +
    "</div>"
  );
}
function home() {
  const active = moves();
  return (
    '<section class="hero"><div class="hero-copy"><div class="eyebrow">Revolutx Studio</div><h1>Inteligência<span class="desktop-em"> em</span><br><em><span class="mobile-em">em </span>movimento.</em></h1><p>A IA que nasceu no Discord, agora no seu espaço de criação.</p></div><div class="sculpt"><img id="hero-emblem" src="./art/emblem-studio.webp" alt="Emblema do Revolutx esculpido em metal"></div><span class="cross c1" aria-hidden="true">+</span><span class="cross c2" aria-hidden="true">+</span><span class="hero-mark" aria-hidden="true"></span><button class="icon hero-toggle" data-act="motion" aria-label="' +
    (active ? "Pausar animação" : "Ativar animação") +
    '" title="' +
    (active ? "Pausar animação" : "Ativar animação") +
    '">' +
    icon(active ? "pause" : "play", 12) +
    "</button></section>" +
    composer() +
    '<section class="section"><div class="section-header"><h2>Pontos de partida</h2>' +
    button("library", "Ver biblioteca", "library", "textlink") +
    "</div>" +
    cards() +
    "</section>" +
    '<section class="section"><div class="section-header"><h2>Conversas recentes</h2>' +
    button("history", "Ver histórico", "clock", "textlink") +
    '</div><div class="list">' +
    (threads().length
      ? threads()
          .slice(0, 3)
          .map((t) => threadRow(t, false))
          .join("")
      : empty(
          "chat",
          "Seu histórico começa aqui",
          "As conversas que você iniciar aparecerão neste espaço.",
        )) +
    "</div></section>"
  );
}
function threadRow(t, actions = true) {
  return (
    '<div class="thread-row"><span class="tile-icon">' +
    icon(t.pinned ? "pin" : "chat") +
    '</span><button class="thread-main" data-act="thread" data-id="' +
    esc(t.id) +
    '"><strong>' +
    esc(t.title) +
    "</strong><small>" +
    date(t.last) +
    " · " +
    msgs(t.id).length +
    ' mensagens</small></button><span class="row-actions">' +
    (actions
      ? smallButton(
          "pin",
          t.pinned ? "Desafixar" : "Fixar conversa",
          "pin",
          t.id,
        ) +
        smallButton("rename", "Renomear conversa", "pen", t.id) +
        smallButton("delete-thread", "Excluir conversa", "trash", t.id)
      : smallButton("thread", "Abrir conversa", "chevron", t.id)) +
    "</span></div>"
  );
}
function searchField(name, value, placeholder) {
  return (
    '<label class="find">' +
    icon("search", 17) +
    '<input type="search" id="' +
    name +
    '" aria-label="' +
    placeholder +
    '" value="' +
    esc(value) +
    '" placeholder="' +
    placeholder +
    '"></label>'
  );
}
function historyList() {
  const list = threads().filter(
    (t) =>
      (!pinsOnly || t.pinned) &&
      (
        t.title +
        " " +
        msgs(t.id)
          .map((m) => m.text)
          .join(" ")
      )
        .toLocaleLowerCase()
        .includes(historyQuery.toLocaleLowerCase()),
  );
  return list.length
    ? list.map((t) => threadRow(t)).join("")
    : empty(
        "chat",
        historyQuery || pinsOnly
          ? "Nenhuma conversa encontrada"
          : "Sua primeira conversa",
        "Escreva no console ou escolha um ponto de partida na biblioteca.",
        "new",
        "Nova conversa",
      );
}
function history() {
  return (
    layoutTitle(
      "Seu estúdio",
      "Conversas",
      "Retome uma ideia de onde parou. Busque pelo título ou pelo conteúdo de uma mensagem.",
    ) +
    searchField("history-search", historyQuery, "Buscar nas conversas") +
    '<div class="filters">' +
    button("all-threads", "Todas", "", "tab " + (!pinsOnly ? "current" : "")) +
    button("pinned", "Fixadas", "pin", "tab " + (pinsOnly ? "current" : "")) +
    '</div><div id="history-list" class="list">' +
    historyList() +
    "</div>"
  );
}
function templateCards() {
  const list = templates.filter(
    (t) =>
      (category === "all" ||
        t.mode === category ||
        (category === "saved" && db.own("favorite", t.id))) &&
      (t.title + " " + t.desc)
        .toLocaleLowerCase()
        .includes(libQuery.toLocaleLowerCase()),
  );
  return list.length
    ? list
        .map(
          (t) =>
            '<article class="template"><div class="template-top"><span class="mini-label">' +
            modes[t.mode].name +
            '</span><button class="icon ' +
            (db.own("favorite", t.id) ? "saved" : "") +
            '" data-act="favorite" data-id="' +
            t.id +
            '" aria-pressed="' +
            !!db.own("favorite", t.id) +
            '" aria-label="Salvar ' +
            esc(t.title) +
            '">' +
            icon("bookmark", 17) +
            "</button></div><h3>" +
            t.title +
            "</h3><p>" +
            t.desc +
            "</p>" +
            button("template", "Abrir roteiro", "file", "textlink", t.id) +
            "</article>",
        )
        .join("")
    : empty(
        "bookmark",
        category === "saved"
          ? "Seus roteiros favoritos ficam aqui"
          : "Nenhum roteiro encontrado",
        "Use o ícone de marcador para guardar um roteiro ou ajuste a busca.",
      );
}
function library() {
  const selected = modes[category],
    head = selected?.art
      ? '<div class="library-feature"><div>' +
        layoutTitle(
          "Biblioteca de roteiros",
          selected.title,
          selected.caption +
            " Escolha um roteiro abaixo e personalize o pedido.",
        ) +
        '</div><img style="view-transition-name:art-' +
        selected.art +
        '" src="./art/' +
        selected.art +
        '.webp" alt=""></div>'
      : layoutTitle(
          "Pontos de partida",
          "Biblioteca",
          "Escolha um roteiro, adapte o pedido ao seu projeto e leve o texto para a conversa.",
        );
  return (
    head +
    searchField("lib-search", libQuery, "Buscar roteiros") +
    '<div class="filters">' +
    [
      ["all", "Todos"],
      ["escrita", "Escrita"],
      ["codigo", "Código"],
      ["analise", "Análise"],
      ["saved", "Salvos"],
    ]
      .map(([key, label]) =>
        button(
          "filter",
          label,
          key === "saved" ? "bookmark" : "",
          "tab " + (category === key ? "current" : ""),
          key,
        ),
      )
      .join("") +
    '</div><div id="template-list" class="template-grid">' +
    templateCards() +
    "</div>"
  );
}
function memoryPage() {
  const list = memory();
  return (
    layoutTitle(
      "Contexto pessoal",
      "Memória",
      "Guarde preferências e detalhes que a IA deve considerar. Você escolhe quais lembranças entram em cada conversa.",
    ) +
    '<div class="actions">' +
    button("add-memory", "Adicionar memória", "plus", "primary") +
    '</div><div class="list"><div class="settings-row"><div><strong>Usar memória nas respostas</strong><p>Inclui as lembranças ativas no contexto enviado ao modelo.</p></div>' +
    toggle(
      "use-memory",
      "Usar memória nas respostas",
      db.pref("useMemory", true),
    ) +
    '</div></div><h2 class="group-title">Lembranças salvas <span class="muted-k">(' +
    list.length +
    ')</span></h2><div class="list">' +
    (list.length
      ? list
          .map(
            (m) =>
              '<div class="memory-row ' +
              (m.enabled ? "" : "inactive") +
              '"><div class="memory-text">' +
              esc(m.text) +
              '<small style="display:block">' +
              date(m.time) +
              '</small></div><span class="row-actions">' +
              toggle("toggle-memory", "Ativar lembrança", m.enabled, m.id) +
              smallButton("edit-memory", "Editar lembrança", "pen", m.id) +
              smallButton("delete-memory", "Excluir lembrança", "trash", m.id) +
              "</span></div>",
          )
          .join("")
      : empty(
          "memory",
          "O que a IA deve lembrar?",
          "Por exemplo, “Prefiro exemplos em Python” ou “Estou estudando para o vestibular”.",
        )) +
    "</div>"
  );
}
function setting(title, desc, ctrl) {
  return (
    '<div class="settings-row"><div><strong>' +
    title +
    "</strong><p>" +
    desc +
    "</p></div>" +
    ctrl +
    "</div>"
  );
}
function about() {
  return (
    '<div class="about-hero"><div>' +
    layoutTitle(
      "Revolutx Studio",
      "Do Discord para a web.",
      "O Revolutx começou como uma IA para conversar no Discord. Neste estúdio independente, cada pessoa tem espaço para desenvolver ideias no seu ritmo.",
    ) +
    '</div><img src="./art/emblem-studio.webp" alt="Emblema metálico do Revolutx"></div>' +
    '<section class="section"><div class="section-header"><h2>Como o estúdio trabalha</h2></div><div class="list">' +
    setting(
      "Conversa com contexto",
      "O modelo recebe as mensagens recentes que cabem no contexto e os anexos de texto incluídos no pedido.",
      button("new", "Abrir console", "chat"),
    ) +
    setting(
      "Memória sob seu controle",
      "Só as lembranças que você salvar e ativar entram em novos pedidos. Desativar uma lembrança vale para as próximas respostas.",
      button("go", "Ver memória", "memory", "outline", "memoria"),
    ) +
    setting(
      "Onde a IA responde",
      "Use o motor do seu plano quando disponível, conecte a nuvem gratuita ou processe as mensagens no aparelho.",
      button("engines", "Ver motores", "sliders"),
    ) +
    '</div></section><section class="section"><div class="section-header"><h2>Onde seus dados ficam</h2></div><p class="about-note">No espaço de visitante, conversas e rascunhos ficam neste navegador. Depois de entrar, o histórico e as memórias da conta são sincronizados pelo Puter neste endereço. O bot do Discord tem seu próprio histórico. Para guardar uma cópia do estúdio, use a exportação nas configurações.</p></section>'
  );
}
function settings() {
  return (
    layoutTitle(
      "Seu estúdio",
      "Configurações",
      "Gerencie sua conta, o motor de IA e os dados do estúdio.",
    ) +
    '<h2 class="group-title">Inteligência e interface</h2><div class="list">' +
    setting(
      "Motor de IA",
      engine() === "local"
        ? "Qwen 2.5 · executado neste dispositivo."
        : engine() === "hosted"
          ? "O estúdio seleciona o modelo de acordo com seu plano."
          : "Modelo de conversa gratuito pela conta Puter.",
      button("engines", "Alterar", "sliders"),
    ) +
    setting(
      "Plano e consumo",
      "Consulte as mensagens disponíveis e gerencie sua assinatura.",
      button("go", "Ver planos", "layers", "outline", "planos"),
    ) +
    setting(
      "Aparência e comportamento",
      "Ajuste tema, leitura, animações e estilo das respostas.",
      button("go", "Personalizar", "sliders", "outline", "personalizacao"),
    ) +
    "</div>" +
    '<h2 class="group-title">Conta e dados</h2><div class="list">' +
    setting(
      "Perfil",
      user
        ? "Conectado como " + esc(user.username) + "."
        : "As conversas locais ficam neste navegador.",
      button(
        user ? "account" : "login",
        user ? "Minha conta" : "Entrar",
        "user",
      ),
    ) +
    (user
      ? setting(
          "Sincronização",
          syncState === "ok"
            ? "Conversas, memórias e favoritos acompanham sua conta neste endereço."
            : "Há alterações aguardando conexão.",
          button("sync", "Sincronizar", "refresh"),
        )
      : "") +
    setting(
      "Exportar dados",
      "Baixe suas conversas e memórias em um arquivo JSON.",
      button("export", "Exportar", "install"),
    ) +
    setting(
      "Aplicativo",
      "Abra o estúdio pela tela inicial do celular ou do computador.",
      button("install", "Instalar", "smartphone"),
    ) +
    "</div>"
  );
}
function msgView(m) {
  return (
    '<article class="msg ' +
    (m.role === "user" ? "user" : "assistant") +
    '">' +
    (m.role === "assistant"
      ? '<div class="author">' + mark + " Revolutx</div>"
      : "") +
    '<div class="msg-text">' +
    (m.role === "assistant" ? renderReply(m.text, m.sources) : esc(m.text)) +
    "</div>" +
    imageMarkup(m) +
    sourceList(m.sources) +
    (m.model
      ? '<small class="model-credit">' +
        esc(m.model) +
        (Number.isFinite(m.firstTextMs)
          ? " · primeiro texto em " +
            (m.firstTextMs / 1000).toLocaleString("pt-BR", {
              maximumFractionDigits: 1,
            }) +
            " s"
          : "") +
        "</small>"
      : "") +
    (m.file
      ? '<span class="filechip">' +
        icon("file", 13) +
        esc(m.file.name) +
        "</span>"
      : "") +
    (m.interrupted
      ? '<small class="muted">Resposta interrompida</small>'
      : "") +
    '<div class="msg-actions">' +
    smallButton("copy", "Copiar mensagem", "copy", m.id) +
    smallButton("remember", "Guardar na memória", "memory", m.id) +
    (m.role === "assistant" && speechAvailable()
      ? smallButton("listen", "Ouvir ou parar leitura", "wave", m.id)
      : "") +
    (m.role === "user"
      ? smallButton("edit-message", "Editar e enviar novamente", "pen", m.id)
      : "") +
    "</div></article>"
  );
}
function liveView() {
  return job && cid === job.cid
    ? '<article class="msg assistant" id="live"><div class="author">' +
        mark +
        ' Revolutx</div><div class="msg-text" id="live-text">' +
        esc(job.text) +
        '</div><div class="live-status" id="live-status" role="status">' +
        esc(job.progress) +
        "</div></article>"
    : "";
}
function chat() {
  const t = db.own("thread", cid),
    list = cid ? msgs(cid) : [];
  return (
    '<div class="chat-frame"><div class="chat-head"><div><span class="mini-label">Console de conversa</span><h1>' +
    esc(t?.title || "Nova conversa") +
    "</h1></div>" +
    button(
      "engines",
      engineLabel(),
      engine() === "local" ? "memory" : "globe",
      "subbutton",
    ) +
    "</div>" +
    '<div class="messages">' +
    (list.length
      ? list.map(msgView).join("")
      : '<div class="empty-start">' +
        mark +
        "<h2>Por onde começamos?</h2><p>Escreva uma pergunta ou abra um roteiro da biblioteca.</p>" +
        button("library", "Explorar roteiros", "library", "textlink") +
        "</div>") +
    liveView() +
    "</div>" +
    (!job && (list.at(-1)?.role === "user" || list.at(-1)?.interrupted)
      ? '<div class="actions">' +
        button("retry", "Gerar resposta", "refresh") +
        "</div>"
      : "") +
    composer() +
    "</div>"
  );
}
let accountLookup = null,
  openingPayment = false,
  usageTimer;
async function refreshPlan() {
  const region = $("#plan-details"),
    owner = user;
  clearTimeout(usageTimer);
  if (!region || !owner || !hasPlanBackend()) return;
  if (!accountLookup || accountLookup.owner !== owner) {
    const lookup = { owner, result: accountInfo() };
    accountLookup = lookup;
    lookup.result
      .then(
        () => {},
        () => {},
      )
      .finally(() => {
        if (accountLookup === lookup) accountLookup = null;
      });
  }
  try {
    const data = await accountLookup.result;
    if (region.isConnected && user === owner) {
      region.innerHTML = planContents(owner, data);
      usageTimer = setTimeout(
        refreshPlan,
        Math.max(1000, data.resetsAt - Date.now() + 500),
      );
    }
  } catch (e) {
    if (region.isConnected && user === owner)
      region.innerHTML = planContents(owner, null, e.message);
  }
}
window.addEventListener("pageshow", () => {
  if (page === "planos") void refreshPlan();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && page === "planos") void refreshPlan();
});
function render() {
  applyPreferences();
  side();
  header();
  menuAccess();
  document.body.classList.toggle("still", !moves());
  const views = {
    inicio: home,
    conversas: history,
    biblioteca: library,
    memoria: memoryPage,
    personalizacao: () => preferencesPage(location.hash.split("/")[1], moves()),
    planos: () =>
      layoutTitle(
        "Sua conta",
        "Planos e uso",
        "Escolha a capacidade de que você precisa e acompanhe suas mensagens.",
      ) +
      '<div id="plan-details">' +
      planContents(user) +
      "</div>",
    pesquisa: () =>
      layoutTitle(
        "Fontes",
        "Pesquisa",
        "Consulte índices públicos ou abra a mesma pergunta diretamente na base da sua escolha.",
      ) + researchPage(),
    ajustes: settings,
    sobre: about,
    nova: chat,
    chat,
  };
  main.innerHTML =
    '<div class="view" data-page="' +
    page +
    '">' +
    (!navigator.onLine
      ? '<div class="offline-banner">Você está offline. Seu histórico continua disponível neste dispositivo.</div>'
      : "") +
    views[page]() +
    "</div>";
  document.title = pages[page][0] + " · Revolutx";
  if (page === "planos") void refreshPlan();
  else clearTimeout(usageTimer);
  const hero = $(".hero");
  if (hero && moves()) {
    hero.onpointermove = (e) => {
      if (e.pointerType !== "mouse") return;
      const r = hero.getBoundingClientRect();
      hero.style.setProperty(
        "--rx",
        ((e.clientX - r.left - r.width / 2) / r.width) * 7 + "deg",
      );
      hero.style.setProperty(
        "--ry",
        (-(e.clientY - r.top - r.height / 2) / r.height) * 5 + "deg",
      );
    };
    hero.onpointerleave = () => {
      hero.style.setProperty("--rx", "0deg");
      hero.style.setProperty("--ry", "0deg");
    };
  }
  resizePrompt();
  if (page === "chat") void loadArt(db.scope);
}
function resizePrompt() {
  const a = $("#prompt");
  if (!a) return;
  a.style.height = "";
  if (a.value) {
    a.style.height = Math.max(40, Math.min(170, a.scrollHeight)) + "px";
  }
}
function chooser() {
  show(
    "Modo de conversa",
    '<p class="help">Escolha como a IA vai trabalhar neste pedido.</p><div class="option-list">' +
      Object.entries(modes)
        .map(
          ([key, m]) =>
            '<button class="option ' +
            (mode === key ? "selected" : "") +
            '" data-act="mode" data-id="' +
            key +
            '">' +
            icon(m.icon) +
            "<span><strong>" +
            m.name +
            "</strong><small>" +
            esc(m.instruction) +
            "</small></span>" +
            (mode === key ? icon("check", 15) : "") +
            "</button>",
        )
        .join("") +
      "</div>",
  );
}
function engines() {
  const option = (id, title, description, ico) =>
    '<button type="button" class="option ' +
    (engine() === id ? "selected" : "") +
    '" aria-pressed="' +
    (engine() === id) +
    '" data-act="choose-' +
    id +
    '">' +
    icon(ico) +
    "<span><strong>" +
    title +
    "</strong><small>" +
    description +
    "</small></span></button>";
  show(
    "Motor de inteligência",
    '<p class="help">Escolha onde as próximas mensagens serão processadas.</p><div class="option-list">' +
      (hasHostedEngine()
        ? option(
            "hosted",
            "Nuvem do estúdio",
            "Usa as mensagens e o modelo do seu plano Revolutx.",
            "globe",
          )
        : "") +
      option(
        "cloud",
        "Nuvem gratuita",
        "Usa sua conta Puter. O estúdio confere o preço antes de cada envio e usa somente modelos gratuitos.",
        "globe",
      ) +
      option(
        "local",
        "No dispositivo",
        "Qwen 2.5 roda no aparelho. O primeiro download tem cerca de 520 MB.",
        "memory",
      ) +
      '</div><div class="dialog-foot">' +
      button("verify-model", "Verificar modelo disponível", "refresh") +
      '</div><p id="model-status" class="help" role="status"></p>',
  );
}
function localConfirm() {
  show(
    "Usar IA no dispositivo",
    '<p class="help">O navegador vai baixar cerca de 520 MB na primeira mensagem. O modelo fica no cache quando houver espaço. As respostas são mais curtas e podem levar alguns minutos, especialmente no celular.</p><p class="modal-note">' +
      (user
        ? "A sincronização da conta continua ativa para o histórico."
        : "No espaço de visitante, o histórico fica apenas neste navegador.") +
      '</p><div class="dialog-foot">' +
      button("close", "Agora não") +
      button("accept-local", "Usar modelo local", "memory", "primary") +
      "</div>",
  );
}
let loginCycle = 0,
  authBusy = false;
async function login(purpose = "") {
  if (user) {
    account();
    return;
  }
  authPurpose = purpose;
  const n = ++loginCycle;
  show(
    "Entre no Revolutx",
    '<p class="help">Conecte sua conta Puter para acessar seu plano e sincronizar conversas, favoritos e memórias entre seus dispositivos neste endereço.</p><p class="modal-note">Os modelos gratuitos estão sujeitos à disponibilidade e aos limites do provedor. Você pode usar o modelo local sem criar conta.</p><div class="stack"><button class="primary" data-act="signin" id="auth-button" disabled>' +
      icon("login", 16) +
      "Preparando acesso…</button>" +
      button("choose-local", "Usar neste dispositivo", "memory", "textlink") +
      '</div><p id="auth-result" class="error" role="status"></p>',
  );
  try {
    await sdk();
    if (n !== loginCycle || !$("#auth-button")) return;
    $("#auth-button").disabled = false;
    $("#auth-button").innerHTML = icon("login", 16) + "Continuar com Puter";
  } catch (e) {
    if (!$("#auth-button")) return;
    $("#auth-result").textContent = e.message;
    $("#auth-button").disabled = false;
    $("#auth-button").dataset.act = "login-again";
    $("#auth-button").textContent = "Tentar conexão novamente";
  }
}
async function switchUser(actual) {
  if (!actual?.uuid && !actual?.username)
    throw new Error("O serviço não retornou uma identidade válida.");
  user = actual;
  safeStorage.set("rx-session", "1");
  safeStorage.set(
    "rx-account",
    JSON.stringify({ uuid: actual.uuid, username: actual.username }),
  );
  await db.useScope("user-" + (actual.uuid || actual.username));
  draftKey = "";
  changeDraft("new");
  syncState = "pending";
  try {
    await db.sync();
  } catch {
    notice(
      "Conta conectada. A sincronização será retomada quando o serviço estiver disponível.",
    );
  }
}
async function signin() {
  if (authBusy) return;
  authBusy = true;
  const control = $("#auth-button");
  if (control) control.disabled = true;
  const wanted = authPurpose === "send",
    repeat = authPurpose === "retry",
    pending = { draft, attachment, mode, imageMode },
    oldThread = cid;
  try {
    if (!window.puter)
      throw new Error("O serviço de conta ainda está carregando.");
    await window.puter.auth.signIn();
    const current = await window.puter.auth.getUser();
    await switchUser(current);
    dismiss();
    if (wanted) {
      if (oldThread) {
        notice(
          "Você entrou na sua conta. O histórico de visitante continua no espaço local.",
        );
      }
      mode = pending.mode;
      changeDraft("new");
      setDraft(pending.draft);
      attachment = pending.attachment;
      imageMode = pending.imageMode;
      page = "nova";
      cid = "";
      window.history.replaceState(null, "", "#nova");
      render();
      await submit();
    } else if (repeat && oldThread) {
      readRoute();
      notice(
        "Conta conectada. As conversas de visitante continuam no espaço local.",
      );
    } else {
      readRoute();
      notice("Conta conectada.");
    }
  } catch (e) {
    const hint = $("#auth-result");
    if (hint)
      hint.textContent =
        "A entrada não foi concluída. Confira se o navegador permite a janela de login e tente novamente.";
    else notice("Não foi possível concluir a entrada.");
  } finally {
    authBusy = false;
    if (control?.isConnected) control.disabled = false;
    authPurpose = "";
  }
}
function account() {
  show(
    "Minha conta",
    '<p class="help">Você entrou como <strong>' +
      esc(user?.username || "visitante") +
      '</strong>. Sua conta sincroniza conversas, memória e favoritos neste endereço.</p><div class="dialog-foot">' +
      button("sync", "Sincronizar", "refresh") +
      button("logout", "Sair da conta", "login") +
      "</div>",
  );
}
async function logout() {
  if (job) {
    notice("Interrompa a resposta antes de sair.");
    return;
  }
  try {
    await db.sync();
  } catch {
    notice(
      "As alterações pendentes serão retomadas no próximo acesso desta conta.",
    );
  }
  await window.puter?.auth.signOut();
  user = null;
  safeStorage.del("rx-session");
  safeStorage.del("rx-account");
  await db.useScope("guest");
  draftKey = "";
  changeDraft("new");
  dismiss();
  route("inicio");
  notice("Você voltou ao espaço local.");
}
function templateDialog(key) {
  const t = templates.find((x) => x.id === key);
  if (!t) return;
  show(
    t.title,
    '<form id="template-form" class="stack" data-id="' +
      t.id +
      '"><p class="help">' +
      t.desc +
      '</p><label class="field">Personalize o roteiro<textarea rows="6" maxlength="18000" id="template-text" required>' +
      esc(t.prompt) +
      '</textarea></label><button class="primary" type="submit">' +
      icon("chat", 16) +
      "Levar para a conversa</button></form>",
  );
}
function memoryDialog(key = "", text = "") {
  const m = db.own("memory", key);
  show(
    m ? "Editar lembrança" : "Adicionar lembrança",
    '<form id="memory-form" class="stack" data-id="' +
      esc(key) +
      '"><label class="field">O que a IA deve considerar?<textarea id="memory-input" rows="4" maxlength="1000" placeholder="Ex.: prefiro explicações curtas com um exemplo prático." required>' +
      esc(m?.text ?? text.slice(0, 1000)) +
      '</textarea></label><p class="help">A lembrança poderá ser editada ou desativada a qualquer momento.</p><button type="submit" class="primary">' +
      icon("check", 16) +
      "Salvar lembrança</button></form>",
    "#memory-input",
  );
}
function searchResults(q = "") {
  q = q.trim().toLocaleLowerCase();
  const rows = [
    ...["inicio", "conversas", "biblioteca", "memoria", "ajustes", "sobre"].map(
      (k) => ({
        group: "Página",
        title: pages[k][0],
        ico: pages[k][1],
        act: "go",
        key: k,
      }),
    ),
    ...threads().map((t) => ({
      group: "Conversa",
      title: t.title,
      ico: "chat",
      act: "thread",
      key: t.id,
    })),
    ...templates.map((t) => ({
      group: "Roteiro",
      title: t.title,
      ico: modes[t.mode].icon,
      act: "template",
      key: t.id,
    })),
    ...memory().map((m) => ({
      group: "Lembrança",
      title: m.text.slice(0, 90),
      ico: "memory",
      act: "edit-memory",
      key: m.id,
    })),
  ]
    .filter(
      (x) => !q || (x.title + " " + x.group).toLocaleLowerCase().includes(q),
    )
    .slice(0, 24);
  return rows.length
    ? rows
        .map(
          (r) =>
            '<button class="option" data-act="' +
            r.act +
            '" data-id="' +
            esc(r.key) +
            '">' +
            icon(r.ico, 16) +
            "<span><strong>" +
            esc(r.title) +
            "</strong><small>" +
            r.group +
            "</small></span></button>",
        )
        .join("")
    : '<p class="help">Nenhum resultado para esta busca.</p>';
}
function searchDialog() {
  show(
    "Buscar no estúdio",
    searchField("global-search", "", "Buscar páginas, conversas e roteiros") +
      '<div class="search-results" id="search-results">' +
      searchResults() +
      "</div>",
    "#global-search",
  );
}
function confirmDelete(what, key) {
  const thread = what === "thread";
  show(
    thread ? "Excluir conversa?" : "Excluir lembrança?",
    '<p class="help">' +
      (thread
        ? "As mensagens e os anexos desta conversa serão removidos do seu histórico."
        : "A lembrança será removida do seu espaço e deixará de entrar no contexto das próximas respostas.") +
      '</p><div class="dialog-foot">' +
      button("close", "Cancelar") +
      button("confirm-" + what, "Excluir", "trash", "outline danger", key) +
      "</div>",
  );
}
function scrollChat() {
  if (settingValue("autoScroll") === "no") return;
  requestAnimationFrame(() =>
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: "instant",
    }),
  );
}
async function submit(retry = false) {
  if (job) {
    notice("Há uma resposta em andamento.");
    return;
  }
  if (!retry && $("#prompt") && $("#prompt").value !== draft)
    setDraft($("#prompt").value);
  const question = draft.trim();
  if (!retry && !question && !attachment) {
    $("#prompt")?.focus();
    return;
  }
  if (!navigator.onLine && engine() !== "local") {
    notice("Conecte o aparelho à internet ou use um modelo já baixado.");
    return;
  }
  const lastTurn = retry
    ? msgs(cid)
        .filter((t) => t.role === "user")
        .at(-1)
    : null;
  const wantsImage = retry
    ? Boolean(lastTurn?.art)
    : imageMode ||
      /^(?:gere|gerar|crie|criar|desenhe)\s+(?:(?:uma?|a)\s+)?(?:imagem|ilustração|foto|desenho)\b/i.test(
        question,
      );
  if (wantsImage && !toolReady("image")) {
    notice("A criação de imagens depende da ativação do servidor do estúdio.");
    return;
  }
  if (wantsImage && (question.length > 2048 || attachment)) {
    notice("Use uma descrição de até 2048 caracteres para criar a imagem.");
    return;
  }
  if ((engine() !== "local" || wantsImage) && !user) {
    void login(retry ? "retry" : "send");
    return;
  }
  if (
    !wantsImage &&
    engine() === "local" &&
    !localConsent &&
    !safeStorage.get("rx-local-accepted")
  ) {
    resumeSend = true;
    localConfirm();
    return;
  }
  const request = {
    cid: cid || id(),
    scope: db.scope,
    text: "",
    progress: "Preparando resposta…",
    controller: new AbortController(),
  };
  job = request;
  try {
    if (!cid) {
      cid = request.cid;
      await db.write("thread", cid, {
        title: (question || attachment?.name || "Conversa")
          .replace(/\s+/g, " ")
          .slice(0, 66),
        mode,
        time: Date.now(),
        pinned: false,
      });
    }
    if (!retry) {
      await db.write("msg", id(), {
        role: "user",
        text: question || "Analise o arquivo anexado.",
        file: attachment,
        search: db.pref("search-mode", "auto"),
        art: wantsImage,
        thread: cid,
        time: Date.now(),
      });
      setDraft("");
      imageMode = false;
      attachment = null;
    }
    page = "chat";
    window.history.replaceState(null, "", "#chat/" + cid);
    changeDraft(cid);
    render();
    scrollChat();
    const turns = msgs(cid).filter((turn) => !turn.interrupted);
    const turnId = turns.at(-1)?.id;
    if (wantsImage) {
      request.progress = "Criando imagem…";
      render();
      await makeArt(
        turns.at(-1).text,
        turnId,
        request.scope,
        request.controller.signal,
      );
      if (db.scope === request.scope)
        await db.write("msg", id(), {
          role: "assistant",
          text: "Imagem criada.",
          imageId: turnId,
          thread: request.cid,
          time: Date.now(),
        });
      return;
    }
    const messages = context(
      turns,
      db.pref("useMemory", true) ? memory() : [],
      mode,
      engine() === "local",
      writingPreferences(),
    );
    let raf = 0;
    const refreshLive = () => {
      raf = 0;
      const target = $("#live-text");
      if (!target || cid !== request.cid) return;
      const stick =
        document.documentElement.scrollHeight - innerHeight - scrollY < 140;
      target.textContent = request.text;
      $("#live-status").textContent = request.progress;
      $("#live-status").classList.toggle(
        "researching",
        request.progress === "Pesquisando fontes…",
      );
      if (stick) scrollChat();
    };
    const generationStart = performance.now();
    await generate(
      engine(),
      messages,
      (part) => {
        request.firstTextMs ??= Math.round(performance.now() - generationStart);
        request.text += part;
        request.progress = "";
        if (!raf) raf = requestAnimationFrame(refreshLive);
      },
      (label) => {
        request.progress = label;
        if (!raf) raf = requestAnimationFrame(refreshLive);
      },
      request.controller.signal,
      (name) => {
        request.model = name;
      },
      turnId,
      {
        search: turns.at(-1)?.search || db.pref("search-mode", "auto"),
        onSources: (rows) => {
          request.sources = uniqueSources(rows, 8);
        },
      },
    );
    if (db.scope !== request.scope) return;
    if (!request.text.trim())
      throw new Error("O modelo retornou uma resposta vazia. Tente novamente.");
    await db.write("msg", id(), {
      role: "assistant",
      text: request.text,
      model: request.model,
      sources: request.sources,
      firstTextMs: request.firstTextMs,
      thread: request.cid,
      time: Date.now(),
    });
  } catch (e) {
    if (request.text.trim() && db.scope === request.scope)
      await db.write("msg", id(), {
        role: "assistant",
        text: request.text,
        model: request.model,
        sources: request.sources,
        firstTextMs: request.firstTextMs,
        interrupted: true,
        thread: request.cid,
        time: Date.now(),
      });
    if (request.controller.signal.aborted) notice("Geração interrompida.");
    else if (e.code === "quota") {
      const offer = e.usage?.tier === "essential";
      show(
        "Limite diário atingido",
        '<p class="help">Você usou as ' +
          Number(e.usage.limit) +
          " mensagens do seu plano. A cota renova à meia-noite de Brasília e sua conversa fica salva.</p>" +
          (offer
            ? '<p class="modal-note">Com o Revolutx Prisma você pode continuar com uma cota maior e um modelo de maior capacidade.</p>'
            : "") +
          '<div class="dialog-foot">' +
          button("close", "Voltar") +
          button(
            "go",
            offer ? "Conhecer o Prisma" : "Ver meu uso",
            "layers",
            "primary",
            "planos",
          ) +
          "</div>",
      );
    } else {
      const message =
        typeof e?.message === "string"
          ? e.message
          : "Confira a conexão e a disponibilidade do provedor.";
      show(
        "Não foi possível gerar a resposta",
        '<p class="help">' +
          esc(message.slice(0, 350)) +
          '</p><p class="modal-note">A mensagem permanece no histórico. Você pode tentar novamente ou escolher outro motor.</p><div class="dialog-foot">' +
          button("engines", "Escolher motor", "sliders") +
          button("close", "Voltar") +
          "</div>",
      );
    }
  } finally {
    job = null;
    render();
  }
}
function install() {
  if (
    matchMedia("(display-mode: standalone)").matches ||
    navigator.standalone
  ) {
    notice("O Revolutx já está aberto como aplicativo.");
    return;
  }
  if (installEvent) {
    const e = installEvent;
    installEvent = null;
    e.prompt();
    e.userChoice
      .then((x) => {
        if (x.outcome === "accepted") notice("Instalação solicitada.");
      })
      .catch(() => {});
    return;
  }
  const isiOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  show(
    "Instalar Revolutx",
    '<div class="stack"><p class="help">' +
      (isiOS
        ? "No Safari, abra Compartilhar, escolha “Adicionar à Tela de Início” e confirme em “Adicionar”."
        : "No menu do navegador, procure “Instalar aplicativo” ou “Adicionar à tela inicial”. No iPhone, use o menu Compartilhar do Safari.") +
      '</p><p class="modal-note">A instalação precisa ser feita no endereço do estúdio, em um navegador compatível. O histórico salvo continua acessível offline.</p></div>',
  );
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type })),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
let dictation = null;
function voiceDialog() {
  const available = toolReady("audio");
  const recognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  show(
    "Áudio e ditado",
    '<p class="help">A transcrição entra no rascunho para você revisar antes de enviar.</p><div class="option-list">' +
      (available
        ? user
          ? (recordingAvailable()
              ? button("start-voice", "Gravar até 90 segundos", "mic")
              : "") +
            button("pick-audio", "Transcrever arquivo de até 6 MB", "file")
          : button("login", "Entrar para transcrever", "login")
        : '<p class="modal-note">O envio de arquivos de áudio ficará disponível com a ativação do servidor.</p>') +
      (recognition
        ? button("dictate", "Ditar pelo navegador", "mic")
        : '<p class="help">Você também pode ditar pela tecla de microfone do teclado do celular.</p>') +
      '</div><p id="voice-state" class="help" aria-live="polite">A gravação e o arquivo são processados pela nuvem do estúdio. O ditado usa o serviço de voz do seu navegador.</p>',
  );
}
function mergeTranscript(text) {
  const addition = String(text || "").trim();
  if (!addition) return;
  if (draft.length + addition.length + 1 > 18000) {
    show(
      "Transcrição para copiar",
      '<textarea readonly class="transcript">' +
        esc(addition) +
        '</textarea><p class="help">O texto excede o espaço no rascunho. Copie o trecho desejado.</p>',
    );
    return;
  }
  setDraft([draft.trimEnd(), addition].filter(Boolean).join(" "));
  dismiss();
  render();
  $("#prompt")?.focus();
  notice("Transcrição adicionada ao rascunho.");
}
async function transcribe(file) {
  if (!file || audioPending) return;
  const cycle = voiceCycle,
    scope = db.scope,
    key = draftKey;
  const types = {
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    mp4: "audio/mp4",
    wav: "audio/wav",
    flac: "audio/flac",
    webm: "audio/webm",
    ogg: "audio/ogg",
    oga: "audio/ogg",
    opus: "audio/ogg",
  };
  const mime = file.type?.split(";")[0],
    known = [
      "audio/webm",
      "audio/mpeg",
      "audio/mp3",
      "audio/mp4",
      "audio/x-m4a",
      "audio/ogg",
      "audio/wav",
      "audio/x-wav",
      "audio/flac",
      "audio/x-flac",
    ];
  const type = known.includes(mime)
    ? mime
    : types[file.name?.split(".").pop()?.toLowerCase()];
  if (!type || !file.size || file.size > 6 * 1024 * 1024) {
    notice("Escolha um arquivo de áudio compatível de até 6 MB.");
    return;
  }
  audioPending = true;
  const state = $("#voice-state");
  if (state) state.textContent = "Transcrevendo áudio…";
  try {
    const result = await mediaRequest(
      "audio",
      file.slice(0, file.size, type),
      id(),
    );
    if (cycle === voiceCycle && scope === db.scope && key === draftKey)
      mergeTranscript(result.text);
  } catch (e) {
    if (state?.isConnected) state.textContent = e.message;
  } finally {
    audioPending = false;
  }
}
function dictate() {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return;
  const r = new Speech();
  const cycle = voiceCycle;
  dictation = r;
  r.lang = "pt-BR";
  r.interimResults = false;
  r.onresult = (e) => {
    if (cycle === voiceCycle) mergeTranscript(e.results[0][0].transcript);
  };
  r.onerror = () => {
    if ($("#voice-state"))
      $("#voice-state").textContent =
        "O ditado foi interrompido. Você pode tentar novamente.";
  };
  r.onend = () => {
    if (dictation === r) dictation = null;
  };
  try {
    r.start();
    $("#voice-state").textContent = "Ouvindo pelo navegador…";
  } catch {
    notice("O ditado não está disponível agora.");
  }
}
async function dispatch(act, key = "") {
  switch (act) {
    case "studio-tools":
      show(
        "Ferramentas de conversa",
        '<div class="option-list">' +
          button(
            "search-settings",
            "Pesquisa · " + searchModes[db.pref("search-mode", "auto")],
            "globe",
          ) +
          button("file", "Anexar texto ou código", "clip") +
          button("voice-tools", "Áudio e ditado", "mic") +
          button(
            "image-mode",
            imageMode ? "Voltar à conversa" : "Criar imagem",
            "image",
          ) +
          button(
            "go",
            "Abrir bases de pesquisa",
            "library",
            "outline",
            "pesquisa",
          ) +
          "</div>",
      );
      break;
    case "search-settings":
      show(
        "Pesquisa na conversa",
        searchSettings(db.pref("search-mode", "auto")),
      );
      break;
    case "search-mode":
      if (Object.hasOwn(searchModes, key)) {
        await db.savePref("search-mode", key);
        dismiss();
        render();
        notice("Pesquisa " + searchModes[key].toLowerCase() + " selecionada.");
      }
      break;
    case "image-mode":
      if (!toolReady("image")) {
        show(
          "Criar imagem",
          '<p class="help">A criação de imagens será liberada quando o estúdio ativar o servidor. No Essencial há uma imagem por dia. No Prisma são cinco.</p>',
        );
        break;
      }
      imageMode = !imageMode;
      dismiss();
      render();
      $("#prompt")?.focus();
      break;
    case "voice-tools":
      voiceDialog();
      break;
    case "start-voice": {
      if (audioPending || !user || !toolReady("audio")) break;
      const state = $("#voice-state");
      if (!state) break;
      const cycle = voiceCycle;
      const group = state.previousElementSibling;
      group.innerHTML =
        button("finish-voice", "Concluir e transcrever", "check") +
        button("close", "Descartar gravação", "close");
      await startVoice(
        (file) => {
          if (cycle === voiceCycle) void transcribe(file);
        },
        (msg) => {
          if (state.isConnected) state.textContent = msg;
        },
      );
      break;
    }
    case "finish-voice":
      stopVoice();
      break;
    case "pick-audio":
      if (!audioPending) $("#audio-upload").click();
      break;
    case "dictate":
      if (!dictation && !audioPending) dictate();
      break;
    case "listen":
      readAloud(db.own("msg", key)?.text || "");
      break;
    case "refresh-plan":
      await refreshPlan();
      break;
    case "plan-chat":
      if (!hasHostedEngine()) break;
      await db.savePref("engine", "hosted");
      route("nova");
      break;
    case "checkout":
    case "portal": {
      if (!user || openingPayment) break;
      openingPayment = true;
      const owner = user;
      const control = main.querySelector('[data-act="' + act + '"]');
      if (control) control.disabled = true;
      try {
        const destination = await billingLink(act);
        if (user === owner && page === "planos") location.assign(destination);
      } catch (e) {
        notice(e.message);
        await refreshPlan();
      } finally {
        openingPayment = false;
        if (control?.isConnected) control.disabled = false;
      }
      break;
    }
    case "set-pref": {
      const [name, value] = key.split("/");
      if (!validChoice(name, value)) break;
      await db.savePref(name, value);
      applyPreferences();
      const buttons = main.querySelectorAll(
        '[data-act="set-pref"][data-id^="' + name + '/"]',
      );
      for (const button of buttons)
        button.setAttribute("aria-pressed", String(button.dataset.id === key));
      if (name === "recent") side();
      break;
    }
    case "replay-intro":
      if (!moves())
        notice(
          "Ative as animações nas preferências e no sistema para rever a abertura.",
        );
      else await playIntro({ preview: true });
      break;
    case "choose-hosted":
      if (!hasHostedEngine()) break;
      await db.savePref("engine", "hosted");
      dismiss();
      render();
      break;
    case "verify-model": {
      const status = $("#model-status");
      if (!status) break;
      status.textContent = "Consultando o catálogo…";
      try {
        const model = await currentFreeModel();
        status.textContent =
          model.name + " está disponível com entrada e saída gratuitas.";
      } catch (err) {
        status.textContent = err.message || "O catálogo está indisponível.";
      }
      break;
    }
    case "edit-message": {
      const m = db.own("msg", key);
      if (!m || job) break;
      setDraft(m.text);
      attachment = m.file || null;
      render();
      $("#prompt")?.focus();
      break;
    }
    case "close":
      dismiss();
      break;
    case "menu":
      openMenu(!document.body.classList.contains("menu-open"));
      break;
    case "go":
      route(key);
      break;
    case "library":
      category = "all";
      libQuery = "";
      route("biblioteca");
      break;
    case "history":
      route("conversas");
      break;
    case "new":
      mode = settingValue("defaultMode");
      changeDraft("new");
      route("nova");
      setTimeout(() => $("#prompt")?.focus(), 50);
      break;
    case "thread":
      route("chat", key);
      break;
    case "search":
      searchDialog();
      break;
    case "category": {
      libQuery = "";
      category = key;
      const change = () => {
        window.history.pushState(null, "", "#biblioteca/" + key);
        readRoute();
      };
      if (document.startViewTransition && moves())
        document.startViewTransition(change);
      else change();
      break;
    }
    case "filter":
      category = key;
      window.history.replaceState(
        null,
        "",
        "#biblioteca" + (Object.hasOwn(modes, key) ? "/" + key : ""),
      );
      render();
      break;
    case "template":
      templateDialog(key);
      break;
    case "favorite":
      await db.write(
        "favorite",
        key,
        db.own("favorite", key) ? null : { saved: true },
      );
      $("#template-list").innerHTML = templateCards();
      break;
    case "modes":
      chooser();
      break;
    case "mode":
      if (!Object.hasOwn(modes, key)) break;
      mode = key;
      if (cid && db.own("thread", cid))
        await db.write("thread", cid, { ...db.own("thread", cid), mode });
      dismiss();
      render();
      $("#prompt")?.focus();
      break;
    case "file":
      dismiss();
      $("#file").click();
      break;
    case "unfile":
      attachment = null;
      $("#attached").innerHTML = "";
      break;
    case "stop":
      job?.controller.abort();
      break;
    case "engines":
      engines();
      break;
    case "choose-local":
      resumeSend = authPurpose === "send" || resumeSend;
      authPurpose = "";
      localConfirm();
      break;
    case "accept-local":
      localConsent = true;
      safeStorage.set("rx-local-accepted", "1");
      await db.savePref("engine", "local");
      dismiss();
      render();
      if (resumeSend) {
        resumeSend = false;
        await submit();
      } else notice("Modelo local selecionado.");
      break;
    case "choose-cloud":
      await db.savePref("engine", "cloud");
      dismiss();
      render();
      notice("Motor de nuvem selecionado.");
      break;
    case "retry":
      await submit(true);
      break;
    case "motion":
      if (reduced.matches) {
        notice("Seu sistema está configurado para reduzir movimento.");
        break;
      }
      await db.savePref("motion", !moves());
      render();
      break;
    case "account":
      user ? account() : void login();
      break;
    case "login":
    case "login-again":
      if (job) {
        notice("Aguarde a geração antes de trocar de conta.");
        break;
      }
      void login(act === "login-again" ? authPurpose : "");
      break;
    case "signin":
      await signin();
      break;
    case "logout":
      await logout();
      break;
    case "sync":
      try {
        if (!navigator.onLine) {
          notice("A sincronização precisa de conexão.");
          break;
        }
        await db.sync();
        dismiss();
        render();
        notice("Dados sincronizados.");
      } catch {
        notice("Sincronização pendente. Tente novamente com conexão.");
      }
      break;
    case "install":
      install();
      break;
    case "export":
      download(
        "revolutx-" + new Date().toISOString().slice(0, 10) + ".json",
        JSON.stringify(
          {
            version: 1,
            conversas: threads().map((t) => ({ ...t, mensagens: msgs(t.id) })),
            memorias: memory(),
            favoritos: db.all("favorite"),
          },
          null,
          2,
        ),
        "application/json",
      );
      notice("Exportação preparada.");
      break;
    case "pin": {
      const t = db.own("thread", key);
      await db.write("thread", key, { ...t, pinned: !t.pinned });
      render();
      break;
    }
    case "rename": {
      const t = db.own("thread", key);
      show(
        "Renomear conversa",
        '<form id="rename-form" data-id="' +
          esc(key) +
          '" class="stack"><label class="field">Título<input id="rename-input" required maxlength="90" value="' +
          esc(t.title) +
          '"></label><button type="submit" class="primary">Salvar título</button></form>',
        "#rename-input",
      );
      break;
    }
    case "delete-thread":
      if (job?.cid === key) {
        notice("Interrompa a geração antes de excluir a conversa.");
        break;
      }
      confirmDelete("thread", key);
      break;
    case "confirm-thread":
      for (const msg of msgs(key)) {
        if (msg.imageId) await eraseArt(db.scope, msg.imageId);
        await db.write("msg", msg.id, null);
      }
      await db.write("thread", key, null);
      safeStorage.del("rx-draft:" + db.scope + ":" + key);
      dismiss();
      render();
      notice("Conversa excluída.");
      break;
    case "all-threads":
    case "pinned":
      pinsOnly = act === "pinned";
      render();
      break;
    case "add-memory":
      memoryDialog();
      break;
    case "edit-memory":
      memoryDialog(key);
      break;
    case "delete-memory":
      confirmDelete("memory", key);
      break;
    case "confirm-memory":
      await db.write("memory", key, null);
      dismiss();
      render();
      notice("Lembrança excluída.");
      break;
    case "toggle-memory": {
      const m = db.own("memory", key);
      await db.write("memory", key, { ...m, enabled: !m.enabled });
      render();
      break;
    }
    case "use-memory":
      await db.savePref("useMemory", !db.pref("useMemory", true));
      render();
      break;
    case "copy":
      try {
        await navigator.clipboard.writeText(db.own("msg", key).text);
        notice("Mensagem copiada.");
      } catch {
        notice(
          "O navegador bloqueou a cópia. Selecione o texto e use a opção de copiar.",
        );
      }
      break;
    case "remember":
      memoryDialog("", db.own("msg", key).text);
      break;
  }
}
function failure() {
  notice(
    "Não foi possível salvar a alteração no navegador. Confira o espaço disponível e tente novamente.",
  );
}
document.addEventListener("click", (e) => {
  if (e.target.closest(".skip")) {
    e.preventDefault();
    main.focus();
    return;
  }
  const copy = e.target.closest(".copy-code");
  if (copy) {
    navigator.clipboard
      .writeText(copy.parentElement.querySelector("code").textContent)
      .then(
        () => notice("Código copiado."),
        () => notice("Selecione o código e use a opção de copiar."),
      );
    return;
  }
  const target = e.target.closest("[data-act]");
  if (!target) return;
  e.preventDefault();
  void dispatch(target.dataset.act, target.dataset.id || "").catch(failure);
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    if (e.target.id === "source-form") {
      await lookup(e.target);
      return;
    }
    if (e.target.id === "voice-profile") {
      const form = new FormData(e.target);
      await db.savePref(
        "name",
        String(form.get("name") || "")
          .trim()
          .slice(0, 60),
      );
      await db.savePref(
        "instructions",
        String(form.get("instructions") || "")
          .trim()
          .slice(0, 1600),
      );
      notice("Instruções salvas para as próximas respostas.");
      return;
    }
    if (e.target.id === "composer") {
      await submit();
      return;
    }
    if (e.target.id === "memory-form") {
      const text = $("#memory-input").value.trim();
      if (!text) return;
      const key = e.target.dataset.id || id(),
        old = db.own("memory", key);
      await db.write("memory", key, {
        text,
        time: Date.now(),
        enabled: old?.enabled ?? true,
      });
      dismiss();
      render();
      notice("Lembrança salva.");
    }
    if (e.target.id === "rename-form") {
      const title = $("#rename-input").value.trim();
      if (!title) return;
      const key = e.target.dataset.id;
      await db.write("thread", key, { ...db.own("thread", key), title });
      dismiss();
      render();
    }
    if (e.target.id === "template-form") {
      const text = $("#template-text").value.trim(),
        t = templates.find((x) => x.id === e.target.dataset.id);
      if (!text) return;
      changeDraft("new");
      setDraft(text);
      mode = t.mode;
      route("nova");
      setTimeout(() => {
        $("#prompt")?.focus();
        $("#prompt")?.setSelectionRange(text.length, text.length);
      }, 60);
    }
  } catch {
    failure();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "prompt") {
    setDraft(e.target.value);
    resizePrompt();
  }
  if (e.target.id === "history-search") {
    historyQuery = e.target.value;
    $("#history-list").innerHTML = historyList();
  }
  if (e.target.id === "lib-search") {
    libQuery = e.target.value;
    $("#template-list").innerHTML = templateCards();
  }
  if (e.target.id === "global-search")
    $("#search-results").innerHTML = searchResults(e.target.value);
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    searchDialog();
  }
  if (e.key === "Escape") openMenu(false);
  if (
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.isComposing &&
    e.target.id === "prompt" &&
    (settingValue("sendKey") === "modifier"
      ? e.ctrlKey || e.metaKey
      : !e.ctrlKey &&
        !e.metaKey &&
        matchMedia("(hover:hover) and (pointer:fine)").matches)
  ) {
    e.preventDefault();
    void submit().catch(failure);
  }
});
$("#audio-upload").addEventListener("change", (e) => {
  const f = e.target.files?.[0];
  e.target.value = "";
  if (f) void transcribe(f);
});
$("#file").addEventListener("change", async (e) => {
  const f = e.target.files?.[0];
  e.target.value = "";
  if (!f) return;
  if (
    f.size > 48 * 1024 ||
    !/\.(txt|md|csv|json|js|ts|py|html|css|log)$/i.test(f.name)
  ) {
    notice("Escolha um arquivo de texto de até 48 KB.");
    return;
  }
  try {
    const text = await f.text();
    if (text.includes("\u0000")) throw new Error();
    attachment = { name: f.name, text };
    $("#attached").innerHTML = fileChip();
    $("#prompt")?.focus();
  } catch {
    notice("Não foi possível ler o arquivo como texto.");
  }
});
modal.addEventListener("click", (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      dismiss();
  }
});
modal.addEventListener("close", () => {
  closeVoice();
  dictation?.abort();
  dictation = null;
  voiceCycle++;
  if (!authBusy) authPurpose = "";
  resumeSend = false;
});
$("#scrim").onclick = () => openMenu(false);
window.addEventListener("hashchange", readRoute);
matchMedia("(max-width:735px)").addEventListener("change", () =>
  openMenu(false),
);
window.addEventListener("online", () => {
  header();
  render();
  void db.sync().catch(() => {});
});
window.addEventListener("offline", render);
reduced.addEventListener("change", render);
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e;
});
window.addEventListener("appinstalled", () => {
  installEvent = null;
  notice("Revolutx instalado.");
});
window.addEventListener("rx-sync", (e) => {
  syncState = e.detail;
  side();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && user && !job)
    void db
      .sync()
      .then(() => {
        if (
          !modal.open &&
          !$("#prompt:focus") &&
          !document.activeElement?.matches("input,textarea")
        )
          render();
      })
      .catch(() => {});
});
async function init() {
  const discovering = discoverWorker();
  await db.useScope("guest");
  mode = settingValue("defaultMode");
  if (!safeStorage.get("rx-session")) launchIntro();
  void discovering.then(() => {
    if (hasPlanBackend() && !job && !$("#prompt:focus")) render();
  });
  readRoute();
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  if (safeStorage.get("rx-session")) {
    try {
      const p = await sdk();
      if (p.auth.isSignedIn()) {
        await switchUser(await p.auth.getUser());
        readRoute();
      } else safeStorage.del("rx-session");
    } catch {
      if (!navigator.onLine) {
        try {
          const saved = JSON.parse(safeStorage.get("rx-account") || "null");
          if (saved?.uuid || saved?.username) {
            user = saved;
            await db.useScope("user-" + (saved.uuid || saved.username));
            syncState = "pending";
            draftKey = "";
            readRoute();
          }
        } catch {}
      }
      notice(
        "O serviço de conta está offline. Os dados disponíveis ficam neste dispositivo.",
      );
    }
    if (!cid) mode = settingValue("defaultMode");
    launchIntro();
  }
}
init().catch(() => {
  main.innerHTML =
    '<div class="page-head"><h1>Armazenamento indisponível</h1><p>Para guardar suas conversas, abra o Revolutx em uma aba que permita o armazenamento do site.</p></div>';
});
