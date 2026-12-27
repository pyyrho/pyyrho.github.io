import { discoverKeys, PoolError, withRotation } from "./keypool.js";

const slots = { essential: 0, prisma: 1, apex: 2 };

export function cleanKey(value) {
  if (typeof value !== "string") return "";
  const key = value.trim().replace(/^(['"])(.*)\1$/, "$2").trim().replace(/^Bearer\s+/i, "");
  return /^[\x21-\x7e]+$/.test(key) && !/^(?:null|undefined)$/i.test(key) ? key : "";
}

// Number each provider independently. Legacy aliases only supply slot 1.
export function chatKeys(env, prefix, fallback, tier) {
  const values = { [prefix]: fallback };
  for (const name of Object.keys(env)) {
    if (name.startsWith(prefix + "_") && /^\d+$/.test(name.slice(prefix.length + 1)))
      values[name] = cleanKey(env[name]);
  }
  const keys = discoverKeys(values, prefix);
  // Give the first extra key to the plan that prefers this provider.
  const first = prefix === "GROQ_API_KEY" ? 1 : 0;
  return keys.length < 3 ? keys :
    keys.filter((_, i) => (i + first) % 3 === slots[tier]);
}

export async function rotate(keys, prefix, tier, signal, send) {
  if (!keys.length) throw new PoolError("no_keys", "Serviço temporariamente indisponível.");
  signal?.throwIfAborted();
  if (keys.length === 1) return send(keys[0].key, signal);
  const scope = tier + "_" + prefix;
  const pool = Object.fromEntries(keys.map(({ number, key }) => [scope + "_" + number, key]));
  try {
    const { response } = await withRotation(pool, scope, async (key, timeout) => {
      // Stop the pool immediately when the outer provider budget runs out.
      if (signal?.aborted) return new Response(null, { status: 499 });
      const controller = new AbortController();
      const expire = () => controller.abort();
      timeout.addEventListener("abort", expire, { once: true });
      try {
        const res = await send(key, signal ? AbortSignal.any([signal, controller.signal]) : controller.signal);
        if (res.ok) return res;
        if (res.status === 400 && prefix === "GEMINI_API_KEY") {
          const body = await res.json().catch(() => null);
          if (body?.error?.details?.some?.(d =>
            d?.reason === "API_KEY_INVALID" || d?.reason === "API_KEY_EXPIRED"))
            return new Response(null, { status: 401 });
          return new Response(null, { status: 400 });
        }
        if ([402, 429].includes(res.status)) {
          const text = await res.text().catch(() => "");
          return new Response(text.slice(0, 2000), {
            status: res.status, headers: { "retry-after": res.headers.get("retry-after") || "0" }
          });
        }
        if ([401, 403, 404, 408].includes(res.status) || res.status >= 500)
          await res.body?.cancel().catch(() => {});
        return res;
      } finally {
        // A successful SSE stream keeps only the caller's original deadline.
        timeout.removeEventListener("abort", expire);
      }
    });
    signal?.throwIfAborted();
    return response;
  } catch (error) {
    signal?.throwIfAborted();
    if (!(error instanceof PoolError)) throw error;
    return new Response(null, { status: error.kind === "busy" ? 429 : 503 });
  }
}
