import { attachmentText } from "./attachments.js";
import { keyTerms } from "./evidence.js";
import {
  chooseNotes,
  sensitive,
  relatedTopics,
  topicScore,
} from "./chat-memory.js";
import { modes } from "./catalog.js";
import { hostedReply } from "./hosting.js";

// A long intervening answer must not erase an earlier user constraint.
// Retrieve only short matching user passages from this thread, never
// assistant claims, files or deleted/disabled memories. They stay in the
// untrusted context, outside both the system policy and outbound search.
function recall(messages, end, query, budget) {
  if (budget < 120) return "";
  const terms = keyTerms(query).filter(
    (w) =>
      w.length >= 4 &&
      !/^(?:sobre|aquela|aquele|aqui|agora|entao|lembra|voce|pode|fazer|falei|antes|desse|dessa|anterior|entre|quero|disse|isso|meus?|minha)$/.test(
        w,
      ),
  );
  const topics = relatedTopics(query);
  if (!terms.length && !topics.size) return "";
  const matches = [];
  for (let i = end; i >= Math.max(0, end - 300); i--) {
    const m = messages[i];
    if (
      m.role !== "user" ||
      m.file ||
      m.memoryEvent ||
      m.interrupted ||
      !m.text ||
      sensitive(m.text)
    )
      continue;
    const text = m.text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    const hits = terms
      .map((t) => text.indexOf(t))
      .filter((index) => index >= 0);
    const related = topicScore(topics, text);
    if (
      !related &&
      (!hits.length ||
        (hits.length === 1 &&
          !terms.some((t) => t.length >= 6 && text.includes(t))))
    )
      continue;
    const start = hits.length ? Math.max(0, Math.min(...hits) - 230) : 0;
    matches.push({
      i,
      score: 2 * hits.length + related,
      text: m.text.slice(start, start + 850),
    });
  }
  const selected = matches
    .sort((a, b) => b.score - a.score || b.i - a.i)
    .slice(0, 3)
    .sort((a, b) => a.i - b.i);
  return selected.length
    ? (
        "\nTrechos antigos da pessoa nesta conversa, possivelmente superados. Priorize o pedido atual.\n" +
        selected.map((m) => m.text).join("\n")
      ).slice(0, budget)
    : "";
}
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
  // When the recent history fills the window, reserve a small share for recall.
  const recentBudget = local ? remaining : remaining - 2700;
  let earlier = "";
  const history = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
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
      (history.length && used + content.length > recentBudget)
    ) {
      if (!local)
        earlier = recall(
          messages,
          i,
          messages.at(-1)?.text || "",
          Math.min(2700, remaining - used),
        );
      break;
    }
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
        earlier +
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
