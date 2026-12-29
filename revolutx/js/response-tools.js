import { esc, icon } from "./icons.js";
import { safeLabel as label } from "./visual-kit.js";
import { saveBlob, tableSpec } from "./plots.js";
import { trustedUrl } from "./research.js";

export const types = {
  simulator: "Simulação",
  writing: "Texto editável",
  map: "Mapa",
  scene: "Modelo 3D",
  elements: "Química",
  recipe: "Receita",
  timeline: "Linha do tempo",
  weather: "Previsão",
  sports: "Esportes",
  finance: "Indicadores",
  news: "Notícias",
  shopping: "Comparação de produtos",
  panel: "Explorar",
};
const live = ["weather", "sports", "finance", "news", "shopping"];
const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 5 });
const num = (n) => number.format(n);
const between = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
const controls = {
  compound: [
    ["Capital inicial", 0, 1e8, 0.01, "R$"],
    ["Taxa anual", 0, 100, 0.01, "%"],
    ["Anos", 0, 60, 1, ""],
    ["Aporte mensal", 0, 1e6, 0.01, "R$"],
  ],
  percent: [
    ["Valor", 0, 1e9, 0.01, ""],
    ["Variação", -100, 1000, 0.01, "%"],
  ],
  motion: [
    ["Velocidade inicial", -10000, 10000, 0.01, "m/s"],
    ["Aceleração", -1000, 1000, 0.01, "m/s²"],
    ["Tempo", 0, 10000, 0.01, "s"],
  ],
  area: [
    ["Comprimento", 0, 1e6, 0.01, "m"],
    ["Largura", 0, 1e6, 0.01, "m"],
  ],
};
export function calculate(model, values) {
  if (
    typeof model !== "string" ||
    !Object.hasOwn(controls, model) ||
    !Array.isArray(values) ||
    values.length !== controls[model].length ||
    !controls[model].every(
      ([, min, max, step], i) =>
        between(values[i], min, max) &&
        (step !== 1 || Number.isInteger(values[i])),
    )
  )
    return;
  const [a, b, c, d] = values;
  if (model === "compound") {
    const monthly = Math.expm1(Math.log1p(b / 100) / 12);
    const growth = Math.expm1(c * Math.log1p(b / 100));
    const total =
      a * (1 + growth) + d * (monthly === 0 ? c * 12 : growth / monthly);
    if (total > Number.MAX_SAFE_INTEGER / 100)
      return ["Valor acima do limite de precisão", "Reduza o prazo ou a taxa."];
    return [
      currency.format(total),
      "Rendimentos de " +
        currency.format(total - (a + 12 * c * d)) +
        " · Taxa efetiva anual e aportes no fim do mês, sem impostos ou taxas.",
    ];
  }
  if (model === "motion")
    return [
      num(a * c + (b * c * c) / 2) + " m",
      "Deslocamento · Velocidade final de " + num(a + b * c) + " m/s",
    ];
  if (model === "area")
    return [
      num(a * b) + " m²",
      "Retângulo · Perímetro de " + num(2 * (a + b)) + " m",
    ];
  return [num(a * (1 + b / 100)), "Variação de " + num((a * b) / 100)];
}
function cleanSource(x) {
  return Number.isInteger(x) && x >= 1 && x <= 10 ? x : 0;
}
export function toolSpec(o) {
  const { title, type } = o;
  if (!Object.hasOwn(types, type)) return;
  if (type === "writing") {
    if (
      typeof o.text !== "string" ||
      !o.text.trim() ||
      o.text.length > 12000 ||
      /[\u0000\u202e]/.test(o.text)
    )
      return;
    return { type, title, text: o.text };
  }
  if (
    type === "simulator" &&
    calculate(o.model, o.values) &&
    o.values.every((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-5)
  )
    return { type, title, model: o.model, values: o.values };
  if (type === "elements") return { type, title };
  if (type === "scene") {
    if (["water", "methane", "solar", "carbonDioxide"].includes(o.model))
      return { type, title, model: o.model };
    if (
      o.model !== "custom" ||
      !Array.isArray(o.points) ||
      !o.points.length ||
      o.points.length > 24 ||
      !o.points.every(
        (p, i) =>
          p &&
          label(p.name, 42) &&
          Array.isArray(p.xyz) &&
          p.xyz.length === 3 &&
          p.xyz.every((x) => between(x, -20, 20)) &&
          between(p.size, 0.1, 4) &&
          (p.parent === undefined ||
            (Number.isInteger(p.parent) && between(p.parent, 0, i))),
      )
    )
      return;
    return {
      type,
      title,
      model: "custom",
      points: o.points.map(({ name, xyz, size, parent }) => ({
        name,
        xyz,
        size,
        parent: parent || 0,
      })),
    };
  }
  if (type === "map") {
    if (
      !Array.isArray(o.points) ||
      !o.points.length ||
      o.points.length > 12 ||
      !o.points.every(
        (p) =>
          p &&
          label(p.name, 55) &&
          between(p.lat, -90, 90) &&
          between(p.lon, -180, 180),
      )
    )
      return;
    return {
      type,
      title,
      points: o.points.map(({ name, lat, lon }) => ({ name, lat, lon })),
    };
  }
  if (live.includes(type) || type === "timeline" || type === "recipe") {
    if (
      !Array.isArray(o.items) ||
      o.items.length < 1 ||
      o.items.length > 10 ||
      !o.items.every(
        (it) =>
          it &&
          label(it.name, 68) &&
          label(it.detail, 250) &&
          (it.value === undefined || it.value === "" || label(it.value, 58)) &&
          (!live.includes(type) || cleanSource(it.source)),
      )
    )
      return;
    return {
      type,
      title,
      items: o.items.map((it) => ({
        name: it.name,
        detail: it.detail,
        value: it.value || "",
        source: cleanSource(it.source),
      })),
    };
  }
}
export function toolText(o, urls = []) {
  if (o.type === "writing") return o.text;
  if (o.type === "simulator")
    return (
      controls[o.model]
        .map(
          ([name, , , , unit], i) => name + " " + num(o.values[i]) + " " + unit,
        )
        .join(" · ") +
      "\n" +
      calculate(o.model, o.values).join("\n")
    );
  if (o.type === "map")
    return o.points
      .map((p) => p.name + " (" + p.lat + ", " + p.lon + ")")
      .join("\n");
  if (o.type === "scene")
    return (
      o.points?.map((p) => p.name).join(", ") ||
      {
        water: "Água · H₂O",
        methane: "Metano · CH₄",
        carbonDioxide: "Dióxido de carbono · CO₂",
        solar: "Sistema Solar",
      }[o.model]
    );
  if (o.type === "elements") return "Tabela periódica, elementos de 1 a 118.";
  return o.items
    .filter((row) => !live.includes(o.type) || trustedUrl(urls[row.source - 1]))
    .map((row) => [row.name, row.value, row.detail].filter(Boolean).join(" · "))
    .join("\n");
}
export function writingView(text) {
  return `<div class="vk-writing"><textarea maxlength="${Math.max(18000, text.length)}" aria-label="Editar cópia local" rows="${Math.min(12, Math.max(5, Math.ceil(text.length / 45) + text.split("\n").length))}">${esc(text)}</textarea><div class="vk-actions">
    <button type="button" data-vk-write="copy">Copiar</button><button type="button" data-vk-write="export">Baixar TXT</button><button type="button" data-act="rewrite-copy">Reescrever</button><button type="button" data-vk-write="reset">Restaurar</button>
    </div><small role="status">Cópia temporária. Salve antes de sair da conversa.</small></div>`;
}
function simulation(o) {
  const results = calculate(o.model, o.values);
  return (
    `<div class="vk-sim" data-no-swipe><output><b>${esc(results[0])}</b><small>${esc(results[1])}</small></output>` +
    controls[o.model]
      .map(([name, min, max, step, unit], i) => {
        const v = o.values[i];
        const defaultMax = {
          compound: [50000, 25, 20, 3000],
          percent: [1000, 100],
          area: [50, 50],
          motion: [100, 20, 60],
        };
        const end = Math.min(
          max,
          Math.max(defaultMax[o.model][i], Math.ceil(Math.abs(v) * 2)),
        );
        const start = Math.max(min, -end);
        return `<div class="vk-param"><span>${esc(name)} ${unit}</span><input type="number" inputmode="decimal" aria-label="${name}" min="${min}" max="${max}" step="${step}" value="${v}"><input type="range" aria-label="Ajustar ${name}" min="${start}" max="${end}" step="${step}" value="${v}"></div>`;
      })
      .join("") +
    '<button type="button" data-vk-reset>Restaurar valores</button></div>'
  );
}
export function toolView(o, urls) {
  if (o.type === "writing") return writingView(o.text);
  if (o.type === "simulator") return simulation(o);
  if (["scene", "map", "elements"].includes(o.type)) {
    const desc =
      o.type === "map"
        ? "Explorar mapa"
        : o.type === "scene"
          ? "Explorar em 3D"
          : "Abrir tabela periódica";
    return `<div class="vk-lazy"><button type="button" data-vk-open aria-expanded="false">${icon("expand", 17)} ${desc}</button><div class="vk-stage" data-no-swipe></div><small role="status"></small></div>`;
  }
  const recipe = o.type === "recipe";
  const available = o.items.filter(
    (it) => !live.includes(o.type) || trustedUrl(urls[it.source - 1]),
  );
  const items = available
    .map((it, i) => {
      const url = it.source && trustedUrl(urls[it.source - 1]);

      const link = url
        ? `<a target="_blank" rel="noopener noreferrer" href="${esc(url)}">${esc(new URL(url).hostname)} ↗</a>`
        : "";
      const name = esc(it.name),
        detail = esc(it.detail),
        value = esc(it.value);
      if (recipe)
        return `<label><input type="checkbox"><span><strong>${name}</strong> ${value}<span>${detail}</span></span></label>`;
      return `<details${i === 0 ? " open" : ""}><summary><span>${name}</span><b>${value}</b></summary><div>${detail}${link}</div></details>`;
    })
    .join("");
  if (!items)
    return "<small>Sem fontes compatíveis para exibir este resumo.</small>";
  return `<div class="vk-report vk-${o.type}">${reportHeader(o.type, available)}${recipe ? '<progress value="0" max="' + o.items.length + '" aria-label="Etapas concluídas"></progress>' : ""}${items}</div>`;
}

// Use only rows that resolve to an actual source. A mini-plot adds an
// overview of a single consistent unit without duplicating the controls.
function reportHeader(type, rows) {
  if (!rows.length) return "";
  if (type === "sports" || type === "shopping" || type === "news") {
    const label = {
      sports: "Resultados",
      shopping: "Ofertas",
      news: "Publicações",
    }[type];
    return `<small class="vk-report-key">${label} · ${rows.length} ${rows.length === 1 ? "registro" : "registros"}</small>`;
  }
  if (type !== "finance" && type !== "weather") return "";
  const data = tableSpec(
    ["Período", "Valor"],
    rows.map((row) => [row.name, row.value]),
  );
  if (!data || !data.unit || (type === "weather" && data.unit !== "°C"))
    return "";
  const v = data.series[0].values,
    lo = Math.min(...v),
    hi = Math.max(...v);
  const x = (i) => 8 + (284 * i) / (v.length - 1);
  const y = (n) => (hi === lo ? 32 : 54 - (44 * (n - lo)) / (hi - lo));
  const line = v.map((n, i) => x(i) + "," + y(n)).join(" ");
  return `<div class="vk-trend" aria-hidden="true"><svg viewBox="0 0 300 64"><path d="M8 10H292M8 54H292" stroke="var(--line)"/><polyline fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" points="${line}"/>${v.map((n, i) => `<circle cx="${x(i)}" cy="${y(n)}" r="3.5" fill="currentColor"/>`).join("")}</svg><div class="rx-extremes"><span>${esc(rows[0].name)}</span><span>${esc(rows.at(-1).name)}</span></div></div>`;
}

function updateSimulation(box, spec, target) {
  const vals = [];
  for (const row of box.querySelectorAll(".vk-param")) {
    const [n, r] = row.querySelectorAll("input");
    if (!target) {
      n.value = n.defaultValue;
      r.min = r.getAttribute("data-start") ?? r.min;
      r.max = r.getAttribute("data-end") ?? r.max;
    }
    if (target === r) n.value = r.value;
    if (n.validity.valid && Number.isFinite(n.valueAsNumber)) {
      r.dataset.start ??= r.min;
      r.dataset.end ??= r.max;
      if (n.valueAsNumber > Number(r.max)) r.max = n.value;
      if (n.valueAsNumber < Number(r.min)) r.min = n.value;
      r.value = n.value;
      vals.push(n.valueAsNumber);
    } else vals.push(NaN);
  }
  const output = calculate(spec.model, vals);
  box.querySelector("output b").textContent =
    output?.[0] || "Confira os valores";
  box.querySelector("output small").textContent =
    output?.[1] || "Use os limites indicados nos campos.";
}
export function activateTools(doc, parse) {
  const runners = new WeakMap();
  doc.addEventListener("click", async (event) => {
    const b = event.target.closest("[data-vk-code]");
    if (!b) return;
    const container = b.nextElementSibling;
    const python = b.dataset.vkCode === "python";
    if (!container.hidden) {
      runners.get(container)?.();
      runners.delete(container);
      container.replaceChildren();
      container.hidden = true;
      b.setAttribute("aria-expanded", "false");
      b.textContent = python ? "Executar Python" : "Prévia HTML";
      return;
    }
    const source = b.closest(".code-block").querySelector("code").textContent;
    b.disabled = true;
    try {
      const { showSite, runPython } = await import("./project-sandbox.js");
      if (!b.isConnected) return;
      container.hidden = false;
      b.setAttribute("aria-expanded", "true");
      b.textContent = "Fechar prévia";
      if (python) {
        b.textContent = "Interromper";
        container.textContent = "Executando em ambiente isolado…";
        runners.set(
          container,
          runPython(source, container, (result) => {
            container.textContent = result || "Execução concluída sem saída.";
            b.textContent = "Fechar saída";
            runners.delete(container);
          }),
        );
      } else {
        showSite(container, source);
        container.append("Prévia local sem scripts ou conexões externas.");
      }
    } catch {
      container.textContent = "Prévia indisponível.";
      container.hidden = false;
      b.setAttribute("aria-expanded", "true");
      b.textContent = "Fechar prévia";
    } finally {
      b.disabled = false;
    }
  });
  doc.addEventListener("input", ({ target }) => {
    if (target.closest(".vk-sim")) {
      const box = target.closest(".rx-widget");
      updateSimulation(box, parse(box.dataset.rxView), target);
    }
    const recipe = target.closest(".vk-recipe");
    if (recipe)
      recipe.querySelector("progress").value =
        recipe.querySelectorAll(":checked").length;
  });
  doc.addEventListener("click", async ({ target }) => {
    const b = target.closest("button");
    if (!b) return;
    const box = b.closest(".rx-widget");
    if (b.hasAttribute("data-vk-reset"))
      return updateSimulation(box, parse(box.dataset.rxView));
    if (b.hasAttribute("data-vk-open")) {
      const stage = box.querySelector(".vk-stage");
      if (stage.firstChild) {
        stage.hidden = !stage.hidden;
        b.textContent = stage.hidden ? "Mostrar novamente" : "Recolher";
        b.setAttribute("aria-expanded", String(!stage.hidden));
        return;
      }
      b.disabled = true;
      try {
        const { mount } = await import("./explore.js");
        if (!box.isConnected) return;
        await mount(stage, parse(box.dataset.rxView));
        box.querySelector('[role="status"]').textContent = "";
        b.textContent = "Recolher";
        b.setAttribute("aria-expanded", "true");
      } catch {
        stage.replaceChildren();
        box.querySelector('[role="status"]').textContent =
          "Visualização indisponível. Tente novamente.";
      } finally {
        b.disabled = false;
      }
    }
    if (b.dataset.vkWrite) {
      const region = b.closest(".vk-writing");
      const area = region.querySelector("textarea"),
        status = region.querySelector("small");
      if (b.dataset.vkWrite === "reset") {
        area.value = area.defaultValue;
        status.textContent = "Cópia restaurada.";
      } else if (b.dataset.vkWrite === "export") {
        saveBlob(area.value, "RevolutX-texto.txt", "text/plain;charset=utf-8");
        status.textContent = "Para guardar as alterações, conclua o download.";
      } else
        try {
          await navigator.clipboard.writeText(area.value);
          status.textContent = "Texto copiado.";
        } catch {
          area.select();
          status.textContent = "Use a opção Copiar do aparelho.";
        }
    }
  });
}
