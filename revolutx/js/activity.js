import { esc, icon } from "./icons.js";
import { plans, isPaid } from "./plan-catalog.js";
import { modeKey, responseModes, modelNames } from "./response-options.js";

const descriptions = {
  auto: "Ajusta o esforço à pergunta. Prioriza rapidez nas conversas do dia a dia.",
  instant:
    "Usa o menor esforço disponível. Pesquisas ainda podem levar alguns segundos.",
  max: "Usa o maior esforço do seu plano. Indicado para problemas complexos.",
};

export function selectorLabel(tier, effort) {
  const name = plans[tier].name;
  const label = { auto: "Auto", instant: "Instantâneo", max: "Máximo" }[
    modeKey(effort)
  ];
  return (
    "<strong><span>Revolutx </span>" +
    name.split(" ")[1] +
    "</strong><span>" +
    label +
    "</span>" +
    icon("down", 14)
  );
}
export function modePicker(tier, effort, provider) {
  const model =
    provider === "cloudflare"
      ? isPaid(tier)
        ? "Llama 3.3 70B"
        : "Gemma 4 26B"
      : provider === "groq"
        ? isPaid(tier)
          ? "GPT-OSS 120B"
          : "GPT-OSS 20B"
        : provider === "gemini" && tier === "prisma"
          ? "Gemini 3.8 Flash"
          : modelNames[tier];
  return (
    '<p class="help">Modelo principal · ' +
    model +
    '</p><div class="mode-choices">' +
    Object.entries(responseModes)
      .map(
        ([key, label]) =>
          '<button type="button" aria-pressed="' +
          (key === effort) +
          '" data-act="choose-effort" data-id="' +
          key +
          '"><span><strong>' +
          label +
          "</strong><small>" +
          descriptions[key] +
          "</small></span>" +
          (key === effort ? icon("check", 18) : "") +
          "</button>",
      )
      .join("") +
    "</div>"
  );
}

const stages = {
  sent: "Pedido enviado",
  searching: "Buscando fontes",
  reading: "Fontes encontradas",
  generating: "Modelo conectado",
  writing: "Início da resposta",
  complete: "Resposta concluída",
  stopped: "Resposta interrompida",
  failed: "Falha ao gerar a resposta",
};
const duration = (ms) => {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return Math.round(ms) + " ms";
  if (ms < 60000)
    return (
      (ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " s"
    );
  return (
    Math.floor(ms / 60000) + " min " + Math.floor((ms % 60000) / 1000) + " s"
  );
};
export function stage(request, kind, event) {
  if (
    !request.activity ||
    !Object.hasOwn(stages, kind) ||
    Object.hasOwn(request.activity.times, kind)
  )
    return;
  request.activity.times[kind] =
    kind === "writing"
      ? request.firstTextMs
      : Math.round(performance.now() - request.started);
  if (kind === "reading") request.activity.count = event?.sources?.length || 0;
  if (kind === "generating" && typeof event?.model === "string")
    request.activity.model = event.model.slice(0, 80);
}
export function thinking(item, live = false) {
  const data = item.activity;
  if (!data || !isPaid(data.tier)) return "";
  if (!live && !Number.isFinite(item.firstTextMs)) return "";
  const waiting = live && !Number.isFinite(item.firstTextMs);
  const text = waiting
    ? "Pensando"
    : "Pensou por " + duration(item.firstTextMs);
  return (
    '<button type="button" class="thinking' +
    (waiting ? " shimmer" : "") +
    '" data-act="activity" data-id="' +
    (live ? "live" : esc(item.id)) +
    '" aria-haspopup="dialog"><span>' +
    text +
    "</span>" +
    icon("chevron", 15) +
    "</button>"
  );
}
export function activityRows(data) {
  if (!data || !isPaid(data.tier)) return "";
  const times = data.times || {};
  const rows = Object.keys(stages).filter((k) => Number.isFinite(times[k]));
  const pending = !rows.some((k) =>
    ["stopped", "complete", "failed"].includes(k),
  );
  const last = rows.at(-1);
  return (
    '<p class="help">' +
    plans[data.tier].name +
    " · " +
    responseModes[modeKey(data.mode)] +
    '</p><ol class="steps">' +
    rows
      .map((k) => {
        let label = stages[k];
        if (k === "reading" && Number.isInteger(data.count))
          label =
            data.count === 1
              ? "1 fonte encontrada"
              : data.count + " fontes encontradas";
        if (k === "generating" && data.model)
          label += "<small>" + esc(String(data.model)) + "</small>";
        return (
          "<li><span>" +
          label +
          "</span><time>" +
          duration(times[k]) +
          "</time></li>"
        );
      })
      .join("") +
    "</ol>" +
    (pending
      ? '<p class="step-pending">' +
        (last === "writing"
          ? "Escrevendo…"
          : last === "searching"
            ? "Pesquisando…"
            : last === "reading"
              ? "Preparando a resposta com as fontes…"
              : "Aguardando o início da resposta…") +
        "</p>"
      : "")
  );
}
