// A small, closed catalog. A reply can supply data, never DOM, code or actions.
import { esc, icon } from "./icons.js";
import { chartSpec, chartView, chartText, activateCharts } from "./plots.js";
import { stepsSpec, stepsView, stepText, activateSteps } from "./visual-kit.js";
import {
  toolSpec,
  toolView,
  toolText,
  types,
  activateTools,
} from "./response-tools.js";
import { declinesVisuals, trustedUrl } from "./research.js";
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
const fmt = (n) => number.format(Math.abs(n) < 0.00005 ? 0 : n);
const finite = (v, limit = 1e9) => Number.isFinite(v) && Math.abs(v) <= limit;
const label = (v, n = 86) =>
  typeof v === "string" &&
  v.trim() &&
  v.length <= n &&
  !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(v);
const isList = (x, min, max) =>
  Array.isArray(x) && x.length >= min && x.length <= max;
export function specFrom(data, allowPanel = true) {
  if (typeof data !== "string" || data.length > 18000) return;
  let o;
  try {
    o = JSON.parse(data);
  } catch {
    return;
  }
  if (!o || !label(o.title)) return;
  const { type, title } = o;
  if (typeof type !== "string") return;
  if (type === "chart") return chartSpec(o);
  if (type === "diagram" || type === "guide") return stepsSpec(o);
  if (type === "panel") {
    if (!allowPanel || !isList(o.blocks, 2, 3)) return;
    try {
      const blocks = o.blocks.map((b) => specFrom(JSON.stringify(b), false));
      if (blocks.every(Boolean)) return { type, title, blocks };
    } catch {
      return;
    }
    return;
  }
  if (Object.hasOwn(types, type)) return toolSpec(o);
  if (
    type === "cost" &&
    finite(o.price, 1e6) &&
    o.price >= 0 &&
    Number.isInteger(o.max) &&
    o.max > 0 &&
    o.max <= 1e6 &&
    Number.isInteger(o.quantity) &&
    o.quantity >= 0 &&
    o.quantity <= o.max &&
    finite(o.fixed ?? 0, 1e9) &&
    (o.fixed ?? 0) >= 0
  ) {
    return {
      type,
      title,
      price: o.price,
      quantity: o.quantity,
      max: o.max,
      fixed: o.fixed ?? 0,
      unit: label(o.unit, 12) ? o.unit : "R$",
    };
  }
  if (type === "curve") {
    const coefficients = (p) =>
      p &&
      [p.a, p.b, p.c].every(
        (n) =>
          finite(n, 1000) && Math.abs(n * 100 - Math.round(n * 100)) < 1e-8,
      )
        ? { a: p.a, b: p.b, c: p.c }
        : null;
    const main = coefficients(o);
    const compare = coefficients(o.compare);
    if (!main || (o.compare !== undefined && !compare)) return;
    return { type, title, ...main, ...(compare ? { compare } : {}) };
  }
  if (
    type === "study" &&
    isList(o.items, 1, 5) &&
    o.items.every(
      (item) =>
        item &&
        label(item.question, 200) &&
        isList(item.options, 2, 5) &&
        item.options.every((option) => label(option, 110)) &&
        new Set(item.options.map((x) => x.trim().toLowerCase())).size ===
          item.options.length &&
        Number.isInteger(item.answer) &&
        item.answer >= 1 &&
        item.answer <= item.options.length &&
        label(item.why, 260),
    )
  ) {
    return {
      type,
      title,
      items: o.items.map(({ question, options, answer, why }) => ({
        question,
        options,
        answer,
        why,
      })),
    };
  }
  if (
    (type === "flow" || type === "cards") &&
    isList(o.items, 2, 8) &&
    o.items.every((it) => it && label(it.name, 62) && label(it.detail, 270))
  ) {
    return {
      type,
      title,
      items: o.items.map((it) => ({
        name: it.name,
        detail: it.detail,
        source:
          Number.isInteger(it.source) && it.source >= 1 && it.source <= 10
            ? it.source
            : 0,
      })),
    };
  }
}
const kinds = {
  ...types,
  diagram: "Diagrama",
  guide: "Guia ilustrado",
  study: "Estudo",
  chart: "Comparação",
  curve: "Função",
  cost: "Simulador",
  flow: "Etapas",
  cards: "Em destaque",
};
const amount = (n, unit) =>
  ["R$", "US$", "€", "$", "USD", "BRL"].includes(unit)
    ? unit +
      " " +
      n.toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      })
    : fmt(n) + (unit ? " " + unit : "");
const slider = (name, start, end, value, step = 1) =>
  `<input aria-label="${esc(name)}" type="range" min="${start}" max="${end}" value="${value}" step="${step}">`;
const polynomial = (o, x) => o.a * x * x + o.b * x + o.c;
function equation(o, name = "f") {
  const content = [o.a, o.b, o.c]
    .map((n, i) => {
      if (!n) return "";
      return (
        (n < 0 ? "−" : "+") +
        (Math.abs(n) === 1 && i < 2 ? "" : fmt(Math.abs(n))) +
        ["x²", "x", ""][i]
      );
    })
    .filter(Boolean)
    .join(" ")
    .replace(/^\+/, "")
    .replace(/ ([+−])/g, " $1 ");
  return (
    name +
    "(x) = " +
    (content || "0") +
    (o.compare ? " · " + equation(o.compare, "g") : "")
  );
}
function geometry(values) {
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values);
  const x = (i) => 12 + (296 * i) / 200;
  const y = (v) => 12 + 108 * (1 - (v - min) / (max - min || 1));
  return { x, y };
}
function graph(values, idx, other) {
  const { x, y } = geometry(other ? values.concat(other) : values);
  const line = (points, secondary) => `<g class="vk-c${secondary ? 1 : 0}">
    <polyline fill="none" points="${points.map((v, i) => x(i) + "," + y(v)).join(" ")}" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.35" ${secondary ? 'stroke-dasharray="5 4"' : ""}/>
    <circle cx="${x(idx)}" cy="${y(points[idx])}" r="4.6" fill="currentColor" stroke="var(--surface)" stroke-width="2"/></g>`;
  const chart = line(values, false) + (other ? line(other, true) : "");
  return `<svg viewBox="0 0 320 132" class="rx-plot" aria-hidden="true"><path stroke="var(--line)" d="M2 12H318M2 39H318M2 66H318M2 93H318M2 120H318"/><path stroke="var(--muted)" opacity=".65" d="M2 ${y(0)}H318M160 4V128"/>${chart}<path d="M${x(idx)} 5V127" stroke="currentColor" stroke-dasharray="3 4"/></svg>`;
}
function readout(o, v, span = 10) {
  if (o.type === "cost")
    return `<div class="rx-metric"><span>${fmt(v)} × ${esc(amount(o.price, o.unit))}${o.fixed ? " + " + esc(amount(o.fixed, o.unit)) : ""}</span><b>${esc(amount(o.price * v + o.fixed, o.unit))}</b></div>`;
  const sample = (p) =>
    Array.from({ length: 201 }, (_, i) =>
      polynomial(p, ((i - 100) * span) / 100),
    );
  const values = sample(o),
    other = o.compare && sample(o.compare);
  const i = Math.round((v * 100) / span) + 100;
  return (
    `<div class="rx-metric"><span>x = ${fmt(v)}</span><b class="vk-c0">f(x) = ${fmt(values[i])}</b>${other ? `<b class="vk-c1">g(x) = ${fmt(other[i])}</b>` : ""}</div>` +
    graph(values, i, other)
  );
}
export function summary(o, urls) {
  if (o.type === "panel")
    return o.blocks.map((b) => b.title + "\n" + summary(b, urls)).join("\n\n");
  if (o.type === "chart") return chartText(o);
  if (o.type === "diagram" || o.type === "guide") return stepText(o);
  if (Object.hasOwn(types, o.type)) return toolText(o, urls);
  if (o.type === "study")
    return o.items
      .map(
        (it, i) =>
          i +
          1 +
          ". " +
          it.question +
          "\n" +
          it.options.map((v, j) => j + 1 + ") " + v).join("\n") +
          "\nResposta " +
          it.answer +
          ". " +
          it.why,
      )
      .join("\n\n");
  if (o.type === "curve") return equation(o);
  if (o.type === "cost")
    return (
      fmt(o.quantity) +
      " × " +
      amount(o.price, o.unit) +
      (o.fixed ? " + " + amount(o.fixed, o.unit) : "") +
      " = " +
      amount(o.quantity * o.price + o.fixed, o.unit)
    );
  return o.items.map((t) => t.name + " · " + t.detail).join("\n");
}
function curveFacts(o) {
  if (o.a === 0)
    return o.b === 0
      ? "Função constante"
      : "Função afim · " + (o.b > 0 ? "crescente" : "decrescente");
  const delta =
    Math.round(o.b * 100) ** 2 -
    4 * Math.round(o.a * 100) * Math.round(o.c * 100);
  return (
    "Δ = " +
    fmt(delta / 10000) +
    " · " +
    (o.a > 0 ? "Concavidade para cima" : "Concavidade para baixo") +
    " · " +
    (delta > 0
      ? "2 raízes reais"
      : delta < 0
        ? "Sem raízes reais"
        : "1 raiz real dupla")
  );
}
function adjustCurve(o) {
  return (
    '<details class="rx-coeff"><summary>Ajustar a, b e c de f</summary>' +
    ["a", "b", "c"]
      .map((k) => {
        const lim = Math.max(5, Math.ceil(Math.abs(o[k]) * 1.5));
        return (
          '<label data-coeff="' +
          k +
          '"><b>' +
          k +
          "</b>" +
          slider("Coeficiente " + k, -lim, lim, o[k], 0.01) +
          "<output>" +
          fmt(o[k]) +
          "</output></label>"
        );
      })
      .join("") +
    '<div class="rx-facts">' +
    curveFacts(o) +
    '</div><button type="button" data-restore-curve>Restaurar valores</button></details>'
  );
}
function updateCurve(parent, o) {
  const x = parent.querySelector("input");
  for (const label of parent.querySelectorAll("[data-coeff]")) {
    const k = label.dataset.coeff;
    if (!["a", "b", "c"].includes(k)) return;
    o[k] = label.querySelector("input").valueAsNumber;
    label.querySelector("output").textContent = fmt(o[k]);
  }
  parent.querySelector(".rx-scale").textContent = equation(o);
  parent.querySelector(".rx-facts").textContent = curveFacts(o);
  parent.querySelector(".rx-readout").innerHTML = readout(
    o,
    x.valueAsNumber,
    Number(parent.querySelector("[data-span]").value),
  );
}
function study(o, queue = o.items.map((_, i) => i), missed = []) {
  if (!queue.length) {
    return (
      '<div class="rx-study-end" role="status"><b>' +
      (o.items.length - missed.length) +
      " de " +
      o.items.length +
      " acertos</b><p>" +
      (missed.length
        ? "Revise apenas as questões que errou."
        : "Você acertou todas as questões.") +
      "</p></div>" +
      (missed.length
        ? '<button type="button" data-quiz="review" data-errors="' +
          missed.join(",") +
          '">Revisar erros</button>'
        : "") +
      '<button type="button" data-quiz="restart">Recomeçar</button>'
    );
  }
  const it = o.items[queue[0]];
  return (
    '<div class="rx-lesson" data-queue="' +
    queue.join(",") +
    '" data-errors="' +
    missed.join(",") +
    '"><small>Questão ' +
    (queue[0] + 1) +
    " de " +
    o.items.length +
    '</small><p tabindex="-1">' +
    esc(it.question) +
    "</p>" +
    it.options
      .map(
        (op, i) =>
          '<button type="button" data-quiz="pick" data-choice="' +
          (i + 1) +
          '">' +
          esc(op) +
          "</button>",
      )
      .join("") +
    '<div role="status" class="rx-feedback"></div><button type="button" data-quiz="next" hidden>' +
    (queue.length === 1 ? "Ver resultado" : "Próxima questão") +
    "</button></div>"
  );
}
function studyClick(button) {
  const box = button.closest(".rx-study");
  const o = box && specFrom(box.closest(".rx-widget").dataset.rxView);
  if (o?.type !== "study") return;
  const action = button.dataset.quiz;
  const lesson = box.querySelector(".rx-lesson");
  const indices = (s) =>
    s
      ? s
          .split(",")
          .map(Number)
          .filter((i) => Number.isInteger(i) && o.items[i])
      : [];
  if (action === "restart") box.innerHTML = study(o);
  else if (action === "review")
    box.innerHTML = study(o, indices(button.dataset.errors));
  else if (lesson) {
    const queue = indices(lesson.dataset.queue),
      missed = indices(lesson.dataset.errors);
    const it = o.items[queue[0]];
    if (!it) return;
    const next = lesson.querySelector('[data-quiz="next"]');
    if (action === "pick" && next.hidden) {
      const correct = Number(button.dataset.choice) === it.answer;
      if (!correct) missed.push(queue[0]);
      lesson.dataset.errors = missed.join(",");
      for (const el of lesson.querySelectorAll("[data-choice]")) {
        el.disabled = true;
        if (Number(el.dataset.choice) === it.answer)
          el.classList.add("rx-right");
        else if (button === el) el.classList.add("rx-wrong");
      }
      lesson.querySelector(".rx-feedback").textContent =
        (correct
          ? "Acertou. "
          : "Resposta correta — " + it.options[it.answer - 1] + ". ") + it.why;
      next.hidden = false;
      next.focus({ preventScroll: true });
      return;
    }
    if (action !== "next" || next.hidden) return;
    box.innerHTML = study(o, queue.slice(1), missed);
  }
  box.querySelector("p[tabindex],button")?.focus({ preventScroll: true });
}
function renderParts(o, urls) {
  if (o.type === "panel")
    return (
      '<div class="vk-panel">' +
      o.blocks
        .map(
          (b, i) =>
            `<details${i ? "" : " open"}><summary>${esc(b.title)}</summary>${widget(b, urls)}</details>`,
        )
        .join("") +
      "</div>"
    );
  if (o.type === "chart") return chartView(o);
  if (o.type === "diagram" || o.type === "guide") return stepsView(o, urls);
  if (Object.hasOwn(types, o.type)) return toolView(o, urls);
  if (o.type === "study") return '<div class="rx-study">' + study(o) + "</div>";
  if (o.type === "flow" || o.type === "cards") {
    const cards = o.type === "cards";
    return (
      `<div class="${cards ? "rx-deck" : "rx-timeline"}">` +
      o.items
        .map((it, i) => {
          const url = trustedUrl(urls[it.source - 1]);
          return `<section><small>${String(i + 1).padStart(2, "0")}</small><div><b>${esc(it.name)}</b><div>${esc(it.detail)}</div>${url ? '<a target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + esc(new URL(url).hostname) + " ↗</a>" : ""}</div></section>`;
        })
        .join("") +
      "</div>" +
      (cards
        ? `<div class="rx-flip"><button type="button" data-slide="-1" aria-label="Cartão anterior">‹</button><span>1 / ${o.items.length}</span><button type="button" data-slide="1" aria-label="Próximo cartão">›</button></div>`
        : "")
    );
  }
  const curve = o.type === "curve";
  const v = curve ? 1 : o.quantity;
  const min = curve ? -10 : 0,
    max = curve ? 10 : o.max;
  const caption = curve ? equation(o) : "Quantidade";
  return (
    `<div class="rx-scale">${esc(caption)}</div><div class="rx-readout" aria-live="polite">${readout(o, v)}</div>${slider(curve ? "Valor de x" : caption, min, max, v, curve ? 0.1 : 1)}<div class="rx-extremes"><span>${fmt(min)}</span><span>${fmt(max)}</span></div>` +
    (curve
      ? '<label class="vk-zoom">Intervalo de x <select data-span><option value="2">±2</option><option value="5">±5</option><option selected value="10">±10</option><option value="20">±20</option></select></label>' +
        adjustCurve(o)
      : "")
  );
}
export function widget(o, urls = []) {
  return `<section class="rx-widget" data-rx-view="${esc(JSON.stringify(o))}" aria-label="${esc(o.title)}"><div class="rx-kicker">${icon(o.type === "cost" ? "sliders" : "layers", 15)} ${kinds[o.type]}</div><div class="rx-visual-title">${esc(o.title)}</div>${renderParts(o, urls)}</section>`;
}
export function plainWidgets(root, urls = []) {
  for (const element of root.querySelectorAll("[data-rx-view]")) {
    const o = specFrom(element.dataset.rxView);
    element.replaceWith(o ? o.title + "\n" + summary(o, urls) + "\n" : "");
  }
}
function scaleCurve(select, reset = false) {
  const box = select.closest(".rx-widget"),
    x = box.querySelector("input");
  if (reset) select.value = "10";
  const span = Number(select.value);
  const value = reset ? 1 : x.valueAsNumber;
  x.min = -span;
  x.max = span;
  x.step = span / 100;
  x.value = value;
  box.querySelector(".rx-extremes").innerHTML =
    `<span>−${span}</span><span>${span}</span>`;
  updateCurve(box, specFrom(box.dataset.rxView));
}
export function activateWidgets(doc) {
  activateCharts(doc, specFrom);
  activateSteps(doc);
  activateTools(doc, specFrom);
  doc.addEventListener("change", ({ target }) => {
    if (target.matches("[data-span]")) scaleCurve(target);
  });
  doc.addEventListener("input", ({ target }) => {
    if (!target.matches(".rx-widget input[type=range]")) return;
    const parent = target.closest(".rx-widget"),
      o = specFrom(parent.dataset.rxView);
    const v = target.valueAsNumber;
    if (
      !o ||
      !Number.isFinite(v) ||
      v < Number(target.min) ||
      v > Number(target.max)
    )
      return;
    if (o.type === "curve") return updateCurve(parent, o);
    if (o.type === "cost")
      parent.querySelector(".rx-readout").innerHTML = readout(o, v);
  });
  doc.addEventListener("click", ({ target }) => {
    const plot = target.closest(".rx-readout .rx-plot");
    if (plot) {
      const box = plot.closest(".rx-widget");
      const x = box.querySelector("input"),
        rect = plot.getBoundingClientRect();
      x.value =
        ((((target.clientX - rect.left) / rect.width) * 320 - 160) / 148) *
        Number(x.max);
      return updateCurve(box, specFrom(box.dataset.rxView));
    }
    const quiz = target.closest(".rx-study button[data-quiz]");
    if (quiz) return studyClick(quiz);
    const restore = target.closest(".rx-widget [data-restore-curve]");
    if (restore) {
      const box = restore.closest(".rx-widget");
      const curve = specFrom(box.dataset.rxView);
      if (curve?.type !== "curve") return;
      for (const input of box.querySelectorAll("input"))
        input.value = input.defaultValue;
      return scaleCurve(box.querySelector("[data-span]"), true);
    }
    const b = target.closest(".rx-flip button");
    if (!b) return;
    const deck = b.closest(".rx-widget").querySelector(".rx-deck");
    const step = deck.children[1].offsetLeft - deck.children[0].offsetLeft;
    if (step)
      deck.scrollLeft =
        ((Math.round(deck.scrollLeft / step) +
          Number(b.dataset.slide) +
          deck.children.length) %
          deck.children.length) *
        step;
  });
  doc.addEventListener(
    "scroll",
    ({ target }) => {
      if (!target.matches?.(".rx-deck")) return;
      const step =
        target.children[1].offsetLeft - target.children[0].offsetLeft;
      if (step)
        target.nextElementSibling.querySelector("span").textContent =
          1 +
          Math.round(target.scrollLeft / step) +
          " / " +
          target.children.length;
    },
    true,
  );
}
// This hint is sent by capable clients only, never for code, a file or a project.
export function visualHint(question) {
  const q = question
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (
    q.length > 3000 ||
    declinesVisuals(q) ||
    /\b(?:json|javascript|html|css|python|java|react|sql|api|codigo|programa|script|so texto|apenas texto|sem grafico|sem tabela|sem imagem|sem formatacao)\b/.test(
      q,
    )
  )
    return "";
  if (
    /\b(?:quiz(?: interativo)?|modo (?:de )?estudo|me teste|teste (?:os )?meus conhecimentos|questoes de multipla escolha|me faca perguntas|me pergunte|perguntas interativas)\b/.test(
      q,
    ) &&
    !/\b(?:sem (?:quiz|respostas|gabarito)|nao (?:mostre|revele|quero))\b/.test(
      q,
    )
  ) {
    return '\nModo de estudo. Quando houver tema suficiente, entregue um bloco de código rx-ui com JSON {"type":"study","title":"Tema","items":[{"question":"Enunciado","options":["A","B","C"],"answer":2,"why":"Explicação"}]}. Se pedirem uma pergunta por vez, gere só uma. Use de 1 a 5 questões do tema, de 2 a 5 alternativas distintas por questão, com uma única resposta correta. answer é a posição a partir de 1. Máximo de 200 caracteres por pergunta, 110 por opção e 260 por explicação. Confira o gabarito. Varie a posição correta. Texto puro. Não antecipe respostas fora do bloco. Se faltar tema, pergunte.';
  }
  let shape = "";
  const kind = [
    [
      "weather",
      /^(?:(?:qual|como) (?:e |esta |sera )?(?:o )?)?tempo em |\b(?:previsao do tempo|vai chover|temperaturas? (?:hoje|amanha|em)|clima em|tempo em [a-z]+ (?:hoje|amanha)|meteorologia)\b/,
      "name com horário local, value com temperatura em °C e detail com condição e data",
    ],
    [
      "sports",
      /\b(?:placar|classificacao (?:do|da)|resultados? (?:do|da|dos) (?:jogo|partida)|tabela do campeonato|brasileirao|jogos de hoje)\b/,
      "jogo, placar, horário ou time e pontos",
    ],
    [
      "finance",
      /\b(?:cotacao|cotacoes|bolsa de valores|historico d[aeo] (?:preco|acao|dolar)|ibovespa|preco do bitcoin|dolar hoje)\b/,
      "histórico cronológico de um ativo com name=data, value=cotação com unidade ou moeda e detail=ativo e variação",
    ],
    [
      "news",
      /\b(?:noticias|manchetes|ultimas novidades)\b/,
      "manchete, data e contexto",
    ],
    [
      "shopping",
      /\b(?:onde comprar|melhores precos|comparar precos|compare precos|vale a pena comprar|qual comprar|comparacao de produtos)\b/,
      "produto, preço, loja e diferencial",
    ],
  ].find(([, pattern]) => pattern.test(q));
  if (/\b(?:painel interativo|dashboard|painel com|painel de estudo)\b/.test(q))
    shape =
      '{"type":"panel","title":"Painel","blocks":[{"type":"chart","title":"Série","labels":["A","B"],"values":[2,4]},{"type":"flow","title":"Etapas","items":[{"name":"Um","detail":"Detalhe"},{"name":"Dois","detail":"Detalhe"}]}]} com 2 ou 3 blocos. Use chart, flow, cards, study (items com question, options e answer de 1 em diante e why), curve (a,b,c), elements ou simulator (model percent e values [base,variação percentual]). Cada bloco exige title';
  else if (
    /\b(?:tabela periodica|explorar (?:os )?elementos quimicos)\b/.test(q)
  )
    shape = '{"type":"elements","title":"Tabela periódica"}';
  else if (
    /\b(?:3d|sistema solar|orbita dos planetas|modelo molecular|molecula d[aeo] (?:agua|metano|co2))\b/.test(
      q,
    )
  )
    shape =
      '{"type":"scene","title":"Molécula","model":"water"} com model water (água), methane (metano), carbonDioxide (CO₂) ou solar (sistema solar). Para outra estrutura esquemática conhecida use model custom e points com até 24 esferas {"name":"Nó","xyz":[0,0,0],"size":1,"parent":0}, coordenadas -20 a 20, raio 0.1 a 4, parent 0 ou posição de uma esfera anterior a partir de 1';
  else if (
    /\b(?:fluxograma|organograma|diagrama|mapa (?:mental|conceitual)|arvore de decisao)\b/.test(
      q,
    )
  )
    shape =
      '{"type":"diagram","title":"Fluxo","items":[{"name":"Início","detail":"Contexto","parent":0},{"name":"Resultado","detail":"Motivo","parent":1,"edge":"Sim"}]} com 2 a 9 nós. parent é 0 só na raiz e posição de um nó anterior a partir de 1 nos demais. Bifurcações compartilham parent. edge opcional até 25 caracteres';
  else if (
    /\b(?:no mapa|mapa (?:de|da|do|com|interativo|mundi)|localize no globo)\b/.test(
      q,
    )
  )
    shape =
      '{"type":"map","title":"Lugares","points":[{"name":"Local","lat":0,"lon":0}]} apenas para 1 a 12 lugares públicos com coordenadas conhecidas em graus decimais, sem endereços pessoais. Mapa de referência mundial';
  else if (
    /\b(?:juros compostos|aporte mensal|variacao percentual|calculadora de porcentagem|simule (?:um )?(?:desconto|aumento)|movimento uniformemente variado|mruv|area (?:do|de um) retangulo)\b/.test(
      q,
    )
  )
    shape =
      '{"type":"simulator","title":"Juros compostos","model":"compound","values":[1000,10,5,0]} com values na ordem do modelo. compound [capital em reais, taxa efetiva anual em %, anos inteiros, aporte mensal final], percent [base,variação em % negativa para desconto], motion [velocidade inicial em m/s, aceleração em m/s², tempo em s], area [comprimento,largura em metros]. Indique claramente hipóteses e exemplos';
  else if (
    /\b(?:guia ilustrado|passo a passo ilustrado|onde (?:tocar|clicar|fica o botao)|como (?:instalar|configurar|ativar|desativar|acessar|habilitar|baixar|conectar|alterar|exportar|salvar|abrir|trocar))\b/.test(
      q,
    )
  )
    shape =
      '{"type":"guide","title":"Guia","items":[{"name":"Nome do controle","action":"tap","detail":"Onde encontrar e o que fazer"}]} de 2 a 6 passos de uma interface conhecida com action tap, search, toggle, open, type, save, move ou check. O desenho é ilustrativo. Nunca peça credenciais';
  else if (
    /\b(?:texto editavel|rascunho|bloco editavel|reescreva|redija|(?:escreva|escreve|crie|faca|monte|prepare) (?:um |uma |o |a )?(?:e-?mail|carta|mensagem|post|texto|convite|legenda|redacao))\b/.test(
      q,
    )
  )
    shape =
      '{"type":"writing","title":"Rascunho","text":"Conteúdo completo em texto puro"} sem duplicar o rascunho na introdução. Use escapes JSON para quebras de linha';
  else if (/\b(?:linha do tempo|cronologia|ordem cronologica)\b/.test(q))
    shape =
      '{"type":"timeline","title":"Cronologia","items":[{"name":"Evento","value":"Data","detail":"Explicação"}]} em ordem temporal, até 10 itens';
  else if (
    /\b(?:receita (?:de|do|da|para|culinaria)|modo de preparo|como cozinhar)\b/.test(
      q,
    )
  )
    shape =
      '{"type":"recipe","title":"Preparo","items":[{"name":"Etapa","value":"Tempo","detail":"Instrução"}]} com 1 a 10 etapas, ingredientes e quantidades antes do bloco';
  else if (kind)
    shape = `{"type":"${kind[0]}","title":"Resumo","items":[{"name":"Nome","value":"Valor","detail":"Contexto","source":1}]} para ${kind[2]}, 1 a 10 itens, SOMENTE se houver fontes consultadas nesta resposta. Cada item exige o índice real source e dados correspondentes datados. Sem fontes omita o bloco`;
  else if (
    /\b(?:parabola|grafico d[aeo] (?:funcao|equacao)|(?:compare|comparar) (?:as )?funcoes|funcao (?:quadratica|afim|linear|de (?:primeiro|segundo) grau)|f\(x\)|y\s*=)/.test(
      q,
    )
  )
    shape =
      '{"type":"curve","title":"Função","a":1,"b":0,"c":0} para f(x)=ax²+bx+c, só para funções quadráticas ou afins com coeficientes conhecidos, até duas casas e módulo até 1000. Para comparar uma segunda função g no mesmo gráfico, acrescente "compare":{"a":0,"b":1,"c":0} com os coeficientes de g. O intervalo inicial de x é de -10 a 10';
  else if (
    /\b(?:simulador|simular|simule|calculadora|quanto (?:custa|gastaria|ficaria|pagaria)|custo total|custo mensal|orcamento|por unidade)\b/.test(
      q,
    )
  )
    shape =
      '{"type":"cost","title":"Custo","price":2,"unit":"R$","quantity":5,"max":100,"fixed":0} para preço unitário, quantidade inteira ajustável entre 0 e max (até 1000000) e parcela fixa. Somente para totais lineares com dados conhecidos';
  else if (
    /\b(?:grafico|compare|comparar|comparacao|evolucao|crescimento|vendas|tabela|estatisticas|comparativo)\b/.test(
      q,
    )
  )
    shape =
      '{"type":"chart","title":"Comparação","style":"bar","labels":["A","B"],"series":[{"name":"Métrica","values":[1,2]}],"unit":"%"} para 1 a 3 séries com nomes distintos e 2 a 24 números por série, alinhados a labels, de mesma unidade, style bar ou line. Sem números comparáveis, use {"type":"cards","title":"Comparação","items":[{"name":"Item","detail":"Resumo","source":1}]}';
  else if (
    /\b(?:passo a passo|etapas|fluxo|processo de|linha do tempo|como funciona)\b/.test(
      q,
    )
  )
    shape =
      '{"type":"flow","title":"Etapas","items":[{"name":"Etapa","detail":"Descrição"}]}';
  else if (
    /\b(?:recomende|indicacoes|opcoes de|alternativas|vantagens e desvantagens|cartoes|carrossel)\b/.test(
      q,
    )
  )
    shape =
      '{"type":"cards","title":"Opções","items":[{"name":"Item","detail":"Descrição","source":1}]}';
  if (!shape) return "";
  return (
    "\nInterface desta conversa: depois da resposta direta, se for útil, acrescente um único bloco de código com a linguagem rx-ui contendo somente um JSON no formato " +
    shape +
    ". Título curto, name até 48 caracteres, detail até 250. Em flow e cards use 2 a 8 itens. Quando permitido, source indica o número da fonte realmente usada. Não inclua HTML, comandos executáveis ou URLs nos campos de interface. Substitua todos os dados de exemplo pelos reais. Não invente números, fatos ou referências. Se não for aplicável, use só texto."
  );
}
