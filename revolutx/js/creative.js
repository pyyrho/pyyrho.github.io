function parse(source) {
  try {
    return JSON.parse(source);
  } catch {
    throw Error("Revise o JSON. Use aspas duplas e confira vírgulas e chaves.");
  }
}
const short = (v, n = 140) =>
  typeof v === "string" && !!v.trim() && v.length <= n;
const list = (v, min, max, fn) =>
  Array.isArray(v) && v.length >= min && v.length <= max && v.every(fn);
export function miniSpec(source) {
  const v = parse(source);
  if (!short(v?.title, 80))
    throw Error("Defina um título de até 80 caracteres.");
  if (v.type === "quiz") {
    if (
      !list(
        v.items,
        1,
        40,
        (q) =>
          short(q?.question, 360) &&
          list(q.options, 2, 6, (x) => short(x)) &&
          Number.isInteger(q.answer) &&
          q.answer >= 0 &&
          q.answer < q.options.length,
      )
    )
      throw Error(
        "Cada pergunta precisa de 2 a 6 opções e do índice da resposta correta, começando por 0.",
      );
    return {
      title: v.title,
      type: v.type,
      items: v.items.map(({ question, options, answer }) => ({
        question,
        options,
        answer,
      })),
    };
  }
  if (
    (v.type === "memory" &&
      list(v.items, 2, 10, (x) => short(x, 20)) &&
      new Set(v.items).size === v.items.length) ||
    (v.type === "tasks" && list(v.items, 1, 80, (x) => short(x, 240)))
  )
    return { title: v.title, type: v.type, items: v.items };
  throw Error(
    "Use quiz, memory (2 a 10 nomes diferentes de até 20 letras) ou tasks (1 a 80 itens).",
  );
}
export function visualSpec(source) {
  if (/^\s*(?:graph|flowchart)\s+(?:TD|TB|LR|BT|RL)\b/.test(source)) {
    if (
      source.length > 4800 ||
      source.split("\n").length > 120 ||
      /[<&#%@\\`]|(?:^|\W)(?:click|href|linkStyle|style|classDef|call|url|javascript)\b/i.test(
        source,
      )
    )
      throw Error(
        "Use um fluxograma Mermaid simples, sem links, marcação nem estilos.",
      );
    return { type: "diagram", source };
  }
  const v = parse(source);
  if (
    v?.type === "chart" &&
    list(v.labels, 1, 250, (s) => short(s, 65) && !/[<>&$]/.test(s)) &&
    list(
      v.values,
      v.labels.length,
      v.labels.length,
      (x) => Number.isFinite(x) && Math.abs(x) < 1e25,
    ) &&
    short(v.title, 90) &&
    !/[<>&$]/.test(v.title)
  )
    return {
      type: v.type,
      title: v.title,
      labels: v.labels,
      values: v.values,
      style: v.style === "bar" ? "bar" : "line",
    };
  if (
    v?.type === "scene" &&
    list(
      v.objects,
      1,
      25,
      (m) =>
        ["cube", "sphere", "ring", "knot"].includes(m?.form) &&
        /^#[a-f\d]{6}$/i.test(m.color) &&
        list(m.xyz, 3, 3, (x) => Number.isFinite(x) && Math.abs(x) <= 3) &&
        Number.isFinite(m.size) &&
        m.size >= 0.01 &&
        m.size <= 3,
    )
  )
    return {
      type: v.type,
      objects: v.objects.map(({ form, color, xyz, size }) => ({
        form,
        color,
        xyz,
        size,
      })),
    };
  throw Error(
    "Use flowchart TD, um gráfico com título e uma medida por rótulo ou uma cena com até 25 objetos.",
  );
}

// Only fixed UI code enters the standalone HTML. All model content is data.
function play(spec) {
  const node = (p, tag, t) => {
    const el = document.createElement(tag);
    el.textContent = t;
    p.append(el);
    return el;
  };
  const button = (p, t, fn) => {
    const b = node(p, "button", t);
    b.onclick = () => fn(b);
    return b;
  };
  document.title = spec.title;
  const app = document.querySelector("main");
  const { items, type, title } = spec;
  const start = () => {
    app.replaceChildren();
    const status = node(
      app,
      "small",
      { quiz: "PERGUNTAS", tasks: "MINHA LISTA", memory: "JOGO DA MEMÓRIA" }[
        type
      ],
    );
    node(app, "h1", title);
    const zone = node(app, "section", ""),
      info = node(app, "p", "");
    info.role = "status";
    info.setAttribute("aria-live", "polite");
    if (type === "quiz") {
      let i = 0,
        points = 0;
      const next = () => {
        zone.replaceChildren();
        info.textContent = "";
        if (i === items.length) {
          status.textContent = "RESULTADO";
          node(zone, "h2", points + " de " + i + " respostas certas");
          return;
        }
        status.textContent = "PERGUNTA " + (i + 1) + " / " + items.length;
        const q = items[i];
        node(zone, "h2", q.question);
        q.options.forEach((s, j) =>
          button(zone, s, (b) => {
            const answers = [...zone.querySelectorAll("button")];
            answers.forEach((c) => (c.disabled = true));
            answers[q.answer].className = "ok";
            if (j === q.answer) {
              points++;
              info.textContent = "Acertou!";
            } else {
              b.className = "miss";
              info.textContent = "Resposta correta · " + q.options[q.answer];
            }
            i++;
            button(
              zone,
              i === items.length ? "Ver resultado" : "Próxima pergunta",
              next,
            ).className = "next";
          }),
        );
      };
      next();
    } else if (type === "tasks") {
      let total = 0;
      const count = () => {
        info.textContent =
          total + " de " + zone.children.length + " concluídas";
      };
      const add = (s) => {
        const row = button(zone, s, (b) => {
          total += b.classList.toggle("ok") ? 1 : -1;
          b.setAttribute("aria-pressed", String(b.classList.contains("ok")));
          count();
        });
        row.setAttribute("aria-pressed", "false");
        count();
      };
      items.forEach(add);
      const form = node(app, "form", ""),
        input = node(form, "input", "");
      input.placeholder = "Nova tarefa";
      input.maxLength = 240;
      input.setAttribute("aria-label", "Nova tarefa");
      node(form, "button", "Adicionar");
      form.onsubmit = (e) => {
        e.preventDefault();
        if (input.value.trim() && zone.children.length < 100) {
          add(input.value.trim());
          input.value = "";
        }
      };
    } else {
      const cards = [...items, ...items];
      for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
      }
      zone.className = "cards";
      let first = null,
        busy = false,
        pairs = 0,
        moves = 0;
      const score = () => {
        info.textContent =
          pairs === items.length
            ? "Você completou em " + moves + " jogadas!"
            : pairs + " de " + items.length + " pares · " + moves + " jogadas";
      };
      score();
      cards.forEach((value, i) => {
        const c = button(zone, "?", (b) => {
          if (busy || b === first || b.disabled) return;
          b.textContent = value;
          b.className = "open";
          b.removeAttribute("aria-label");
          if (!first) {
            first = b;
            return;
          }
          moves++;
          if (first.textContent === value) {
            pairs++;
            for (const x of [first, b]) {
              x.disabled = true;
              x.className = "ok";
            }
            first = null;
          } else {
            busy = true;
            setTimeout(() => {
              for (const x of [first, b]) {
                x.textContent = "?";
                x.className = "";
                x.setAttribute("aria-label", x.dataset.name);
              }
              first = null;
              busy = false;
            }, 860);
          }
          score();
        });
        c.dataset.name = "Carta " + (i + 1);
        c.setAttribute("aria-label", c.dataset.name);
      });
    }
    button(app, "Recomeçar", start).className = "reset";
  };
  start();
}
export function miniHTML(source) {
  const spec = miniSpec(source);
  return (
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';script-src \'unsafe-inline\';style-src \'unsafe-inline\';base-uri \'none\';form-action \'none\'"><title>Miniapp</title><style>' +
    "*{box-sizing:border-box}body{margin:0;font:16px/1.45 system-ui;background:#f6f5ef;color:#142733;overflow-wrap:anywhere}main{max-width:650px;margin:auto;padding:clamp(14px,5vw,38px)}small{letter-spacing:.12em;color:#49656d;font-weight:bold}h1{font:500 clamp(32px,7vw,52px)/1.06 Georgia;letter-spacing:-.035em;margin:14px 0 24px}h2{font-size:19px;font-weight:600}section,form{display:grid;gap:9px}button,input{min-width:0;border-radius:15px;padding:13px 16px;background:#fff;color:inherit;border:1px solid #d2d8d6;font:inherit;text-align:left}button{cursor:pointer}button:active,.next,.open{background:#163946;color:white}button:disabled{cursor:default;opacity:1}.ok{background:#c9eedb;border-color:#7aae90}.ok[aria-pressed]{text-decoration:line-through}.miss{background:#ffdcd2}.cards{grid-template-columns:repeat(auto-fit,minmax(min(92px,29%),1fr))}.cards button{text-align:center;min-height:74px;padding:6px}.reset{border:0;background:none;padding-left:0;color:#45626a;text-decoration:underline}form{grid-template-columns:1fr auto}form button{padding:8px}</style></head><body><main></main><script>(" +
    play.toString() +
    ")(" +
    JSON.stringify(spec).replaceAll("<", "\\u003c") +
    ");<\/script></body></html>"
  );
}
export function showMini(out, source) {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.title = "Miniapp interativo";
  frame.srcdoc = miniHTML(source);
  out.replaceChildren(frame);
}

// Parse without a browsing context, so even malformed images cannot be fetched.
// The result stays a draft until the user saves a new version.
export function repairHTML(source) {
  if (!source.trim() || !/<[a-z]/i.test(source))
    throw Error("Inclua HTML para corrigir a estrutura.");
  const doc = document.implementation.createHTMLDocument("");
  doc.documentElement.innerHTML = source
    .replace(/^\s*<!doctype[^>]*>/i, "")
    .replace(/^\s*<html\b[^>]*>/i, "")
    .replace(/<\/html>\s*$/i, "");
  const attrs = source.match(/^\s*(?:<!doctype[^>]*>)?\s*<html\b([^>]*)>/i);
  if (attrs) {
    const tmp = document.createElement("template");
    tmp.innerHTML = "<div " + attrs[1] + "></div>";
    for (const a of tmp.content.firstElementChild?.attributes || [])
      doc.documentElement.setAttribute(a.name, a.value);
  }
  if (!doc.documentElement.lang) doc.documentElement.lang = "pt-BR";
  if (!doc.head.querySelector("meta[charset]")) {
    const charset = doc.createElement("meta");
    charset.setAttribute("charset", "utf-8");
    doc.head.prepend(charset);
  }
  if (!doc.head.querySelector('meta[name="viewport" i]')) {
    const viewport = doc.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1";
    doc.head.append(viewport);
  }
  return "<!doctype html>\n" + doc.documentElement.outerHTML;
}
