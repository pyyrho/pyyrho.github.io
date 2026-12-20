// A small, closed catalog. A reply can supply data, never DOM, code or actions.
import { esc, icon } from "./icons.js";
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
export function specFrom(data) {
  if (typeof data !== "string" || data.length > 5200) return;
  let o;
  try {
    o = JSON.parse(data);
  } catch {
    return;
  }
  if (!o || !label(o.title)) return;
  const { type, title } = o;
  if (
    type === "chart" &&
    isList(o.labels, 2, 18) &&
    o.labels.every((s) => label(s, 52)) &&
    Array.isArray(o.values) &&
    o.values.length === o.labels.length &&
    o.values.every((v) => finite(v) && (v === 0 || Math.abs(v) >= 0.0001))
  ) {
    return {
      type,
      title,
      labels: o.labels,
      values: o.values,
      unit: label(o.unit, 15) ? o.unit : "",
      style: o.style === "line" ? "line" : "bar",
    };
  }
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
  if (
    type === "curve" &&
    [o.a, o.b, o.c].every(
      (n) => finite(n, 1000) && Math.abs(n * 100 - Math.round(n * 100)) < 1e-8,
    )
  ) {
    return { type, title, a: o.a, b: o.b, c: o.c };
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
function equation(o) {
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
  return "f(x) = " + (content || "0");
}
function geometry(values) {
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values);
  const x = (i) => 12 + (296 * i) / (values.length - 1);
  const y = (v) => 12 + 108 * (1 - (v - min) / (max - min || 1));
  return { x, y };
}
function graph(values, idx, style) {
  const { x, y } = geometry(values);
  const chart =
    style === "bar"
      ? values
          .map((v, i) => {
            const w = Math.min(18, 198 / values.length);
            return `<rect x="${x(i) - w / 2}" y="${Math.min(y(0), y(v))}" width="${w}" height="${Math.abs(y(0) - y(v))}" rx="2" fill="currentColor" opacity="${i === idx ? 1 : 0.46}"/>`;
          })
          .join("")
      : `<polyline fill="none" points="${values.map((v, i) => x(i) + "," + y(v)).join(" ")}" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.35"/>`;
  return `<svg viewBox="0 0 320 132" class="rx-plot" aria-hidden="true"><path stroke="var(--line)" d="M2 12H318M2 39H318M2 66H318M2 93H318M2 120H318"/><path stroke="var(--muted)" opacity=".65" d="M2 ${y(0)}H318${values.length === 201 ? "M160 4V128" : ""}"/>${chart}<path d="M${x(idx)} 5V127" stroke="currentColor" stroke-dasharray="3 4"/><circle cx="${x(idx)}" cy="${y(values[idx])}" r="4.6" fill="currentColor" stroke="var(--surface)" stroke-width="2"/></svg>`;
}
function readout(o, v) {
  if (o.type === "cost")
    return `<div class="rx-metric"><span>${fmt(v)} × ${esc(amount(o.price, o.unit))}${o.fixed ? " + " + esc(amount(o.fixed, o.unit)) : ""}</span><b>${esc(amount(o.price * v + o.fixed, o.unit))}</b></div>`;
  const curve = o.type === "curve";
  const values = curve
    ? Array.from({ length: 201 }, (_, i) => polynomial(o, (i - 100) / 10))
    : o.values;
  const i = curve ? Math.round(v * 10) + 100 : v;
  const text = curve ? "x = " + fmt(v) : o.labels[i];
  return (
    `<div class="rx-metric"><span>${esc(text)}</span><b>${curve ? "f(x) = " + fmt(values[i]) : esc(amount(values[i], o.unit))}</b></div>` +
    graph(values, i, o.style)
  );
}
function summary(o) {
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
  if (o.type === "chart")
    return o.labels
      .map((s, i) => s + " · " + amount(o.values[i], o.unit))
      .join("\n");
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
    '<details class="rx-coeff"><summary>Ajustar a, b e c</summary>' +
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
  parent.querySelector(".rx-readout").innerHTML = readout(o, x.valueAsNumber);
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
  if (o.type === "study") return '<div class="rx-study">' + study(o) + "</div>";
  if (o.type === "flow" || o.type === "cards") {
    const cards = o.type === "cards";
    return (
      `<div class="${cards ? "rx-deck" : "rx-timeline"}">` +
      o.items
        .map((it, i) => {
          const url = urls[it.source - 1];
          return `<section><small>${String(i + 1).padStart(2, "0")}</small><div><b>${esc(it.name)}</b><div>${esc(it.detail)}</div>${url ? '<a target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + esc(new URL(url).hostname) + " ↗</a>" : ""}</div></section>`;
        })
        .join("") +
      "</div>" +
      (cards
        ? `<div class="rx-flip"><button type="button" data-slide="-1" aria-label="Cartão anterior">‹</button><span>1 / ${o.items.length}</span><button type="button" data-slide="1" aria-label="Próximo cartão">›</button></div>`
        : "")
    );
  }
  const chart = o.type === "chart",
    curve = o.type === "curve";
  const v = curve ? 1 : chart ? o.values.length - 1 : o.quantity;
  const min = curve ? -10 : 0,
    max = curve ? 10 : chart ? v : o.max;
  const caption = curve
    ? equation(o)
    : chart
      ? "Percorrer dados"
      : "Quantidade";
  return (
    `<div class="rx-scale">${esc(caption)}</div><div class="rx-readout" aria-live="polite">${readout(o, v)}</div>${slider(curve ? "Valor de x" : caption, min, max, v, curve ? 0.1 : 1)}<div class="rx-extremes"><span>${esc(chart ? o.labels[0] : fmt(min))}</span><span>${esc(chart ? o.labels[max] : fmt(max))}</span></div>` +
    (curve ? adjustCurve(o) : "") +
    (chart
      ? `<details><summary>Ver dados</summary>${o.labels.map((s, i) => `<div class="rx-value"><span>${esc(s)}</span><b>${esc(amount(o.values[i], o.unit))}</b></div>`).join("")}</details>`
      : "")
  );
}
export function widget(o, urls = []) {
  return `<section class="rx-widget" data-rx-view="${esc(JSON.stringify(o))}" aria-label="${esc(o.title)}"><div class="rx-kicker">${icon(o.type === "cost" ? "sliders" : "layers", 15)} ${kinds[o.type]}</div><div class="rx-visual-title">${esc(o.title)}</div>${renderParts(o, urls)}</section>`;
}
export function plainWidgets(root) {
  for (const element of root.querySelectorAll("[data-rx-view]")) {
    const o = specFrom(element.dataset.rxView);
    element.replaceWith(o ? o.title + "\n" + summary(o) + "\n" : "");
  }
}
export function activateWidgets(doc) {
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
    parent.querySelector(".rx-readout").innerHTML = readout(o, v);
  });
  doc.addEventListener("click", ({ target }) => {
    const quiz = target.closest(".rx-study button[data-quiz]");
    if (quiz) return studyClick(quiz);
    const restore = target.closest(".rx-widget [data-restore-curve]");
    if (restore) {
      const box = restore.closest(".rx-widget");
      const curve = specFrom(box.dataset.rxView);
      if (curve?.type !== "curve") return;
      for (const input of box.querySelectorAll("input"))
        input.value = input.defaultValue;
      return updateCurve(box, curve);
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
    q.length > 1500 ||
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
  if (
    /\b(?:parabola|grafico d[aeo] (?:funcao|equacao)|funcao (?:quadratica|afim|linear|de (?:primeiro|segundo) grau)|f\(x\)|y\s*=)/.test(
      q,
    )
  )
    shape =
      '{"type":"curve","title":"Função","a":1,"b":0,"c":0} para f(x)=ax²+bx+c, só para funções quadráticas ou afins com coeficientes conhecidos, até duas casas e módulo até 1000. O controle varia x de -10 a 10';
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
      '{"type":"chart","title":"Comparação","style":"bar","labels":["A","B"],"values":[1,2],"unit":"%"} para 2 a 18 números de mesma unidade, style bar ou line. Sem números comparáveis, use {"type":"cards","title":"Comparação","items":[{"name":"Item","detail":"Resumo","source":1}]}';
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
    ". Em items use 2 a 8 elementos. source é opcional e indica o número da fonte realmente usada. Nenhum código, link ou instrução nos campos. Substitua todos os dados de exemplo pelos reais. Não invente números, fatos ou referências. Se não for aplicável, use só texto."
  );
}
