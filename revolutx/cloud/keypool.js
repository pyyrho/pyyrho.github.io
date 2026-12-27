// keypool.js — rodízio silencioso de chaves (mesma lógica do ai_chat do bot).
//
// Uso no worker:
//   import { withRotation, PoolError } from "./keypool.js";
//
//   const { response } = await withRotation(env, "GEMINI_API_KEY", (key, signal) =>
//     fetch(url, { method: "POST", headers: {...}, body, signal })
//   );
//
// Variáveis (Cloudflare → Settings → Variables and Secrets, tipo Secret):
//   GEMINI_API_KEY, GEMINI_API_KEY_2, _3, ... qualquer número, sem teto.
//   Cada plano usa um prefixo próprio (ex.: GEMINI_API_KEY, GROQ_API_KEY,
//   GEMINI_PRO_API_KEY). O usuário nunca vê qual provedor ou chave foi usado.
//
// Observação: o estado (cooldowns) fica na memória do isolate do Worker. Cada
// isolate aprende sozinho; isso já evita bater de novo em chave esgotada. Para
// compartilhar o estado entre todos os isolates, dá pra mover o Map para um
// Durable Object depois.

const REQUEST_TIMEOUT_MS = 30_000;
const TOTAL_BUDGET_MS = 40_000;
const RATE_COOLDOWN_MS = 65_000;
const DAILY_COOLDOWN_MS = 30 * 60_000; // cota diária: tenta de novo a cada 30 min
const AUTH_COOLDOWN_MS = 15 * 60_000;
const NOT_FOUND_COOLDOWN_MS = 30 * 60_000;
const FAILURE_COOLDOWN_MS = 45_000;
const FAILURE_THRESHOLD = 4;

export class PoolError extends Error {
  // Mensagem sempre genérica e segura: nunca cita provedor, chave ou modelo.
  constructor(kind, message) {
    super(message);
    this.kind = kind; // "busy" | "unavailable" | "invalid" | "no_keys"
  }
}

const health = new Map(); // "PREFIXO:numero" -> estado
const cursor = new Map(); // prefixo -> próximo índice do rodízio

export function discoverKeys(env, prefix) {
  const re = new RegExp(`^${prefix}(?:_(\\d+))?$`);
  const found = [];
  const seen = new Set();
  for (const [name, value] of Object.entries(env || {})) {
    const m = re.exec(name);
    if (!m || typeof value !== "string") continue;
    const key = value.trim();
    if (!key || seen.has(key)) continue; // repetida é ignorada
    seen.add(key);
    found.push({ number: Number(m[1] || 1), key, bare: m[1] === undefined });
  }
  // A variável sem número vem antes de "_1" se existir.
  found.sort((a, b) => a.number - b.number || (b.bare ? 1 : 0) - (a.bare ? 1 : 0));
  const used = new Set();
  return found.filter((k) => (used.has(k.number) ? false : (used.add(k.number), true)));
}

function state(prefix, number) {
  const id = `${prefix}:${number}`;
  if (!health.has(id)) {
    health.set(id, { fails: 0, until: 0, lastOk: 0 });
  }
  return health.get(id);
}

function plan(prefix, keys) {
  const now = Date.now();
  const total = keys.length;
  const start = (cursor.get(prefix) || 0) % total;
  const rank = (i) => (i - start + total) % total;
  const usable = keys
    .map((k, i) => ({ k, i, s: state(prefix, k.number) }))
    .filter((x) => x.s.until <= now)
    .sort((a, b) => a.s.fails - b.s.fails || a.s.lastOk - b.s.lastOk || rank(a.i) - rank(b.i));
  if (usable.length) cursor.set(prefix, (usable[0].i + 1) % total);
  return usable.map((x) => x.k);
}

function markOk(prefix, number) {
  const s = state(prefix, number);
  s.fails = 0;
  s.until = 0;
  s.lastOk = Date.now();
}

function markFail(prefix, number, kind, retryAfterMs, daily) {
  const s = state(prefix, number);
  s.fails += 1;
  let cooldown = 0;
  if (kind === "auth") cooldown = AUTH_COOLDOWN_MS;
  else if (kind === "rate") cooldown = daily ? DAILY_COOLDOWN_MS : Math.max(retryAfterMs || 0, RATE_COOLDOWN_MS);
  else if (kind === "not_found") cooldown = NOT_FOUND_COOLDOWN_MS;
  else if (s.fails >= FAILURE_THRESHOLD) cooldown = FAILURE_COOLDOWN_MS;
  if (cooldown) s.until = Math.max(s.until, Date.now() + cooldown);
}

function classify(status) {
  if (status === 429 || status === 402) return "rate";
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not_found";
  if (status === 408 || status >= 500) return "transient";
  return "invalid"; // 400/422...: falharia em qualquer chave, não rotaciona
}

async function looksDaily(response) {
  try {
    const text = (await response.clone().text()).slice(0, 2000);
    return /per\s?day|daily|quota exceeded for.*day/i.test(text);
  } catch {
    return false;
  }
}

/**
 * Executa `attempt(key, signal)` (que deve devolver um Response) tentando as
 * chaves em rodízio. Devolve { response, keyNumber } na primeira que der certo.
 * Se o pedido for inválido (400/422), devolve essa resposta sem trocar de chave.
 */
export async function withRotation(env, prefix, attempt) {
  const keys = discoverKeys(env, prefix);
  return rotateOver(prefix, keys, (item, signal) => attempt(item.key, signal));
}

/**
 * Versão genérica: `items` é uma lista de { number, ...qualquerCoisa } (por exemplo
 * pares conta+token) e `attempt(item, signal)` recebe o item inteiro.
 */
export async function rotateOver(poolId, items, attempt) {
  const prefix = poolId;
  const keys = items;
  if (!keys.length) throw new PoolError("no_keys", "Serviço temporariamente indisponível.");

  const order = plan(prefix, keys);
  if (!order.length) {
    throw new PoolError("busy", "Estamos com muita demanda agora. Tente novamente em instantes.");
  }

  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let lastKind = "transient";

  for (let i = 0; i < order.length; i++) {
    if (i > 0 && Date.now() >= deadline) break;
    const item = order[i];
    const { number } = item;
    const budget = Math.max(1000, Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now()));
    let response;
    try {
      response = await attempt(item, AbortSignal.timeout(budget));
    } catch {
      markFail(prefix, number, "transient");
      lastKind = "transient";
      continue; // timeout ou queda de conexão: próxima chave
    }

    if (response.ok) {
      markOk(prefix, number);
      return { response, keyNumber: number };
    }

    const kind = classify(response.status);
    if (kind === "invalid") return { response, keyNumber: number };

    const ra = Number(response.headers.get("retry-after"));
    markFail(prefix, number, kind, Number.isFinite(ra) ? ra * 1000 : 0, kind === "rate" && (await looksDaily(response)));
    lastKind = kind;
  }

  if (lastKind === "rate") throw new PoolError("busy", "Estamos com muita demanda agora. Tente novamente em instantes.");
  throw new PoolError("unavailable", "Serviço temporariamente indisponível. Tente novamente em instantes.");
}

// Diagnóstico (sem segredos): útil para uma rota /api/admin protegida.
export function poolStatus(env, prefix) {
  const now = Date.now();
  return discoverKeys(env, prefix).map(({ number }) => {
    const s = state(prefix, number);
    return { key: number, available: s.until <= now, cooldownSeconds: Math.max(0, Math.round((s.until - now) / 1000)), fails: s.fails };
  });
}
