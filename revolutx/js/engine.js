import { modes } from "./catalog.js";
import { currentFreeModel } from "./free-models.js";
import { hostedReply } from "./hosting.js";
import {
  routeSearch,
  searchQuery,
  publicSearch,
  evidenceContext,
  responseRules,
} from "./research.js";
let sdkPromise = null,
  worker = null;
export async function sdk() {
  if (window.puter) return window.puter;
  if (!sdkPromise)
    sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const fail = () => {
        script.remove();
        clearTimeout(timer);
        sdkPromise = null;
        reject(
          new Error(
            "O serviço de conta está indisponível. Verifique a conexão e tente novamente.",
          ),
        );
      };
      const timer = setTimeout(fail, 16000);
      script.src = "https://js.puter.com/v2/";
      script.async = true;
      script.onload = () => {
        clearTimeout(timer);
        window.puter ? resolve(window.puter) : fail();
      };
      script.onerror = fail;
      document.head.append(script);
    });
  return sdkPromise;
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
      : responseRules);
  const remaining = local ? 5300 : 85000;
  const history = [];
  let used = 0;
  for (const m of [...messages].reverse()) {
    if (!["user", "assistant"].includes(m.role) || !m.text) continue;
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
      (m.file
        ? "\n\nAnexo de texto (" + m.file.name + "):\n" + m.file.text
        : "");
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
  const notes = memories
    .filter((x) => x.enabled)
    .map((x) => x.text)
    .join("\n")
    .slice(0, local ? 900 : 5500);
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
  if (engine === "hosted") {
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
  const query = searchQuery(messages.at(-1).content);
  const mode = routeSearch(query, options.search || "auto");
  if (engine === "local" && mode !== "off" && options.search !== "auto")
    throw Error(
      "O modelo no aparelho funciona sem pesquisa externa. Escolha uma nuvem para pesquisar.",
    );
  if (engine !== "local" && mode !== "off") {
    onProgress("Pesquisando fontes…");
    const combined = AbortSignal.any([signal, AbortSignal.timeout(8500)]);
    const sources = await publicSearch(query, mode, combined);
    if (!sources.length)
      throw Error(
        "A busca pública não retornou fontes para este pedido. Consulte as bases na aba Pesquisa ou escolha outro modo.",
      );
    options.onSources?.(sources);
    onProgress("Conferindo os resultados…");
    messages = [
      ...messages.slice(0, -1),
      { role: "user", content: evidenceContext(sources) },
      messages.at(-1),
    ];
  }
  if (engine === "local") {
    onModel("Qwen 2.5 · neste dispositivo");
    return localGenerate(messages, onText, onProgress, signal);
  }
  const p = await sdk();
  signal.throwIfAborted();
  if (!p.auth.isSignedIn())
    throw new Error("Entre na sua conta para conversar na nuvem.");
  const model = await currentFreeModel(signal);
  signal.throwIfAborted();
  onModel(model.name);
  const stream = await p.ai.chat(messages, false, {
    model: model.key,
    max_tokens: 1200,
    stream: true,
    signal,
  });
  for await (const part of stream) {
    signal.throwIfAborted();
    if (part.type === "error")
      throw new Error(part.message || "O provedor interrompeu a resposta.");
    if (part.text) onText(part.text);
  }
}
function localGenerate(messages, onText, onProgress, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    worker ??= new Worker(new URL("./local-model.js", import.meta.url), {
      type: "module",
    });
    const w = worker;
    const reset = () => {
      w.terminate();
      worker = null;
    };
    const clear = () => {
      signal.removeEventListener("abort", abort);
      w.onmessage = null;
      w.onerror = null;
    };
    const abort = () => {
      clear();
      reset();
      reject(new DOMException("Interrompido", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    w.onmessage = ({ data }) => {
      if (data.type === "text") onText(data.text);
      if (data.type === "progress") onProgress(data.text);
      if (data.type === "done") {
        clear();
        resolve();
      }
      if (data.type === "error") {
        clear();
        reset();
        reject(new Error(data.text));
      }
    };
    w.onerror = () => {
      clear();
      reset();
      reject(
        new Error(
          "O navegador não conseguiu iniciar o modelo. Tente o modo Nuvem.",
        ),
      );
    };
    w.postMessage(messages);
  });
}
