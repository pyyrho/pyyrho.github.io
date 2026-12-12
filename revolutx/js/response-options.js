// Public names and a closed vocabulary shared by the preferences UI and Worker.
// The server independently resolves the subscription and chooses the provider.
export const responseModes = Object.freeze({
  auto: "Automático",
  instant: "Instantâneo",
  max: "Máximo",
});
export const modeKey = (value) =>
  typeof value === "string" && Object.hasOwn(responseModes, value)
    ? value
    : "auto";
export const toneLabels = Object.freeze({
  adaptive: "Adaptável",
  direct: "Direto",
  didactic: "Didático",
  creative: "Criativo",
  formal: "Formal",
  precise: "Preciso",
  rigorous: "Formal e preciso",
});
export const toneKey = (value) =>
  typeof value === "string" && Object.hasOwn(toneLabels, value)
    ? value
    : "adaptive";
const formal =
  "Use registro formal, profissional e cordial, sem gírias, emojis ou intimidade presumida.";
const precise =
  "Seja preciso. Defina os termos relevantes, explicite condições e unidades, confira os cálculos e separe fatos de hipóteses. Evite generalizações vagas.";
const instructions = {
  adaptive: "Ajuste o tom ao pedido.",
  direct: "Responda de forma direta. Comece pela conclusão e corte preâmbulos.",
  didactic:
    "Explique de forma didática. Parta do que a pessoa já sabe, use exemplos quando ajudarem e introduza um conceito por vez.",
  creative:
    "Use um tom criativo, com exemplos originais e linguagem expressiva, sem inventar fatos.",
  formal,
  precise,
  rigorous: formal + " " + precise,
};
export const toneInstruction = (value) => instructions[toneKey(value)];
export const modelNames = {
  essential: "Gemini 3.5 Flash Lite",
  prisma: "GPT-OSS 120B",
  apex: "Gemini 4 Hydrogen",
};
