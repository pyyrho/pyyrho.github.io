// Rank only public, normalized search records. A ranking signal is not proof.
const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const noise =
  /^(?:cade|proxim[oa]s?|horas?|jogos?|partidas?|jogara|joga|jogar|vai|contra|pesquis\w*|procure|ganhou|ganha|levou|venceu|campeao|vencedor|quem|qual|quais|aconteceu|acontecendo|acontecimentos?|diga|conte|principais|fala|traga|resumo|atualmente|meu|pesquise|ultimas|amanha|recente|sobre|hoje|ontem|agora|noticias?|novidades?|ultim[ao]s?|onde|como|esta|esse|essa|ano|para|uma|com|dos|das|que|sao|mais|atual|recentes?|this|year|the|who|won|winner|quando|ficou|quanto|resultado|confirmado|oficial|fontes?)$/;
export function keyTerms(query) {
  return [
    ...new Set(
      (fold(query).match(/[\p{L}\p{N}]+/gu) || []).filter(
        (w) =>
          (w.length > 2 ||
            /^(?:ai|ia|ue|br|eua|eu|uk|us|f1|ps|vr|ar)$/.test(w)) &&
          !noise.test(w),
      ),
    ),
  ].slice(0, 12);
}
const speculation =
  /\b(?:previsoes|previsao|favoritos?|apostas?|opinioes|rumores?|palpites?|pode (?:ganhar|vencer)|quem (?:deve|vai|pode) (?:ganhar|vencer)|predictions?|could win|odds|who will win|rumou?rs?)\b/;
const confirmed =
  /\b(?:bate|derrota|conquista|fatura|fica com|ergue|defeats|ganhou|venceu|vencedor[a]?s?|ganhador[a]?s?|conquistou|foi eleit[oa]|e eleit[oa]|e [oa] (?:grande )?campea[o]?|leva|levou|vence|ganha|winner[s]?|won|wins|is awarded|campea[o]?)\b/;
const gameTerm = /\b(?:the game awards|game of the year|goty|jogo do ano)\b/;
const site = (row) => new URL(row.url).hostname.replace(/^www\d*\./, "");
function scored(row, plan, terms, now) {
  const host = site(row),
    title = fold(row.title),
    content = fold(row.excerpt);
  const text = title + " " + content;
  const declared = [...title.matchAll(/\b(?:19|20)\d{2}\b/g)].map((m) => m[0]);
  const dated =
    (row.via === "GDELT" ? title : text).match(/\b(?:19|20)\d{2}\b/g) || [];
  const day = /^\d{4}-\d{2}-\d{2}$/.test(row.date);
  const published =
    row.date && Date.parse(row.date + (day ? "T03:00:00Z" : ""));
  const age = Number.isFinite(published) ? (now - published) / 86400000 : null;
  const officialGame = plan.goty && host === "thegameawards.com";
  const calendar = plan.fixture && row.via === "ESPN" && host === "espn.com";
  const authority =
    calendar ||
    officialGame ||
    /(?:^|\.)(?:gov\.br|jus\.br|leg\.br|gov|europa\.eu|un\.org|fifa\.com|oscars\.org|grammy\.com|olympics\.com)$/.test(
      host,
    );
  if (
    plan.goty &&
    !officialGame &&
    (!gameTerm.test(text) ||
      /\b(?:golden joystick|bafta|dice awards|steam awards)\b/.test(title))
  )
    return;
  if (plan.result && plan.year) {
    // Older editions often reappear in news results with a fresh publication date.
    if (declared.length && !declared.includes(plan.year)) return;
    if (dated.length && !dated.includes(plan.year)) return;
    if (
      !dated.length &&
      Number.isFinite(published) &&
      new Date(published).getUTCFullYear() < Number(plan.year)
    )
      return;
  }
  const overlap = terms.filter((t) => text.includes(t)).length;
  if (
    plan.fresh &&
    !plan.goty &&
    terms.length &&
    !overlap &&
    !authority &&
    !terms.some((t) => host.includes(t))
  )
    return;
  const temporal =
    calendar ||
    (plan.year
      ? dated.includes(plan.year) ||
        (Number.isFinite(published) &&
          new Date(published).getUTCFullYear() === Number(plan.year))
      : age !== null && age >= -1 && age <= (plan.live ? 1 : 31));
  const weak =
    (plan.fixture &&
      !calendar &&
      !/\b(?:proxim[oa]s?|schedule|fixture|jogara|onde assistir|horario|calendario|enfrenta|joga|agenda|partidas?|next)\b/.test(
        text,
      )) ||
    (plan.result &&
      (speculation.test(title) ||
        !confirmed.test(text) ||
        (/\b(?:indicados|nominees|candidatos|votacao)\b/.test(title) &&
          !confirmed.test(title))));
  const stale =
    plan.fresh && !plan.year && age !== null && age > (plan.live ? 1 : 90);
  if (plan.live && !plan.year && stale) return;
  if (plan.result && plan.year && weak && speculation.test(title)) return;
  if (plan.fresh && age !== null && age < -1) return;
  if (plan.fixture && stale) return;
  const strength =
    (calendar ? 30 : 0) +
    (!plan.year && age !== null && age >= -0.1 && age <= 3 ? 3 : 0) +
    (plan.result &&
    !plan.year &&
    /\b(?:e campea[o]?|vence|venceu|conquista|conquistou|ganhou|wins?|won|winner)\b/.test(
      title,
    )
      ? 4
      : 0) +
    (authority ? 9 : 0) +
    (temporal ? 6 : 0) +
    Math.min(5, overlap) +
    (row.excerpt && row.via !== "GDELT" ? 2 : 0) +
    (plan.result && !weak ? 7 : 0) -
    (weak ? 14 : 0) -
    (stale ? 10 : 0);
  return { row, host, strength, weak, stale, temporal, authority };
}
export function assess(rows, plan, limit, now = Date.now()) {
  if (!plan.fresh)
    return {
      rows: rows.slice(0, limit),
      enough: rows.some((row) => row.excerpt),
    };
  const terms = keyTerms(plan.main);
  let candidates = rows
    .map((row) => scored(row, plan, terms, now))
    .filter(Boolean);
  candidates.sort((a, b) => b.strength - a.strength);
  // A pre-match preview can stay in today's search results after the final
  // whistle. When a verified fixture exists, omit competing, undated teasers.
  if (plan.fixture && candidates.some(c=>c.row.via==="ESPN")) {
    const clubs = candidates.filter(c=>c.row.via==="ESPN");
    candidates = candidates.filter(c=> c.row.via==="ESPN" ||
      clubs.some(game=>game.row.title.split(" x ").every(name=>fold(c.row.title+" "+c.row.excerpt).includes(fold(name)))));
  }
  // Suppress predictions and unrelated older results when there is evidence.
  if (candidates.some((c) => !c.weak && !c.stale))
    candidates = candidates.filter((c) => !c.weak && !c.stale);
  const hosts = new Set(),
    titles = new Set(),
    lead = [],
    extra = [];
  let strong = 0;
  for (const item of candidates) {
    const key = fold(item.row.title).replace(/\W/g, "");
    if (key && titles.has(key)) continue;
    titles.add(key);
    if (hosts.has(item.host)) extra.push(item.row);
    else {
      hosts.add(item.host);
      lead.push(item.row);
      if (
        !item.weak &&
        !item.stale &&
        (item.temporal || (item.authority && !plan.live)) &&
        item.row.excerpt &&
        item.row.via !== "GDELT"
      )
        strong++;
    }
  }
  return {
    rows: lead.concat(extra).slice(0, limit),
    enough: strong >= (plan.result || plan.live ? 2 : 1),
  };
}
