export function homeGreeting(hour = new Date().getHours()) {
  if (hour < 5) return "E aí, coruja!<br><em>Qual é o plano?</em>";
  const hello = hour < 12 ? "Bom dia!" : hour < 18 ? "Boa tarde!" : "Boa noite!";
  return hello + "<br><em>Como te ajudo?</em>";
}

// A small welcome in the UI, never a model completion. Match a whole
// greeting, and only before the user has asked about anything else.
const hello =
  /^(oi+|ola+|oie+|opa|e ai|bom dia|boa tarde|boa noite)(?: (?:chat|revolutx?))?(?: (?:tudo bem|como vai|tudo certo|beleza))?$/;
const check =
  /^(?:tudo bem|tudo certo|como vai|como (?:voce|vc) (?:esta|ta))(?: (?:chat|revolutx?))?$/;
export function instantGreeting(
  input,
  history = [],
  name = "",
  tone = "adaptive",
) {
  if (
    !input ||
    input.length > 64 ||
    history.length > 2 ||
    (history.length && !history.at(-1).instant)
  )
    return "";
  const q = input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[!.,?👋🙂😊]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const greet = hello.exec(q);
  if (!greet && !check.test(q)) return "";
  if (history.length && !check.test(q)) return "";
  const first = name.trim().split(/\s+/)[0];
  const who =
    !history.length && /^[\p{L}]{2,24}$/u.test(first) ? ", " + first : "";
  if (tone === "formal" || tone === "rigorous")
    return (
      (history.length ? "" : "Olá" + who + ". ") +
      (check.test(q) || /como vai|tudo bem|tudo certo/.test(q)
        ? "Estou bem, agradeço por perguntar. "
        : "") +
      "Em que posso ajudar?"
    );
  if (tone === "direct" || tone === "precise")
    return check.test(q)
      ? "Tudo bem. E você?"
      : "Olá" + who + "! Como posso ajudar?";
  if (tone === "didactic")
    return check.test(q)
      ? "Tudo bem. E você?"
      : "Olá" + who + "! O que vamos aprender hoje?";
  if (tone === "creative")
    return check.test(q)
      ? "Tudo ótimo por aqui! E por aí?"
      : "Oi" + who + "! O que vamos criar hoje?";
  if (check.test(q)) return "Tudo bem por aqui" + who + "! E com você?";
  const word =
    {
      "bom dia": "Bom dia",
      "boa tarde": "Boa tarde",
      "boa noite": "Boa noite",
      opa: "Opa",
      "e ai": "Oi",
    }[greet[1]] || (q.startsWith("oi") ? "Oi" : "Olá");
  return (
    word +
    who +
    "! " +
    (/tudo bem|tudo certo|como vai|beleza/.test(q)
      ? "Tudo certo por aqui. E com você?"
      : "Como posso ajudar?")
  );
}
