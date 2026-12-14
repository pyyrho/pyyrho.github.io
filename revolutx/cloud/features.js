// Only style and verification hints depend on this ranker, never permissions.
export const fold = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const common = new Set(
  "hoje ainda nao sem seja ja so dia vou estou mim vendo tambem esse todos todo ajudar sim porque pode seria pra aquela mesmo alguem tao foi isto vamos voce voces quero como qual quais isso aquilo para por onde quando entre fazer faz faca dar uma umas uns meu minha nosso essa esta este desses seu sua que sobre pela pelo dos das nas nos com tem mais muito sou agora poderia aqui ajuda ajude favor diga fale the and for this can you what please".split(
    " ",
  ),
);
export function features(text) {
  const words = fold(text.slice(0, 4096)).match(/[a-z]{3,}/g) || [];
  const out = new Set();
  for (let word of words) {
    if (common.has(word)) continue;
    if (word.length > 4 && word.endsWith("s")) word = word.slice(0, -1);
    out.add(word.slice(0, 18));
    if (word.length >= 6) out.add("~" + word.slice(0, 5));
  }
  return out;
}
