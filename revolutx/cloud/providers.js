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

export function credential(env, service) {
  for (const name of bindings[service]) {
    if (typeof env[name] !== "string") continue;
    const key = env[name]
      .trim()
      .replace(/^(['"])(.*)\1$/, "$2")
      .trim()
      .replace(/^Bearer\s+/i, "");
    if (key && /^[\x21-\x7e]+$/.test(key) && !/^(?:null|undefined)$/i.test(key))
      return key;
  }
  return "";
}

const gemini = "gemini-3.5-flash-lite";
const geminiReasoning = "gemini-3.8-flash";
const groqLarge = "openai/gpt-oss-120b";
const groqSmall = "openai/gpt-oss-20b";
const googleBase = "https://generativelanguage.googleapis.com/v1beta";
const groqBase = "https://api.groq.com/openai/v1";
const order = { essential: ["gemini", "groq"], prisma: ["groq", "gemini"] };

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

// This Worker uses the June 2026 compatibility date. Manual mode keeps
// credentials on the original host. Handle 3xx as failures via Response.ok.
export function externalCompletion(provider, tier, messages, env, signal) {
  const paid = tier === "prisma";
  const key = credential(env, provider);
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
    return fetch(
      googleBase +
        "/models/" +
        (paid ? geminiReasoning : gemini) +
        ":streamGenerateContent?alt=sse",
      {
        ...options,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system.content }] },
          contents,
          generationConfig: {
            maxOutputTokens: paid ? 4800 : 2048,
            thinkingConfig: { thinkingLevel: paid ? "high" : "minimal" },
          },
        }),
      },
    );
  }
  headers.Authorization = "Bearer " + key;
  return fetch(groqBase + "/chat/completions", {
    ...options,
    body: JSON.stringify({
      model: paid ? groqLarge : groqSmall,
      include_reasoning: false,
      max_completion_tokens: paid ? 4800 : 1400,
      reasoning_effort: paid ? "high" : "low",
      messages,
      stream: true,
    }),
  });
}

// Explicit status checks only read model catalogs. Never relay upstream bodies,
// provider error messages, headers or key fragments to the caller.
async function catalog(env, provider) {
  const key = credential(env, provider);
  if (!key) return "missing";
  const google = provider === "gemini";
  try {
    const res = await fetch(
      google ? googleBase + "/models/" + gemini : groqBase + "/models",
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
      ? body?.name === "models/" + gemini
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
  ]).then(([gemini, groq]) => ({ gemini, groq }));
  catalogCache.set(env, { until: Date.now() + 60000, result });
  return result;
}
