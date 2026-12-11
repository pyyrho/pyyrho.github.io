import { plans } from "../js/plan-catalog.js";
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
export function searchOptions(text) {
  const q = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const news = /\b(noticias?|manchetes?|acontecimentos?|aconteceu)\b/.test(q);
  let range;
  if (/\b(hoje|ultimas 24 horas)\b/.test(q)) range = "day";
  else if (
    /\b(ontem|[dn]?esta semana|ultima semana|ultimos (?:7|sete) dias)\b/.test(q)
  )
    range = "week";
  else if (/\b([dn]?este mes|ultimo mes|ultimos 30 dias)\b/.test(q))
    range = "month";
  return {
    topic: news ? "news" : "general",
    ...(range ? { time_range: range } : {}),
  };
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
          ...searchOptions(q),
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
// Search indexes often return an archive record and several footnotes for
// the same SEP article. Fetch the introduction from a fixed host, never from
// an arbitrary link returned by search, and only cite it if we read it.
function sepEntry(row) {
  const u = new URL(row.url);
  if (u.origin !== "https://plato.stanford.edu") return;
  const slug =
    u.pathname === "/cgi-bin/encyclopedia/archinfo.cgi"
      ? u.searchParams.get("entry")
      : u.pathname.match(
          /^\/(?:archives\/\w+\/)?entries\/([\w-]+)\/(?:notes\.html)?$/,
        )?.[1];
  if (slug && /^[a-z0-9-]{1,100}$/.test(slug)) return slug;
}

async function preferEntry(rows, signal) {
  const slug = rows.map(sepEntry).find(Boolean);
  if (!slug) return rows;
  const url = "https://plato.stanford.edu/entries/" + slug + "/";
  if (rows[0]?.url === url && rows[0].excerpt) return rows;
  const res = await fetch(url, { signal, redirect: "manual" });
  if (!res.ok || !res.headers.get("Content-Type")?.includes("text/html"))
    return rows;
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let html = "";
  try {
    while (html.length < 64000) {
      const { value, done } = await reader.read();
      if (done) break;
      html += value.slice(0, 64000 - html.length);
      if (/id=["']preamble["'][^>]*>[\s\S]*?<\/div>/i.test(html)) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const title = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const excerpt = html.match(
    /id=["']preamble["'][^>]*>([\s\S]*?)<\/div>/i,
  )?.[1];
  if (!title || !excerpt) return rows;
  return [
    { url, title, excerpt, via: "SEP" },
    ...rows.filter((row) => sepEntry(row) !== slug),
  ];
}

export async function research(text, mode, tier, env) {
  const q = searchQuery(text);
  if (!q) return [];
  const limit = plans[tier].sources,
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
  if (
    domains.includes("plato.stanford.edu") &&
    !/\b(notas?|arquivos?|archives?|rodapé)\b/i.test(q)
  )
    lists[0] = await preferEntry(lists[0], signal).catch(() => lists[0]);
  const mixed = [];
  for (let n = 0; n < limit; n++)
    for (const list of lists) if (list[n]) mixed.push(list[n]);
  return uniqueSources(relevantDates(mixed, q), limit);
}
