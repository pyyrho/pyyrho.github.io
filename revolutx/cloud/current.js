// Public indexes. Never follow a search result or put credentials in a
// public request. Timeouts and response limits apply to decompressed bytes.
import { cleanText, brasiliaDate } from "../js/research.js";
import { keyTerms } from "../js/evidence.js";
async function read(url, signal, limit) {
  const res = await fetch(url, {
    signal,
    redirect: "manual",
    credentials: "omit",
    headers: {
      Accept: url.startsWith("https://news.google.com/")
        ? "application/rss+xml, text/xml"
        : url.startsWith("https://ics.fixtur.es/")
          ? "text/calendar"
          : "application/json",
    },
  });
  if (!res.ok || !res.body) throw Error("index");
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let total = 0,
    text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      total += value.byteLength;
      if (total > limit) throw Error("size");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
const normalize = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const entities = {
  quot: '"',
  apos: "'",
  amp: "&",
  lt: "<",
  gt: ">",
  nbsp: " ",
};
function field(item, name) {
  const value =
    item.match(
      new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">", "i"),
    )?.[1] || "";
  return value
    .trim()
    .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
    .replace(
      /&(quot|apos|amp|lt|gt|nbsp|#\d{1,7}|#x[\da-fA-F]{1,6});/g,
      (_, key) => {
        if (entities[key]) return entities[key];
        const cp = Number(key.slice(1).replace(/^x/, "0x"));
        return cp > 31 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
      },
    );
}
export function parseHeadlines(xml, now = Date.now(), preserveOrder = false) {
  if (!/<rss\b/i.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml)) return [];
  const rows = [];
  for (const segment of xml.split(/<item>/i, 121).slice(1)) {
    const item = segment.split("</item>", 1)[0];
    if (item.length > 32000) continue;
    const url = field(item, "link");
    if (
      !/^https:\/\/news\.google\.com\/(?:rss\/)?articles\/[\w-]{3,1600}(?:\?[^\s<>]{1,200})?$/.test(
        url,
      )
    )
      continue;
    const stamp = Date.parse(field(item, "pubDate"));
    if (!Number.isFinite(stamp) || stamp > now + 600000) continue;
    const title = cleanText(field(item, "title"), 180);
    if (!title) continue;
    const publisher = cleanText(field(item, "source"), 48);
    let publisherHost = "";
    const source = item.match(
      /<source\s+[^>]*?url=["'](https:\/\/[^"']+)["']/i,
    )?.[1];
    try {
      if (source)
        publisherHost = new URL(source).hostname.replace(/^www\./, "");
    } catch {}
    rows.push({
      url,
      publisher: publisherHost || normalize(publisher),
      title:
        !publisher || title.includes(publisher)
          ? title
          : title + " - " + publisher,
      excerpt: "",
      via: "Google Notícias",
      date: new Date(stamp).toISOString(),
    });
  }
  return preserveOrder
    ? rows
    : rows.sort((a, b) => b.date.localeCompare(a.date));
}

export function topicFor(plan) {
  if (plan.goty)
    return (
      "The Game Awards " +
      plan.year +
      " Game of the Year winner"
    ).replace(/ +/g, " ");
  const subject = plan.main
    .replace(
      /^(?:(?:oi|chat|por favor|me (?:diz|diga|fala)|você sabe|vc sabe)[, ]+)*(?:cad[eê](?: que [eé])?|qual (?:foi|[eé]|será)|quem (?:foi|[eé])?|quando (?:[eé]|será)|quais (?:são|foram)|onde (?:vai ser|será)|o que aconteceu|me conte|me fale)\s+(?:[oa]s? )?/i,
      "",
    )
    .replace(
      /^(?:ganhou|venceu|levou|conquistou|campe[aã]o|vencedor)\s+(?:[oa] |d[ao] |de )?/i,
      "",
    )
    .replace(/[?!]+$/, "")
    .trim();
  return (subject || plan.main).slice(0, 240);
}
export async function googleNews(plan, signal, retry = false) {
  const topic =
    topicFor(plan)
      .replace(
        /^(?:(?:quais (?:as|são as)|me (?:mostre|dê)|as) )?(?:últimas |principais )?(?:notícias|novidades|manchetes|atualizações)(?: (?:de|da|do|sobre))? /i,
        "",
      )
      .replace(/\b(?:de hoje|de ontem|recentes|agora)\s*$/i, "")
      .trim() || topicFor(plan);
  const previous = plan.year && !plan.today.startsWith(plan.year);
  const period = previous
    ? ""
    : plan.live
      ? " when:1d"
      : plan.fixture
        ? " when:14d"
        : plan.result
          ? " when:30d"
          : " when:14d";
  const award =
    plan.result &&
    !plan.goty &&
    /\b(?:campea[o]?|torneio|copa|campeonato|liga)\b/.test(
      normalize(plan.main),
    );
  const terms = plan.outcome
    ? retry
      ? plan.outcome.retry
      : plan.outcome.query
    : (award ? topic + " campeão" : topic) + period;
  const url =
    "https://news.google.com/rss/search?q=" +
    encodeURIComponent(terms) +
    "&hl=pt-BR&gl=BR&ceid=BR:pt-419";
  const items = parseHeadlines(
    await read(url, signal, 768000),
    Date.now(),
    !!plan.outcome,
  );
  if (plan.outcome) return items;
  const keys = keyTerms(topic);
  // Sort the whole feed before applying the tier limit. A hundred newer
  // stories about the wrong competition can otherwise obscure the winner.
  const weight = (row) => {
    const t = normalize(row.title);
    return (
      keys.filter((k) => t.includes(k)).length * 3 +
      (plan.result &&
      /\b(?:e campea[o]?|conquista|ganhou|venceu|vence|winner|wins|vencedor)\b/.test(
        t,
      )
        ? 4
        : 0) +
      (plan.fixture &&
      /\b(?:proxim[oa]s?|agenda|calendario|horario|jogara)\b/.test(t)
        ? 2
        : 0)
    );
  };
  return items.sort((a, b) => weight(b) - weight(a));
}
function club(plan) {
  const s = normalize(plan.main);
  if (
    /\b(futsal|basquete|nba|volei|sub \d+|base|americano|tenis|esports|beisebol)\b/.test(
      s,
    )
  )
    return "";
  const after = s.match(
    /\b(?:jogos?|partidas?|duelos?|adversari[oa]s?|confrontos?|jogo de hoje|next (?:game|match)s?) (?:d[oa]s?|de|para [oa]|of|for) (.+)$/,
  )?.[1];
  const before = s.match(
    /(?:^|\b(?:o|a|quando|horas|dia|quem) )([a-z0-9 ]{2,55}?) (?:volta a jogar|entra em campo|joga|vai jogar|jogara|enfrenta)\b/,
  )?.[1];
  return (after || before || "")
    .replace(/\b(?:feminin[oa]|masculin[oa]|women s|women)\b/g, "")
    .replace(
      /^(?:(?:quando|contra quem|que horas|que dia|onde|qual dia|que|e|o|a) )+/,
      "",
    )
    .replace(
      / (?:hoje|amanha|contra|pela?|pelo|na|no|em|neste|nessa|e que|que horas|e onde|e quando|qual|ao vivo)\b.*$/,
      "",
    )
    .trim();
}
const brTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export async function footballSchedule(plan, signal, now = Date.now()) {
  if (!plan.fixture) return [];
  const name = club(plan);
  if (!name || name.length < 2 || name.length > 56) return [];
  const search = JSON.parse(
    await read(
      "https://site.web.api.espn.com/apis/search/v2?query=" +
        encodeURIComponent(name) +
        "&limit=5&type=team",
      signal,
      128000,
    ),
  );
  const results =
    search.results?.find((r) => r.type === "team")?.contents || [];
  const women = /\b(?:feminin[oa]|women|femenin[oa])\b/.test(
    normalize(plan.main),
  );
  const teams = results.filter(
    (t) =>
      /\b(?:liga f|feminin[oa]|femenin[oa]|frauen|women|wsl|nwsl|femeni|dames)\b/.test(
        normalize(t.subtitle),
      ) === women &&
      /^s:600~t:\d{1,9}$/.test(t.uid) &&
      normalize(t.displayName) === name,
  );
  if (teams.length !== 1) return [];
  const id = teams[0].uid.split(":").pop();
  const data = JSON.parse(
    await read(
      "https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/" +
        id +
        "/schedule?fixture=true",
      signal,
      1500000,
    ),
  );
  if (String(data.team?.id) !== id || normalize(data.team.displayName) !== name)
    return [];
  const today = brasiliaDate(now),
    tomorrow = brasiliaDate(now + 86400000);
  const day = /\bhoje\b/i.test(plan.main)
    ? today
    : /\bamanh[ãa]\b/i.test(normalize(plan.main))
      ? tomorrow
      : null;
  const rows = [];
  for (const e of data.events || []) {
    const comp = e.competitions?.[0],
      start = Date.parse(e.date);
    if (
      !Number.isFinite(start) ||
      start <= now ||
      comp?.status?.type?.state !== "pre" ||
      comp.status.type.name !== "STATUS_SCHEDULED"
    )
      continue;
    if (day && brasiliaDate(start) !== day) continue;
    const pair = comp.competitors;
    if (pair?.length !== 2 || !pair.some((c) => String(c.team?.id) === id))
      continue;
    const title = pair
      .map((c) => cleanText(c.team.displayName, 65))
      .join(" x ");
    const url = /^\d{3,15}$/.test(String(e.id))
      ? "https://www.espn.com/soccer/match/_/gameId/" + e.id
      : e.links?.find((l) =>
          /^https:\/\/www\.espn\.com\/(?:soccer|football)\/match\/_\/gameId\/\d+(?:\/[\w-]+)?$/.test(
            l.href,
          ),
        )?.href;
    if (!url) continue;
    const date =
      e.timeValid === true
        ? brTime.format(start) + " (horário de Brasília)"
        : brasiliaDate(start) + " (horário a confirmar)";
    rows.push({
      url,
      title,
      via: "ESPN",
      excerpt: [
        "Próxima partida programada para " + date,
        title,
        e.league?.name,
        comp.venue?.fullName,
      ]
        .filter(Boolean)
        .join(" · "),
      start,
    });
  }
  return rows
    .sort((a, b) => a.start - b.start)
    .slice(0, /\bproxim[ao]s\b/.test(normalize(plan.main)) ? 3 : 1)
    .map(({ start, ...r }, i) =>
      i
        ? { ...r, excerpt: r.excerpt.replace("Próxima partida", "Partida") }
        : r,
    );
}

// A second, independent source for teams with a published iCalendar feed.
// Only consume confirmed events in UTC. Ignore the calendar's URLs, HTML,
// alarms and other active fields. A missing or ambiguous club is not a match.
export function calendarEvents(text, name, plan, now = Date.now()) {
  const ics = text.replace(/\r?\n[ \t]/g, "");
  if (
    !ics.startsWith("BEGIN:VCALENDAR") ||
    normalize(ics.match(/^X-WR-CALNAME:([^\r\n]+)/m)?.[1]) !== name
  )
    return [];
  const day = /\bhoje\b/.test(normalize(plan.main))
    ? brasiliaDate(now)
    : /\bamanha\b/.test(normalize(plan.main))
      ? brasiliaDate(now + 86400000)
      : null;
  const rows = [];
  for (const e of ics.split("BEGIN:VEVENT", 1200).slice(1)) {
    const block = e.split("END:VEVENT", 1)[0];
    if (!/^STATUS:CONFIRMED\r?$/m.test(block)) continue;
    const match = block.match(
      /^DTSTART:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\r?$/m,
    );
    if (!match) continue;
    const [, y, m, d, h, mi, s] = match;
    const start = Date.parse(
      y + "-" + m + "-" + d + "T" + h + ":" + mi + ":" + s + "Z",
    );
    if (
      !Number.isFinite(start) ||
      start <= now ||
      (day && brasiliaDate(start) !== day)
    )
      continue;
    const teams = cleanText(
      block.match(/^SUMMARY:([^\r\n]+)/m)?.[1],
      154,
    ).split(" - ");
    if (
      teams.length !== 2 ||
      !teams.some((t) => normalize(t) === name) ||
      teams.some((t) => !t.trim())
    )
      continue;
    const stadium = cleanText(block.match(/^LOCATION:([^\r\n]+)/m)?.[1], 80);
    rows.push({ start, title: teams.join(" x "), stadium });
  }
  return rows.sort((a, b) => a.start - b.start);
}
export async function fixtureCalendar(plan, signal, now = Date.now()) {
  if (
    !plan.fixture ||
    /\b(?:feminin[oa]|women|femenin[oa])\b/.test(normalize(plan.main))
  )
    return [];
  const name = club(plan);
  if (
    !/^[a-z0-9]{2,24}(?: [a-z0-9]{1,24}){0,4}$/.test(name) ||
    name.length > 56
  )
    return [];
  const slug = name.replaceAll(" ", "-");
  const text = await read(
    "https://ics.fixtur.es/v2/" + slug + ".ics",
    signal,
    1100000,
  );
  const matches = calendarEvents(text, name, plan, now);
  if (!matches.length) return [];
  const count = /\bproxim[ao]s\b/.test(normalize(plan.main)) ? 3 : 1;
  const list = matches
    .slice(0, count)
    .map(
      (g) =>
        g.title +
        " em " +
        brTime.format(g.start) +
        " (horário de Brasília)" +
        (g.stadium ? " · " + g.stadium : ""),
    );
  return [
    {
      title: matches[0].title,
      url: "https://fixtur.es/en/team/" + slug,
      via: "Fixtur.es",
      excerpt: "Agenda confirmada de futebol. " + list.join(". "),
    },
  ];
}
