// Query and selection policy for questions about *completed* events.
// Shared by the authenticated chat and the anonymous public lookup.
import { keyTerms } from "../js/evidence.js";
import { brasiliaDate, uniqueSources } from "../js/research.js";

const fold = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const yearToken = /\b(?:19|20)\d{2}\b/g;
const scoreboard =
  /\b(?:placar(?: final)?|quanto (?:ficou|foi)(?: o jogo)?|resultado (?:final )?d[oa] (?:jogo|partida|final|classico)|final score)\b/;
const electorate =
  /\b(?:eleic(?:ao|oes)|eleit[ao]s?|reeleit[ao]s?|segundo turno|primeiro turno)\b/;
const contest =
  /\b(?:copa|torneio|campeonato|taca|liga|supercopa|tournament|cup|league|mundial|brasileirao|libertadores|champions)\b/;
const excluded =
  /\b(?:quem (?:pode|deve|vai) (?:vencer|ganhar|levar)|previsao|favoritos?|indicados?|palpites?|odds|quem (?:esta|ta) ganhando)\b/;
const secondary =
  /\b(?:semifina(?:l|is)|quartas|oitavas|repescagem|fase de grupos|classificatoria|sub ?[12]\d|futsal|feminin[oa]|women|juniores|amistoso|basquete|volei|beach soccer|sprint)\b/g;
const subjectStop =
  /^(?:sabe|sabem|voce|voces|pode|poderia|saber|por|favor|foi|quem|dizer|diz|quero|alguem|tem|ultimo|deu|placar|decisao|esse|final|qual|entre|resultado|edicao|temporada|titulos?|jogo|ganhador|ganhadora|vencedora|campea|ganhar|conquistou|venceram|vencedores|que|venceu|campeoes|ano|team|dois|esta|quantos?|este|fifa|grande|the|was|game|best|\d{4})$/;

function subjectOf(plan) {
  if (plan.goty)
    return (
      "The Game Awards " +
      plan.year +
      " Game of the Year winner"
    ).replace(/ +/g, " ");
  // Keep spelling, entities, categories, edition and numbers, discard the
  // conversational lead-in that produces very few usable Google hits.
  let s = plan.main.trim();
  const match = fold(s).match(
    /\b(?:quem (?:foi (?:[oa] )?)?(?:ganhou|venceu|levou|conquistou|ficou com|recebeu|ganhador[a]?|campea[o]?|vencedor[a]?)|qual (?:foi )?(?:[oa] )?(?:vencedor[a]?|campea[o]?|placar(?: final)?|resultado(?: final)?)|quanto (?:ficou|foi)|who won|who (?:is|was) the winner of)\b/,
  );
  if (match && match.index < 80 && match.index + match[0].length < s.length) {
    const rest = s.slice(match.index + match[0].length);
    // Retain a subject that preceded a follow-up ("na final de X, quem ganhou?").
    if (/[\p{L}\p{N}]/u.test(rest)) s = rest;
  }
  s = s
    .replace(/^\s*(?:[oa]s? |n[oa]s? |d[ao]s? |de |the )/i, "")
    .replace(
      /^(?:(?:[oa] )?(?:t[ií]tulo|partida|jogo|placar|resultado|final|decis[aã]o) (?:d[ao]s?|de|entre) )+/i,
      "",
    )
    .replace(
      /(?:\s+|^)(?:e |mas )?quem (?:ganhou|venceu|levou)(?:[?!. ]*)$/i,
      "",
    )
    .replace(/(?:,? por favor)?[?!. ]+$/i, "")
    .trim();
  return (s || plan.main).slice(0, 220);
}

export function resultPlan(plan) {
  const q = fold(plan.main);
  const score = scoreboard.test(q);
  if (
    plan.fixture ||
    plan.live ||
    excluded.test(q) ||
    (!plan.result &&
      !score &&
      !/\b(?:quem (?:foi (?:eleit[oa]|reeleit[oa])|ficou com o titulo)|resultado (?:final )?das? eleicoes)\b/.test(
        q,
      ))
  )
    return plan;
  const subject = subjectOf(plan);
  const kind = plan.goty
    ? "goty"
    : score
      ? "score"
      : electorate.test(q)
        ? "election"
        : contest.test(q)
          ? "cup"
          : "winner";
  const words = keyTerms(subject).filter((t) => !subjectStop.test(t));
  const edition = plan.year;
  if (!words.length && !plan.goty) return plan;
  const suffix = {
    cup: "campeão",
    score: "placar final",
    election: "resultado",
    winner: "",
    goty: "",
  }[kind];
  const primary = [subject, suffix].filter(Boolean).join(" ");
  // A 30-day cutoff must not hide an award announced earlier in the year.
  const recent =
    !edition &&
    !/\b(?:nobel|oscar|grammy|premio|premiacao|award|bola de ouro)\b/.test(q);
  const query = primary + (recent ? " when:30d" : "");
  const altSuffix = {
    cup: "resultado final",
    score: "resultado",
    election: "eleito",
    winner: "vence",
    goty: "GOTY vencedor",
  }[kind];
  const broad =
    kind === "goty" ? ("The Game Awards " + edition).trim() : subject;
  const retry = (broad + " " + altSuffix).trim();
  return {
    ...plan,
    fresh: true,
    result: true,
    outcome: { kind, words, primary, query, retry, subject, q },
  };
}

const preview =
  /\b(?:como funciona|quem ja foi|todos os campeoes|maior vencedor|recordista|retrospectiva|historia d[ao]|vice[- ]campea[o]?|sera (?:o |a )?(?:campea[o]?|vencedor[a]?)|recebera[o]?|valera|favorit[oa]s?|apostas?|rumores?|prognosticos?|palpites?|previsoes|odds|who will win|quem (?:sera|ganha|vence|ganhou|venceu|leva|vai|pode|deve)|pode(?:m)? (?:ser|vencer|ganhar|conquistar)|se (?:vencer|ganhar|for campea[o]?)|onde assistir|ao vivo|como assistir|escalacoes|disputarao|entram em campo|se enfrentam|definira|decidem|vai enfrentar|precisa (?:vencer|ganhar)|ainda nao|nao (?:foi |e )?(?:venceu|ganhou|campea[o]?|confirmado|definido|divulgado)|sem vencedor|em aberto|sera (?:decidid[ao]|anunciad[oa])|cotado|nominees|predictions?)\b/;
const background =
  /\b(?:premiacao em dinheiro|quanto (?:ganha[m]?|recebe[m]?|vale)|premio em dinheiro|campeao e vice|premio (?:do|ao|para o) campeao|classific(?:a|ou|ado|ada)|garant(?:e|iu) (?:vaga|lugar)|avanca (?:para|a)|vai (?:a|para) (?:a )?(?:final|decisao)|chega (?:a|na) final|na semifinal|em busca|caminho ate|antes da final|rumo (?:a|ao)|campeao (?:de |da |do )?(?:outr[ao]|anterior)|ex campea[o]?|atual campea[o]?|candidatos?|indicad[oa]s?|e indicado|votacao aberta|finalistas?)\b/;
const awarded =
  /\b(?:e|sao|foi|foram|se tornou|torna se|sagra se|sagrou se|fica|ficou) (?:[oa]s? )?(?:grande )?(?:(?:bi|tri|tetra|penta|hexa)?campea(?:o|es)?s?|vencedor(?:a|es|as)?|ganhador(?:a|es|as)?|(?:re)?eleit[ao]s?|premiad[oa]s?)\b|\b(?:conquist(?:a|am|ou|aram)|ergue(?:u|m)?|levanta|fatura|garante|fica com|leva|levou) (?:[oa] )?(?:titulo|taca|trofeu|medalha|ouro|(?:bi|tri|tetra|penta|hexa)?campeonato)\b|\b(?:is crowned|crowned champions?|is awarded|was awarded|awarded to|wins the title|become champions?)\b/;
const decisive =
  /\b(?:venceu|venceram|vence[m]?|ganha[m]?|ganhou|ganharam|conquistou|conquista[m]?|conquistaram|levou|leva[m]?|fatura|faturou|recebeu|recebe|derrotou|derrota|bateu|bate|superou|supera|triunfa|wins?|won|defeats?|defeated|beats?|clinches|claimed|retains?|reeleit[oa]|eleit[oa])\b/;
const resultLabel =
  /\b(?:winner|champion|vencedor[a]?|ganhador[a]?|campea[o]?|(?:re)?eleit[oa])\s*[:–-]\s*[\p{L}\p{N}]/u;
const scoreLine =
  /(?:^|[^\d./:-])\b\d{1,3}\s*(?:a|x|[-–×])\s*\d{1,3}\b(?![./:-]\d)/;
const game = /\b(?:goty|game of the year|jogo do ano)\b/;
const otherGame =
  /\b(?:(?:grand|japan|brazil|brasil|new york|latam|mobile|international) game awards|golden joystick|dice awards|bafta|steam awards|melhor (?:direcao|jogo (?:mobile|indie|de|para)|trilha|narrativa|rpg)|best (?:mobile|indie|rpg))\b/;
const official =
  /(?:^|\.)(?:fifa\.com|olympics\.com|thegameawards\.com|oscars\.org|grammy\.com|nobelprize\.org|tse\.jus\.br|formula1\.com|uefa\.com|conmebol\.com)$/;
const textKey = (s) =>
  fold(s)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const alias = (w) => (w === "formula" ? "f1" : w === "f1" ? "formula" : w);
function lineScore(value, kind, explicitStage) {
  const s = fold(value);
  if (!s || preview.test(s) || (!explicitStage && background.test(s))) return 0;
  const win = awarded.test(s) || resultLabel.test(s);
  const action = decisive.test(s);
  const score =
    scoreLine.test(s) && !/\b(?:horas?|dias?|anos?|meses|edicoes)\b/.test(s);
  if (kind === "score") return score ? 5 : 0;
  if (
    kind === "election" &&
    !/\b(?:eleic|(?:re)?eleit|votos|turno|elected|election)/.test(s)
  )
    return 0;
  if (kind === "goty" && otherGame.test(s) && !game.test(s)) return 0;
  if (win) return 5;
  if (
    action &&
    (kind !== "cup" ||
      /\b(?:campea|final|decisao|titulo|taca|trofeu|torneio|campeonato|copa|cup|league|liga|mundial|champion)/.test(
        s,
      ))
  )
    return 4;
  if (score && /\b(?:final|decisao)\b/.test(s)) return 3;
  return 0;
}

function evaluate(row, plan, now) {
  const { kind, words, q } = plan.outcome,
    host = new URL(row.url).hostname.replace(/^www\./, "");
  const news = row.via === "Google Notícias";
  const title = news ? row.title.replace(/ - [^-]{1,64}$/, "") : row.title;
  const head = fold(title),
    detail = fold(row.excerpt),
    all = head + " " + detail;
  const headlineYears = head.match(yearToken) || [];
  const dated = Date.parse(
    /^\d{4}-\d\d-\d\d$/.test(row.date) ? row.date + "T03:00:00Z" : row.date,
  );
  const pubYear = Number.isFinite(dated) ? brasiliaDate(dated).slice(0, 4) : "";
  const age = pubYear ? (now - dated) / 86400000 : null;
  if (age !== null && age < -1) return;
  if (plan.year) {
    if (headlineYears.length && !headlineYears.includes(plan.year)) return;
    if (pubYear && pubYear < plan.year) return;
    if (
      !headlineYears.length &&
      pubYear &&
      pubYear !== plan.year &&
      !detail.includes(plan.year)
    )
      return;
  }
  const explicitStage = !!q.match(secondary);
  const isFinal =
    kind === "score" && /\b(?:final|decisao)\b/.test(q) && !explicitStage;
  if (/\b(?:formula ?1|f1)\b/.test(q) && !/\b(?:formula ?1|f1)\b/.test(all))
    return;
  if (
    /\bultima corrida\b/.test(q) &&
    /\b(?:primeira|penultima|antepenultima) corrida\b/.test(head)
  )
    return;
  const unwanted = (head.match(secondary) || []).some((k) => !q.includes(k));
  if (unwanted) return;
  const goty = kind === "goty";
  if (
    goty &&
    (otherGame.test(head) ||
      (!game.test(all) &&
        host !== "thegameawards.com" &&
        !/game awards/.test(all)))
  )
    return;
  const hits = words.filter((w) => all.includes(w) || all.includes(alias(w)));
  const matched =
    goty ||
    !words.length ||
    hits.length >= Math.max(1, Math.ceil(words.length * 0.6));
  if (!matched) return;
  const top = lineScore(title, kind, explicitStage);
  const body =
    row.via === "GDELT"
      ? 0
      : Math.max(
          0,
          ...row.excerpt
            .split(/[.!?]\s+|\n/)
            .map((line) => lineScore(line, kind, explicitStage)),
        );
  const strength = Math.max(top, body);
  const relatedEdition =
    !plan.year ||
    headlineYears.includes(plan.year) ||
    pubYear === plan.year ||
    detail.includes(plan.year);
  const stageKnown =
    !isFinal ||
    /\b(?:final|decisao|campea[o]?|(?:bi|tri|tetra|penta|hexa)campea[o]?|titulo|conquista)\b/.test(
      all,
    );
  const direct =
    stageKnown &&
    !!strength &&
    relatedEdition &&
    (!goty || game.test(all) || host === "thegameawards.com");
  const key = textKey(title);
  const publisher = news ? row.publisher || "news.google.com" : host;
  const weight =
    (direct ? 100 : 0) +
    strength * 6 +
    (top ? 4 : 0) +
    (official.test(publisher) && direct ? 14 : 0) +
    (plan.year && headlineYears.includes(plan.year) ? 4 : 0) +
    (kind === "cup" && /\b(?:bi|tri|tetra|penta|hexa)?campea[o]?\b/.test(head)
      ? 5
      : 0) +
    (words.every((w) => head.includes(w) || head.includes(alias(w))) ? 5 : 0) +
    (goty && game.test(head) ? 7 : 0) +
    (/\bultima corrida\b/.test(q) && /\bultima corrida\b/.test(head) ? 12 : 0) +
    (kind === "cup" && scoreLine.test(head) && direct ? 5 : 0) +
    (!plan.year && age !== null
      ? Math.max(-32, 14 - 2 * Math.log2(1 + Math.max(0, age)) * 2)
      : 0) +
    (row.excerpt ? 2 : 0) -
    (preview.test(head) ? 14 : 0);
  return { row, direct, publisher, key, weight };
}

// Rank before applying the plan's citation limit. A dated match preview
// from a federation must not push a result out of the model's input.
export function rankOutcomes(candidates, plan, limit, now = Date.now()) {
  const ranked = candidates
    .map((row) => evaluate(row, plan, now))
    .filter(Boolean)
    .sort((a, b) => b.weight - a.weight);
  const reported = ranked.filter((r) => r.direct);
  const pool = reported.length ? reported : ranked;
  const titles = new Set(),
    domains = new Set(),
    rows = [],
    other = [];
  for (const item of pool) {
    if (!item.key || titles.has(item.key)) continue;
    titles.add(item.key);
    if (domains.has(item.publisher)) other.push(item.row);
    else {
      domains.add(item.publisher);
      rows.push(item.row);
    }
  }
  return {
    rows: uniqueSources(rows.concat(other), limit),
    enough: reported.length > 0 && domains.size >= 2,
    direct: reported.length > 0,
  };
}
