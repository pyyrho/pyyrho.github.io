import { searchQuery, uniqueSources, routeSearch } from "../js/research.js";

// These public catalogs are opt-in. No account data, arbitrary URLs, code or
// authorizations are passed to the upstream. Result links use canonical IDs.
export const publicCatalogs = ["github", "stackoverflow", "math"];
// The chat can use the same public catalogs as the research tab. Match only
// direct searches for listings. A question about a repo or a programming
// problem still needs a source with actual content, not just titles.
export function catalogRequest(text) {
  const request = searchQuery(text);
  if (!request || routeSearch(request, "web") === "off") return;
  const body = request.replace(
    /^(?:(?:por favor|chat)[, ]+)?(?:pesquis[ae]|busque|procure|encontre|consulte)\s+/i,
    "",
  );
  if (body === request) return;
  const prefix = body.match(
    /^(?:(?:no|na|em)\s+)?(github|stack overflow|math(?:ematics)? stack exchange)\s*[:,]?\s+(.+)$/i,
  );
  const suffix =
    !prefix &&
    body.match(
      /^(.+?)\s+(?:no|na|em)\s+(github|stack overflow|math(?:ematics)? stack exchange)[?!.]*$/i,
    );
  if (!prefix && !suffix) return;
  const site = prefix ? prefix[1] : suffix[2];
  const terms = prefix ? prefix[2] : suffix[1];
  const kind = /^github$/i.test(site)
    ? "github"
    : /^stack/i.test(site)
      ? "stackoverflow"
      : "math";
  const listing =
    kind === "github"
      ? /^(?:reposit[óo]rios?|projetos?|bibliotecas?)\s+(?:p[úu]blicos?\s+)?(?:para |sobre |de |em |com )?(.+)$/i
      : /^(?:perguntas?|quest[õo]es|discuss[õo]es)\s+(?:sobre |de |com )?(.+)$/i;
  const topic = terms
    .match(listing)?.[1]
    .replace(/[?!.]+$/, "")
    .trim();
  if (
    !topic ||
    !/[\p{L}\d]/u.test(topic) ||
    /\b(?:privad[oa]s?|minh[oa]s?|meus?|login|token|senha|anexo|credenciais|acesso)\b|[{}@]/i.test(
      topic,
    )
  )
    return;
  return { kind, topic };
}
const date = (s) =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
const decode = (text) =>
  String(text || "").replace(
    /&(amp|lt|gt|quot|#39);/g,
    (_, key) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[key],
  );
let stackPause = 0;
export async function searchCatalog(query, kind, signal) {
  return readCatalog(query, kind, signal);
}
// Fixed anonymous check for both Stack Exchange communities. Ordinary status
// requests never consume the public API quota. Cache only a coarse outcome.
let communityHealth;
export async function verifyCommunity() {
  if (communityHealth?.until > Date.now()) return communityHealth.result;
  if (stackPause > Date.now()) return { state: "limited" };
  const result = { state: "network" };
  communityHealth = {
    until: Date.now() + 300000,
    result: { state: "pending" },
  };
  try {
    const sources = await readCatalog(
      "Taylor series",
      "math",
      AbortSignal.timeout(7000),
      result,
    );
    if (sources.length) result.state = "available";
  } catch {
    // Do not expose exception or response text.
  }
  communityHealth.result = result;
  return result;
}
async function readCatalog(query, kind, signal, diagnostic) {
  const q = searchQuery(query);
  if (!q || !publicCatalogs.includes(kind) || routeSearch(q, "web") === "off")
    return [];
  const repo = kind === "github";
  if (!repo && stackPause > Date.now()) return [];
  const url = new URL(
    repo
      ? "https://api.github.com/search/repositories"
      : "https://api.stackexchange.com/2.3/search",
  );
  url.search = new URLSearchParams(
    repo
      ? { q, per_page: "5" }
      : {
          site: kind,
          intitle: q,
          order: "desc",
          sort: "relevance",
          pagesize: "5",
        },
  );
  // Worker compatibility date 2026-06-01. Start a fresh request with
  // public headers only. Reject redirects below without following Location.
  const res = await fetch(url, {
    redirect: "manual",
    signal,
    headers: {
      "User-Agent": "Revolutx-Studio (+https://pyyrho.github.io/revolutx/)",
      Accept: repo ? "application/vnd.github+json" : "application/json",
    },
  });
  if (diagnostic) {
    diagnostic.status = res.status;
    diagnostic.state = res.ok ? "invalid_response" : "unavailable";
  }
  if(!repo && res.status===400 && Number(res.headers.get("Content-Length"))<=4096){
    // The public API can also return a throttling error in a 400 JSON envelope.
    const body=await res.json().catch(()=>null);
    if(body?.error_id===502 || body?.error_name==="throttle_violation"){
      stackPause = Date.now()+Math.max(60,Number(body.backoff)||300)*1000;
      if(diagnostic)diagnostic.state="limited";
    }
    return [];
  }
  if (!repo && res.status === 429) {
    const seconds = Number(res.headers.get("Retry-After")) || 60;
    stackPause = Date.now() + Math.max(60, seconds) * 1000;
    if (diagnostic) diagnostic.state = "limited";
  }
  if (
    !res.ok ||
    !res.body ||
    Number(res.headers.get("Content-Length")) > 400000
  )
    return [];
  const reader = res.body.getReader(),
    decodeText = new TextDecoder();
  let size = 0,
    raw = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 400000) return [];
      raw += decodeText.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const data = JSON.parse(raw + decodeText.decode());
  if (!repo && Number.isInteger(data?.backoff) && data.backoff > 0)
    stackPause = Date.now() + data.backoff * 1000;
  if (!Array.isArray(data?.items)) return [];
  if (diagnostic)
    diagnostic.state = data.items.length ? "invalid_items" : "empty";
  return uniqueSources(
    data.items.slice(0, 5).flatMap((r) => {
      if (repo) {
        if (
          !r ||
          r.private !== false ||
          typeof r.full_name !== "string" ||
          !/^[\w-]{1,48}\/[\w.-]{1,100}$/.test(r.full_name) ||
          /\/\.{1,2}$/.test(r.full_name)
        )
          return [];
        return [
          {
            url: "https://github.com/" + r.full_name,
            title: r.full_name,
            via: "GitHub",
            date: date(r.created_at),
            excerpt: [r.language, r.description, r.archived ? "Arquivado" : ""]
              .filter((v) => typeof v === "string" && v)
              .join(" · "),
          },
        ];
      }
      if (
        !r ||
        !Number.isSafeInteger(r.question_id) ||
        r.question_id < 1 ||
        typeof r.title !== "string"
      )
        return [];
      const math = kind === "math";
      const tags = Array.isArray(r.tags)
        ? r.tags.slice(0, 5).map(decode).join(", ")
        : "";
      return [
        {
          url:
            (math
              ? "https://math.stackexchange.com"
              : "https://stackoverflow.com") +
            "/questions/" +
            r.question_id,
          title: decode(r.title),
          via: math ? "Mathematics Stack Exchange" : "Stack Overflow",
          date:
            Number.isInteger(r.creation_date) &&
            r.creation_date > 0 &&
            r.creation_date < 1e10
              ? new Date(r.creation_date * 1000).toISOString().slice(0, 10)
              : "",
          excerpt: [
            r.accepted_answer_id
              ? "Tem resposta aceita pelo autor"
              : "Discussão da comunidade",
            tags,
          ]
            .filter(Boolean)
            .join(" · "),
        },
      ];
    }),
    5,
  );
}
