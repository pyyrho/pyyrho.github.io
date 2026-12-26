import { toneLabels, toneInstruction } from "./response-options.js";
import { pref } from "./store.js";
import { currentTier } from "./profile.js";
import { availableTheme, premiumTheme, isPaid } from "./plan-catalog.js";
import { esc, icon } from "./icons.js";

export const defaults = {
  theme: "system",
  accent: "indigo",
  font: "normal",
  density: "comfortable",
  width: "standard",
  tone: "adaptive",
  format: "natural",
  detail: "balanced",
  defaultMode: "geral",
  opening: "always",
  landing: "inicio",
  sendKey: "enter",
  autoScroll: "yes",
  recent: "yes",
  name: "",
  instructions: "",
};
const choices = {
  theme: { system: "Sistema", light: "Claro", dark: "Escuro", galaxy: "Galáxia", cyan: "Ciano", navy: "Oceano" },
  accent: {
    indigo: "Índigo",
    titanium: "Titânio",
    amber: "Âmbar",
    sage: "Sálvia",
    amethyst: "Ametista",
  },
  font: { normal: "Padrão", large: "Grande", larger: "Maior" },
  density: { comfortable: "Confortável", compact: "Compacta" },
  width: { standard: "Padrão", wide: "Ampla" },
  format: { natural: "Natural", prose: "Texto corrido", structured: "Tópicos" },
  tone: toneLabels,
  detail: { balanced: "Equilibrada", short: "Breve", detailed: "Detalhada" },
  defaultMode: {
    geral: "Geral",
    escrita: "Escrita",
    codigo: "Código",
    analise: "Análise",
  },
  landing: {
    inicio: "Visão geral",
    nova: "Nova conversa",
    conversas: "Histórico",
    mais: "Mais",
    biblioteca: "Biblioteca",
  },
  opening: {
    always: "Toda abertura",
    session: "Uma vez por sessão",
    never: "Desativada",
  },
  sendKey: { enter: "Enter", modifier: "Ctrl ou Cmd + Enter" },
  autoScroll: { yes: "Ativada", no: "Desativada" },
  recent: { yes: "Mostrar", no: "Ocultar" },
};
export const settingValue = (key) => pref(key, defaults[key]);
export const validChoice = (key, value) =>
  Object.hasOwn(choices, key) && Object.hasOwn(choices[key], value);
const system = matchMedia("(prefers-color-scheme: light)");
export function applyPreferences() {
  const root = document.documentElement;
  const selected = settingValue("theme");
  // Keep a synced choice intact until its owner's subscription is confirmed.
  const theme = validChoice("theme", selected) ? availableTheme(selected, currentTier()) : "system";
  const value = theme === "system" ? (system.matches ? "light" : "dark") : ["cyan","light"].includes(theme) ? "light" : "dark";
  if (root.dataset.palette !== theme) root.dataset.palette = theme;
  if (root.dataset.theme !== value) root.dataset.theme = value;
  for (const key of ["accent", "density", "width", "font"]) {
    const next = settingValue(key);
    if (root.dataset[key] !== next) root.dataset[key] = next;
  }
  const opening = settingValue("opening");
  if (root.dataset.opening !== opening) root.dataset.opening = opening;
  const color = ({galaxy:"#100f24",cyan:"#effcfd",navy:"#071528"})[theme] || (value === "light" ? "#ffffff" : "#000000");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta.content !== color) meta.content = color;
  try {
    const appearance = JSON.stringify({
        theme,
        opening,
        motion: pref("motion", true),
        accent: root.dataset.accent,
        font: root.dataset.font,
      });
    if (localStorage.getItem("rx-appearance") !== appearance)
      localStorage.setItem("rx-appearance",appearance);
  } catch {}
}
system.addEventListener("change", applyPreferences);
export function writingPreferences() {
  const detail = {
    balanced: "Ajuste o tamanho à pergunta.",
    short: "Prefira respostas breves.",
    detailed: "Desenvolva a resposta em profundidade.",
  };
  return [
    toneInstruction(settingValue("tone")),
    detail[settingValue("detail")],
    settingValue("name") && "Nome preferido: " + settingValue("name"),
    settingValue("instructions") &&
      "Instruções pessoais: " + settingValue("instructions"),
  ]
    .filter(Boolean)
    .join("\n");
}
const tabs = {
  aparencia: [
    "Aparência",
    "Seu estúdio, do seu jeito.",
    "Escolha a luz, o acabamento e o ritmo de leitura.",
  ],
  conversa: [
    "Conversa",
    "Uma voz mais sua.",
    "Ajuste como o RevolutX se dirige a você e desenvolve suas respostas.",
  ],
  mascotes: ["Mascotes", "Seu mascote", "Escolha quem acompanha você na abertura e durante as respostas."],
  comportamento: [
    "Comportamento",
    "No seu ritmo.",
    "Decida o que acontece ao abrir o estúdio, escrever e navegar.",
  ],
};
const group = (title, content) =>
  '<section class="prefs-group"><h2>' +
  title +
  "</h2>" +
  content +
  "</section>";
function row(key, title, hint, style = "") {
  const selected = key === "theme" ? availableTheme(settingValue(key), currentTier()) : settingValue(key);
  const opts = Object.entries(choices[key])
    .map(([value, label]) => {
      const locked = key === "theme" && premiumTheme(value) && !isPaid(currentTier());
      const preview =
        key === "theme"
          ? '<span class="sample ' +
            value +
            '" aria-hidden="true"><i></i><b></b><em></em></span>'
          : "";
      const dot =
        key === "accent"
          ? '<i class="swatch ' + value + '" aria-hidden="true"></i>'
          : "";
      return (
        '<button type="button" class="pref-choice" data-act="set-pref" data-id="' +
        key +
        "/" +
        value +
        '" aria-pressed="' +
        (selected === value) +
        '">' +
        preview +
        (locked ? '<span class="theme-lock">' + icon("lock", 12) + ' Prisma+</span>' : "") +
        "<span>" +
        dot +
        label +
        "</span></button>"
      );
    })
    .join("");
  return (
    '<div class="pref-row ' +
    style +
    '"><div><h3>' +
    title +
    "</h3><p>" +
    hint +
    '</p></div><div class="pref-options" role="group" aria-label="' +
    title +
    '">' +
    opts +
    "</div></div>"
  );
}
export function preferencesPage(section, motion, mascots) {
  const key = Object.hasOwn(tabs, section) ? section : "aparencia";
  const [label, title, hint] = tabs[key];
  const nav = Object.entries(tabs)
    .map(
      ([id, [name]]) =>
        '<a href="#personalizacao/' +
        id +
        '"' +
        (id === key ? ' aria-current="page"' : "") +
        ">" +
        name +
        "</a>",
    )
    .join("");
  let panels;
  if (key === "aparencia")
    panels =
      group(
        "Tema e acabamento",
        row(
          "theme",
          "Tema",
          "Sistema acompanha o aparelho. Galáxia, Ciano e Oceano estão incluídos no Prisma e no Ápice.",
          "themes",
        ) +
          row(
            "accent",
            "Cor de destaque",
            "Aplicada aos controles e às seleções.",
          ),
      ) +
      group(
        "Leitura",
        row("font", "Tamanho do texto", "Ajusta a leitura em todo o estúdio.") +
          row("density", "Densidade", "Escolha o espaço entre os itens.") +
          row(
            "width",
            "Largura da conversa",
            "Define a área de leitura em telas grandes.",
          ),
      );
  else if (key === "mascotes") panels = mascots();
  else if (key === "conversa")
    panels =
      group(
        "Estilo das respostas",
        row(
          "format",
          "Organização",
          "No modo natural, as respostas usam parágrafos curtos e listas só quando ajudam.",
        ) +
          row("tone", "Tom", "Orienta a linguagem usada na conversa.") +
          row("detail", "Extensão", "Define o nível de detalhe preferido.") +
          row(
            "defaultMode",
            "Modo inicial",
            "Aplicado quando você abre uma nova conversa.",
          ),
      ) +
      group(
        "Instruções pessoais",
        '<form id="voice-profile" class="stack"><label class="field">Como a IA deve chamar você?<input name="name" maxlength="60" autocomplete="off" value="' +
          esc(settingValue("name")) +
          '"></label><label class="field">O que a IA deve considerar?<textarea name="instructions" rows="3" maxlength="1600" placeholder="Por exemplo, explique os conceitos com exemplos práticos.">' +
          esc(settingValue("instructions")) +
          '</textarea></label><p>Essas instruções acompanham os próximos pedidos ao motor escolhido.</p><button class="primary">Salvar instruções</button></form>',
      );
  else
    panels =
      group(
        "Abertura e movimento",
        row(
          "landing",
          "Página inicial",
          "Escolha o destino ao entrar pelo ícone do aplicativo.",
        ) +
          row(
            "opening",
            "Abertura da marca",
            "Escolha quando exibir a animação do RevolutX.",
          ) +
          '<div class="pref-row"><div><h3>Animações</h3><p>O ajuste de movimento reduzido do aparelho tem prioridade.</p></div><div class="pref-options"><button class="subbutton" data-act="motion" role="switch" aria-checked="' +
          motion +
          '">' +
          (motion ? "Ativadas" : "Desativadas") +
          '</button><button class="outline" data-act="replay-intro">' +
          icon("play", 14) +
          " Rever abertura</button></div></div>",
      ) +
      group(
        "Navegação e envio",
        row(
          "sendKey",
          "Tecla de envio",
          "No telefone, o botão de envio mantém o teclado disponível.",
        ) +
          row(
            "autoScroll",
            "Rolagem automática",
            "Acompanhe a resposta enquanto ela é escrita.",
          ) +
          row(
            "recent",
            "Conversas recentes",
            "Controle a exibição dos títulos no menu lateral.",
          ),
      );
  return (
    '<div class="section-heading"><a class="section-back" href="#ajustes" aria-label="Voltar aos ajustes">' +
    icon("back") + '</a><h1>Personalização</h1></div><nav class="prefs-nav" aria-label="Áreas de personalização">' +
    nav +
    '</nav><div class="pref-panels" id="prefs-' + key + '" aria-label="' +
    label +
    '">' +
    panels +
    "</div>"
  );
}
