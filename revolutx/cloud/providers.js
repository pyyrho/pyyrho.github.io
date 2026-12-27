import { chatKeys, cleanKey, rotate } from "./rotation.js";
// Only service-specific credentials may be used. A Google OAuth client ID and
// an xAI/Grok key belong to other services.
export const bindings = {
  gemini: [
    "GEMINI_API_KEY",
    "PRISMA_GEMINI_API_KEY",
    "GOOGLE_GENERATIVE_AI_API_KEY",
  ],
  groq: ["GROQ_API_KEY"],
  tavily: ["TAVILY_API_KEY"],
  serper: ["SERPER_API_KEY"],
};

function legacyKey(env, service) {
  for (const name of bindings[service]) {
    const key = cleanKey(env[name]);
    if (key) return key;
  }
  return "";
}

function pool(env, provider, tier) {
  return chatKeys(env, bindings[provider][0], legacyKey(env, provider), tier);
}

export function credential(env, service) {
  const key = legacyKey(env, service);
  if (key || !["gemini", "groq"].includes(service)) return key;
  return pool(env, service, "essential")[0]?.key || "";
}

const gemini = "gemini-3.5-flash-lite";
const apexModel = "gemini-4-hydrogen";
const geminiReasoning = "gemini-3.8-flash";
const groqLarge = "openai/gpt-oss-120b";
const groqSmall = "openai/gpt-oss-20b";
const googleBase = "https://generativelanguage.googleapis.com/v1beta";
const groqBase = "https://api.groq.com/openai/v1";
const order = {
  essential: ["gemini", "groq"],
  prisma: ["groq", "gemini"],
  apex: ["gemini", "groq"],
};

export function configured(env) {
  return Object.fromEntries(
    Object.keys(bindings).map((name) => [name, Boolean(credential(env, name))]),
  );
}

export function routing(env, tier) {
  const choices = order[tier].filter((name) => credential(env, name));
  if (env.AI) choices.push("cloudflare");
  return choices;
}

// Keep the purchased model. Lower its reasoning budget only for short,
// self-contained, small-talk or simple definition requests. An attachment,
// a proof, a coding task or a question with additional constraints opts out.
export function quickTurn(content) {
  if (content.length > 112 || /[\n\r;=+*{}<>∫∀∃]/.test(content)) return false;
  const q = content
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/^(?:oi|ola|opa)[,!]\s+/, "");
  if (
    /\b(?:e|ou|mas|por que|porque|caso|com|sem|demonstre|prove|calcule|analise|codigo|escreva|argumente|compare|exemplo|detalhes|detalhadamente|rigor|formalmente|passo|pesquise|atual|hoje|agora)\b/.test(
      q.replace(/^(?:(?:voce|vc) sabe )?(?:o que e|oq e|qual e) /, ""),
    )
  )
    return false;
  return (
    /^(?:(?:oi+|ola+|opa|bom dia|boa tarde|boa noite)(?:[,! ]+(?:revolutx?|chat))?[,! ]*)?(?:tudo bem|como vai|como voce esta|beleza|tudo certo)?[!?. ]*$/.test(
      q,
    ) ||
    /^(?:o que e|oq e|defina|(?:voce|vc) sabe (?:o que|oq) e|quem e voce|como voce se chama|obrigad[oa]|valeu|bom te ver)(?: [a-z0-9]+){0,6}[.!?]*$/.test(
      q,
    )
  );
}
// Decide on the original question. Appended criteria and evidence should
// neither lengthen a simple turn nor silently override the selected effort.
export function effortLevel(tier, content, mode = "auto") {
  if (tier === "essential") return mode === "max" ? "high" : "minimal";
  if (mode === "instant") return "low";
  if (mode === "max") return tier === "apex" ? "xhigh" : "high";
  if (quickTurn(content)) return "low";
  const q = content
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const hard =
    /\b(demonstre|prova|prove|teorema|matematica|logica|deducao|axioma|integral|calcule|resolva|equacao|demonstracao|contraexemplo|algoritmo|inducao|derivada|geometria|analise formal|calculo|algebra|corolario|probabilidade|matriz|logaritmo|conjectura|limite|conjunto|predicados|combinatoria|demonstrar|demonstracoes|inferencias?)\b|[∫∑√∀∃⇒⊢∧∨¬⇔≡∞]|\\(?:frac|sum|int|lim|forall|exists)\b/i.test(
      q,
    );
  const deep =
    /\b(?:demonstre|prove|demonstrar|demonstracao|contraexemplo|inducao|calcule|resolva|analise formal|deduza|refute|verifique|derive|justifique|passo a passo|formalize|rigor|otimize)\b|[∫∑√∀∃⇒⊢∧∨¬⇔≡∞=+*{}<>]|\d\s*[-^/]\s*\d/.test(
      q,
    );
  if (tier === "apex" && hard && (deep || content.length > 420)) return "xhigh";
  // A topic mentioned in a short follow-up isn't necessarily a proof.
  if (
    hard &&
    !deep &&
    content.length < 150 &&
    !/[\n]|\b(?:compare|analise|demonstre|detalhes|matriz|prova|inferencias?|conjectura|codigo|equacao)\b/.test(
      q,
    )
  )
    return "medium";
  if (
    hard ||
    deep ||
    content.length > 420 ||
    /[\n=+*{}<>]|\b(?:implemente|programar|programacao|codigo|python|javascript|depure|debug|bug|demonstre|provar|justifique|analise|argumente|compare|passo a passo|detalhadamente|rigor|otimize|refatore|derive|explique em detalhes)\b/.test(
      q,
    )
  )
    return "high";
  if (
    content.length < 140 &&
    !/\b(?:por que|porque|como funciona|explique|diferenca|vantagens|problema|calcular|raciocinio|avalie)\b/.test(
      q,
    )
  )
    return "low";
  return "medium";
}
export function providerModel(provider, tier) {
  if (provider === "gemini")
    return tier === "apex"
      ? apexModel
      : tier === "prisma"
        ? geminiReasoning
        : gemini;
  if (provider === "groq") return tier === "essential" ? groqSmall : groqLarge;
  return tier === "essential"
    ? "@cf/google/gemma-4-26b-a4b-it"
    : "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
}
// Manual redirects keep credentials on the original host.
export function externalCompletion(
  provider,
  tier,
  messages,
  env,
  signal,
  level = effortLevel(tier, messages.at(-1).content),
) {
  const paid = tier !== "essential";
  const model = providerModel(provider, tier);
  const prefix = bindings[provider][0];
  return rotate(pool(env, provider, tier), prefix, tier, signal, (key, attemptSignal) =>
    sendCompletion(provider, tier, messages, attemptSignal, level, model, paid, key),
  );
}

function sendCompletion(provider, tier, messages, signal, level, model, paid, key) {
  const headers = { "Content-Type": "application/json" };
  const options = { method: "POST", signal, redirect: "manual", headers };
  if (provider === "gemini") {
    headers["x-goog-api-key"] = key;
    const [system, ...turns] = messages;
    const contents = [];
    for (const message of turns) {
      const role = message.role === "assistant" ? "model" : "user";
      if (contents.at(-1)?.role !== role) contents.push({ role, parts: [] });
      contents.at(-1).parts.push({ text: message.content });
    }
    for (const inlineData of messages.at(-1).files || [])
      contents.at(-1).parts.push({ inlineData });
    return fetch(
      googleBase + "/models/" + model + ":streamGenerateContent?alt=sse",
      {
        ...options,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system.content }] },
          contents,
          generationConfig: {
            maxOutputTokens: tier === "apex" ? 16384 : paid ? 4800 : 2048,
            thinkingConfig: {
              thinkingLevel: level,
            },
          },
        }),
      },
    );
  }
  headers.Authorization = "Bearer " + key;
  return fetch(groqBase + "/chat/completions", {
    ...options,
    body: JSON.stringify({
      model,
      include_reasoning: false,
      max_completion_tokens: tier === "apex" ? 8192 : paid ? 4800 : 1400,
      reasoning_effort:
        level === "minimal" ? "low" : level === "xhigh" ? "high" : level,
      messages,
      stream: true,
    }),
  });
}

// Explicit status checks only read model catalogs. Never relay upstream bodies,
// provider error messages, headers or key fragments to the caller.
async function catalog(env, provider, model = gemini) {
  const tier = provider === "groq" ? "prisma" : model === apexModel ? "apex" : "essential";
  const key = pool(env, provider, tier)[0]?.key;
  if (!key) return "missing";
  const google = provider === "gemini";
  try {
    const res = await fetch(
      google ? googleBase + "/models/" + model : groqBase + "/models",
      {
        headers: google
          ? { "x-goog-api-key": key }
          : { Authorization: "Bearer " + key },
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
      },
    );
    if (res.status === 429) return "limited";
    if ([400, 401, 403].includes(res.status)) return "denied";
    if (res.status === 404) return "model_unavailable";
    if (!res.ok) return "unavailable";
    const body = await res.json();
    const ok = google
      ? body?.name === "models/" + model
      : body?.data?.some((m) => m.id === groqLarge && m.active !== false);
    return ok ? "available" : "model_unavailable";
  } catch {
    return "unavailable";
  }
}

const catalogCache = new WeakMap();
export async function verifyProviders(env) {
  const cached = catalogCache.get(env);
  if (cached && cached.until > Date.now()) return cached.result;
  const result = await Promise.all([
    catalog(env, "gemini"),
    catalog(env, "groq"),
    catalog(env, "gemini", apexModel),
  ]).then(([essential, prisma, apex]) => ({ essential, prisma, apex }));
  catalogCache.set(env, { until: Date.now() + 60000, result });
  return result;
}
