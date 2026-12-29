import { esc } from "./icons.js";
import { safeLabel as label } from "./visual-kit.js";

const fmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
const short = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  maximumSignificantDigits: 3,
});
const money = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const format = (v, u) =>
  ["R$", "US$", "€", "BRL", "USD", "$"].includes(u)
    ? u + " " + money.format(v)
    : fmt.format(v) + (u ? " " + u : "");

export function chartSpec(o) {
  if (
    !Array.isArray(o.labels) ||
    o.labels.length < 2 ||
    o.labels.length > 24 ||
    !o.labels.every((s) => label(s, 52))
  )
    return;
  const rows = o.series ?? [{ name: o.title, values: o.values }];
  if (
    !Array.isArray(rows) ||
    rows.length < 1 ||
    rows.length > 3 ||
    !rows.every(
      (r) =>
        r &&
        label(r.name) &&
        Array.isArray(r.values) &&
        r.values.length === o.labels.length &&
        r.values.every(
          (n) =>
            Number.isFinite(n) &&
            Math.abs(n) <= 1e12 &&
            (n === 0 || Math.abs(n) >= 0.0001),
        ),
    ) ||
    new Set(rows.map((r) => r.name.trim().toLowerCase())).size !== rows.length
  )
    return;
  return {
    type: "chart",
    title: o.title,
    unit: label(o.unit, 15) ? o.unit : "",
    labels: o.labels,
    style: o.style === "line" ? "line" : "bar",
    series: rows.map(({ name, values }) => ({ name, values })),
  };
}
export function tableSpec(head, rows) {
  if (
    head.length < 2 ||
    head.length > 4 ||
    rows.length > 24 ||
    rows.length < 2 ||
    !head.every((s) => label(s, 52))
  )
    return;
  let unit;
  const series = head.slice(1).map((name) => ({ name, values: [] }));
  for (const row of rows) {
    if (row.length !== head.length) return;
    for (let i = 1; i < row.length; i++) {
      const m =
        /^(R\$|US\$|€)?\s*([+−-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,4})?)\s*(%|km|s|h|kg|g|m|cm|L|°C|mm|GB|MB|min|km\/h)?$/.exec(
          row[i].trim(),
        );
      if (!m || (m[1] && m[3])) return;
      const u = m[1] || m[3] || "";
      // Only infer a common scale when units match. Do not guess whether
      // unlabelled columns (e.g. age and income) are comparable.
      if (
        (unit !== undefined && u !== unit) ||
        (head.length > 2 &&
          !u &&
          !head.slice(1).every((s) => /^(?:19|20)\d{2}$/.test(s)))
      )
        return;
      unit = u;
      series[i - 1].values.push(
        Number(m[2].replaceAll(".", "").replace(",", ".").replace("−", "-")),
      );
    }
  }
  return chartSpec({
    title:
      head.length === 2 ? head[1] : "Comparação por " + head[0].toLowerCase(),
    labels: rows.map((row) => row[0]),
    unit,
    series,
  });
}
export function chartText(o) {
  return o.labels
    .map(
      (s, i) =>
        s +
        " · " +
        o.series
          .map(
            (r) =>
              (o.series.length > 1 ? r.name + " " : "") +
              format(r.values[i], o.unit),
          )
          .join(" · "),
    )
    .join("\n");
}

const dot = (j) => `<i class="vk-dot vk-c${j}"></i>`;
const shortcut = (v) => {
  const tick = Math.abs(v) >= 10000 ? short.format(v) : fmt.format(v);
  return tick.length <= 6
    ? tick
    : v.toExponential(1).replace("e+", "e").replace(".", ",");
};
function draw(o, index, style, active) {
  const series = o.series.flatMap((r, j) => (active[j] ? [{ ...r, j }] : []));
  const all = series.flatMap((r) => r.values);
  const lo = Math.min(0, ...all),
    hi = Math.max(0, ...all) || (lo === 0 ? 1 : 0);
  const count = o.labels.length,
    step = 288 / count;
  const x = (i) => 48 + (i + 0.5) * step;
  const y = (v) => 10 + (130 * (hi - v)) / (hi - lo);
  const width = Math.min(38, step * 0.71) / series.length;
  const ticks = [hi, (hi + lo) / 2, lo];
  const grid = ticks
    .map(
      (v) =>
        `<path d="M48 ${y(v)}H336" stroke="var(--line)"/><text x="43" y="${y(v) + 4}" text-anchor="end" fill="var(--soft)" font-size="11">${esc(shortcut(v))}</text>`,
    )
    .join("");
  const data = series
    .map(({ j, values }, k) => {
      const bars = style === "bar";
      const path = bars
        ? ""
        : `<polyline points="${values.map((v, i) => x(i) + "," + y(v)).join(" ")}" stroke="currentColor" fill="none" stroke-width="2.4" stroke-linejoin="round" ${j === 1 ? 'stroke-dasharray="6 3"' : j === 2 ? 'stroke-dasharray="2 3"' : ""}/>`;
      return (
        `<g class="vk-c${j}">${path}` +
        values
          .map((v, i) =>
            bars
              ? `<rect x="${x(i) + (k - series.length / 2) * width + 0.4}" y="${Math.min(y(0), y(v))}" width="${width - 0.8}" height="${Math.abs(y(v) - y(0))}" fill="currentColor" rx="1.8" opacity="${i === index ? 1 : 0.63}"/>`
              : `<circle cx="${x(i)}" cy="${y(v)}" r="${i === index ? 5 : 2.6}" stroke="var(--surface)" stroke-width="1.5" fill="currentColor"/>`,
          )
          .join("") +
        "</g>"
      );
    })
    .join("");
  const output = series
    .map(
      ({ j, values, name }) =>
        `<span>${dot(j)}${o.series.length > 1 ? esc(name) : ""} <b>${esc(format(values[index], o.unit))}</b></span>`,
    )
    .join("");
  return `<div class="vk-values"><strong>${esc(o.labels[index])}</strong>${output}</div><svg viewBox="0 0 344 152" aria-hidden="true">${grid}<path stroke="var(--muted)" d="M48 ${y(0)}H336"/><path d="M${x(index)} 4V147" stroke="var(--soft)" opacity=".5" stroke-dasharray="3 4"/>${data}</svg>`;
}
export function chartView(o) {
  const n = o.labels.length - 1;
  const styles = [
    ["bar", "Barras"],
    ["line", "Linhas"],
  ]
    .map(
      ([id, text]) =>
        `<button type="button" data-vk-style="${id}" aria-pressed="${o.style === id}">${text}</button>`,
    )
    .join("");
  const legend =
    o.series.length > 1
      ? `<div class="vk-legend">${o.series.map((s, i) => `<button type="button" data-vk-series="${i}" aria-pressed="true">${dot(i)}${esc(s.name)}</button>`).join("")}</div>`
      : "";
  const data = o.labels
    .map(
      (label, i) =>
        `<div class="vk-data"><b>${esc(label)}</b>${o.series.map((r, j) => `<span>${dot(j)}${o.series.length > 1 ? esc(r.name) + " · " : ""}${esc(format(r.values[i], o.unit))}</span>`).join("")}</div>`,
    )
    .join("");
  return `<div class="vk-chart" data-no-swipe><div class="vk-switcher">${styles}</div>${legend}<div class="vk-graph" aria-live="polite">${draw(
    o,
    n,
    o.style,
    o.series.map(() => true),
  )}</div><input type="range" min="0" max="${n}" value="${n}" aria-label="Percorrer dados" aria-valuetext="${esc(o.labels[n])}"><div class="rx-extremes"><span>${esc(o.labels[0])}</span><span>${esc(o.labels[n])}</span></div><details><summary>Ver dados</summary>${data}<button type="button" data-vk-csv>Baixar CSV</button><small role="status"></small></details></div>`;
}
export function saveBlob(data, file, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.download = file;
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function activateCharts(doc, parse) {
  function handle(e) {
    const box = e.target.closest?.(".vk-chart");
    if (!box) return;
    const slider = box.querySelector("input");
    const point = e.target.closest(".vk-graph svg");
    const b = e.target.closest("button");
    if (e.type === "click" && !b && !point) return;
    const o = parse(box.closest(".rx-widget").dataset.rxView);
    if (o?.type !== "chart") return;
    if (b?.hasAttribute("data-vk-csv")) {
      import("./project-files.js")
        .then(({ csv }) => {
          const rows = [
            [
              "Rótulo",
              ...o.series.map(
                (s) => s.name + (o.unit ? " (" + o.unit + ")" : ""),
              ),
            ],
            ...o.labels.map((s, i) => [
              s,
              ...o.series.map((r) => String(r.values[i]).replace(".", ",")),
            ]),
          ];
          saveBlob(csv(rows), "RevolutX-dados.csv", "text/csv;charset=utf-8");
        })
        .catch(
          () =>
            (box.querySelector("small").textContent =
              "Não foi possível exportar os dados."),
        );
      return;
    }
    if (point) {
      const r = point.getBoundingClientRect();
      slider.value = Math.floor(
        ((((e.clientX - r.left) / r.width) * 344 - 48) / 288) * o.labels.length,
      );
    }
    const buttons = [...box.querySelectorAll("[data-vk-series]")];
    if (b?.dataset.vkSeries !== undefined) {
      const on = b.getAttribute("aria-pressed") === "true";
      if (
        on &&
        buttons.filter((t) => t.getAttribute("aria-pressed") === "true")
          .length === 1
      )
        return;
      b.setAttribute("aria-pressed", String(!on));
    }
    if (b?.dataset.vkStyle)
      box
        .querySelectorAll("[data-vk-style]")
        .forEach((t) => t.setAttribute("aria-pressed", String(t === b)));
    const style = box.querySelector('[data-vk-style][aria-pressed="true"]')
      .dataset.vkStyle;
    const idx = slider.valueAsNumber;
    slider.setAttribute("aria-valuetext", o.labels[idx]);
    box.querySelector(".vk-graph").innerHTML = draw(
      o,
      idx,
      style,
      o.series.map(
        (_, i) => buttons[i]?.getAttribute("aria-pressed") !== "false",
      ),
    );
  }
  doc.addEventListener("click", handle);
  doc.addEventListener("input", handle);
}
