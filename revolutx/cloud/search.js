import { photoSources } from "./illustration.js";
import { plans } from "../js/plan-catalog.js";
import { credential } from "./providers.js";
import {
  crossref,
  publicSearch,
  asksForPhoto,
  factPlan,
  scienceTopic,
  science,
  relevantDates,
  uniqueSources,
  searchQuery,
  routeSearch,
} from "../js/research.js";
import {
  googleNews,
  footballSchedule,
  fixtureCalendar,
  topicFor,
} from "./current.js";
import { resultPlan, rankOutcomes } from "./outcomes.js";
import { assess } from "../js/evidence.js";
import { catalogRequest, searchCatalog } from "./catalogs.js";
const named = [
  [/\bopenalex\b/i, "openalex.org"],
  [/\bsemantic scholar\b/i, "semanticscholar.org"],
  [/\bopen library\b/i, "openlibrary.org"],
  [/\bstack overflow\b/i, "stackoverflow.com"],
  [/\bmath(?:ematics)? stack exchange\b/i, "math.stackexchange.com"],
  [/\b(?:no|do|pelo|via|em|site:)\s*github\b/i, "github.com"],
  [/philpapers/i, "philpapers.org"],
  [/\bSEP\b|stanford encyclopedia/i, "plato.stanford.edu"],
  [/arxiv/i, "arxiv.org"],
  [/pubmed/i, "pubmed.ncbi.nlm.nih.gov"],
  [/europe pmc/i, "europepmc.org"],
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
    /\b(ontem|[dn]?es(?:ta|sa) semana|ultima semana|ultimos (?:7|sete) dias)\b/.test(
      q,
    )
  )
    range = "week";
  else if (/\b([dn]?es(?:te|se) mes|ultimo mes|ultimos 30 dias)\b/.test(q))
    range = "month";
  return {
    topic: news ? "news" : "general",
    ...(range ? { time_range: range } : {}),
  };
}
async function tavily(env, q, domains, limit, signal, options) {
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
          include_published_date: true,
          ...options,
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
  return [];
}
async function serper(env, q, domains, limit, signal) {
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

// A partial provider outage must not consume the whole search budget.
// Only use fixed provider endpoints. Never fetch an arbitrary result URL.
function restricted(rows, domains) {
  if (!domains.length) return rows;
  return rows.filter((row) => {
    const h = new URL(row.url).hostname;
    return domains.some((d) => h === d || h.endsWith("." + d));
  });
}
export async function research(text, mode, tier, env) {
  if (mode === "off") return [];
  const q = searchQuery(text);
  if (!q || routeSearch(q, "web") === "off") return [];
  // Public discovery never grants access to personal repositories or files.
  if (
    /\bgithub\b/i.test(q) &&
    /\b(?:meus? (?:arquivos?|projetos?|reposit[óo]rios?)|(?:reposit[óo]rios?|projetos?) privados?)\b/i.test(
      q,
    )
  )
    return [];
  const limit = plans[tier].sources,
    domains = domainsFor(q, mode);
  const deadline = AbortSignal.timeout(13500);
  const budget = (ms) => AbortSignal.any([deadline, AbortSignal.timeout(ms)]);
  const direct = mode === "community" ? null : catalogRequest(q);
  if (direct && domains.length <= 1 && !factPlan(q).fresh) {
    const rows = await searchCatalog(
      direct.topic,
      direct.kind,
      budget(4600),
    ).catch(() => []);
    if (rows.length) return rows.slice(0, limit);
    if (!domains.length && direct.kind === "github") domains.push("github.com");
  }
  const openWeb = mode === "web" && !domains.length;
  const plan = openWeb ? resultPlan(factPlan(q)) : factPlan(q);
  const outcome = plan.outcome;
  const candidates = [],
    wanted = plan.fresh ? Math.min(limit * 2 + 2, 14) : limit;
  const signal = budget(4600);
  const indexed = credential(env, "tavily");
  const google = credential(env, "serper");
  const options = searchOptions(q);
  if (!options.time_range && plan.live) options.time_range = "day";
  if (plan.fixture) delete options.time_range;
  const main = mode === "web" ? plan.main : q;
  const current = openWeb && plan.fresh;
  const work = [];
  const photo = openWeb && !current && asksForPhoto(q);
  if (photo) work.push(photoSources(q, signal));
  let hasNewsResponse = false;
  // Ask each paid index at most once. The public lookup has no API keys.
  if (current) {
    if (plan.fixture) {
      work.push(
        footballSchedule(plan, budget(11500)),
        fixtureCalendar(plan, budget(7400)),
      );
    }
    if (google)
      work.push(serper(env, outcome?.primary || main, domains, wanted, signal));
    work.push(
      googleNews(plan, budget(7900)).then((rows) => {
        hasNewsResponse = true;
        return rows;
      }),
    );
  } else if (indexed)
    work.push(tavily(env, main, domains, wanted, signal, options));
  else if (google) work.push(serper(env, main, domains, wanted, signal));
  if (mode === "academic") {
    const scoped = named.some(([r]) => r.test(q));
    if (!scoped) work.push(crossref(q, Math.min(4, limit), signal));
    if ((!scoped && scienceTopic(q)) || /europe pmc/i.test(q))
      work.push(science(q, Math.min(4, limit), signal));
  }
  async function collect(calls) {
    const lists = (await Promise.allSettled(calls)).map((r) => {
      if (r.status !== "fulfilled" || !Array.isArray(r.value)) return [];
      if (outcome && r.value.some((x) => x.via === "Google Notícias")) {
        // All feed rows have already passed the fixed-host XML parser.
        // Keep the publisher identity until syndicated headlines are grouped.
        return r.value;
      }
      const rows = uniqueSources(r.value, wanted);
      // The academic domain hint applies to the search indexes, not DOI records.
      return domains.length &&
        !rows.every((row) => ["Europe PMC", "Crossref"].includes(row.via))
        ? restricted(rows, domains)
        : rows;
    });
    if (outcome) {
      candidates.push(...lists.flat());
      return rankOutcomes(relevantDates(candidates, q), plan, limit);
    }
    for (let i = 0; i < wanted; i++)
      for (const list of lists) if (list[i]) candidates.push(list[i]);
    const rows = uniqueSources(relevantDates(candidates, q), 40);
    if (current && plan.fixture) {
      // A past preview often has today's publication date. Explicit calendars
      // take precedence. Retain genuinely matching news for broadcast details.
      const schedules = rows.filter(
        (r) => r.via === "ESPN" || r.via === "Fixtur.es",
      );
      if (schedules.length) {
        const coverage = rows.filter(
          (r) =>
            !schedules.includes(r) &&
            schedules.some((g) =>
              g.title
                .split(" x ")
                .every((n) => r.title.toLowerCase().includes(n.toLowerCase())),
            ),
        );
        return {
          rows: schedules.concat(coverage).slice(0, limit),
          enough: true,
        };
      }
    }
    return assess(rows, plan, limit);
  }
  let chosen = await collect(work);
  if (!chosen.enough && !deadline.aborted) {
    const retry = budget(4600);
    const next = [];
    if (
      outcome &&
      !chosen.direct &&
      hasNewsResponse &&
      outcome.retry !== outcome.query
    )
      next.push(googleNews(plan, retry, true));
    if (current && indexed) {
      const alternate = plan.fixture
        ? topicFor(plan) + " calendário " + plan.today.slice(0, 4)
        : outcome && !plan.goty
          ? outcome.retry
          : main;
      next.push(
        tavily(env, alternate.slice(0, 320), domains, wanted, retry, options),
      );
    } else if (!current && indexed && google)
      next.push(serper(env, main, domains, wanted, retry));
    if (
      openWeb && !photo &&
      (!chosen.rows.length ||
        chosen.rows.length < 2 ||
        !current ||
        (plan.result && indexed))
    )
      next.push(publicSearch(q, mode, retry));
    if (next.length) chosen = await collect(next);
  }
  if (
    domains.includes("plato.stanford.edu") &&
    !/\b(notas?|arquivos?|archives?|rodapé)\b/i.test(q)
  )
    return uniqueSources(
      await preferEntry(chosen.rows, budget(2300)).catch(() => chosen.rows),
      limit,
    );
  return chosen.rows;
}
