import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker, { RevolutxAccount } from "./worker.js";
import { digest } from "./identity.js";
import { checkPrices } from "./billing.js";

const email = "tester-account@gmail.com";
const site = "https://app.example/";
const password = crypto.randomUUID();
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
async function sign(address = email, seconds = 0, nonce) {
  const pack = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const now = Date.now() / 1000;
  const signed =
    pack({ alg: "RS256", kid: "fixture" }) +
    "." +
    pack({
      iss: "https://accounts.google.com",
      aud: "fixture",
      nonce,
      exp: now + 3600,
      iat: now - seconds,
      email_verified: true,
      sub: "fixture:" + address,
      name: "Teste",
      email: address,
    });
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    keys.privateKey,
    new TextEncoder().encode(signed),
  );
  return signed + "." + Buffer.from(signature).toString("base64url");
}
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

const cardPrice = {
  currency: "brl",
  active: true,
  recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
};
function fixture(t, vars = {}) {
  const accounts = new Map(),
    jobs = [],
    outbox = [],
    api = [],
    subscriptions = [],
    sessions = new Map();
  const env = {
    GOOGLE_CLIENT_ID: "fixture",
    APP_URL: site,
    STRIPE_MODE: "test",
    STRIPE_SECRET_KEY: "rk_test_fixture",
    STRIPE_PRICE_ID: "price_low",
    STRIPE_APEX_PRICE_ID: "price_high",
    GEMINI_API_KEY: "fixture",
    GROQ_API_KEY: "fixture",
    ...vars,
    LIMITER: { limit: async () => ({ success: true }) },
    ACCOUNTS: {
      idFromName: (x) => x,
      get(id) {
        if (!accounts.has(id))
          accounts.set(
            id,
            new RevolutxAccount(
              { id, storage: storage(), waitUntil: (p) => jobs.push(p) },
              env,
            ),
          );
        return {
          fetch: (url, init) => accounts.get(id).fetch(new Request(url, init)),
        };
      },
    },
  };
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const u = new URL(url);
    if (u.host === "www.googleapis.com")
      return Response.json({ keys: [{ ...jwk, kid: "fixture" }] });
    if (u.host === "api.resend.com") {
      assert.equal(opts.redirect, "manual");
      outbox.push(JSON.parse(opts.body));
      return Response.json({ id: "fixture" });
    }
    assert.equal(u.host, "api.stripe.com");
    const form = Object.fromEntries(new URLSearchParams(opts.body));
    const path = u.pathname.slice(4);
    api.push({ path, key: opts.headers.Authorization, form });
    if (path.startsWith("prices/"))
      return Response.json({
        ...cardPrice,
        id: path.slice(7),
        livemode: false,
        unit_amount: /high|J2GeOR0y$/.test(path) ? 5000 : 2000,
      });
    if (path === "billing_portal/configurations")
      return Response.json({
        data: [
          {
            livemode: false,
            is_default: true,
            active: true,
            features: {
              subscription_cancel: { enabled: true, mode: "at_period_end" },
              payment_method_update: { enabled: true },
            },
          },
        ],
      });
    if (path === "customers") return Response.json({ id: "cus_" + api.length });
    if (path === "subscriptions")
      return Response.json({
        data: subscriptions.filter(
          (s) => s.customer === u.searchParams.get("customer"),
        ),
        has_more: false,
      });
    if (path === "checkout/sessions") {
      const id = "cs_test_" + api.length;
      const value = {
        id,
        status: "open",
        url: "https://checkout.stripe.com/c/pay/" + id,
      };
      sessions.set(id, value);
      return Response.json(value);
    }
    if (path.startsWith("checkout/sessions/")) {
      const value = sessions.get(path.split("/")[2]);
      if (path.endsWith("/expire")) value.status = "expired";
      return Response.json(value);
    }
    if (path === "billing_portal/sessions")
      return Response.json({
        url: "https://billing.stripe.com/p/session/test",
      });
    if (path === "charges/ch")
      return Response.json({
        customer: subscriptions[0].customer,
        id: "ch",
        status: "succeeded",
        currency: "brl",
        invoice: "in_1",
        captured: true,
        amount_captured: 2000,
        refunded: false,
        disputed: false,
        livemode: false,
        paid: true,
        amount_refunded: 0,
      });
    throw Error("Unexpected endpoint " + path);
  });
  async function call(path, body, token, expected = 200) {
    const res = await worker.fetch(
      new Request(site + "api/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          Origin: new URL(site).origin,
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
    );
    const data = await res.json();
    assert.equal(res.status, expected, path + " " + (data.code || ""));
    return data;
  }
  return { env, call, accounts, jobs, outbox, api, subscriptions, sessions };
}
test("e-mail e Google exigem os dois acessos e preservam histórico, cliente e pagamento", async (t) => {
  const { call, subscriptions, api } = fixture(t);
  const credential = await sign(),
    original = await call("auth/register", { email, password });
  const row = {
    kind: "memory",
    id: "teste",
    version: "00aaaaaaaa-" + crypto.randomUUID(),
    data: { id: "teste", text: "Salvo" },
  };
  await call("sync", { row }, original.token);
  await call("checkout", { tier: "prisma" }, original.token);
  const { customer, client_reference_id } = api.at(-1).form;
  subscriptions.push({
    id: "sub",
    status: "active",
    customer,
    metadata: { revolutx_owner: client_reference_id },
    items: {
      data: [
        {
          price: { ...cardPrice, id: "price_low", unit_amount: 2000 },
          quantity: 1,
        },
      ],
    },
    current_period_end: Date.now() / 1000 + 86400,
    latest_invoice: {
      id: "in_1",
      customer,
      subscription: "sub",
      status: "paid",
      amount_paid: 2000,
      charge: "ch",
      currency: "brl",
    },
  });
  assert.equal(
    (await call("auth/google", { credential }, null, 409)).code,
    "link_required",
  );
  await call("auth/google", { credential, linkPassword: "wrong" }, null, 401);
  const g = await call("auth/google", { credential, separate: true });
  await call("checkout", { tier: "apex" }, g.token, 409);
  await call(
    "security",
    { action: "password", credential, next: password },
    g.token,
    409,
  );
  const unified = await call("auth/google", {
    credential,
    linkPassword: password,
  });
  const pw = await call("auth/login", { email, password });
  assert.equal(unified.user.uuid, pw.user.uuid);
  for (const tk of [original.token, g.token])
    await call("account", null, tk, 401);
  for (const tk of [unified.token, pw.token]) {
    assert.equal((await call("account", null, tk)).tier, "prisma");
    assert.deepEqual((await call("sync", { after: 0 }, tk)).rows, [row]);
    await call("checkout", { tier: "apex" }, tk, 409);
    await call(
      "security",
      { action: "erase", confirmation: "EXCLUIR", password },
      tk,
      409,
    );
  }
  assert.equal(api.filter((x) => x.path === "customers").length, 1);
});
test("código é de uso único, substituição e recuperação encerram sessões", async (t) => {
  const { call } = fixture(t);
  const user = await call("auth/register", { email, password });
  const next = crypto.randomUUID();
  const { code } = await call(
    "security",
    { action: "code", password },
    user.token,
  );
  await call(
    "auth/reset",
    { email, code: user.code, password: next },
    null,
    400,
  );
  await call("auth/reset", { email, code, password: next });
  await call("auth/reset", { email, code, password: next }, null, 400);
  await call("account", null, user.token, 401);
  await call("auth/login", { email, password }, null, 401);
  await call("auth/login", { email, password: next });
});
test("recuperação Gmail exige Google válido, recente e mesmo endereço", async (t) => {
  const { call } = fixture(t);
  await call("auth/register", { email, password });
  const next = crypto.randomUUID();
  for (const credential of [
    await sign("other@gmail.com"),
    await sign(email, 400),
  ])
    await call("auth/reset", { email, password: next, credential }, null, 400);
  await call("auth/reset", { email, password: next, credential: await sign() });
  await call("auth/login", { email, password: next });
});
test("entrega por e-mail simulada, limite de reenvio e validade", async (t) => {
  const { call, jobs, outbox } = fixture(t, {
    RECOVERY_FROM: "support@example.invalid",
    RESEND_API_KEY: "fixture",
  });
  await call("auth/register", { email, password });
  await call("auth/recover", { email: "nobody@example.invalid" });
  await call("auth/recover", { email });
  await Promise.all(jobs);
  await call("auth/recover", { email });
  await Promise.all(jobs);
  assert.equal(outbox.length, 1);
  assert.deepEqual(outbox[0].to, [email]);
  const code = outbox[0].text.match(/[A-F0-9]{12}/)[0];
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 901000);
  await call("auth/reset", { email, password, code }, null, 400);
});
test("exclusão confirma senha, expira checkout e isola cadastro recriado", async (t) => {
  const { call, sessions } = fixture(t);
  const u = await call("auth/register", { email, password });
  await call("checkout", { tier: "apex" }, u.token);
  await call(
    "security",
    { action: "erase", password, confirmation: "outra" },
    u.token,
    400,
  );
  await call(
    "security",
    { action: "erase", password: "outra", confirmation: "EXCLUIR" },
    u.token,
    401,
  );
  await call(
    "security",
    { action: "erase", password, confirmation: "EXCLUIR" },
    u.token,
  );
  assert.equal([...sessions.values()][0].status, "expired");
  await call("account", null, u.token, 401);
  const v = await call("auth/register", { email, password });
  assert.notEqual(u.user.uuid, v.user.uuid);
  assert.equal((await call("account", null, v.token)).manage, false);
});
test("acesso Google permite definir senha, privilégios do proprietário exigem sessão Google", async (t) => {
  const { call } = fixture(t, {
    REVOLUTX_OWNER_DIGEST: await digest("revolutx:owner:v1:" + email),
  });
  const credential = await sign();
  const u = await call("auth/google", { credential });
  await call("auth/register", { email, password }, null, 409);
  await call(
    "security",
    { action: "password", credential, next: password },
    u.token,
  );
  const p = await call("auth/login", { email, password });
  assert.equal((await call("account", null, p.token)).owner, false);
  await call("sandbox", { action: "status", tier: "apex" }, p.token, 403);
  await call("owner-plan", { tier: "apex" }, p.token, 403);
  const g = await call("auth/google", { credential });
  assert.equal((await call("account", null, g.token)).owner, true);
  assert.equal(g.user.uuid, p.user.uuid);
  await call(
    "security",
    {
      action: "erase",
      confirmation: "EXCLUIR",
      credential: await sign("other@gmail.com"),
    },
    g.token,
    401,
  );
});
test("ambiente Stripe de teste isolado por plano e restrito ao proprietário", async (t) => {
  const { call, api, env } = fixture(t, {
    STRIPE_MODE: "live",
    STRIPE_SECRET_KEY: "rk_live_fixture",
    STRIPE_TEST_SECRET_KEY: "rk_test_fixture",
    REVOLUTX_OWNER_DIGEST: await digest("revolutx:owner:v1:" + email),
  });
  const g = await call("auth/google", { credential: await sign() });
  for (const tier of ["prisma", "apex"]) {
    await call("sandbox", { tier, action: "checkout" }, g.token);
    await call("sandbox", { tier, action: "portal" }, g.token);
  }
  assert.equal(api.filter((x) => x.path === "customers").length, 2);
  assert.ok(api.every((x) => x.key === "Bearer rk_test_fixture"));
  assert.equal((await call("account", null, g.token)).tier, "apex");
  assert.equal(
    (
      await checkPrices({
        ...env,
        STRIPE_MODE: "test",
        STRIPE_SECRET_KEY: env.STRIPE_TEST_SECRET_KEY,
      })
    ).portal,
    "ready",
  );
  env.STRIPE_TEST_SECRET_KEY = "sk_live_fixture";
  await call("sandbox", { tier: "prisma", action: "checkout" }, g.token, 503);
});

test("Android valida a origem do login, uso único, expiração e instalação de destino", async (t) => {
  const { call, accounts } = fixture(t);
  const verifier = "1".repeat(64),
    challenge = await digest(verifier);
  const credential = await sign(email, 0, challenge);
  await call(
    "auth/android-start",
    { challenge, credential: await sign() },
    null,
    401,
  );
  await call(
    "auth/android-start",
    { challenge, credential: await sign(email, 600, challenge) },
    null,
    400,
  );
  const issued = await call("auth/android-start", { challenge, credential });
  assert.deepEqual(Object.keys(issued), ["code"]);
  const { code } = issued;
  const target = accounts.get("android-login:" + (await digest(code))[0]);
  const [row] = target.ctx.storage.sql.exec("SELECT * FROM tickets").toArray();
  for (const secret of [credential, verifier, code, email])
    assert(!JSON.stringify(row).includes(secret));
  await call(
    "auth/android-finish",
    { code, verifier: "3".repeat(64) },
    null,
    400,
  );
  const finished = await call("auth/android-finish", { code, verifier });
  assert.equal(finished.credential, credential);
  await call("auth/android-finish", { code, verifier }, null, 400);
  const second = await call("auth/android-start", { challenge, credential });
  const store = accounts.get("android-login:" + (await digest(second.code))[0]);
  store.ctx.storage.sql.exec("UPDATE tickets SET expires=0");
  await store.alarm();
  await call("auth/android-finish", { code: second.code, verifier }, null, 400);
});

test("sessões independentes, sincronização, revogação e expiração absoluta", async (t) => {
  const { call, accounts } = fixture(t);
  const first = await call("auth/register", { email, password });
  const second = await call("auth/login", { email, password });
  const status = (token) => call("security", { action: "status" }, token);
  assert.notEqual(first.token, second.token);
  assert.equal(first.user.uuid, second.user.uuid);
  assert.equal((await status(first.token)).sessions, 2);
  const row = {
    kind: "thread",
    id: "fromapp",
    version: "00aaaaaaaa-" + crypto.randomUUID(),
    data: { id: "fromapp", title: "Do Android" },
  };
  await call("sync", { row }, first.token);
  assert.deepEqual((await call("sync", { after: 0 }, second.token)).rows, [
    row,
  ]);
  const other = await call("auth/register", {
    email: "other@example.com",
    password,
  });
  assert.equal((await call("sync", { after: 0 }, other.token)).rows.length, 0);
  await call(
    "security",
    { action: "revoke", password: "wrong" },
    first.token,
    401,
  );
  assert.equal((await status(second.token)).sessions, 2);
  assert.equal(
    (await call("security", { action: "revoke", password }, first.token))
      .revoked,
    true,
  );
  await call("sync", { after: 0 }, second.token, 401);
  assert.equal((await status(first.token)).sessions, 1);
  const sql = accounts.get("native:" + first.token.split(".")[1]).ctx.storage
    .sql;
  sql.exec("UPDATE sessions SET created=?", Date.now() - 30 * 86400000);
  await call("sync", { after: 0 }, first.token, 401);
  assert.equal(
    sql.exec("SELECT count(*) AS n FROM sessions").toArray()[0].n,
    0,
  );
  assert.equal((await status(other.token)).sessions, 1);
});
test("entrada com sessão Google recente é exigida para encerrar outros acessos", async (t) => {
  const { call } = fixture(t);
  const credential = await sign();
  const a = await call("auth/google", { credential }),
    b = await call("auth/google", { credential });
  await call("security", { action: "revoke", verified: true }, a.token, 401);
  await call(
    "security",
    { action: "revoke", credential: await sign("other@gmail.com") },
    a.token,
    401,
  );
  await call("security", { action: "revoke", credential }, a.token);
  await call("security", { action: "status" }, b.token, 401);
});
test("servidor recusa valores de compra externos, cursor inválido e registros inesperados", async (t) => {
  const { call, api } = fixture(t);
  const { token } = await call("auth/register", { email, password });
  for (const extra of [
    { amount: 1 },
    { coupon: "X" },
    { paid: true },
    { customer: "cus_fake" },
    { price: "price_other" },
  ]) {
    await call("checkout", { tier: "apex", ...extra }, token, 400);
  }
  assert.equal(api.length, 0);
  for (const body of [
    { after: -1 },
    { after: "0" },
    { row: null },
    {
      row: {
        kind: "thread",
        id: "key",
        version: "00aaaaaaaa-" + crypto.randomUUID(),
        data: { id: "key", constructor: "invalid" },
      },
    },
  ])
    await call("sync", body, token, 400);
});
test("API limita origem e formato e reduz os eventos de segurança", async (t) => {
  const logs = [];
  t.mock.method(console, "warn", (s) => logs.push(JSON.parse(s)));
  const { env } = fixture(t, { SECURITY_EVENTS: "on" });
  const run = (headers) =>
    worker.fetch(
      new Request(site + "api/auth/login", {
        method: "POST",
        headers,
        body: JSON.stringify({ email, password }),
      }),
      env,
    );
  const response = await run({
    Origin: "https://outro.example",
    "Content-Type": "application/json",
  });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(
    response.headers.get("Content-Security-Policy"),
    /frame-ancestors 'none'/,
  );
  assert.equal((await run({ "Content-Type": "text/plain" })).status, 415);
  assert.deepEqual(logs, [
    { event: "rx_guard", status: 403, area: "auth" },
    { event: "rx_guard", status: 415, area: "auth" },
  ]);
});
test("áudio e avatar devem corresponder ao formato declarado", async () => {
  const { validAudio } = await import("./uploads.js");
  const { validPhoto } = await import("./profile.js");
  assert(!validPhoto("data:image/jpeg;base64,/9j/AAAAAAA="));
  assert(!validPhoto("data:image/svg+xml,<svg/>"));
  assert(!(await validAudio("audio/ogg", new Blob(["conteúdo inválido"]))));
  assert(await validAudio("audio/ogg", new Blob(["OggS00000000"])));
});

test("lote de exclusão valida todas as entradas e propaga remoções para o outro acesso", async (t) => {
  const { call } = fixture(t);
  const a = await call("auth/register", { email, password });
  const b = await call("auth/login", { email, password });
  const batch = Array.from({ length: 13 }, (_, i) => ({
    kind: "msg",
    id: "r" + i,
    data: { id: "r" + i, text: "Exemplo" },
    version: "00aaaaaaaa-" + crypto.randomUUID(),
  }));
  await call("sync", { batch: [...batch, null] }, a.token, 400);
  assert.deepEqual((await call("sync", { after: 0 }, b.token)).rows, []);
  assert.equal((await call("sync", { batch }, a.token)).accepted, 13);
  const start = await call("sync", { after: 0 }, b.token);
  const end = await call("sync", { after: start.cursor }, b.token);
  assert.equal(start.rows.length + end.rows.length, 13);
  const deleted = batch.map((r) => ({
    ...r,
    data: null,
    version: "00bbbbbbbb-" + crypto.randomUUID(),
  }));
  await call("sync", { batch: deleted }, b.token);
  await call("sync", { batch }, a.token);
  const result = await call("sync", { after: end.cursor }, a.token);
  assert(result.rows.every((r) => r.data === null));
  assert.equal(result.rows.length, 8);
  await call(
    "sync",
    { batch: [...Array(97)].map(() => batch[0]) },
    a.token,
    400,
  );
});
test("limite de sessões mantém o acesso mais novo e remove os marcadores antigos do Google", async (t) => {
  const { call, accounts } = fixture(t);
  const { createSession } = await import("./identity.js");
  const { token } = await call("auth/register", { email, password });
  const id = token.split(".")[1],
    sql = accounts.get("native:" + id).ctx.storage.sql;
  let newest;
  for (let i = 0; i < 14; i++)
    newest = (await (await createSession(sql, id, true)).json()).token;
  assert.equal(
    (await call("security", { action: "status" }, newest)).sessions,
    12,
  );
  assert.equal(
    sql.exec("SELECT count(*) AS n FROM google_sessions").toArray()[0].n,
    12,
  );
  await call("sync", { after: 0 }, token, 401);
});

test("Inscrições de atualização exigem sessão e permanecem fora do histórico sincronizado",async t=>{
 const {call}=fixture(t);
 const {token}=await call("auth/register",{email,password});
 await call("release-alerts",{action:"key"},null,401);
 const identity=await call("release-alerts",{action:"key"},token);
 assert.deepEqual(Object.keys(identity),["key"]);
 assert.equal((await call("release-alerts",{action:"key"},token)).key,identity.key);
 const body={action:"subscribe",key:identity.key,version:"12.5",url:"https://web.push.apple.com/"+"a".repeat(100)};
 await call("release-alerts",{...body,url:"https://other.invalid/test"},token,400);
 await call("release-alerts",body,token);
 const rows=await call("sync",{after:0},token);
 assert(!JSON.stringify(rows).includes(body.url));
 assert(!JSON.stringify(rows).includes(identity.key));
 await call("release-alerts",{action:"remove"},token);
 await call("auth/logout",{},token);
 await call("release-alerts",body,token,401);
});

const mailConfig = { RESEND_API_KEY: "fixture", RECOVERY_FROM: "support@example.invalid" };
const digits = item => item.text.match(/\b\d{6}\b/)[0];
test("entrada por e-mail não cadastra contas, não troca a senha e consome o código uma vez", async t => {
  const { call, jobs, accounts, outbox } = fixture(t, mailConfig);
  assert.equal((await call("status")).emailLogin, true);
  const blank = await call("auth/code-request", { email });
  assert.equal(outbox.length, 0);
  const original = await call("auth/register", { email, password });
  assert.deepEqual(await call("auth/code-request", { email }), blank);
  await call("auth/code-request", { email });
  await Promise.all(jobs);
  assert.equal(outbox.length, 1);
  const code = digits(outbox[0]);
  assert.deepEqual(outbox[0].to, [email]);
  assert.equal(outbox[0].reply_to, "revolutx.ai@gmail.com");
  const sql = accounts.get("native:" + await digest("email:" + email)).ctx.storage.sql;
  const stored = JSON.parse(sql.exec("SELECT value FROM identity_meta WHERE name='loginOtp'").toArray()[0].value);
  assert.ok(stored.proof && !stored.code);
  await call("auth/code-login", { email: "another@example.org", code }, null, 401);
  await call("auth/code-login", { email, code: original.code }, null, 401);
  const flow = await Promise.all([
    call("auth/code-login", { email, code }),
    call("auth/code-login", { email, code }, null, 401),
  ]);
  assert.equal(flow[0].user.uuid, original.user.uuid);
  assert.equal((await call("auth/login", { email, password })).user.uuid, original.user.uuid);
  await call("account", null, flow[0].token);
});
test("entrada por e-mail limita tentativas e envios, expira e revoga códigos", async t => {
  const { call, jobs, outbox } = fixture(t, mailConfig);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const user = await call("auth/register", { email, password });
  async function send() {
    await call("auth/code-request", { email });
    await Promise.all(jobs);
    return digits(outbox.at(-1));
  }
  const check = code => call("auth/code-login", {email, code}, null, 401);
  let code = await send();
  for (let i = 0; i < 5; i++) await check(code === "000000" ? "000001" : "000000");
  await check(code);
  now += 61000;
  code = await send();
  now += 600000;
  await check(code);
  code = await send();
  await call("security",{action:"revoke",password},user.token);
  await check(code);
  for (let i = 0; i < 3; i++) { now += 61000; await send(); }
  assert.equal(outbox.length, 5);
});
test("apenas sessão Google verificada pode selecionar plano de proprietário", async t => {
  const { call, jobs, outbox } = fixture(t, {
    ...mailConfig, REVOLUTX_OWNER_DIGEST: await digest("revolutx:owner:v1:" + email),
  });
  const google = await call("auth/google", { credential: await sign() });
  await call("auth/code-request", { email });
  await Promise.all(jobs);
  const mail = await call("auth/code-login", {email, code: digits(outbox[0]), googleLogin:true, verified:true});
  assert.equal(mail.user.uuid, google.user.uuid);
  await call("owner-plan", {tier:"prisma"}, mail.token, 403);
  await call("owner-plan", {tier:"prisma"}, google.token);
});
test("login por código não é anunciado nem processado sem remetente", async t => {
  const { call } = fixture(t);
  assert.equal((await call("status")).emailLogin, false);
  await call("auth/code-request", { email }, null, 503);
  await call("auth/code-login", { email, code:"000000" }, null, 503);
});
test("reenviar invalida o código anterior e trocar a senha invalida o novo", async t => {
  const { call, jobs, outbox } = fixture(t, mailConfig);
  const user = await call("auth/register", {email,password});
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const send = async () => {
    await call("auth/code-request", {email});
    await Promise.all(jobs);
    return digits(outbox.at(-1));
  };
  const first = await send();
  now += 62000;
  const second = await send();
  assert.equal(outbox.length, 2);
  if (first !== second) await call("auth/code-login", {email, code:first}, null, 401);
  await call("auth/reset", {email, code:user.code, password:crypto.randomUUID()});
  await call("auth/code-login", {email, code:second}, null, 401);
});
