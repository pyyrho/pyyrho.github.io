import { attachmentText } from "./attachments.js";
import { chooseNotes } from "./chat-memory.js";
import { modes } from "./catalog.js";
import { hostedReply } from "./hosting.js";

export function context(messages, memories, mode, local, preferences = "") {
  const system =
    "Você é Revolutx, uma assistente de IA. Responda no idioma do usuário, por padrão em português brasileiro. Seja precisa, cuidadosa e direta. " +
    (modes[mode] || modes.geral).instruction +
    " Evite travessões decorativos na prosa. Preserve operadores matemáticos, endereços e código.\n" +
    preferences +
    "\n" +
    (local
      ? "Diferencie fato e hipótese. Indique incerteza. Sem consulta atual, não invente fontes ou dados recentes."
      : "Considere a preferência de organização do usuário e a prioridade do pedido atual.");
  const remaining = local ? 5300 : 85000;
  const history = [];
  let used = 0;
  for (const m of [...messages].reverse()) {
    if (m.memoryEvent || !["user", "assistant"].includes(m.role) || !m.text)
      continue;
    let content =
      m.text +
      (m.role === "assistant" && Array.isArray(m.sources)
        ? "\nFontes recuperadas naquela resposta: " +
          m.sources
            .slice(0, 8)
            .map(
              (s, i) =>
                "[" +
                Number(i + 1) +
                "] " +
                s.title +
                " · " +
                s.url +
                " · " +
                (s.checkedAt || "data não registrada"),
            )
            .join("\n")
        : "") +
      (m.file ? attachmentText(m.file, m === messages.at(-1)) : "");
    if (
      history.length >= 198 ||
      (history.length && used + content.length > remaining)
    )
      break;
    if (content.length > remaining)
      content = content.slice(0, remaining - 30) + "\n[trecho final omitido]";
    history.unshift({ role: m.role, content });
    used += content.length;
  }
  const notes = chooseNotes(
    memories,
    messages.at(-1)?.text || "",
    local ? 900 : 5500,
  );
  return [
    {
      role: "system",
      content:
        system +
        (notes
          ? "\nPreferências e contexto que o usuário escolheu incluir:\n" +
            notes
          : ""),
    },
    ...history,
  ];
}
export async function generate(
  engine,
  messages,
  onText,
  onProgress,
  signal,
  onModel = () => {},
  requestId,
  options = {},
) {
  return hostedReply(
    messages,
    onText,
    signal,
    onModel,
    requestId,
    options,
    onProgress,
  );
}
