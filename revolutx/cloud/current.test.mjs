import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  routeSearch,
  factPlan,
  outgoingSearch,
  uniqueSources,
  evidenceContext,
} from "../js/research.js";
import { footballSchedule, parseHeadlines } from "./current.js";
import { assess } from "../js/evidence.js";
import { research } from "./search.js";
import {
  platform,
  androidUrl,
  validateRelease,
  buildCode,
} from "../js/distribution.js";
import worker from "./worker.js";
const now = Date.parse("2026-12-18T16:00:00Z");
const match = "Cadê que é o próximo jogo do Real Madrid?";
const news = "Quem foi o campeão da Copa Intercontinental?";
function feed(
  title = "Time Azul vence a Copa Intercontinental",
  link = "https://news.google.com/rss/articles/abc?oc=5",
) {
  return (
    "<rss><channel><item><title>" +
    title +
    "</title><pubDate>Fri, 18 Dec 2026 13:00:00 GMT</pubDate><link>" +
    link +
    "</link><source>Portal &amp; Agência</source></item></channel></rss>"
  );
}
function freeze(t) {
  t.mock.timers.enable({ apis: ["Date"], now });
}
test("busca automática reconhece agenda, atualidades e eventos, com exceções locais", () => {
  for (const text of [
    match,
    "Quando o Corinthians joga?",
    "O Palmeiras joga quando?",
    "Que horas o São Paulo joga?",
    "Próximo lançamento do foguete",
    "Next match of Arsenal?",
    news,
    "Quem ganhou o prêmio de cinema este ano?",
    "Próxima corrida da Fórmula 1",
    "Quem está vencendo agora?",
  ]) {
    assert.equal(routeSearch(text), "web", text);
    assert.equal(
      outgoingSearch([{ role: "user", content: text }]),
      "web",
      text,
    );
  }
  for (const text of [
    "Traduza: " + match,
    "Sem pesquisa, " + news,
    "Invente uma história sobre o próximo jogo do time.",
  ])
    assert.equal(routeSearch(text), "off", text);
  assert.equal(
    outgoingSearch([{ role: "user", content: match }], "off"),
    "off",
  );
});
test("notícias são manchetes sem texto inventado, entidades externas ou endereços arbitrários", () => {
  const rows = parseHeadlines(feed(), now);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].excerpt, "");
  assert.match(rows[0].title, /Portal & Agência/);
  assert.equal(rows[0].date, "2026-12-18T13:00:00.000Z");
  for (const xml of [
    "<!DOCTYPE rss>" + feed(),
    feed("outro", "https://news.google.com.example.org/rss/articles/abc"),
    feed("n", "javascript:test"),
    feed().replace("2026", "2031"),
  ])
    assert.equal(parseHeadlines(xml, now).length, 0);
});
test("agenda usa identificação exata, ignora jogos encerrados, adiados ou passados e converte horário", async (t) => {
  freeze(t);
  const team = { id: "21", displayName: "Real Madrid" };
  const event = (date, status = "STATUS_SCHEDULED", other = "Exemplo") => ({
    date,
    timeValid: true,
    links: [{ href: "https://www.espn.com/soccer/match/_/gameId/888" }],
    competitions: [
      {
        status: { type: { state: "pre", name: status } },
        competitors: [{ team }, { team: { id: "99", displayName: other } }],
      },
    ],
  });
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const u = new URL(url);
    seen.push(u.hostname);
    assert.equal(init.redirect, "manual");
    if (u.hostname === "site.web.api.espn.com")
      return Response.json({
        results: [
          {
            type: "team",
            contents: [
              {
                uid: "s:600~t:11",
                displayName: team.displayName,
                subtitle: "Liga F",
              },
              {
                uid: "s:600~t:21",
                displayName: team.displayName,
                subtitle: "LALIGA",
              },
            ],
          },
        ],
      });
    assert.equal(
      u.pathname,
      "/apis/site/v2/sports/soccer/all/teams/21/schedule",
    );
    return Response.json({
      team,
      events: [
        event("2027-01-30T19:00Z"),
        event("2026-12-18T13:00Z"),
        event("2026-12-18T21:30Z", "STATUS_POSTPONED"),
        event("2026-12-19T01:30Z", "STATUS_SCHEDULED", "Clube Verde"),
      ],
    });
  });
  const plan = factPlan(match);
  const rows = await footballSchedule(plan, AbortSignal.timeout(800));
  assert.equal(rows.length, 1);
  assert.match(rows[0].excerpt, /18\/12\/2026, 22:30/);
  assert.match(rows[0].title, /Clube Verde/);
  assert.equal(rows[0].date, undefined);
  const found = assess(
    uniqueSources([
      ...parseHeadlines(feed("Real Madrid x Outro FC: onde assistir"), now),
      ...rows,
    ]),
    plan,
    4,
    now,
  );
  assert.deepEqual(
    found.rows.map((x) => x.via),
    ["ESPN"],
  );
  assert.equal(found.enough, true);
  assert.match(evidenceContext(found.rows), /horário de Brasília/);
  assert.equal(
    (
      await footballSchedule(
        factPlan("Próximo jogo do Real Madrid amanhã?"),
        AbortSignal.timeout(800),
      )
    ).length,
    0,
  );
  assert.equal(seen.length, 4);
});
test("os três planos recebem uma manchete atual se as demais fontes falharem", async (t) => {
  freeze(t);
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    urls.push(url);
    const u = new URL(url);
    if (u.hostname === "news.google.com") {
      assert.deepEqual(Object.keys(init.headers), ["Accept"]);
      assert.equal(init.redirect, "manual");
      assert.doesNotMatch(JSON.stringify(init), /secret/);
      assert.match(u.searchParams.get("q"), /Copa Intercontinental campeão/);
      return new Response(feed());
    }
    return new Response(null, { status: 503 });
  });
  for (const tier of ["essential", "prisma", "apex"]) {
    const rows = await research(news, "web", tier, {
      TAVILY_API_KEY: "secret",
    });
    assert.equal(rows[0].via, "Google Notícias");
    assert.match(rows[0].title, /Time Azul/);
  }
  assert.equal(
    urls.filter((u) => String(u).includes("news.google.com/rss")).length,
    3,
  );
});
test("a aba de pesquisa tem limite de requisições e acesso só a índices públicos", async (t) => {
  freeze(t);
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(new URL(url).hostname);
    if (urls.at(-1) === "news.google.com") return new Response(feed());
    return new Response(null, { status: 503 });
  });
  let permitted = false;
  const env = {
    TAVILY_API_KEY: "secret",
    SERPER_API_KEY: "secret",
    LIMITER: { limit: async () => ({ success: permitted }) },
  };
  const request = (query) =>
    worker.fetch(
      new Request("https://studio.example/api/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      }),
      env,
    );
  assert.equal((await request(news)).status, 429);
  permitted = true;
  assert.equal((await request("Minha senha é secreta")).status, 400);
  assert.equal(urls.length, 0);
  const res = await request(news);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).sources[0].via, "Google Notícias");
  assert(!urls.some((h) => /serper|tavily/.test(h)));
});
test("sistemas de instalação e descritor correspondem ao arquivo assinado", () => {
  for (const [nav, os] of [
    [{ userAgent: "Android 15" }, "android"],
    [{ userAgent: "iPhone" }, "ios"],
    [{ platform: "MacIntel", maxTouchPoints: 5 }, "ios"],
    [{ platform: "MacIntel", userAgent: "Safari" }, "mac"],
    [{ userAgent: "Windows NT 10" }, "desktop"],
  ])
    assert.equal(platform(nav), os);
  const meta = JSON.parse(
    readFileSync(new URL("../android-release.json", import.meta.url)),
  );
  const item = validateRelease(meta);
  const url = new URL(androidUrl(item.version));
  assert.equal(url.origin, "https://pyyrho.github.io");
  assert.equal(item.code, buildCode);
  const apk = readFileSync(new URL("../.." + url.pathname, import.meta.url));
  assert.equal(apk.byteLength, meta.bytes);
  assert.equal(createHash("sha256").update(apk).digest("hex"), meta.sha256);
  for (const part of [
    { versionName: "../other" },
    { applicationId: "app.bad" },
    { sha256: "xyz" },
    { bytes: Infinity },
    { versionCode: -1 },
  ])
    assert.throws(() => validateRelease({ ...meta, ...part }));
});

test("se um índice de clubes sair do ar, o calendário alternativo vence uma prévia antiga", async (t) => {
  freeze(t);
  const fixture = (title, date, status = "CONFIRMED") =>
    [
      "BEGIN:VEVENT",
      "DTSTART:" + date,
      "SUMMARY:" + title,
      "STATUS:" + status,
      "END:VEVENT",
    ].join("\r\n");
  const calendar = [
    "BEGIN:VCALENDAR",
    "X-WR-CALNAME:Real Madrid",
    fixture("Real Madrid - Ontem", "20261202T233000Z"),
    fixture("Outro - Time", "20261218T183000Z"),
    fixture("Real Madrid - Adiado", "20261218T184000Z", "CANCELLED"),
    fixture("Real Madrid - Clu\r\n be", "20261220T200000Z"),
    "END:VCALENDAR",
  ].join("\r\n");
  const targets = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    targets.push(String(url));
    if (String(url).startsWith("https://news.google.com/"))
      return new Response(feed("Real Madrid x Ontem: onde assistir"));
    if (String(url) === "https://ics.fixtur.es/v2/real-madrid.ics") {
      assert.equal(options.redirect, "manual");
      return new Response(calendar);
    }
    return new Response(null, { status: 503 });
  });
  const rows = await research(match, "web", "essential", {
    TAVILY_API_KEY: "test",
  });
  assert.deepEqual(
    rows.map((r) => r.via),
    ["Fixtur.es"],
  );
  assert.match(rows[0].excerpt, /Real Madrid x Clube em 20\/12\/2026, 17:00/);
  assert(!targets.some((u) => u.includes("tavily")));
  assert(!JSON.stringify(rows).includes("Ontem"));
});
