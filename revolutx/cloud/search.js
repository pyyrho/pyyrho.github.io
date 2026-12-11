import { credential } from "./providers.js";
import {
  crossref,
  news,
  relevantDates,
  uniqueSources,
  searchQuery,
} from "../js/research.js";
const named = [
  [/philpapers/i, "philpapers.org"],
  [/\bSEP\b|stanford encyclopedia/i, "plato.stanford.edu"],
  [/arxiv/i, "arxiv.org"],
  [/reddit/i, "reddit.com"],
];
function domainsFor(query, mode) {
  const direct = named.filter(([r]) => r.test(query)).map(([, d]) => d);
  if (direct.length) return direct;
  if (mode === "community") return ["reddit.com"];
  if (mode === "academic")
    return /filos|lógica|logica|epistem|ética|metaf[ií]s/i.test(query)
      ? ["plato.stanford.edu", "philpapers.org", "iep.utm.edu"]
      : ["arxiv.org", "pubmed.ncbi.nlm.nih.gov", "scielo.br", "doi.org"];
  return [];
}
async function indexed(env, q, domains, limit, signal) {
  if (credential(env, "tavily"))
    try {
      const res = await fetch("https://api.tavily.com/search", {
        method: "POST",
        signal,
        redirect: "manual",
        headers: {
          Authorization: "Bearer " + credential(env, "tavily"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query: q,
          max_results: limit,
          search_depth: "basic",
          include_answer: false,
          ...(domains.length ? { include_domains: domains } : {}),
          ...(/\b(hoje|ontem|esta semana)\b/i.test(q)
            ? { time_range: "week" }
            : {}),
        }),
      });
      if (res.ok) {
        const rows = (await res.json()).results.map((x) => ({
          url: x.url,
          title: x.title,
          excerpt: x.content,
          date: x.published_date,
          via: "Tavily",
        }));
        if (rows.length) return rows;
      }
    } catch {}
  if (!credential(env, "serper") || signal.aborted) return [];
  const scope = domains.length
    ? " (" + domains.map((d) => "site:" + d).join(" OR ") + ")"
    : "";
  const r = await fetch("https://google.serper.dev/search", {
    method: "POST",
    signal,
    redirect: "manual",
    headers: {
      "X-API-KEY": credential(env, "serper"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ q: q + scope, gl: "br", hl: "pt-br", num: limit }),
  });
  if (!r.ok) return [];
  return ((await r.json()).organic || []).map((x) => ({
    url: x.link,
    title: x.title,
    excerpt: x.snippet,
    date: x.date,
    via: "Google via Serper",
  }));
}
export async function research(text, mode, tier, env) {
  const q = searchQuery(text);
  if (!q) return [];
  const limit = tier === "prisma" ? 8 : 4,
    domains = domainsFor(q, mode),
    signal = AbortSignal.timeout(8500);
  const work = [indexed(env, q, domains, limit, signal)];
  if (mode === "academic" && !named.some(([r]) => r.test(q)))
    work.push(crossref(q, Math.min(4, limit), signal));
  if (
    mode === "web" &&
    !credential(env, "tavily") &&
    !credential(env, "serper")
  )
    work.push(news(q, limit, signal));
  const lists = (await Promise.allSettled(work)).map((v) =>
    v.status === "fulfilled" ? v.value : [],
  );
  if (domains.length)
    lists[0] = lists[0].filter((r) => {
      try {
        const h = new URL(r.url).hostname;
        return domains.some((d) => h === d || h.endsWith("." + d));
      } catch {
        return false;
      }
    });
  const mixed = [];
  for (let n = 0; n < limit; n++)
    for (const list of lists) if (list[n]) mixed.push(list[n]);
  return uniqueSources(relevantDates(mixed, q), limit);
}
