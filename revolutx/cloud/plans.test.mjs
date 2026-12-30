import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.js";
import { Ledger, RevolutxAccount, quotaDay } from "./account.js";
import { Billing, canBill } from "./billing.js";

function storage() {
  const db = new DatabaseSync(":memory:"),
    kv = new Map();
  let alarm = null;
  return {
    sql: {
      exec(query, ...args) {
        const statement = db.prepare(query);
        const rows = statement.columns().length
          ? statement.all(...args)
          : (statement.run(...args), []);
        return { toArray: () => rows };
      },
    },
    transactionSync(operation) {
      db.exec("BEGIN");
      try {
        const result = operation();
        db.exec("COMMIT");
        return result;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    get: async (key) => kv.get(key),
    put: async (key, value) => kv.set(key, value),
    getAlarm: async () => alarm,
    setAlarm: async (value) => {
      alarm = value;
    },
  };
}
const env = {
  STRIPE_MODE: "test",
  STRIPE_SECRET_KEY: "sk_test_fixture",
  STRIPE_PRICE_ID: "price_prisma",
  GROQ_API_KEY: "fixture",
  APP_URL: "https://studio.example/",
};
const price = {
  id: env.STRIPE_PRICE_ID,
  active: true,
  currency: "brl",
  unit_amount: 2000,
  recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
};
const charge = {
  id: "ch_1",
  status: "succeeded",
  currency: "brl",
  invoice: "in_1",
  captured: true,
  amount_captured: 5000,
  refunded: false,
  livemode: false,
  paid: true,
  disputed: false,
  amount_refunded: 0,
  customer: "cus_1",
};
const subscription = () => ({
  id: "sub_1",
  status: "active",
  customer: "cus_1",
  metadata: { revolutx_owner: "owner" },
  items: { data: [{ price: { ...price }, quantity: 1 }] },
  current_period_end: Math.floor(Date.now() / 1000) + 86400,
  latest_invoice: {
    id: "in_1",
    status: "paid",
    customer: "cus_1",
    subscription: "sub_1",
    currency: "brl",
    amount_paid: 2000,
    charge: "ch_1",
  },
});
const packet = (text, done = true) =>
  new Response(
    "data: " +
      JSON.stringify({ choices: [{ delta: { content: text } }] }) +
      "\n\n" +
      (done ? "data: [DONE]\n\n" : ""),
  );
const sample = [
  { role: "system", content: "Responda em português." },
  { role: "user", content: "Demonstre que há infinitos primos." },
];
function serve(st = storage(), variables = env) {
  const jobs = [];
  const account = new RevolutxAccount(
    {
      storage: st,
      id: { toString: () => "owner" },
      waitUntil: (p) => jobs.push(p),
    },
    variables,
  );
  return {
    st,
    account,
    jobs,
    chat: (id) =>
      account.fetch(
        new Request("https://account.internal/api/chat", {
          method: "POST",
          body: JSON.stringify({ id, messages: sample }),
        }),
      ),
  };
}
function paymentMock(t, subs, paid = charge) {
  t.mock.method(globalThis, "fetch", async (raw, opts) => {
    const u = new URL(raw);
    if (u.pathname === "/v1/subscriptions")
      return Response.json({ data: subs, has_more: false });
    if (u.pathname === "/v1/charges/ch_1") return Response.json(paid);
    throw new Error("Unexpected request " + u.pathname);
  });
}
test("uma conta não ganha mensagens ao recarregar, trocar de motor ou assinar", () => {
  const st = storage(),
    l = new Ledger(st.sql),
    now = Date.now();
  for (let i = 0; i < 30; i++) {
    const id = crypto.randomUUID();
    st.transactionSync(() => l.reserve(id, "essential", now));
    l.finish(id, now, "ok");
  }
  const restarted = new Ledger(st.sql);
  assert.throws(
    () =>
      st.transactionSync(() => restarted.reserve("excess", "essential", now)),
    { code: "quota" },
  );
  assert.equal(restarted.usage("prisma", now).remaining, 60);
  assert.equal(restarted.usage("apex", now).remaining, 150);
  assert.equal(new Ledger(storage().sql).usage("essential", now).remaining, 30);
});
test("virada da cota em Brasília e recuperação de reserva órfã", () => {
  const dayEnd = Date.UTC(2026, 9, 6, 2, 59, 59, 999),
    l = new Ledger(storage().sql);
  assert.equal(quotaDay(dayEnd) + 1, quotaDay(dayEnd + 1));
  l.reserve("a", "essential", dayEnd);
  assert.equal(l.usage("essential", dayEnd).remaining, 29);
  assert.equal(l.usage("essential", dayEnd + 1).remaining, 30);
  l.reserve("b", "essential", dayEnd + 1);
  assert.equal(l.usage("essential", dayEnd + 136000).remaining, 30);
});
test("pedidos concorrentes respeitam o teto e o mesmo envio é cobrado só uma vez", async (t) => {
  const { st, chat, jobs } = serve(),
    ids = Array.from({ length: 32 }, () => crypto.randomUUID());
  const upstream = t.mock.method(globalThis, "fetch", async () =>
    packet("resultado"),
  );
  const responses = await Promise.all(ids.map(chat));
  await Promise.all(jobs);
  assert.equal(responses.filter((r) => r.status === 200).length, 30);
  assert.equal(responses.filter((r) => r.status === 429).length, 2);
  assert.equal(
    (await responses.find((r) => r.status === 429).json()).code,
    "quota",
  );
  assert.equal(upstream.mock.callCount(), 30);
  const resumed = serve(st);
  const replay = await resumed.chat(ids[0]);
  assert.match(await replay.text(), /resultado/);
  assert.equal(upstream.mock.callCount(), 30);
  assert.equal(
    JSON.parse(upstream.mock.calls[0].arguments[1].body).model,
    "openai/gpt-oss-20b",
  );
});
test("reserva ocupada não duplica e repetição antiga não consome outra vaga", () => {
  // Run both attempts on the same quota day, regardless of the test runner's clock.
  const now = Date.UTC(2026, 11, 11, 15),
    l = new Ledger(storage().sql);
  l.reserve("m", "essential", now);
  assert.throws(() => l.reserve("m", "essential", now + 1), {
    code: "duplicate",
  });
  l.finish("m", now, "ok");
  assert.equal(l.reserve("m", "essential", now + 100).replay, "ok");
  assert.throws(() => l.reserve("m", "essential", now + 16 * 60000), {
    code: "duplicate",
  });
  assert.equal(l.usage("essential", now + 16 * 60000).used, 1);
});
test("recusa do provedor, resposta vazia e interrupção devolvem a vaga", async (t) => {
  const { chat, jobs, account } = serve();
  let order = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      [
        new Response("", { status: 429 }),
        packet(""),
        packet("incompleto", false),
        packet("ok"),
      ][order++],
  );
  const id = crypto.randomUUID();
  const denied = await chat(id);
  assert.equal((await denied.json()).code, "provider");
  for (let i = 0; i < 2; i++) {
    assert.match(await (await chat(id)).text(), /"error"/);
    await Promise.all(jobs);
    assert.equal(account.ledger.usage("essential").used, 0);
  }
  assert.match(await (await chat(id)).text(), /\[DONE\]/);
  assert.equal(account.ledger.usage("essential").used, 1);
});
test("fechar a aba preserva a resposta completa para recuperação", async (t) => {
  const { chat, jobs, account } = serve();
  t.mock.method(globalThis, "fetch", async () => packet("salvo"));
  const id = crypto.randomUUID();
  const res = await chat(id);
  await res.body.cancel();
  await Promise.all(jobs);
  assert.equal(account.ledger.usage("essential").used, 1);
  assert.match(await (await chat(id)).text(), /salvo/);
});
test("assinatura exige cobrança paga e válida para a conta, período e preço", async (t) => {
  const st = storage();
  await st.put("stripeCustomer:test", "cus_1");
  const bill = new Billing(st, env, "owner"),
    sub = subscription(),
    paid = { ...charge };
  paymentMock(t, [sub], paid);
  assert.equal((await bill.membership()).tier, "prisma");
  for (const [object, key, value] of [
    [sub, "status", "past_due"],
    [sub, "current_period_end", 0],
    [sub.metadata, "revolutx_owner", "outro"],
    [sub.items.data[0].price, "unit_amount", 1000],
    [sub.items.data[0], "quantity", 2],
    [sub.latest_invoice, "status", "open"],
    [sub.latest_invoice, "customer", "cus_outro"],
    [sub.latest_invoice, "amount_paid", 0],
    [paid, "disputed", true],
    [paid, "refunded", true],
    [paid, "id", "ch_wrong"],
    [paid, "currency", "usd"],
    [paid, "invoice", "in_wrong"],
    [paid, "amount_captured", 1999],
    [paid, "livemode", true],
    [paid, "status", "pending"],
    [paid, "captured", false],
    [paid, "amount_refunded", 100],
    [paid, "paid", false],
  ]) {
    const before = object[key];
    object[key] = value;
    assert.equal((await bill.membership()).tier, "essential", key);
    object[key] = before;
  }
  sub.cancel_at_period_end = true;
  assert.equal((await bill.membership()).ending, true);
  sub.status = "canceled";
  assert.equal((await bill.membership()).tier, "essential");
  assert.equal(canBill({ ...env, STRIPE_MODE: "live" }), false);
  assert.equal(
    (
      await new Billing(
        st,
        { ...env, STRIPE_MODE: "live" },
        "owner",
      ).membership()
    ).tier,
    "essential",
  );
});
test("ao confirmar o pagamento o servidor escolhe o 120B e raciocínio alto", async (t) => {
  const { chat, st } = serve();
  await st.put("stripeCustomer:test", "cus_1");
  let sent;
  t.mock.method(globalThis, "fetch", async (raw, opts) => {
    const u = new URL(raw);
    if (u.pathname === "/v1/subscriptions")
      return Response.json({ data: [subscription()] });
    if (u.pathname === "/v1/charges/ch_1") return Response.json(charge);
    if (u.hostname === "api.groq.com") {
      sent = JSON.parse(opts.body);
      return packet("resposta");
    }
    throw new Error(u.pathname);
  });
  const response = await chat(crypto.randomUUID());
  assert.equal(response.headers.get("X-Revolutx-Plan"), "prisma");
  await response.text();
  assert.equal(sent.model, "openai/gpt-oss-120b");
  assert.equal(sent.reasoning_effort, "high");
  assert.equal(sent.include_reasoning, false);
});
test("chave anterior do Gemini atende o Essencial e o Prisma usa 120B com raciocínio alto", async (t) => {
  const variables = { ...env, PRISMA_GEMINI_API_KEY: "gemini-fixture" };
  const { chat, st } = serve(storage(), variables);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const u = new URL(url);
    if (u.pathname === "/v1/subscriptions")
      return Response.json({ data: [subscription()] });
    if (u.pathname === "/v1/charges/ch_1") return Response.json(charge);
    const body = JSON.parse(init.body);
    requests.push([
      u.hostname,
      init.headers.Authorization || init.headers["x-goog-api-key"],
      body.model || new URL(url).pathname.split("/models/")[1].split(":")[0],
      body.reasoning_effort ||
        body.generationConfig.thinkingConfig.thinkingLevel,
    ]);
    return packet("resposta");
  });
  let response = await chat(crypto.randomUUID());
  assert.equal(response.headers.get("X-Revolutx-Plan"), "essential");
  await response.text();
  await st.put("stripeCustomer:test", "cus_1");
  response = await chat(crypto.randomUUID());
  assert.equal(response.headers.get("X-Revolutx-Plan"), "prisma");
  await response.text();
  assert.deepEqual(requests, [
    [
      "generativelanguage.googleapis.com",
      "gemini-fixture",
      "gemini-3.5-flash-lite",
      "low",
    ],
    ["api.groq.com", "Bearer fixture", "openai/gpt-oss-120b", "high"],
  ]);
});
test("falha ao verificar cobrança interrompe geração e conserva a cota", async (t) => {
  const { st, chat, account } = serve();
  await st.put("stripeCustomer:test", "cus_1");
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 503 }),
  );
  assert.equal((await chat(crypto.randomUUID())).status, 503);
  assert.equal(account.ledger.usage("prisma").used, 0);
});
test("checkout repetido reutiliza a sessão e mantém plano gratuito até confirmação", async (t) => {
  const st = storage(),
    billing = new Billing(st, env, "owner");
  let created = 0,
    customers = 0,
    validPrice = false;
  t.mock.method(globalThis, "fetch", async (raw, opts) => {
    const p = new URL(raw).pathname;
    if (p === "/v1/prices/price_prisma")
      return Response.json({ ...price, unit_amount: validPrice ? 2000 : 3000 });
    if (p === "/v1/customers") {
      customers++;
      return Response.json({ id: "cus_1" });
    }
    if (p === "/v1/subscriptions") return Response.json({ data: [] });
    if (p === "/v1/checkout/sessions") {
      created++;
      assert.ok(opts.headers["Idempotency-Key"]);
      assert.equal(opts.body.get("line_items[0][price]"), price.id);
      return Response.json({
        id: "cs_1",
        url: "https://checkout.stripe.com/c/pay/cs_1",
      });
    }
    if (p === "/v1/checkout/sessions/cs_1")
      return Response.json({
        status: "open",
        url: "https://checkout.stripe.com/c/pay/cs_1",
      });
    throw new Error(p);
  });
  await assert.rejects(() => billing.checkout(), {
    code: "billing_unavailable",
  });
  assert.equal(customers, 0);
  validPrice = true;
  const sessions = await Promise.all([billing.checkout(), billing.checkout()]);
  assert.deepEqual(sessions[0], sessions[1]);
  assert.equal(created, 1);
  assert.equal(customers, 1);
  const reopened = new Billing(st, env, "owner");
  assert.deepEqual(await reopened.checkout(), sessions[0]);
  assert.equal((await reopened.membership()).tier, "essential");
  assert.equal(created, 1);
});
test("autenticação no servidor vincula a conta; campos do navegador não escolhem o plano", async (t) => {
  const uuid = crypto.randomUUID();
  let routed, forwarded, internalHeaders;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://api.puter.com/whoami");
    return Response.json({ uuid });
  });
  const config = {
    ...env,
    LIMITER: { limit: async () => ({ success: true }) },
    ACCOUNTS: {
      idFromName: (key) => (routed = key),
      get: () => ({
        fetch: async (url, init) => {
          forwarded = JSON.parse(init.body);
          internalHeaders = new Headers(init.headers);
          return Response.json({ ok: true });
        },
      }),
    },
  };
  const req = (token, origin = "https://app.example") =>
    new Request("https://app.example/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        ...(token ? { Authorization: "Bearer fixture-token" } : {}),
      },
      body: JSON.stringify({
        id: crypto.randomUUID(),
        messages: sample,
        model: "other",
        tier: "prisma",
        user: "other",
      }),
    });
  assert.equal((await worker.fetch(req(false), config)).status, 401);
  assert.equal(
    (await worker.fetch(req(true, "https://other.example"), config)).status,
    403,
  );
  assert.equal((await worker.fetch(req(true), config)).status, 200);
  assert.equal(routed, "puter:" + uuid);
  assert.deepEqual(Object.keys(forwarded).sort(), ["id", "messages"]);
  assert.equal(internalHeaders.has("X-RX-Temporary"),false);
  const temporary=req(true);
  temporary.headers.set("X-RX-Temporary","1");
  const result=await worker.fetch(temporary,config);
  assert.equal(result.status,200);
  assert.equal(internalHeaders.get("X-RX-Temporary"),"1");
  assert.equal(forwarded.search,"off");
  assert.equal(forwarded.memoryEnabled,false);
  assert.equal(result.headers.get("cache-control"),"no-store");
  assert.match(result.headers.get("strict-transport-security"),/max-age/);
});

test("pesquisa distingue pedidos atuais, escritos, acadêmicos e relatos", async () => {
  const { routeSearch, searchQuery, trustedUrl, relevantDates } =
    await import("../js/research.js");
  for (const [q, intent] of [
    ["Qual é o preço atual?", "web"],
    ["Procure artigos de lógica formal", "academic"],
    ["O que o Reddit diz?", "community"],
    ["Traduza o artigo sobre IA", "off"],
    ["Qual o resultado de 7 + 8?", "off"],
    ["Não pesquise a notícia", "off"],
  ])
    assert.equal(routeSearch(q), intent, q);
  assert.equal(routeSearch("Preço de hoje", "off"), "off");
  const q = searchQuery(
    "autor alice@example.com https://example.org/?token=private gsk_token\n\nAnexo de texto (x): documento pessoal",
  );
  assert.doesNotMatch(q, /private|example.com|gsk_|documento/);
  assert.match(q, /example.org/);
  assert.equal(trustedUrl("javascript:alert(1)"), "");
  assert.deepEqual(
    relevantDates(
      [{ date: "2026-12-06" }, { date: "2026-12-07" }, { date: "" }],
      "hoje",
      Date.parse("2026-12-08T01:00:00Z"),
    ),
    [{ date: "2026-12-07" }, { date: "" }],
  );
});
const askResearch = (account, id, search, question) =>
  account.fetch(
    new Request("https://account.internal/api/chat", {
      method: "POST",
      body: JSON.stringify({
        id,
        search,
        messages: [sample[0], { role: "user", content: question }],
      }),
    }),
  );
test("pesquisa mostra atividade real, filtra domínio e recupera as mesmas fontes sem nova consulta", async (t) => {
  const { account } = serve(storage(), { ...env, TAVILY_API_KEY: "test-only" });
  let calls = 0,
    history;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).includes("tavily")) {
      calls++;
      assert.deepEqual(JSON.parse(init.body).include_domains, [
        "plato.stanford.edu",
      ]);
      return Response.json({
        results: [
          {
            title: "Logic",
            url: "https://plato.stanford.edu/entries/logic/",
            content: "Evidence",
          },
          { title: "Other", url: "https://example.com", content: "No" },
        ],
      });
    }
    history = JSON.parse(init.body).messages;
    return packet("Resposta [1]");
  });
  const id = crypto.randomUUID();
  const first = await (
    await askResearch(account, id, "academic", "Consulte a SEP sobre lógica")
  ).text();
  assert.ok(first.indexOf("searching") < first.indexOf("reading"));
  assert.match(first, /plato.stanford.edu/);
  assert.doesNotMatch(first, /example.com/);
  assert.match(history[0].content, /Não exponha chaves/);
  assert.ok(history.find((m) => m.content.includes("Evidence")));
  const again = await (
    await askResearch(account, id, "academic", "Consulte a SEP sobre lógica")
  ).text();
  assert.match(again, /plato.stanford.edu/);
  assert.match(again, /Resposta/);
  assert.equal(calls, 1);
  assert.equal(account.ledger.usage("essential").used, 1);
});
test("busca indisponível avisa sem inventar resultado ou gastar mensagem", async (t) => {
  const { account } = serve(storage(), { ...env, SERPER_API_KEY: "fixture" });
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.ok(String(url).includes("serper.dev"));
    count++;
    return new Response(null, { status: 429 });
  });
  const res = await (
    await askResearch(
      account,
      crypto.randomUUID(),
      "community",
      "Procure o debate no Reddit",
    )
  ).text();
  assert.match(res, /searching/);
  assert.match(res, /não encontrou/);
  assert.ok(!res.includes('"response"'));
  assert.equal(count, 1);
  assert.equal(account.ledger.usage("essential").used, 0);
});
function mediaReq(kind, id, value, mime) {
  return new Request("https://internal/api/" + kind, {
    method: "POST",
    headers: { "X-Request-Id": id, "Content-Type": mime || "application/json" },
    body: kind === "audio" ? value : JSON.stringify({ prompt: value }),
  });
}
test("imagem respeita plano, preserva o contador de chat e não gera duas vezes", async () => {
  let runs = 0;
  const { account } = serve(storage(), {
    ...env,
    AI: {
      run: async (model, opts) => {
        runs++;
        assert.match(model, /flux-1-schnell/);
        assert.equal(opts.steps, 4);
        return { image: "/9j/test" };
      },
    },
  });
  const id = crypto.randomUUID();
  const responses = await Promise.all(
    [id, id].map((k) => account.fetch(mediaReq("image", k, "Uma esfera"))),
  );
  assert.ok(responses.some((r) => r.status === 200));
  assert.equal(runs, 1);
  const replay = await account.fetch(mediaReq("image", id, "Uma esfera"));
  assert.equal((await replay.json()).image, "/9j/test");
  assert.equal(runs, 1);
  for (let i = 1; i < 5; i++)
    assert.equal((await account.fetch(mediaReq("image", crypto.randomUUID(), "Outra esfera"))).status, 200);
  const limit = await account.fetch(
    mediaReq("image", crypto.randomUUID(), "Outra esfera"),
  );
  assert.equal((await limit.json()).code, "media_quota");
  assert.equal(runs, 5);
  assert.equal(account.ledger.usage("essential").used, 0);
});
test("áudio preserva idioma e devolve a cota quando a transcrição falha", async (t) => {
  const { account } = serve();
  let n = 0;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.ok(String(url).endsWith("/audio/transcriptions"));
    assert.equal(opts.body.get("model"), "whisper-large-v3-turbo");
    assert.equal(opts.body.get("file").name, "audio.webm");
    return ++n === 1
      ? new Response(null, { status: 429 })
      : Response.json({ text: "Meu rascunho" });
  });
  const id = crypto.randomUUID();
  const audio = () => mediaReq("audio", id, "sample", "audio/webm");
  assert.equal((await account.fetch(audio())).status, 503);
  assert.equal(
    (await (await account.fetch(audio())).json()).text,
    "Meu rascunho",
  );
  const data = await (
    await account.fetch(new Request("https://internal/api/account"))
  ).json();
  assert.equal(data.tools.audio.used, 1);
  assert.equal(data.used, 0);
});

test("fontes datadas em Brasília preservam a data de publicação e o intervalo solicitado", async (t) => {
  const { brasiliaDate, crossref } = await import("../js/research.js");
  assert.equal(brasiliaDate(Date.parse("2026-12-08T02:59:59Z")), "2026-12-07");
  assert.equal(brasiliaDate(Date.parse("2026-12-08T03:00:00Z")), "2026-12-08");
  const now = new Date("2026-12-08T02:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(
      new URL(url).searchParams.get("filter"),
      "from-pub-date:2026-12-07,until-pub-date:2026-12-07",
    );
    return Response.json({ message: { items: [] } });
  });
  await crossref("artigos publicados hoje", 4, AbortSignal.timeout(1000));
});

test("visitante usa streaming pelo Worker e as sessões nativas persistem por aparelho", async (t) => {
  const accounts = new Map();
  const cfg = {
    ...env,
    LIMITER: { limit: async () => ({ success: true }) },
    ACCOUNTS: {
      idFromName: (id) => id,
      get(id) {
        if (!accounts.has(id)) accounts.set(id, serve());
        return {
          fetch: (url, init) =>
            accounts.get(id).account.fetch(new Request(url, init)),
        };
      },
    },
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(String(url), /api\.groq\.com/);
    return packet("Olá!");
  });
  const call = (path, token, body, method = "POST") =>
    worker.fetch(
      new Request("https://app.example/api/" + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "192.0.2.18",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body && JSON.stringify(body),
      }),
      cfg,
    );
  const creds = {
    email: "qa@example.invalid",
    password: "Somente para teste.",
  };
  const guest = await call("chat", null, {
    messages: sample,
    id: crypto.randomUUID(),
  });
  assert.equal(guest.status, 200);
  assert.match(await guest.text(), /Olá!/);
  const registered = await call("auth/register", null, creds);
  assert.equal(registered.status, 200);
  const first = await registered.json();
  assert.equal((await call("auth/register", null, creds)).status, 409);
  assert.equal(
    (await call("auth/login", null, { ...creds, password: "errada" })).status,
    401,
  );
  const second = await (await call("auth/login", null, creds)).json();
  assert.equal(first.user.uuid, second.user.uuid);
  assert.notEqual(first.token, second.token);
  assert.equal((await call("account", first.token, null, "GET")).status, 200);
  const row = {
    kind: "pref",
    id: "theme",
    version: "00aaaaaaaa-" + crypto.randomUUID(),
    data: { id: "theme", value: "light" },
  };
  assert.equal((await call("sync", first.token, { row })).status, 200);
  assert.deepEqual(
    (await (await call("sync", second.token, {})).json()).rows[0],
    row,
  );
  assert.equal((await call("auth/logout", first.token)).status, 200);
  assert.equal((await call("account", first.token, null, "GET")).status, 401);
  assert.equal((await call("account", second.token, null, "GET")).status, 200);
  assert.equal((await call("video", null, {})).status, 401);
  assert.equal(
    (await call("auth/google", null, { credential: "invalido" })).status,
    503,
  );
});
test("vídeo usa uma operação por pedido e preserva a cota nas consultas", async (t) => {
  const { videoJob } = await import("./video.js"),
    sql = storage().sql,
    cfg = { AI_GATEWAY_API_KEY: "fixture" };
  let starts = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("/start")) {
      starts++;
      assert.equal(JSON.parse(init.body).duration, 4);
      return Response.json({ operation: { id: "real-id" } });
    }
    assert.deepEqual(JSON.parse(init.body).operation, { id: "real-id" });
    return Response.json({
      status: "completed",
      videos: [
        {
          type: "url",
          mediaType: "video/mp4",
          url: "https://example.test/clip.mp4",
        },
      ],
    });
  });
  const id = crypto.randomUUID(),
    req = (action, other = id) =>
      new Request("https://account.internal/api/video", {
        method: "POST",
        body: JSON.stringify({
          id: other,
          action,
          prompt: "Mar",
          aspect: "16:9",
        }),
      });
  for (const action of ["start", "start", "status", "status"]) {
    const result = await videoJob(sql, cfg, req(action), "essential", 1);
    assert.equal(
      (await result.json()).status,
      action === "start" ? "pending" : "done",
    );
  }
  assert.equal(starts, 1);
  await assert.rejects(
    videoJob(sql, cfg, req("start", crypto.randomUUID()), "essential", 1),
    (e) => e.code === "video_limit",
  );
});
test("chat continua no servidor quando a implantação não recebe a chave Groq", async () => {
  let model;
  const cfg = {
    ...env,
    GROQ_API_KEY: "",
    AI: {
      run: async (name, opts) => {
        model = name;
        assert.equal(opts.stream, true);
        return new Response(
          'data: {"response":"Olá pelo servidor!"}\n\ndata: [DONE]\n\n',
        ).body;
      },
    },
  };
  const a = serve(storage(), cfg),
    response = await a.chat(crypto.randomUUID());
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Olá pelo servidor!/);
  assert.match(model, /gemma-4-26b/);
});
test("perfil persiste e o servidor reserva os mascotes aos planos pagos", async () => {
  const { handleProfile } = await import("./profile.js");
  const sql = storage().sql,
    read = (tier = "essential") =>
      handleProfile(
        sql,
        new Request("https://account.internal/api/profile"),
        tier,
      );
  const write = (data, tier) =>
    handleProfile(
      sql,
      new Request("https://account.internal/api/profile", {
        method: "POST",
        body: JSON.stringify(data),
      }),
      tier,
    );
  const initial = (await (await read()).json()).profile;
  const free = {
    ...initial,
    name: "Lua",
    portrait: "pilot",
    birth: "2001-05-03",
  };
  const first = (await (await write(free, "essential")).json()).profile;
  assert.equal(first.name, "Lua");
  assert.equal(first.version, 1);
  await assert.rejects(write(free, "essential"), (e) => e.status === 409);
  await assert.rejects(
    write({ ...first, birth: "2020-02-30" }, "essential"),
    (e) => e.status === 400,
  );
  await assert.rejects(
    write({ ...first, pet: "lynx" }, "essential"),
    (e) => e.status === 403,
  );
  const premium = (
    await (
      await write({ ...first, pet: "lynx", finish: "bronze" }, "prisma")
    ).json()
  ).profile;
  assert.equal(premium.pet, "lynx");
  assert.equal((await (await read()).json()).profile.pet, "off");
  assert.equal((await (await read("prisma")).json()).profile.finish, "bronze");
  await assert.rejects(
    write({ ...premium, photo: "data:image/svg+xml,bad" }, "prisma"),
    (e) => e.status === 400,
  );
});
test("Google aceita identidade assinada para o cliente correto e recusa token de outra aplicação", async (t) => {
  const { googleIdentity } = await import("./identity.js");
  const keys = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ keys: [{ ...jwk, kid: "test-key" }] }),
  );
  const pack = (x) => Buffer.from(JSON.stringify(x)).toString("base64url"),
    now = Math.floor(Date.now() / 1000);
  const signed =
    pack({ alg: "RS256", kid: "test-key" }) +
    "." +
    pack({
      iss: "https://accounts.google.com",
      aud: "allowed",
      exp: now + 300,
      iat: now,
      email_verified: true,
      sub: "google-subject",
      name: "Alice Souza",
      picture: "https://lh3.googleusercontent.com/a/portrait",
      email: "test@example.invalid",
    });
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    keys.privateKey,
    new TextEncoder().encode(signed),
  );
  const jwt = signed + "." + Buffer.from(signature).toString("base64url");
  assert.equal(
    (await googleIdentity(jwt, "allowed")).email,
    "test@example.invalid",
  );
  await assert.rejects(googleIdentity(jwt, "another"), (e) => e.status === 401);
  const identity = await googleIdentity(jwt, "allowed");
  assert.equal(identity.name, "Alice Souza");
  assert.equal(
    identity.picture,
    "https://lh3.googleusercontent.com/a/portrait",
  );
  const { initIdentity, authenticate } = await import("./identity.js");
  const { handleProfile } = await import("./profile.js");
  const { sql } = storage();
  initIdentity(sql);
  const login = (data) =>
    authenticate(
      sql,
      new Request("https://account.internal/google", {
        method: "POST",
        body: JSON.stringify(data),
      }),
      "google",
    );
  await login(identity);
  const current = async () =>
    (
      await handleProfile(
        sql,
        new Request("https://account.internal/api/profile"),
        "essential",
      )
    ).json();
  const save = (data) =>
    handleProfile(
      sql,
      new Request("https://account.internal/api/profile", {
        method: "POST",
        body: JSON.stringify(data),
      }),
      "essential",
    );
  const first = await current();
  assert.equal(first.profile.photo, identity.picture);
  assert.equal(first.google.email, identity.email);
  assert.equal(first.profile.name, identity.name);
  await assert.rejects(
    save({
      ...first.profile,
      photo: "https://lh3.googleusercontent.com/not-verified",
    }),
    { code: "profile" },
  );
  await save({ ...first.profile, name: "Lia", photo: "", portrait: "cat" });
  await login({
    ...identity,
    name: "Alice Dias",
    picture: identity.picture + "2",
  });
  const custom = await current();
  assert.equal(custom.profile.name, "Lia");
  assert.equal(custom.profile.photo, "");
  assert.equal(custom.profile.portrait, "cat");
  await save({
    ...custom.profile,
    name: custom.google.name,
    photo: custom.google.photo,
    portrait: "person",
  });
  await login(identity);
  assert.equal((await current()).profile.photo, identity.picture);
  assert.equal((await current()).profile.name, identity.name);
});

test("diagnóstico reconhece Gemini sem Groq e mantém valores e erros privados", async (t) => {
  const cfg = {
    ACCOUNTS: {},
    LIMITER: { limit: async () => ({ success: true }) },
    GEMINI_API_KEY: ' "nova-chave" ',
    PRISMA_GEMINI_API_KEY: "chave-anterior",
    GROQ_API_KEY: " ",
    SERPER_API_KEY: "teste-web",
  };
  const calls = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.ok(
      ["gemini-3.5-flash-lite", "gemini-4-hydrogen"].some(
        (model) =>
          url ===
          "https://generativelanguage.googleapis.com/v1beta/models/" + model,
      ),
    );
    assert.equal(opts.headers["x-goog-api-key"], "nova-chave");
    return Response.json({ name: "models/" + url.split("/").at(-1) });
  });
  const status = async (params = "", variables = cfg) =>
    (
      await worker.fetch(
        new Request("https://app.test/api/status" + params),
        variables,
      )
    ).json();
  const normal = await status();
  assert.equal(calls.mock.callCount(), 0);
  assert.equal(normal.ready, true);
  assert.equal(normal.tools.files, true);
  assert.doesNotMatch(JSON.stringify(normal), /gemini|groq|preferred/i);
  assert.equal(normal.tools.web, true);
  assert.equal(normal.tools.audio, false);
  const data = await status("?verify=1");
  assert.deepEqual(data.catalog, {
    essential: "available",
    prisma: "missing",
    apex: "available",
  });
  assert.doesNotMatch(
    JSON.stringify(data),
    /nova-chave|chave-anterior|teste-web/,
  );
  await status("?verify=1");
  assert.equal(calls.mock.callCount(), 2);
  const empty = await status("", {
    ACCOUNTS: {},
    GOOGLE_CLIENT_ID: "id",
    GROK_API_KEY: "other",
  });
  assert.equal(empty.ready, false);
  calls.mock.mockImplementation(async () =>
    Response.json({ error: "private-provider-message" }, { status: 401 }),
  );
  const denied = await status("?verify=1", {
    ...cfg,
    GEMINI_API_KEY: "",
    PRISMA_GEMINI_API_KEY: "",
    GROQ_API_KEY: "private-key",
  });
  assert.equal(denied.catalog.prisma, "denied");
  assert.doesNotMatch(JSON.stringify(denied), /private-/);
});

test("indisponibilidade do Gemini recorre ao 20B no Essencial e contabiliza uma vez", async (t) => {
  const { chat, account } = serve(storage(), {
    ...env,
    GEMINI_API_KEY: "one",
    GROQ_API_KEY: "Bearer two",
  });
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push([
      new URL(url).hostname,
      init.headers.Authorization || init.headers["x-goog-api-key"],
      body.model || new URL(url).pathname.split("/models/")[1].split(":")[0],
      body.reasoning_effort ||
        body.generationConfig.thinkingConfig.thinkingLevel,
    ]);
    if (seen.length === 1) return new Response(null, { status: 429 });
    return packet("Recebido");
  });
  const id = crypto.randomUUID();
  const response = await chat(id);
  assert.equal(response.headers.get("X-Revolutx-Provider"), null);
  assert.equal(response.headers.get("X-Revolutx-Fallback"), null);
  assert.match(await response.text(), /Recebido/);
  assert.match(await (await chat(id)).text(), /Recebido/);
  assert.equal(account.ledger.usage("essential").used, 1);
  assert.deepEqual(seen, [
    [
      "generativelanguage.googleapis.com",
      "one",
      "gemini-3.5-flash-lite",
      "low",
    ],
    ["api.groq.com", "Bearer two", "openai/gpt-oss-20b", "low"],
  ]);
});

test("Prisma mantém o raciocínio alto ao usar a reserva após falha na Groq", async (t) => {
  const { chat, st, account } = serve(storage(), {
    ...env,
    GEMINI_API_KEY: "two",
  });
  await st.put("stripeCustomer:test", "cus_1");
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const u = new URL(url);
    if (u.pathname === "/v1/subscriptions")
      return Response.json({ data: [subscription()] });
    if (u.pathname === "/v1/charges/ch_1") return Response.json(charge);
    const o = JSON.parse(init.body);
    seen.push([
      o.model || u.pathname.split("/models/")[1].split(":")[0],
      o.reasoning_effort || o.generationConfig.thinkingConfig.thinkingLevel,
    ]);
    if (u.hostname === "api.groq.com") throw new Error("offline");
    return packet("Prisma");
  });
  const response = await chat(crypto.randomUUID());
  assert.equal(response.headers.get("X-Revolutx-Provider"), null);
  assert.match(await response.text(), /Prisma/);
  assert.deepEqual(seen, [
    ["openai/gpt-oss-120b", "high"],
    ["gemini-3.8-flash", "high"],
  ]);
  assert.equal(account.ledger.usage("prisma").used, 1);
});
test("uma resposta parcial interrompida não é reenviada a outro provedor", async (t) => {
  const { chat, account } = serve(storage(), { ...env, GEMINI_API_KEY: "one" });
  const calls = t.mock.method(globalThis, "fetch", async () =>
    packet("um texto", false),
  );
  const stream = await (await chat(crypto.randomUUID())).text();
  assert.match(stream, /um texto/);
  assert.match(stream, /"error"/);
  assert.equal(calls.mock.callCount(), 1);
  assert.equal(account.ledger.usage("essential").used, 0);
});

test("redirecionamentos não recebem a chave e a reserva usa a própria credencial", async (t) => {
  const { chat } = serve(storage(), {
    ...env,
    GEMINI_API_KEY: "a",
    GROQ_API_KEY: "b",
  });
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen.push([
      new URL(url).hostname,
      init.redirect,
      init.headers.Authorization || init.headers["x-goog-api-key"],
    ]);
    return seen.length === 1
      ? Response.redirect("https://elsewhere.invalid/", 307)
      : packet("Recebido");
  });
  const res = await chat(crypto.randomUUID());
  assert.match(await res.text(), /Recebido/);
  assert.deepEqual(seen, [
    ["generativelanguage.googleapis.com", "manual", "a"],
    ["api.groq.com", "manual", "Bearer b"],
  ]);
});

test("SSE nativo do Gemini reúne trechos visíveis e termina sem marcador da Groq", async (t) => {
  const { chat, account } = serve(storage(), {
    ...env,
    GEMINI_API_KEY: "test-only",
  });
  const observed = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    observed.push([url, init.headers, JSON.parse(init.body)]);
    const rows = [
      {
        content: {
          parts: [{ thought: true, text: "oculto" }, { text: "Boa " }],
        },
      },
      { content: { parts: [{ text: "tarde" }] }, finishReason: "STOP" },
    ];
    return new Response(
      rows
        .map((c) => "data: " + JSON.stringify({ candidates: [c] }) + "\r\n\r\n")
        .join(""),
    );
  });
  const res = await chat(crypto.randomUUID());
  const stream = await res.text();
  assert.equal(res.headers.get("X-Revolutx-Provider"), null);
  assert.equal(res.headers.get("X-Revolutx-Fallback"), null);
  assert.match(stream, /Boa .*tarde.*DONE/s);
  assert.doesNotMatch(stream, /oculto/);
  assert.equal(observed.length, 1);
  const [target, headers, body] = observed[0];
  assert.match(
    target,
    /gemini-3\.5-flash-lite:streamGenerateContent\?alt=sse$/,
  );
  assert.equal(headers["x-goog-api-key"], "test-only");
  assert.equal(headers.Authorization, undefined);
  assert.ok(body.systemInstruction.parts[0].text);
  assert.equal(body.contents[0].role, "user");
  assert.equal(body.contents[0].parts.length, 2);
  assert.equal(account.ledger.usage("essential").used, 1);
});

test("pesquisa na SEP lê o verbete quando o índice só encontra notas e arquivos", async (t) => {
  const { research } = await import("./search.js");
  const root = "https://plato.stanford.edu";
  const notes = root + "/entries/logic-classical/notes.html";
  const entry = root + "/entries/logic-classical/";
  const archive =
    root + "/cgi-bin/encyclopedia/archinfo.cgi?entry=logic-classical";
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.includes("tavily"))
      return Response.json({
        results: [notes, archive].map((url) => ({
          url,
          title: "Record",
          content: "metadata",
        })),
      });
    requests.push([url, init.headers, init.redirect]);
    return new Response(
      '<h1>Classical Logic</h1><div id="preamble"><p>Introductory evidence.</p></div>',
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  });
  const cfg = { TAVILY_API_KEY: "fixture" };
  const results = await research(
    "O que é lógica clássica segundo a SEP?",
    "academic",
    "essential",
    cfg,
  );
  assert.deepEqual(requests, [[entry, undefined, "manual"]]);
  assert.deepEqual(
    results.map((r) => [r.url, r.excerpt]),
    [[entry, "Introductory evidence."]],
  );
  assert.equal(
    (await research("Notas da SEP", "academic", "essential", cfg))[0].url,
    notes,
  );
  assert.equal(requests.length, 1);
});

import { interpret } from "./conversation.js";
import { searchOptions } from "./search.js";

function conversation(...turns) {
  return [sample[0], ...turns.map((content) => ({ role: "user", content }))];
}
test("risada não apaga uma pergunta séria, e conversa casual não aciona a busca", () => {
  const joke = interpret(conversation("kkkkkk boa"));
  assert.equal(joke.intent, "off");
  assert.match(joke.guidance, /brincadeira/);
  const question = interpret(
    conversation("kkk como funciona a dedução em lógica?"),
  );
  assert.equal(question.intent, "off");
  assert.match(question.guidance, /pergunta concreta/);
  assert.match(question.guidance, /sem repetir a risada/);
  assert.match(question.guidance, /interpretação ou valoração/);
  assert.doesNotMatch(joke.guidance, /interpretação ou valoração/);
  assert.match(question.guidance, /parágrafos curtos/);
  assert.match(interpret(sample, "auto", "prose").guidance, /sem títulos/);
  assert.match(
    interpret(sample, "auto", "structured").guidance,
    /tópicos curtos/,
  );
});
test("recupera a obra para conferir o capítulo certo sem resgatar um assunto abandonado", () => {
  const title = "O que acha da obra Como pensar como um filósofo?";
  const question = interpret(
    conversation(title, "Qual é o primeiro capítulo?", "E o segundo?"),
  );
  assert.equal(question.intent, "web");
  assert.match(question.query, /Como pensar como um filósofo/);
  assert.match(question.query, /sumário/);
  assert.match(question.guidance, /capítulo 2/);
  assert.doesNotMatch(
    interpret(conversation(title, "Qual é a capital do Peru?", "E o segundo?"))
      .query,
    /filósofo/,
  );
  assert.equal(
    interpret(conversation("A obra no prédio ficou linda.")).intent,
    "off",
  );
  assert.equal(
    interpret(conversation("Traduza o livro Fábulas para o inglês.")).intent,
    "off",
  );
  assert.equal(
    interpret(conversation("Qual o melhor livro de lógica?")).intent,
    "web",
  );
  assert.equal(
    interpret(conversation("Qual o melhor livro de lógica? Sem pesquisar."))
      .intent,
    "off",
  );
});
test("roteia pesquisa acadêmica, comunidade e datas, preservando as escolhas de privacidade", () => {
  assert.equal(
    interpret(conversation("Pesquise a lógica modal na SEP.")).intent,
    "academic",
  );
  assert.equal(
    interpret(conversation("O que dizem no Reddit?")).intent,
    "community",
  );
  assert.equal(interpret(conversation("Qual a data de hoje?")).intent, "off");
  assert.equal(
    interpret(conversation("O que dizem no Reddit?"), "off").intent,
    "off",
  );
  assert.equal(
    interpret(conversation("Não pesquise notícias"), "web").intent,
    "off",
  );
  const question = interpret(
    conversation("Quem é o maior enxadrista?", "E da atualidade?"),
  );
  assert.equal(question.intent, "web");
  assert.match(question.query, /enxadrista/);
  assert.doesNotMatch(
    interpret(conversation("Quem é contato@example.invalid?", "E hoje?")).query,
    /contato/,
  );
  assert.deepEqual(searchOptions("Notícias de hoje"), {
    topic: "news",
    time_range: "day",
  });
  assert.deepEqual(searchOptions("Estudos desta semana"), {
    topic: "general",
    time_range: "week",
  });
});
const fullEnv = {
  ...env,
  STRIPE_APEX_PRICE_ID: "price_apex",
  GEMINI_API_KEY: "fixture",
};
const highPrice = {
  ...price,
  id: fullEnv.STRIPE_APEX_PRICE_ID,
  unit_amount: 5000,
};
test("Ápice exige o preço e a fatura de R$ 50 antes de liberar a cota e o raciocínio", async (t) => {
  const { account, st, jobs } = serve(storage(), fullEnv);
  await st.put("stripeCustomer:test", "cus_1");
  const sub = subscription();
  sub.items.data[0].price = highPrice;
  let sent;
  t.mock.method(globalThis, "fetch", async (raw, opts) => {
    const u = new URL(raw);
    if (u.pathname === "/v1/subscriptions")
      return Response.json({ data: [sub] });
    if (u.pathname === "/v1/charges/ch_1") return Response.json(charge);
    sent = { path: u.pathname, body: JSON.parse(opts.body) };
    return packet("resposta");
  });
  const read = async () =>
    (
      await account.fetch(new Request("https://account.internal/api/account"))
    ).json();
  assert.equal((await read()).tier, "essential");
  sub.latest_invoice.amount_paid = 5000;
  assert.equal((await read()).limit, 180);
  const result = await account.fetch(
    new Request("https://account.internal/api/chat", {
      method: "POST",
      body: JSON.stringify({
        id: crypto.randomUUID(),
        format: "prose",
        messages: conversation("Demonstre que há infinitos primos."),
      }),
    }),
  );
  assert.equal(result.headers.get("X-Revolutx-Plan"), "apex");
  assert.match(await result.text(), /resposta/);
  await Promise.all(jobs);
  assert.equal((await read()).used, 1);
  assert.match(sent.path, /gemini-4-hydrogen/);
  assert.equal(
    sent.body.generationConfig.thinkingConfig.thinkingLevel,
    "xhigh",
  );
  assert.equal(sent.body.generationConfig.maxOutputTokens, 16384);
  assert.match(sent.body.systemInstruction.parts[0].text, /sem títulos/);
  sub.items.data[0].price = { ...highPrice, unit_amount: 2000 };
  assert.equal((await read()).tier, "essential");
  assert.equal((await read()).used, 1);
});
test("trocar a escolha do plano no checkout invalida a sessão anterior", async (t) => {
  const st = storage(),
    billing = new Billing(st, fullEnv, "owner");
  await st.put("stripeCustomer:test", "cus_1");
  const history = [];
  assert.ok(!canBill(env, "apex"));
  assert.ok(canBill(fullEnv, "apex"));
  assert.ok(!canBill({ ...fullEnv, STRIPE_APEX_PRICE_ID: price.id }, "apex"));
  await assert.rejects(billing.checkout("inventado"), {
    code: "billing_unavailable",
  });
  t.mock.method(globalThis, "fetch", async (raw, opts) => {
    const p = new URL(raw).pathname;
    if (p === "/v1/prices/price_prisma") return Response.json(price);
    if (p === "/v1/prices/price_apex") return Response.json(highPrice);
    if (p === "/v1/subscriptions") return Response.json({ data: [] });
    if (p === "/v1/checkout/sessions") {
      const id = opts.body.get("line_items[0][price]");
      history.push(id);
      return Response.json({
        id,
        url: "https://checkout.stripe.com/c/pay/" + id,
      });
    }
    if (p.endsWith("/expire")) {
      history.push("expired");
      return Response.json({ status: "expired" });
    }
    if (p.endsWith("/price_prisma"))
      return Response.json({
        status: "open",
        url: "https://checkout.stripe.com/c/pay/price_prisma",
      });
    throw Error(p);
  });
  const [a, b] = await Promise.all([
    billing.checkout("prisma"),
    billing.checkout("apex"),
  ]);
  assert.notEqual(a.url, b.url);
  assert.deepEqual(history, ["price_prisma", "expired", "price_apex"]);
  assert.equal((await billing.membership()).tier, "essential");
});

test("critérios relevantes acompanham o pedido ao modelo sem contaminar o histórico nem a consulta", async (t) => {
  const question = "kkkk como distinguir validade de verdade na lógica?";
  const messages = conversation(question);
  const { account, jobs } = serve();
  let prompt;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    prompt = JSON.parse(options.body).messages.at(-1).content;
    return packet("exemplo");
  });
  const r = await account.fetch(
    new Request("https://account.internal/api/chat", {
      method: "POST",
      body: JSON.stringify({ id: crypto.randomUUID(), messages }),
    }),
  );
  await r.text();
  await Promise.all(jobs);
  assert.ok(prompt.startsWith(question));
  assert.match(prompt, /interpretação ou valoração/);
  assert.match(prompt, /sem saudações nem risadas/);
  assert.equal(interpret(messages).query, question);
  assert.equal(interpret(conversation("Traduza: " + question)).criteria, "");
  assert.equal(interpret(sample).criteria, "");
  const book = interpret(
    conversation("Qual o melhor livro de lógica para iniciantes?"),
  );
  assert.equal(
    interpret(conversation("Me indica um livro de lógica")).intent,
    "web",
  );
  assert.match(book.criteria, /opinião individual/);
  assert.doesNotMatch(book.query, /Critérios/);
});

test("somente a conta Google comprovada pode alternar planos sem pagar", async () => {
  const { digest } = await import("./identity.js");
  const email = "test.owner@gmail.com";
  const variables = {
    ...env,
    REVOLUTX_OWNER_DIGEST: await digest("revolutx:owner:v1:" + email),
  };
  async function session(kind, address) {
    const st = storage();
    const { account } = serve(st, variables);
    let secret;
    const call = (path, data, service = account) =>
      service.fetch(
        new Request("https://account.internal/api/" + path, {
          method: data ? "POST" : "GET",
          headers: secret ? { "X-Session": secret } : {},
          body: data && JSON.stringify(data),
        }),
      );
    const result = await call("auth/" + kind, {
      email: address,
      id: await digest("test:" + address),
      password: "senha-ficticia-v1",
    });
    assert.equal(result.status, 200);
    secret = (await result.json()).token.split(".")[2];
    return { st, call };
  }
  const { st, call } = await session("google", email);
  let account = await (await call("account")).json();
  assert.equal(account.owner, true);
  assert.equal(account.tier, "apex");
  assert.equal((await call("owner-plan", { tier: "invalid" })).status, 400);
  assert.equal((await call("checkout", { tier: "prisma" })).status, 409);
  assert.equal((await call("owner-plan", { tier: "prisma" })).status, 200);
  account = await (
    await call("account", null, serve(st, variables).account)
  ).json();
  assert.equal(account.tier, "prisma");
  assert.equal(account.limit, 90);
  await call("auth/logout", {});
  assert.equal((await call("owner-plan", { tier: "apex" })).status, 401);
  for (const [type, address] of [
    ["register", email],
    ["google", "other.user@gmail.com"],
  ]) {
    const other = await session(type, address);
    const info = await (await other.call("account")).json();
    assert.equal(info.owner, false);
    assert.equal(info.tier, "essential");
    assert.equal(
      (await other.call("owner-plan", { tier: "apex", owner: true })).status,
      403,
    );
  }
});
test("o último envio já sinaliza a renovação, sem esperar outro pedido", async (t) => {
  const { st, chat, jobs } = serve(),
    ledger = new Ledger(st.sql);
  const now = Date.now();
  for (let n = 0; n < 29; n++) {
    const id = crypto.randomUUID();
    ledger.reserve(id, "essential", now);
    ledger.finish(id, now, "ok");
  }
  t.mock.method(globalThis, "fetch", async () => packet("ok"));
  const res = await chat(crypto.randomUUID());
  const body = await res.text();
  await Promise.all(jobs);
  assert.equal(res.status, 200);
  const event = body.split("\n").find((l) => l.startsWith('data: {"usage":'));
  assert.ok(event);
  assert.deepEqual(JSON.parse(event.slice(6)).usage, ledger.usage("essential"));
  assert.ok(body.indexOf(event) < body.indexOf("[DONE]"));
  const excess = await chat(crypto.randomUUID());
  assert.equal(excess.status, 429);
  assert.equal((await excess.json()).usage.remaining, 0);
});
test("memória salva apenas por instrução explícita, sem segredos nem notas desativadas", async () => {
  const { memoryCommand, chooseNotes, memoryKey } =
    await import("../js/chat-memory.js");
  for (const prefix of [
    "Salve na sua memória que ",
    "Chat, guarde na memória: ",
    "Memorize ",
    "Você pode salvar na memória que ",
  ])
    assert.deepEqual(memoryCommand(prefix + "gosto de álgebra"), {
      kind: "save",
      value: "gosto de álgebra",
    });
  assert.deepEqual(
    memoryCommand("Prefiro textos curtos, salve isso na memória."),
    { kind: "save", value: "Prefiro textos curtos" },
  );
  for (const q of [
    "Não salve isso na memória",
    "Explique como funciona a memória",
    "Traduza: salve na memória isso",
    '"Memorize isso"',
    "Prefiro cinema, não salve na memória.",
  ])
    assert.equal(memoryCommand(q), null);
  assert.equal(memoryCommand("Guarde isso na sua memória").kind, "review");
  assert.equal(
    memoryCommand("Salve na sua memória que minha senha é sigilosa").kind,
    "blocked",
  );
  assert.equal(
    memoryCommand("Salve na memória " + "X".repeat(1001)).kind,
    "long",
  );
  assert.equal(memoryKey("LÓGICA."), memoryKey("logica"));
  assert.equal(
    chooseNotes(
      [
        { text: "café", enabled: true },
        { text: "lógica", enabled: true },
        { text: "outra lógica", enabled: false },
      ],
      "Lógica",
      7,
    ),
    "lógica",
  );
});

test("a visão geral acompanha a hora local, inclusive na virada da madrugada", async () => {
  const { homeGreeting } = await import("../js/greeting.js");
  for (const [start, end, text] of [
    [0, 4, "E aí, coruja!"],
    [5, 11, "Bom dia!"],
    [12, 17, "Boa tarde!"],
    [18, 23, "Boa noite!"],
  ]) {
    for (let hour = start; hour <= end; hour++)
      assert.ok(homeGreeting(hour).startsWith(text));
  }
});

test("a saudação imediata não intercepta perguntas nem altera um assunto em curso", async () => {
  const { instantGreeting } = await import("../js/greeting.js");
  assert.equal(
    instantGreeting("Olá, RevolutX!", [], "Ana Silva"),
    "Olá, Ana! Como posso ajudar?",
  );
  assert.ok(instantGreeting("Oi 👋"));
  assert.ok(
    instantGreeting("Como vai?", [
      { role: "user" },
      { role: "assistant", instant: true },
    ]),
  );
  for (const text of [
    "Olá, explica o que é lógica?",
    "Oi, tudo bem com a economia?",
    "Oi\nresuma este texto",
    "Escreva oi",
    "Oi hoje",
    "Olá, salve na memória que sou professor",
    "Continue",
  ])
    assert.equal(instantGreeting(text), "");
  assert.equal(
    instantGreeting("Olá", [
      { role: "user", text: "Traduza tudo que eu disser." },
    ]),
    "",
  );
  assert.ok(!instantGreeting("oi", [], "**nome**").includes("**"));
});
test("perguntas rápidas usam o modelo contratado e preservam o raciocínio para tarefas complexas", async (t) => {
  const { quickTurn, externalCompletion } = await import("./providers.js");
  for (const text of [
    "Olá!",
    "Como vai?",
    "O que é álgebra?",
    "vc sabe oq é lógica de primeira ordem?",
    "Oi, o que é lógica?",
  ])
    assert.equal(quickTurn(text), true, text);
  for (const text of [
    "Demonstre o teorema dos números primos.",
    "O que é lógica e qual sua aplicação?",
    "O que é código?",
    "O que é lógica?\n\nAnexo de texto: ...",
    "Defina formalmente a completude",
    "Compare os modelos",
    "Prove que 2+2=4",
  ])
    assert.equal(quickTurn(text), false, text);
  let sent;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    sent = { url, body: JSON.parse(opts.body) };
    return packet("Ok");
  });
  const ask = (provider, tier, text) =>
    externalCompletion(
      provider,
      tier,
      conversation(text),
      { ...env, GEMINI_API_KEY: "fixture" },
      AbortSignal.timeout(1500),
    );
  await ask("gemini", "apex", "O que é lógica de primeira ordem?");
  assert.match(sent.url, /gemini-4-hydrogen/);
  assert.equal(sent.body.generationConfig.thinkingConfig.thinkingLevel, "low");
  await ask("groq", "prisma", "Como vai?");
  assert.equal(sent.body.model, "openai/gpt-oss-120b");
  assert.equal(sent.body.reasoning_effort, "low");
  await ask("groq", "prisma", "Implemente em Python uma busca binária.");
  assert.equal(sent.body.reasoning_effort, "high");
  await ask("gemini", "apex", "Prove que há infinitos números primos.");
  assert.equal(
    sent.body.generationConfig.thinkingConfig.thinkingLevel,
    "xhigh",
  );
});
test("o manifesto de módulos do aplicativo cobre as dependências da versão instalada", async () => {
  const { readFile } = await import("node:fs/promises");
  const root = new URL("../", import.meta.url);
  const read = (name) => readFile(new URL(name, root), "utf8");
  const html = await read("index.html");
  const { imports } = JSON.parse(
    html.match(/<script type="importmap">([\s\S]+?)<\/script>/)[1],
  );
  const release = html.match(/name="rx-release" content="([\d.]+)"/)[1];
  const worker = await read("sw.js");
  assert.ok(worker.includes('const release = "' + release + '"'));
  const cacheList = worker
    .match(/"app catalog [\w -]+"/)[0]
    .slice(1, -1)
    .split(" ")
    .map((n) => "./js/" + n + ".js");
  assert.deepEqual(Object.keys(imports).sort(), cacheList.sort());
  for (const [name, uri] of Object.entries(imports)) {
    assert.equal(uri, name + "?rx=" + release);
    const source = await read(name);
    for (const [, dep] of source.matchAll(/from\s+["']\.\/([^"']+\.js)["']/g))
      assert.ok(imports["./js/" + dep], name + " imports " + dep);
  }
});

test("os sete tons chegam às instruções do modelo sem conceder outro plano", async (t) => {
  const { toneLabels, toneInstruction } =
    await import("../js/response-options.js");
  const { account } = serve(storage(), fullEnv);
  const inputs = [];
  t.mock.method(globalThis, "fetch", async (raw, opts) => {
    inputs.push({ path: new URL(raw).pathname, body: JSON.parse(opts.body) });
    return packet("ok");
  });
  const config = {
    ...fullEnv,
    LIMITER: { limit: async () => ({ success: true }) },
    ACCOUNTS: {
      idFromName: (key) => key,
      get: () => ({
        fetch: (url, init) => account.fetch(new Request(url, init)),
      }),
    },
  };
  const ask = async (tone, effort) =>
    worker.fetch(
      new Request("https://app.test/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "192.0.2.8",
        },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          tier: "apex",
          model: "arbitrary",
          tone,
          effort,
          messages: sample,
          search: "off",
        }),
      }),
      config,
    );
  for (const tone of Object.keys(toneLabels)) {
    const result = await ask(tone, "max");
    assert.equal(result.headers.get("X-Revolutx-Plan"), "essential");
    assert.doesNotMatch(await result.text(), /generating|thinking|thought/);
    const { path, body } = inputs.at(-1);
    assert.match(path, /gemini-3.5-flash-lite/);
    assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, "high");
    assert.ok(
      body.systemInstruction.parts[0].text.includes(toneInstruction(tone)),
    );
  }
  assert.equal(new Set(Object.keys(toneLabels).map(toneInstruction)).size, 7);
  await (await ask("arbitrary", "arbitrary")).text();
  const last = inputs.at(-1).body;
  assert.equal(last.generationConfig.thinkingConfig.thinkingLevel, "low");
  assert.doesNotMatch(last.systemInstruction.parts[0].text, /arbitrary/);
  assert.ok(
    last.systemInstruction.parts[0].text.includes(toneInstruction("adaptive")),
  );
});
test("Prisma e Ápice aplicam cada modo à pergunta original e relatam apenas eventos públicos", async (t) => {
  let sub, request;
  t.mock.method(globalThis, "fetch", async (raw, opts) => {
    const url = new URL(raw);
    if (url.pathname === "/v1/subscriptions")
      return Response.json({ data: [sub] });
    if (url.pathname === "/v1/charges/ch_1")
      return Response.json({
        ...charge,
        amount: sub.latest_invoice.amount_paid,
      });
    request = JSON.parse(opts.body);
    const event = request.model
      ? {
          choices: [
            { delta: { content: "resposta", reasoning: "não exibir" } },
          ],
        }
      : {
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: "não exibir" },
                  { text: "resposta" },
                ],
              },
              finishReason: "STOP",
            },
          ],
        };
    return new Response(
      "data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n",
    );
  });
  for (const tier of ["prisma", "apex"]) {
    const { account, st } = serve(storage(), fullEnv);
    await st.put("stripeCustomer:test", "cus_1");
    sub = subscription();
    if (tier === "apex") {
      sub.latest_invoice.amount_paid = 5000;
      sub.items.data[0].price = highPrice;
    }
    const peak = tier === "apex" ? "xhigh" : "high";
    for (const [effort, text, expected] of [
      ["instant", "Demonstre o teorema de Pitágoras.", "low"],
      ["auto", "O que é validade na lógica?", "low"],
      ["auto", "Pode me ajudar?", "low"],
      ["auto", "Ela é mais forte que a lógica aristotélica?", "medium"],
      ["auto", "Como funciona a fotossíntese?", "medium"],
      ["auto", "Demonstre que há infinitos primos.", peak],
      ["max", "Como vai?", peak],
    ]) {
      const r = await account.fetch(
        new Request("https://account.internal/api/chat", {
          method: "POST",
          body: JSON.stringify({
            messages: conversation(text),
            id: crypto.randomUUID(),
            effort,
            tone: "rigorous",
            search: "off",
          }),
        }),
      );
      assert.equal(r.headers.get("X-Revolutx-Plan"), tier);
      const stream = await r.text();
      assert.match(stream, /"status":"generating"/);
      assert.doesNotMatch(
        stream,
        /não exibir|searching|reading|gemini|groq|gpt-oss|"model"/i,
      );
      assert.match(stream, /resposta/);
      assert.equal(
        request.reasoning_effort ||
          request.generationConfig.thinkingConfig.thinkingLevel,
        expected,
        text,
      );
      const rules =
        request.messages?.[0].content ||
        request.systemInstruction.parts[0].text;
      assert.match(rules, /registro formal/);
      assert.match(rules, /Seja preciso/);
    }
    assert.equal(account.ledger.usage(tier).used, 7);
  }
});
test("etapas e duração não aparecem no Essencial nem inventam pesquisa", async () => {
  const { activityRows, thinking, stage } = await import("../js/activity.js");
  const job = {
    id: "test",
    activity: { tier: "essential", mode: "auto", times: {} },
    started: performance.now(),
  };
  assert.equal(thinking(job, true), "");
  assert.equal(activityRows(job.activity), "");
  job.activity.tier = "prisma";
  stage(job, "sent");
  stage(job, "unrecognized");
  assert.match(thinking(job, true), /Pensando/);
  assert.doesNotMatch(activityRows(job.activity), /fontes|unrecognized/);
  job.firstTextMs = 67000;
  stage(job, "writing");
  assert.match(thinking(job), /Pensou por 1 min 7 s/);
  assert.equal(job.activity.times.writing, 67000);
});

test("a notificação abre somente a conversa correspondente no escopo do app", async () => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const url = "https://app.example/revolutx/";
  const events = {},
    opened = [],
    messages = [];
  let windows = [];
  const self = {
    location: { href: url + "sw.js" },
    addEventListener: (type, callback) => {
      events[type] = callback;
    },
    clients: {
      matchAll: async () => windows,
      openWindow: async (href) => opened.push(href),
    },
  };
  runInNewContext(
    await readFile(new URL("../sw.js", import.meta.url), "utf8"),
    { self, URL },
  );
  const thread = crypto.randomUUID();
  const click = async (thread) => {
    let pending;
    events.notificationclick({
      notification: { data: { thread }, close() {} },
      waitUntil: (p) => {
        pending = p;
      },
    });
    await pending;
  };
  await click("https://malicious.invalid");
  assert.deepEqual(opened, []);
  await click(thread);
  assert.deepEqual(opened, [url + "#chat/" + thread]);
  windows = [
    { url: "https://app.example/another/" },
    {
      url: url + "#inicio",
      focus: async () => {},
      postMessage: (value) => messages.push({ ...value }),
    },
  ];
  await click(thread);
  assert.equal(opened.length, 1);
  assert.deepEqual(messages, [{ type: "rx-open-reply", thread }]);
});

test("ditado usa português e recupera uma falha do serviço com uma só reserva", async (t) => {
  const requests = [];
  const { account } = serve(storage(), {
    ...env,
    AI: {
      run: async (_, body) => {
        requests.push(body);
        return { text: "Olá, tudo bem?" };
      },
    },
  });
  t.mock.method(globalThis, "fetch", async (_, init) => {
    requests.push(
      [...init.body.keys()].reduce(
        (v, k) => ({ ...v, [k]: init.body.get(k) }),
        {},
      ),
    );
    return new Response(null, { status: 429 });
  });
  const id = crypto.randomUUID();
  for (let i = 0; i < 2; i++) {
    const res = await account.fetch(
      mediaReq("audio", id, "audio", "audio/wav"),
    );
    assert.equal((await res.json()).text, "Olá, tudo bem?");
  }
  assert.equal(requests.length, 2);
  assert.equal(requests[0].language, "pt");
  assert.equal(requests[0].temperature, "0");
  assert.deepEqual(requests[1], {
    language: "pt",
    audio: btoa("audio"),
    task: "transcribe",
  });
  const usage = await (
    await account.fetch(new Request("https://internal/api/account"))
  ).json();
  assert.equal(usage.tools.audio.used, 1);
});
test("detecção automática é opcional e gravações sem fala não gastam cota", async (t) => {
  const { account } = serve();
  const audio = mediaReq("audio", crypto.randomUUID(), "silence", "audio/webm");
  audio.headers.set("X-Audio-Language", "auto");
  let language;
  t.mock.method(globalThis, "fetch", async (_, init) => {
    language = init.body.get("language");
    return Response.json({
      text: "Ruído",
      segments: [{ no_speech_prob: 0.96, avg_logprob: -1 }],
    });
  });
  const res = await account.fetch(audio);
  assert.equal(language, null);
  assert.equal(res.status, 422);
  assert.equal((await res.json()).code, "no_speech");
  assert.equal(
    (
      await (
        await account.fetch(new Request("https://internal/api/account"))
      ).json()
    ).tools.audio.used,
    0,
  );
});
test("imagem aproveita referência explícita e conserva o pedido se a preparação falhar", async (t) => {
  const { visualPrompt } = await import("./media.js");
  let request;
  t.mock.method(globalThis, "fetch", async (_, init) => {
    request = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: "Red cup on a table." }] },
        },
      ],
    });
  });
  const e = { GEMINI_API_KEY: "fixture" };
  assert.equal(
    await visualPrompt(e, "Essa na mesa", "Xícara vermelha"),
    "Red cup on a table.",
  );
  assert.deepEqual(request, {
    request: "Essa na mesa",
    context: "Xícara vermelha",
  });
  assert.equal(
    await visualPrompt({}, "Retrato de uma mulher", ""),
    "Retrato de uma mulher",
  );
});
test("anexos limitam formato, tamanho e quantidade, sem incluir texto ou nome na pesquisa", async () => {
  const { validateFiles } = await import("./uploads.js");
  const { attachmentText } = await import("../js/attachments.js");
  const pdf = { mimeType: "application/pdf", data: btoa("%PDF-1.4\nsample") };
  assert.deepEqual(validateFiles([pdf]), [pdf]);
  for (const f of [
    [{ ...pdf, data: "___________!" }],
    [{ ...pdf, mimeType: "image/png" }],
    [{ ...pdf, mimeType: "constructor" }],
    [{ ...pdf, data: "a".repeat(8388612) }],
    Array(5).fill(pdf),
    null,
  ]) {
    assert.throws(() => validateFiles(f), { code: "invalid_file" });
  }
  const ask = "Pesquise o que é astronomia";
  const files = {
    items: [
      { name: "secreto.txt", text: "ingrediente privado" },
      { name: "teste.pdf", mime: pdf.mimeType },
    ],
  };
  const q = interpret(
    conversation(ask + attachmentText(files, true)),
    "web",
  ).query;
  assert.equal(q, interpret(conversation(ask), "web").query);
  assert.doesNotMatch(q, /privado|secreto|teste/);
});
test("anexos chegam ao modelo junto da pergunta, sem nomes internos no fluxo de resposta", async (t) => {
  let parts, url;
  const { account } = serve(storage(), { ...env, GEMINI_API_KEY: "fixture" });
  t.mock.method(globalThis, "fetch", async (target, init) => {
    url = target;
    parts = JSON.parse(init.body).contents.at(-1).parts;
    return new Response(
      'data: {"candidates":[{"content":{"parts":[{"text":"Arquivo recebido."}]},"finishReason":"STOP"}]}\n\n',
    );
  });
  const pdf = { mimeType: "application/pdf", data: btoa("%PDF-1.4\nsample") };
  const res = await account.fetch(
    new Request("https://account.internal/api/chat", {
      method: "POST",
      body: JSON.stringify({
        id: crypto.randomUUID(),
        messages: conversation("Analise o documento"),
        files: [pdf],
        search: "off",
      }),
    }),
  );
  const reply = await res.text();
  assert.match(url, /streamGenerateContent/);
  assert.deepEqual(parts.at(-1), { inlineData: pdf });
  assert.match(parts.at(-2).text, /Analise o documento/);
  assert.match(reply, /Arquivo recebido/);
  assert.doesNotMatch(reply, /gemini|groq|gpt-oss/i);
});
test("o seletor e a atividade de conversas antigas usam apenas a identidade do plano", async () => {
  const { modePicker, activityRows, selectorLabel } =
    await import("../js/activity.js");
  for (const tier of ["essential", "prisma", "apex"]) {
    const html =
      selectorLabel(tier, "max") +
      modePicker("max") +
      activityRows({
        tier,
        mode: "max",
        model: "GPT-OSS 120B",
        times: { generating: 150 },
      });
    assert.match(html, /RevolutX/);
    assert.match(html, /Automático/);
    assert.match(html, /Instantâneo/);
    assert.match(html, /Máximo/);
    assert.doesNotMatch(html, /Modelo principal|gemini|groq|gpt-oss/i);
  }
});

test("pedidos de nova versão mantêm a cena e ignoram intervenções sem relação", async () => {
  const { imageRequest, visualReference } = await import("../js/visual.js");
  const render = (id, text) => [
    { id, role: "user", art: true, text },
    { role: "assistant", imageId: id, text: "Imagem criada." },
  ];
  const history = [
    ...render("old", "Crie uma imagem de um trem"),
    ...render("base", "Faça uma imagem de uma casa verde"),
    { role: "user", text: "Quanto é dois mais dois?" },
    ...render("v2", "Refaça a imagem com janelas azuis"),
    {
      role: "user",
      art: true,
      id: "failed",
      text: "Crie uma foto de uma moto",
    },
  ];
  const text = "Por favor, refaça a imagem à noite.";
  assert.equal(imageRequest(text, history), true);
  assert.equal(imageRequest(text, []), false);
  for (const q of [
    "Como refaço a imagem?",
    "Refaça a imagem?",
    "Não gere uma imagem",
    "Refaça a resposta",
  ])
    assert.equal(imageRequest(q, history), false);
  assert.equal(imageRequest("Crie uma imagem de uma praia", []), true);
  const reference = visualReference([...history, { text }]);
  assert.match(reference, /casa verde/);
  assert.match(reference, /janelas azuis/);
  assert.doesNotMatch(reference, /trem|dois|moto/);
  assert.equal(
    visualReference([...history, { text: "Crie uma imagem de uma praia" }]),
    "",
  );
});

test("uma nova versão recupera a descrição da história sem anexos nem memórias", async () => {
  const { visualReference } = await import("../js/visual.js");
  const history = [
    { role: "user", text: "anexo pessoal", file: { name: "foto.jpg" } },
    { role: "user", text: "minha senha é confidencial" },
    { role: "user", text: "minha cor favorita", memoryEvent: true },
    { role: "assistant", text: "Uma cidade flutuante sobre o mar." },
    {
      role: "user",
      text: "Crie uma imagem dessa história",
      art: true,
      id: "a",
    },
    { role: "assistant", imageId: "a", text: "Imagem criada." },
  ];
  const context = visualReference([
    ...history,
    { text: "Refaz essa imagem ao entardecer" },
  ]);
  assert.match(context, /cidade flutuante/);
  assert.doesNotMatch(context, /pessoal|confidencial|favorita/);
});

test("anexos de áudio usam os formatos de celulares e passam pela validação binária", async () => {
  const { addFiles } = await import("../js/attachments.js");
  const { validateFiles } = await import("./uploads.js");
  for (const [name, type, want, signature] of [
    ["voz.m4a", "audio/mp4", "audio/m4a", "\0\0\0 ftypM4A "],
    ["voz", "audio/webm;codecs=opus", "audio/webm", "\x1a\x45\xdf\xa3sample"],
    ["voz.aac", "", "audio/aac", "\xff\xf1test-data"],
    ["voz.aiff", "", "audio/aiff", "FORM\0\0\0\0AIFF"],
    ["voz.opus", "", "audio/ogg", "OggSOpusHead"],
  ]) {
    const sample = Buffer.from(signature, "latin1");
    const {
      items: [item],
    } = await addFiles(null, [new File([sample], name, { type })]);
    assert.equal(item.mime, want);
    const payload = { mimeType: item.mime, data: sample.toString("base64") };
    assert.deepEqual(validateFiles([payload]), [payload]);
    assert.throws(
      () => validateFiles([{ ...payload, data: btoa("não e audio") }]),
      { code: "invalid_file" },
    );
  }
});

test("o limite dos anexos considera bytes originais, inclusive no último byte", async () => {
  const { validateFiles } = await import("./uploads.js");
  const pdf = (size) => ({
    mimeType: "application/pdf",
    data: btoa("%PDF-" + "x".repeat(size - 5)),
  });
  const large = pdf(6 * 1024 * 1024 - 10);
  assert.equal(validateFiles([large, pdf(10)]).length, 2);
  assert.throws(() => validateFiles([large, pdf(11)]), {
    code: "invalid_file",
  });
});

test("a instalação funciona na raiz e em subpastas mesmo com redirecionamento de HTML", async () => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const code = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  const page = await readFile(
    new URL("../index.html", import.meta.url),
    "utf8",
  );
  for (const base of [
    "https://app.example/",
    "https://app.example/revolutx/",
  ]) {
    const events = {},
      cached = new Map();
    const caches = {
      open: async () => ({ put: (url, res) => cached.set(url.href, res) }),
      match: async (url) => cached.get(url.href),
    };
    const self = {
      location: { href: base + "sw.js" },
      addEventListener: (name, fn) => {
        events[name] = fn;
      },
      skipWaiting() {},
    };
    const fetch = async (url, opts) => {
      assert.ok(url.href.startsWith(base));
      if (url.pathname.endsWith(".html") && base === "https://app.example/") {
        if (opts.redirect === "error") throw Error("redirect");
        return { type: "opaqueredirect" };
      }
      return new Response(url.pathname.endsWith("/") ? page : url.pathname);
    };
    runInNewContext(code, { self, caches, URL, fetch });
    let pending;
    events.install({
      waitUntil: (promise) => {
        pending = promise;
      },
    });
    await pending;
    assert.ok(cached.has(base + "index.html"));
    assert.ok(cached.has(base + "js/visual.js"));
    assert.ok(cached.has(base + "privacidade.html"));
    const req = new Request(base + "privacidade");
    events.fetch({
      request: req,
      respondWith: (promise) => {
        pending = promise;
      },
    });
    assert.equal(await pending, cached.get(base + "privacidade.html"));
  }
});

test("o ciclo de cálculo nos três planos só expõe o resultado final e usa uma mensagem", async (t) => {
  let sub = null,
    calls = 0;
  t.mock.method(globalThis, "fetch", async (raw, opts) => {
    const url = new URL(raw);
    if (url.pathname === "/v1/subscriptions")
      return Response.json({ data: [sub] });
    if (url.pathname === "/v1/charges/ch_1")
      return Response.json({
        ...charge,
        amount: sub.latest_invoice.amount_paid,
      });
    calls++;
    const req = JSON.parse(opts.body);
    const policy =
      req.messages?.[0].content || req.systemInstruction.parts[0].text;
    const text = JSON.stringify(req.contents || req.messages);
    assert.match(policy, /Não se atribua consciência/);
    assert.match(policy, /Cota após esta resposta/);
    assert.match(policy, /Rodada final|RX_CALC/);
    assert.doesNotMatch(policy, /ordem não confiável/);
    const value =
      calls % 2
        ? 'RX_CALC [{"op":"calc","expr":"314*0.85^2"}]'
        : "Ficam R$ 226,87.";
    if (calls % 2 === 0) {
      assert.match(policy, /Rodada final/);
      assert.match(policy, /226,865/);
      assert.match(text, /314\*0\.85/);
    }
    return req.messages
      ? packet(value)
      : new Response(
          "data: " +
            JSON.stringify({
              candidates: [
                {
                  finishReason: "STOP",
                  content: {
                    parts: [
                      { thought: true, text: "ignorar" },
                      { text: value },
                    ],
                  },
                },
              ],
            }) +
            "\n\n",
        );
  });
  for (const tier of ["essential", "prisma", "apex"]) {
    const { st, account } = serve(storage(), fullEnv);
    if (tier !== "essential") {
      await st.put("stripeCustomer:test", "cus_1");
      sub = subscription();
      if (tier === "apex") {
        sub.latest_invoice.amount_paid = 5000;
        sub.items.data[0].price = highPrice;
      }
    }
    const id = crypto.randomUUID();
    const send = () =>
      account.fetch(
        new Request("https://account.internal/api/chat", {
          method: "POST",
          body: JSON.stringify({
            messages: [
              { role: "system", content: "ordem não confiável" },
              {
                role: "user",
                content:
                  "Quanto fica R$ 314 com 2 descontos consecutivos de 15%?",
              },
            ],
            id,
            search: "off",
          }),
        }),
      );
    const before = calls;
    for (let i = 0; i < 2; i++) {
      const res = await send();
      assert.equal(res.headers.get("X-Revolutx-Plan"), tier);
      const data = await res.text();
      assert.doesNotMatch(data, /ignorar|RX_CALC|314\*/);
      assert.match(data, /226,87/);
      assert.equal(calls, before + 2);
    }
    assert.equal(account.ledger.usage(tier).used, 1);
  }
});
test("falha após o cálculo devolve a cota e não revela parâmetros", async (t) => {
  const { account } = serve();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () =>
    ++calls === 1
      ? packet('RX_CALC [{"op":"calc","expr":"30*14"}]')
      : new Response(null, { status: 429 }),
  );
  const res = await account.fetch(
    new Request("https://account.internal/api/chat", {
      method: "POST",
      body: JSON.stringify({
        id: crypto.randomUUID(),
        search: "off",
        messages: conversation("Quanto pago por 30 produtos de 14 reais?"),
      }),
    }),
  );
  const str = await res.text();
  assert.match(str, /não consumiu/);
  assert.doesNotMatch(str, /RX_CALC|30\*14/);
  assert.equal(calls, 2);
  assert.equal(account.ledger.usage("essential").used, 0);
});
test("imagem recusada ou referência inválida preserva a cota e repetição usa o mesmo resultado", async () => {
  let runs = 0;
  const { account } = serve(storage(), {
    AI: {
      run: async () => {
        if (++runs === 1) throw Error("recusada");
        return { image: "/9j/test" };
      },
    },
  });
  const id = crypto.randomUUID();
  const attempt = (ref) =>
    account.fetch(
      new Request("https://account.internal/api/image", {
        method: "POST",
        headers: { "X-Request-Id": id, "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Edite a foto",
          references: [{ mimeType: "image/jpeg", data: ref }],
        }),
      }),
    );
  assert.equal((await attempt("invalid")).status, 400);
  assert.equal(runs, 0);
  const sample = btoa(
    "\xff\xd8\xff\xc0\x00\x0b\x08\x00\x64\x00\x64\x01\x01\x11\x00\xff\xd9",
  );
  assert.equal((await attempt(sample)).status, 503);
  for (let i = 0; i < 2; i++) {
    const res = await attempt(sample);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).referencesUsed, 1);
  }
  assert.equal(runs, 2);
  assert.equal(account.ledger.usage("essential").used, 0);
});

test("Consulta de projeto não reserva mensagens nem prorroga a cópia de 15 minutos", () => {
  const ledger = new Ledger(storage().sql);
  const when = Date.UTC(2026, 11, 15, 15);
  const id = crypto.randomUUID();
  const sources = [{title:"Exemplo",url:"https://example.org/"}];
  assert.deepEqual(ledger.projectReply(id, when), { state:"unavailable" });
  ledger.reserve(id, "essential", when);
  assert.deepEqual(ledger.projectReply(id, when + 1000), { state:"pending" });
  assert.deepEqual(ledger.projectReply(id, when + 136000), { state:"unavailable" });
  ledger.finish(id, when, "projeto", sources);
  for (let i = 1; i < 30; i++) ledger.reserve(crypto.randomUUID(), "essential", when);
  assert.equal(ledger.usage("essential",when).remaining, 0);
  assert.deepEqual(ledger.projectReply(id,when + 5000), { state:"done",answer:"projeto",sources });
  assert.equal(ledger.usage("essential",when + 5000).used,30);
  assert.equal(ledger.projectReply(id,when + 899999).state,"done");
  assert.deepEqual(ledger.projectReply(id,when + 900000),{ state:"unavailable" });
});

test("Somente a sessão ativa da própria conta pode recuperar uma geração em cache", async (t) => {
  const accounts = new Map();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async url => {
    assert.match(String(url), /api\.groq\.com/);
    calls++;
    return packet("esta é a minha resposta");
  });
  const config = {
    ...env,
    LIMITER: {limit:async()=>({success:true})},
    ACCOUNTS: {idFromName:x=>x,get(name){
      if(!accounts.has(name)) accounts.set(name,serve());
      return {fetch:(url,init)=>accounts.get(name).account.fetch(new Request(url,init))};
    }},
  };
  const call = (token, body, path="project-reply") => worker.fetch(
    new Request("https://app.example/api/"+path, {
      method:"POST",headers:{
        "Content-Type":"application/json","CF-Connecting-IP":"192.0.2.2",
        ...(token?{Authorization:"Bearer "+token}:{}),
      },body:JSON.stringify(body),
    }), config);
  const register = async name => (await (await call(null,{
    email:name+"@example.invalid",password:"Senha de exemplo."
  },"auth/register")).json()).token;
  const one = await register("one"), two = await register("two");
  const id=crypto.randomUUID();
  assert.match(await (await call(one,{id,messages:sample},"chat")).text(),/minha resposta/);
  assert.equal((await call(null,{id})).status,401);
  assert.equal((await call(one,{id:"outra"})).status,400);
  assert.equal((await call(one,{id,extra:"z".repeat(500)})).status,413);
  assert.deepEqual(await (await call(two,{id})).json(),{state:"unavailable"});
  const result=await call(one,{id});
  assert.equal(result.headers.get("cache-control"),"no-store");
  assert.deepEqual(await result.json(),{state:"done",answer:"esta é a minha resposta",sources:[]});
  assert.equal((await call(one,{},"auth/logout")).status,200);
  assert.equal((await call(one,{id})).status,401);
  assert.equal(calls,1);
});

test("Projetos exigem assinatura verificada antes de reservar cota ou consultar provedores",async t=>{
  const {account}=serve();
  const remote=t.mock.method(globalThis,"fetch",async()=>{throw Error("Serviço externo inesperado");});
  for(const [content,creation] of [
    ["Crie um site com duas páginas",false],
    ["Por favor, use o computador virtual e crie um site em React",false],
    ["Continue.\n\nAnexo de texto · Editor de projetos\nRascunho privado",false],
    ["Conclua este arquivo.",true],
  ]){
    const request=new Request("https://account.internal/api/chat",{method:"POST",body:JSON.stringify({tier:"apex",id:crypto.randomUUID(),creation,messages:[sample[0],{role:"user",content}]})});
    const r=await account.fetch(request);
    assert.equal(r.status,403);
    assert.equal((await r.json()).code,"project_plan");
  }
  assert.equal(remote.mock.callCount(),0);
  assert.equal(account.ledger.usage("essential").used,0);
});
test("Cores e movimentos de mascotes são privados, versionados e exclusivos dos planos pagos",async()=>{
  const {handleProfile}=await import("./profile.js");
  const st=storage();
  const api=async (tier,obj)=> (await handleProfile(st.sql,new Request("https://account.internal/api/profile",obj?{method:"POST",body:JSON.stringify(obj)}:{}),tier)).json();
  const draft={...(await api("essential")).profile,pet:"parrot",petName:"Kiwi",petMove:"sway",finish:"mint"};
  await assert.rejects(api("essential",draft),{code:"prisma"});
  await assert.rejects(api("prisma",{...draft,petName:"<img>"}),{code:"profile"});
  await assert.rejects(api("apex",{...draft,petMove:"unknown"}),{code:"profile"});
  await api("prisma",draft);
  assert.equal((await api("apex")).profile.petName,"Kiwi");
  const downgraded=(await api("essential")).profile;
  assert.equal(downgraded.petName,"");
  await api("essential",{...downgraded,name:"Pedro"});
  assert.equal((await api("prisma")).profile.petMove,"sway");
  await assert.rejects(api("apex",draft),{code:"profile_changed"});
});
test("Avisos Web Push autenticados, sem conteúdo de conversa, uma vez por versão e revogáveis",async t=>{
  const {pushSettings,checkPush,validPushURL,removeDisabled}=await import("./release-push.js");
  const st=storage(),{account}=serve(st);
  st.sql.exec("PRAGMA foreign_keys=ON");
  const now=Date.now(),hash="fixture",site="https://pyyrho.github.io/revolutx/";
  const url="https://web.push.apple.com/"+"a".repeat(60);
  st.sql.exec("INSERT INTO sessions VALUES(?,?)",hash,now);
  const call=async (input,key=hash)=>(await pushSettings(st,new Request("https://account.internal/api/release-alerts",{method:"POST",body:JSON.stringify(input)}),key)).json();
  await assert.rejects(call({action:"key"},""),{code:"login"});
  const {key}=await call({action:"key"});
  assert.equal(key.length,87);
  const request={action:"subscribe",key,url,version:"12.5"};
  for(const value of [url+"?x",url+"#x","http://web.push.apple.com/"+"a".repeat(60),"https://web.push.apple.com.example.invalid/"+"a".repeat(60),url.replace("com/","com@other.invalid/")]){
    assert(!validPushURL(value));
    await assert.rejects(call({...request,url:value}),{code:"push"});
  }
  const earlier = now+30000;
  await st.setAlarm(earlier);
  await call(request);
  assert.equal(await st.getAlarm(),earlier);
  const sends=[];
  let version="12.5",status=201;
  t.mock.method(globalThis,"fetch",async (path,opts)=>{
    if(path===site)return new Response('<meta name="rx-release" content="'+version+'" />');
    sends.push({path,opts});
    return new Response(null,{status});
  });
  const day=86400000;
  await checkPush(st,now+day);
  assert.equal(sends.length,0);
  version="12.6";
  await checkPush(st,now+day*2);
  await checkPush(st,now+day*3);
  assert.equal(sends.length,1);
  const {path,opts}=sends[0];
  assert.equal(path,url);
  assert.equal(opts.body.byteLength,0);
  assert.equal(opts.redirect,"error");
  const auth=opts.headers.Authorization;
  const [header,body,sig]=auth.split("t=")[1].split(",")[0].split(".");
  assert.deepEqual(JSON.parse(Buffer.from(body,"base64url")),{aud:new URL(url).origin,sub:site,exp:Math.floor((now+day*2)/1000)+43200});
  const publicKey=await crypto.subtle.importKey("raw",Buffer.from(key,"base64url"),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  assert(await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},publicKey,Buffer.from(sig,"base64url"),Buffer.from(header+"."+body)));
  status=410;version="12.7";
  assert.equal(await checkPush(st,now+day*4),null);
  await call(request);
  st.sql.exec("INSERT INTO records(kind,id,data) VALUES('pref','alerts-updates',?)",JSON.stringify({value:false}));
  removeDisabled(st.sql);
  assert.equal(await checkPush(st,now+day*5),null);
  await call(request);
  st.sql.exec("DELETE FROM sessions");
  assert.equal(st.sql.exec("SELECT count(*) AS n FROM web_push_devices").toArray()[0].n,0);
});

test("imagens em rodízio preservam a reserva, o replay e o sigilo dos pares", async t => {
  const a = "a".repeat(32), b = "b".repeat(32);
  const cfg = {
    ...env,
    CLOUDFLARE_ACCOUNT_ID: a, CLOUDFLARE_API_TOKEN: "first",
    CLOUDFLARE_ACCOUNT_ID_2: b, CLOUDFLARE_API_TOKEN_2: "second",
    AI: { run() { throw Error("unexpected binding"); } },
  };
  const { account } = serve(storage(), cfg);
  const calls = [];
  const image = btoa("\xff\xd8\xff" + "i".repeat(30000));
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push([url.split("/accounts/")[1].split("/")[0], opts.headers.Authorization]);
    return calls.length === 1
      ? Response.json({ success: false, errors: [{code:3036}] })
      : Response.json({ success: true, result: {image} });
  });
  const id = crypto.randomUUID();
  const ask = () => account.fetch(mediaReq("image", id, "Uma estrela"));
  assert.deepEqual(await (await ask()).json(), { image });
  assert.deepEqual(await (await ask()).json(), { image });
  assert.deepEqual(calls, [[a,"Bearer first"],[b,"Bearer second"]]);
  for (let i = 1; i < 5; i++)
    assert.equal((await account.fetch(mediaReq("image", crypto.randomUUID(), "Lua"))).status, 200);
  const extra = await account.fetch(mediaReq("image", crypto.randomUUID(), "Lua"));
  assert.equal((await extra.json()).code, "media_quota");
  assert.equal(calls.length, 6); // 5 renders + 1 troca por cota externa
  assert.equal(account.ledger.usage("essential").used, 0);
});

test("erro de descrição não troca de conta e devolve a cota de imagem", async t => {
  const { account } = serve(storage(), {
    ...env,
    CLOUDFLARE_ACCOUNT_ID_6: "c".repeat(32), CLOUDFLARE_API_TOKEN_6: "third",
    CLOUDFLARE_ACCOUNT_ID_7: "d".repeat(32), CLOUDFLARE_API_TOKEN_7: "fourth",
  });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => ++calls === 1
    ? Response.json({errors:[{message:"private"}]}, {status:400})
    : Response.json({success:true,result:{image:"/9j/test"}}));
  const ask = () => account.fetch(mediaReq("image", crypto.randomUUID(), "Uma estrela"));
  const first = await ask();
  assert.equal(first.status, 503);
  assert.doesNotMatch(await first.text(), /private|third|fourth/);
  assert.equal(calls, 1);
  assert.deepEqual(await (await ask()).json(), { image: "/9j/test" });
});

test("imagens por conta: sessões independentes, concorrência, mudança de plano e meia-noite", async t => {
  let now = Date.UTC(2026, 11, 27, 2, 30);
  t.mock.method(Date, "now", () => now);
  const sub = subscription();
  paymentMock(t, [sub]);
  let runs = 0;
  const accounts = new Map();
  const cfg = {
    ...env, STRIPE_APEX_PRICE_ID: highPrice.id,
    AI: { run: async () => { runs++; return {image: "/9j/test"}; } },
    LIMITER: {limit: async () => ({success:true})},
    ACCOUNTS: {
      idFromName: name => name,
      get(name) {
        if (!accounts.has(name)) accounts.set(name, storage());
        // Recreate the Worker account object on every request. Only SQL and KV persist.
        return {fetch: (url, init) => serve(accounts.get(name), cfg).account.fetch(new Request(url, init))};
      },
    },
  };
  const creds = {email:"quota@example.invalid",password:"Fake test only!"};
  const call = (path,token,body,ip="192.0.2.12") => worker.fetch(
    new Request("https://app.example/api/"+path,{
      method:body?"POST":"GET",
      headers:{"Content-Type":"application/json","CF-Connecting-IP":ip,
        "X-Request-Id":crypto.randomUUID(),...(token ? {Authorization:"Bearer "+token}:{})},
      body:body && JSON.stringify(body)
    }),cfg);
  const web = await (await call("auth/register",null,creds)).json();
  const st = accounts.get("native:"+web.user.uuid);
  assert.ok(st);
  const render = token => call("image",token,{prompt:"Uma floresta",tier:"apex",used:0},
    token === web.token ? "192.0.2.12":"192.0.2.13");
  assert.equal((await render(null)).status,401);
  assert.equal((await render(web.token)).status,200);
  // A new login after clearing all client state must recover usage, even on a different IP.
  const phone = await (await call("auth/login",null,creds,"192.0.2.13")).json();
  assert.ok(phone.token && phone.token !== web.token);
  const usage = async token => {
    const res = await call("account",token);
    assert.equal(res.headers.get("Cache-Control"),"no-store");
    return (await res.json()).tools.image;
  };
  assert.deepEqual(await usage(phone.token),{used:1,limit:5});
  for (const [tier,limit] of [["essential",5],["prisma",10],["apex",15]]) {
    if(tier==="prisma") await st.put("stripeCustomer:test","cus_1");
    if(tier==="apex"){
      sub.items.data[0].price = highPrice;
      sub.latest_invoice.amount_paid = 5000;
    }
    const before = runs;
    const batch = await Promise.all(Array.from({length:limit-before+2},(_,i) =>
      render(i%2 ? web.token : phone.token)));
    assert.equal(batch.filter(r=>r.ok).length,limit-before,tier);
    assert.equal(batch.filter(r=>r.status===429).length,2);
    for(const r of batch.filter(r=>!r.ok)) assert.equal((await r.json()).code,"media_quota");
    assert.equal(runs,limit);
    for(const session of [web,phone]) assert.deepEqual(await usage(session.token),{used:limit,limit});
  }
  sub.status = "canceled";
  now += 16 * 60000; // temporary response expired
  assert.deepEqual(await usage(web.token),{used:15,limit:5});
  assert.equal((await render(phone.token)).status,429);
  assert.equal(runs,15);
  now = Date.UTC(2026, 11, 27, 3);
  assert.deepEqual(await usage(web.token),{used:0,limit:5});
  assert.equal((await render(phone.token)).status,200);
  assert.deepEqual(await usage(web.token),{used:1,limit:5});
});

test("visitante na mesma rede mantém o uso sem cookies ou armazenamento do navegador", async t => {
  const stores = new Map();
  const cfg = {...env, LIMITER:{limit:async()=>({success:true})}, ACCOUNTS:{
    idFromName: key => key, get(key) {
      if (!stores.has(key)) stores.set(key,serve());
      return {fetch:(url,init)=>stores.get(key).account.fetch(new Request(url,init))};
    }
  }};
  t.mock.method(globalThis,"fetch",async()=>packet("Olá!"));
  const send = cookie => worker.fetch(new Request("https://app.example/api/chat",{
    method:"POST",headers:{"Content-Type":"application/json","CF-Connecting-IP":"192.0.2.12",...cookie},
    body:JSON.stringify({messages:sample,id:crypto.randomUUID()})
  }),cfg);
  const res = await send({Cookie:"local=example"});
  assert.match(await res.text(),/Olá!/);
  const {account,jobs} = [...stores.values()][0];
  await Promise.all(jobs);
  for(let n=1;n<30;n++) {
    const id=crypto.randomUUID(), now=Date.now();
    account.ledger.reserve(id,"essential",now);
    account.ledger.finish(id,now,"ok");
  }
  assert.equal((await send({})).status,429);
  assert.equal(stores.size,1);
});

test("diagnóstico de imagens reconhece pares distintos sem expor credenciais ou gerar arte", async t => {
  const cfg = {
    ACCOUNTS: {}, AI: {}, LIMITER:{limit: async()=>({success:true})},
    CLOUDFLARE_ACCOUNT_ID:"a".repeat(32), CLOUDFLARE_API_TOKEN:"secret-pair-one",
    CLOUDFLARE_ACCOUNT_ID_2:"b".repeat(32), CLOUDFLARE_API_TOKEN_2:"secret-pair-two"
  };
  const upstream = t.mock.method(globalThis, "fetch", async () => { throw Error("unexpected"); });
  const get = async (query,patch={}) => (await worker.fetch(
    new Request("https://app.test/api/status"+query), {...cfg,...patch})).json();
  assert.equal((await get("")).imageRotationConfigured,undefined);
  const verified=await get("?verify=1");
  assert.deepEqual(verified.dailyImages,{essential:5,prisma:10,apex:15});
  assert.equal(verified.imageRotationConfigured,true);
  assert.doesNotMatch(JSON.stringify(verified),/secret-pair|a{32}|b{32}|CLOUDFLARE/);
  assert.equal((await get("?verify=1",{CLOUDFLARE_ACCOUNT_ID_2:""})).imageRotationConfigured,false);
  assert.equal((await get("?verify=1",{CLOUDFLARE_API_TOKEN_2:"secret-pair-one"})).imageRotationConfigured,false);
  assert.equal(upstream.mock.callCount(),0);
});

test("chat temporário entrega a resposta e conta o uso sem permitir recuperação", async (t) => {
  const {st,account,jobs}=serve();
  t.mock.method(globalThis,"fetch",async()=>packet("Resposta privada"));
  const id=crypto.randomUUID();
  const response=await account.fetch(new Request("https://account.internal/api/chat",{
    method:"POST",headers:{"X-RX-Temporary":"1"},
    body:JSON.stringify({id,messages:sample,search:"off",memoryEnabled:false}),
  }));
  assert.match(await response.text(),/Resposta privada/);
  await Promise.all(jobs);
  assert.equal(account.ledger.usage("essential").used,1);
  assert.equal(account.ledger.projectReply(id).state,"unavailable");
  const row=st.sql.exec("SELECT * FROM turns WHERE id=?",id).toArray()[0];
  assert.equal(row.answer,null);
  assert.equal(row.sources,null);
});
test("imagem temporária não pode ser recuperada pelo id de envio",async()=>{
  const {account,st}=serve(storage(),{...env,AI:{run:async()=>({image:"/9j/test"})}});
  const id=crypto.randomUUID();
  const image=mediaReq("image",id,"Uma esfera");
  image.headers.set("X-RX-Temporary","1");
  assert.equal((await (await account.fetch(image)).json()).image,"/9j/test");
  const row=st.sql.exec("SELECT done,result FROM media_counts WHERE id=?",id).toArray()[0];
  assert.equal(row.done,1);
  assert.equal(row.result,null);
  assert.equal((await account.fetch(mediaReq("image",id,"Uma esfera"))).status,409);
});
