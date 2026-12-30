import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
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
async function sign(address = email, seconds = 0, nonce, aud = "fixture") {
  const pack = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const now = Date.now() / 1000;
  const signed =
    pack({ alg: "RS256", kid: "fixture" }) +
    "." +
    pack({
      iss: "https://accounts.google.com",
      aud,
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
    delete: async (key) => kv.delete(key),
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
function fixture(t, vars = {}, gmailMock) {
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
    if (gmailMock && ["oauth2.googleapis.com", "gmail.googleapis.com"].includes(u.host))
      return gmailMock(u, opts);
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
  function request(path, body, token) {
    return worker.fetch(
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
  }
  async function call(path, body, token, expected = 200) {
    const res = await request(path, body, token);
    const data = await res.json();
    assert.equal(res.status, expected, path + " " + (data.code || ""));
    return data;
  }
  return { env, call, request, accounts, jobs, outbox, api, subscriptions, sessions };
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
  const { call, request, jobs, accounts, outbox } = fixture(t, mailConfig);
  assert.equal((await call("status")).emailLogin, true);
  const blank = await call("auth/code-request", { email });
  assert.equal(outbox.length, 0);
  const original = await call("auth/register", { email, password });
  assert.deepEqual(await call("auth/code-request", { email }), blank);
  await call("auth/code-request", { email });
  await Promise.all(jobs);
  assert.equal(outbox.length, 1);
  const code = digits(outbox[0]);
  assert.ok(outbox[0].html.includes(">" + code + "</span>"));
  assert.deepEqual(outbox[0].to, [email]);
  assert.equal(outbox[0].reply_to, "revolutx.ai@gmail.com");
  const sql = accounts.get("native:" + await digest("email:" + email)).ctx.storage.sql;
  const stored = JSON.parse(sql.exec("SELECT value FROM identity_meta WHERE name='loginOtp'").toArray()[0].value);
  assert.ok(stored.proof && !stored.code);
  await call("auth/code-login", { email: "another@example.org", code }, null, 401);
  await call("auth/code-login", { email, code: original.code }, null, 401);
  // Either request can reach the account first. Exactly one must succeed.
  const attempts = await Promise.all([
    request("auth/code-login", { email, code }),
    request("auth/code-login", { email, code }),
  ]);
  assert.deepEqual(attempts.map(res => res.status).sort(), [200, 401]);
  const flow = await attempts.find(res => res.ok).json();
  assert.equal(flow.user.uuid, original.user.uuid);
  assert.equal((await call("auth/login", { email, password })).user.uuid, original.user.uuid);
  await call("account", null, flow.token);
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

import { workerOrigin } from "../js/service-config.js";
import { sendMail } from "./gmail.js";

const sendScope = "https://www.googleapis.com/auth/gmail.send";
const official = "revolutx.ai@gmail.com";
const client = "gmail-test-client";
const gmailEnv = { GMAIL_CLIENT_ID: client, GMAIL_CLIENT_SECRET: "fixture-only-client-secret" };
test("Worker permite rejeitar redirecionamentos antes de enviar credenciais", async () => {
  const config = JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  const flags = config.compatibility_flags || [];
  assert.ok(config.compatibility_date >= "2026-12-22" || flags.includes("fetch_redirect_error"));
  assert.ok(!flags.includes("no_fetch_redirect_error"));
});
function gmailFixture(t, config = {}) {
  const mock = { calls: [], messages: [], sender: official, sendStatus: [] };
  async function googleAPI(url, opts) {
    if (url.host === "oauth2.googleapis.com") {
      const fields = Object.fromEntries(opts.body);
      mock.calls.push(fields);
      if (opts.redirect !== "error") throw Error("redirect");
      if (mock.failure === fields.grant_type)
        return Response.json({ error: mock.reason, error_description: "private-google-detail" }, { status: 400 });
      if (mock.revoked) return Response.json({ error: "invalid_grant" }, { status: 400 });
      return Response.json({
        scope: mock.scope || "openid email " + sendScope,
        access_token: "access-" + mock.calls.length,
        expires_in: 3600,
        ...(fields.grant_type === "authorization_code" ? {
          refresh_token: mock.noRefresh ? undefined : "offline-test-refresh",
          id_token: await sign(mock.sender, 0, mock.nonce, client),
        } : {}),
      });
    }
    const raw = JSON.parse(opts.body).raw;
    const mime = Buffer.from(raw, "base64url").toString();
    const header = mime.split("\r\n\r\n")[0];
    const boundary = header.match(/multipart\/alternative; boundary="([^"]+)"/)[1];
    const parts = mime.split("--" + boundary);
    assert.equal(parts.length, 4);
    assert.equal(parts[3], "--\r\n");
    const splitPart = part => part.split("\r\n\r\n");
    const decode = (part, type) => {
      const [meta, body] = splitPart(part);
      assert(meta.includes("Content-Type: " + type));
      assert(meta.includes("Content-Transfer-Encoding: base64"));
      assert(body.trim().split("\r\n").every(line => line.length <= 76));
      return Buffer.from(body, "base64");
    };
    assert.doesNotMatch(mime,/multipart\/related|image\/|Content-ID:|Content-Disposition:|X-Attachment-Id:/i);
    mock.messages.push({
      header, raw,
      text: decode(parts[1], "text/plain; charset=UTF-8").toString(),
      html: decode(parts[2], "text/html; charset=UTF-8").toString(),
      auth: opts.headers.Authorization, endpoint: url.href, redirect: opts.redirect,
    });
    return Response.json({ id: "fixture" }, { status: mock.sendStatus.shift() || 200 });
  }
  const base = fixture(t, { ...gmailEnv, ...config }, googleAPI);
  const request = (path, opts) => worker.fetch(new Request(workerOrigin + "/api/gmail/" + path, opts), base.env);
  async function begin() {
    const r = await request("connect", { method: "POST", headers: { Origin: workerOrigin } });
    assert.equal(r.status, 303);
    const location = new URL(r.headers.get("Location"));
    const params = location.searchParams;
    assert.equal(location.origin, "https://accounts.google.com");
    assert.equal(params.get("scope"), "openid email " + sendScope);
    assert.equal(params.get("client_id"), client);
    assert.equal(params.get("redirect_uri"), workerOrigin + "/api/gmail/callback");
    assert.equal(params.get("access_type"), "offline");
    assert.equal(params.get("login_hint"), official);
    assert.equal(params.get("code_challenge_method"), "S256");
    assert.doesNotMatch(location.href, /fixture-only-client-secret/);
    assert.match(r.headers.get("Set-Cookie"), /Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax/);
    const cookie = r.headers.get("Set-Cookie").split(";")[0];
    const verifier = cookie.split("=")[1];
    const proof = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    assert.equal(params.get("code_challenge"), Buffer.from(proof).toString("base64url"));
    mock.nonce = params.get("nonce");
    const path = "callback?code=temporary&state=" + params.get("state");
    return { path, cookie, verifier, finish: () => request(path, { headers: { Cookie: cookie } }) };
  }
  return { ...base, request, begin, mock };
}
test("Gmail preserva a origem do formulário local e não encaminha a referência ao Google", async t => {
  const { request, mock } = gmailFixture(t);
  const page = await request("connect");
  assert.equal(page.headers.get("Referrer-Policy"), "same-origin");
  assert.match(await page.text(), /<form method="post" action="\/api\/gmail\/connect">/);
  for (const headers of [{}, { Origin: "null" }, { Origin: site }]) {
    const rejected = await request("connect", { method: "POST", headers });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get("Location"), null);
    assert.match(await rejected.text(), /confirmar a origem/);
  }
  const start = await request("connect", { method: "POST", headers: { Origin: workerOrigin } });
  assert.equal(start.status, 303);
  assert.equal(start.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(new URL(start.headers.get("Location")).origin, "https://accounts.google.com");
  assert.equal(mock.calls.length, 0);
});
test("Gmail distingue consentimento negado de sessão inválida e não mostra dados recebidos", async t => {
  const { begin, request, mock } = gmailFixture(t);
  const { path, cookie } = await begin();
  const denied = path.replace("code=temporary", "error=access_denied&error_description=private-detail");
  const missing = await request(denied);
  assert.equal(missing.status, 400);
  assert.match(await missing.text(), /Sessão de autorização inválida/);
  const response = await request(denied, { headers: { Cookie: cookie } });
  assert.equal(response.status, 400);
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  const body = await response.text();
  assert.match(body, /O Google não concedeu a permissão/);
  assert.doesNotMatch(body, /private-detail/);
  assert.equal(mock.calls.length, 0);
});
test("Gmail exige configuração separada, origem oficial, cookie, estado, remetente e escopo de envio", async t => {
  const { request, begin, mock, call, env } = gmailFixture(t);
  assert.equal((await call("status")).emailLogin, false);
  assert.equal((await request("send")).status, 404);
  assert.equal((await request("connect", {method: "POST", headers: {Origin: site}})).status, 403);
  const initial = await begin();
  assert.equal((await request(initial.path)).status, 400);
  assert.equal((await request(initial.path + "0", { headers: { Cookie: initial.cookie } })).status, 400);
  assert.equal(mock.calls.length, 0);
  mock.sender = email;
  assert.equal((await initial.finish()).status, 403);
  mock.sender = official;
  mock.scope = "openid email";
  assert.equal((await (await begin()).finish()).status, 400);
  mock.scope = null;
  const badNonce = await begin();
  mock.nonce = "mismatch";
  assert.notEqual((await badNonce.finish()).status, 200);
  assert.equal((await call("status")).emailLogin, false);
  env.GMAIL_CLIENT_ID = env.GOOGLE_CLIENT_ID;
  assert.equal((await request("connect")).status, 503);
  delete env.GMAIL_CLIENT_ID;
  assert.equal((await call("status")).recoveryEmail, false);
  assert.equal(mock.messages.length, 0);
});
test("Gmail diferencia falhas do Google sem expor dados do provedor nem substituir uma conexão ativa", async t => {
  const { begin, mock, call, accounts } = gmailFixture(t);
  assert.equal((await (await begin()).finish()).status, 200);
  const store = accounts.get("gmail:official:v1").ctx.storage;
  const previous = await store.get("gmailGrant");
  async function expectFailure(flow, label) {
    const res = await flow.finish();
    assert.equal(res.status, 400);
    const html = await res.text();
    assert.ok(html.includes("(GMAIL-" + label + ")"), label);
    assert.doesNotMatch(html, /private-google-detail|fixture-only-client-secret|offline-test-refresh|temporary/);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
    assert.equal(res.headers.get("X-RX-Gmail"), null);
    assert.deepEqual(await store.get("gmailGrant"), previous);
  }
  for (const [step, reason, label] of [
    ["authorization_code", "invalid_client", "CLIENT"],
    ["authorization_code", "invalid_grant", "CODE"],
    ["authorization_code", "unexpected", "EXCHANGE"],
    ["refresh_token", "invalid_grant", "RENEW"],
  ]) {
    mock.failure = step;
    mock.reason = reason;
    await expectFailure(await begin(), label);
  }
  mock.failure = null;
  mock.noRefresh = true;
  await expectFailure(await begin(), "OFFLINE");
  mock.noRefresh = false;
  mock.scope = "openid email";
  await expectFailure(await begin(), "PERMISSION");
  mock.scope = null;
  const mismatch = await begin();
  mock.nonce = "wrong";
  await expectFailure(mismatch, "IDENTITY");
  t.mock.method(store, "put", async () => { throw Error("private-google-detail"); });
  await expectFailure(await begin(), "STORAGE");
  assert.equal((await call("status")).emailLogin, true);
  assert.equal(mock.messages.length, 0);
});
test("Gmail guarda o token cifrado, envia o código de entrada uma vez e permite recuperar a senha", async t => {
  const { request, begin, mock, call, jobs, outbox, accounts } = gmailFixture(t, mailConfig);
  const ready = await request("connect");
  assert.match(await ready.text(), /Autorizar no Google/);
  const flow = await begin();
  const done = await flow.finish();
  assert.equal(done.status, 200);
  assert.match(done.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.doesNotMatch(await done.text(), /offline-test-refresh|access-1|fixture-only-client-secret/);
  assert.equal(mock.calls[0].code_verifier, flow.verifier);
  assert.equal(mock.calls[1].refresh_token, "offline-test-refresh");
  assert.equal(mock.calls[1].client_secret, gmailEnv.GMAIL_CLIENT_SECRET);
  const grant = await accounts.get("gmail:official:v1").ctx.storage.get("gmailGrant");
  assert.ok(grant.bytes.byteLength > 16);
  assert.doesNotMatch(JSON.stringify(grant), /offline-test-refresh/);
  const status = await call("status");
  assert.doesNotMatch(JSON.stringify(status), /offline-test-refresh|access-1|fixture-only-client-secret/);
  assert.equal(status.emailLogin && status.recoveryEmail, true);
  const original = await call("auth/register", { email, password });
  const blank = await call("auth/code-request", { email: "unknown@example.invalid" });
  assert.deepEqual(await call("auth/code-request", { email }), blank);
  await call("auth/code-request", { email });
  await Promise.all(jobs);
  assert.equal(outbox.length, 0);
  assert.equal(mock.messages.length, 1);
  const m = mock.messages[0];
  assert.match(m.raw, /^[\w-]+$/);
  assert.match(m.header, /^From: RevolutX <revolutx\.ai@gmail\.com>\r\nTo: <tester-account@gmail\.com>\r\n/);
  assert.equal(Buffer.from(m.header.match(/Subject: =\?UTF-8\?B\?([^?]+)/)[1], "base64").toString(), "Código de entrada no RevolutX");
  assert.match(m.text, /código de entrada é \d{6}.*10 minutos/);
  assert.equal(m.auth, "Bearer access-2");
  assert.equal(m.endpoint, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
  assert.equal(m.redirect, "error");
  const code = digits(m);
  assert.ok(m.html.includes(">" + code + "</span>"));
  assert.match(m.html, /Seu código de acesso[\s\S]+10 minutos/);
  assert.ok(!m.html.includes(email) && !m.header.includes(code));
  assert.equal((await call("auth/code-login", {email, code})).user.uuid, original.user.uuid);
  await call("auth/code-login", {email, code}, null, 401);
  await call("auth/recover", {email});
  await Promise.all(jobs);
  const reset = mock.messages[1].text;
  assert.match(mock.messages[1].html, /Redefina sua senha[\s\S]+15 minutos/);
  assert.ok(mock.messages[1].html.includes(">" + reset.match(/[A-F0-9]{12}/)[0] + "</span>"));
  assert.match(reset, /recuperação.*15 minutos/);
  const next = crypto.randomUUID();
  await call("auth/reset", {email, code:reset.match(/[A-F0-9]{12}/)[0], password:next});
  await call("auth/login", {email, password:next});
  assert.equal(mock.calls.length, 2);
});
test("Gmail renova acesso após 401 e desativa a oferta de códigos se a concessão for revogada", async t => {
  const { begin, mock, call, jobs } = gmailFixture(t);
  assert.equal((await (await begin()).finish()).status, 200);
  await call("auth/register", {email, password});
  mock.sendStatus.push(401, 200);
  await call("auth/code-request", {email});
  await Promise.all(jobs);
  assert.equal(mock.messages.length, 2);
  assert.equal(mock.messages[1].auth, "Bearer access-3");
  assert.equal(mock.messages[0].raw, mock.messages[1].raw);
  mock.sendStatus.push(401);
  mock.revoked = true;
  await call("auth/recover", {email});
  await Promise.all(jobs);
  assert.equal((await call("status")).emailLogin, false);
  assert.equal((await call("status")).recoveryEmail, false);
  await call("auth/login", {email,password});
});
test("Gmail bloqueia listas e cabeçalhos e invalida o código se o envio falhar", async t => {
  const { begin, mock, call, jobs, env } = gmailFixture(t);
  assert.equal((await (await begin()).finish()).status, 200);
  for (const address of ["a,b@example.org", "a@example.org\r\nBcc: x@y.com", "a:demo@example.org;"])
    await assert.rejects(sendMail(env, address, "Teste", "Teste"));
  assert.equal(mock.messages.length, 0);
  mock.sendStatus.push(503);
  await call("auth/register", { email, password });
  await call("auth/code-request", { email });
  await Promise.all(jobs);
  assert.equal(mock.messages.length, 1);
  await call("auth/code-login", { email, code: digits(mock.messages[0]) }, null, 401);
});

function checkCodeMail({html, text}) {
  assert.doesNotMatch(html, /<img\b|<svg\b|src=|cid:|url\(|https?:|href=|display:\s*none|visibility:\s*hidden|data:image/i);
  assert.doesNotMatch(text, /https?:|cid:/i);
  assert.match(html, /<h1[^>]*>(Seu código de acesso|Redefina sua senha)<\/h1>/);
  const code = html.match(/>([A-F0-9]{6}|[A-F0-9]{12})<\/span>/)[1];
  assert(text.includes(code));
  for (const part of [text,html]) {
    assert.equal(part.split(code).length, 2);
    assert(part.includes("RevolutX"));
    assert(part.includes("Nunca compartilhe este código"));
    assert(part.includes(code.length===6 ? "10 minutos" : "15 minutos"));
  }
}

test("Gmail envia somente texto e HTML para os dois códigos, sem duplicar a foto do perfil", async t => {
  const { begin, mock, call, jobs } = gmailFixture(t);
  assert.equal((await (await begin()).finish()).status, 200);
  await call("auth/register", { email, password });
  await call("auth/code-request", { email });
  await call("auth/recover", { email });
  await Promise.all(jobs);
  assert.equal(mock.messages.length, 2);
  const ids = new Set();
  for (const message of mock.messages) {
    checkCodeMail(message);
    const { header } = message;
    for (const key of ["From","To","Date","Message-ID","Subject","MIME-Version"])
      assert.equal(header.match(new RegExp("^"+key+":", "gmi"))?.length, 1);
    const id = header.match(/^Message-ID: <([0-9a-f-]{36}@pyyrho\.github\.io)>\r?$/m)[1];
    assert.match(header, /^Auto-Submitted: auto-generated\r?$/m);
    ids.add(id);
  }
  assert.equal(ids.size, 2);
});

test("pedidos simultâneos enviam um único código de recuperação e o Resend não inclui anexo", async t => {
  const { call, jobs, outbox } = fixture(t, mailConfig);
  await call("auth/register", {email, password});
  await Promise.all(Array.from({length: 4}, () => call("auth/recover", {email})));
  await call("auth/code-request", {email});
  await Promise.all(jobs);
  assert.equal(outbox.length, 2);
  assert.equal(outbox.filter(m => m.subject.includes("senha")).length, 1);
  for (const message of outbox) {
    assert.equal(message.attachments, undefined);
    checkCodeMail(message);
  }
});

test("recuperação limita cinco envios em quinze minutos sem bloquear o login nem invalidar o último código", async t => {
  const { call, jobs, outbox } = fixture(t, mailConfig);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  await call("auth/register", {email,password});
  for (let i=0; i<6; i++) {
    assert.deepEqual(await call("auth/recover",{email}),{ok:true});
    await Promise.all(jobs);
    now+=60000;
  }
  assert.equal(outbox.length,5);
  const code = outbox.at(-1).text.match(/[A-F0-9]{12}/)[0];
  await call("auth/code-request",{email});
  await Promise.all(jobs);
  assert.equal(outbox.length,6);
  assert.match(outbox.at(-1).subject,/entrada/);
  await call("auth/reset",{email,code,password:crypto.randomUUID()});
});

test("falha de entrega mantém o intervalo da recuperação e a janela libera vagas depois de 15 minutos", async t => {
  const { begin, mock, call, jobs } = gmailFixture(t);
  assert.equal((await (await begin()).finish()).status, 200);
  await call("auth/register",{email,password});
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  async function recover() {
    await call("auth/recover",{email});
    await Promise.all(jobs);
  }
  mock.sendStatus.push(503);
  await recover();
  await recover();
  assert.equal(mock.messages.length,1);
  for(let i=0;i<5;i++){ now+=60000; await recover(); }
  assert.equal(mock.messages.length,5);
  now+=600000;
  await recover();
  assert.equal(mock.messages.length,6);
});

test("chaves de acesso exigem sessão recente, confirmação do usuário e desafio único", async (t) => {
  const { call, accounts, env } = fixture(t);
  const id = "5a".repeat(32);
  env.ACCOUNTS.idFromName = name => name.startsWith("native:") ? id : name;
  env.ACCOUNTS.idFromString = key => { assert.equal(key, id); return key };
  const { token } = await call("auth/register", {email, password});
  await call("passkeys", {action:"start"}, undefined, 401);
  const manage = (action,fields={},status=200) => call("passkeys", {action,...fields}, token, status);
  assert.deepEqual(await manage("list"), {keys:[]});
  const creation=await manage("start");
  assert.equal(creation.rp.id, "pyyrho.github.io");
  assert.equal(creation.authenticatorSelection.residentKey, "required");
  assert.equal(creation.authenticatorSelection.userVerification, "required");
  assert.equal(Buffer.from(creation.user.id,"base64url").length,48);
  const sql=accounts.get(id).ctx.storage.sql;
  await manage("finish", {response:{}},400);
  assert.equal(sql.exec("SELECT * FROM passkey_pending").toArray().length,0);
  const options=await call("auth/passkey-options", {});
  assert.equal(options.rpId,creation.rp.id);
  assert.equal(options.userVerification,"required");
  assert.notEqual(options.challenge,creation.challenge);
  const response={id:"abc",rawId:"abc",type:"public-key",response:{userHandle:creation.user.id}};
  await call("auth/passkey",{response,challenge:options.challenge},undefined,400);
  const tickets=[...accounts.entries()].find(([name])=>name.startsWith("webauthn:"))[1];
  assert.equal(tickets.ctx.storage.sql.exec("SELECT * FROM tickets").toArray().length,0);
  await call("auth/passkey",{response,challenge:options.challenge},undefined,400);
  assert.equal(sql.exec("SELECT * FROM sessions").toArray().length,1);
  sql.exec("UPDATE sessions SET created=?",Date.now()-310000);
  await manage("start",{},403);
  await manage("remove",{id:"abc"},403);
  assert.deepEqual(await manage("list"), {keys:[]});
});
