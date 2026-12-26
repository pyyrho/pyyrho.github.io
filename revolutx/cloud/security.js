import { ServiceError, Billing, canBill, checkPrices } from "./billing.js";
import {
  random,
  digest,
  personOf,
  confirmPassword,
  passwordHash,
  authenticate,
  createSession,
  activeSessions,
  checkSession,
  syncRecords,
} from "./identity.js";

const fail = (status, code, message) => {
  throw new ServiceError(status, code, message);
};
const invalid = () =>
  fail(400, "invalid", "Confira os dados e tente novamente.");
const conflict = () =>
  fail(
    409,
    "link_conflict",
    "Há outra vinculação ou assinatura em andamento. Entre pelo método original e consulte o suporte antes de continuar.",
  );
const pending = () =>
  fail(
    409,
    "link_required",
    "Este e-mail já tem uma conta com senha. Confirme a senha do RevolutX para unir as contas.",
  );
const get = (sql, key) =>
  sql.exec("SELECT value FROM identity_meta WHERE name=?", key).toArray()[0]
    ?.value;
function set(sql, key, value) {
  if (value == null) sql.exec("DELETE FROM identity_meta WHERE name=?", key);
  else
    sql.exec(
      "INSERT OR REPLACE INTO identity_meta VALUES(?,?)",
      key,
      String(value),
    );
}
const sqlOf = (a) => a.ctx.storage.sql;
const validPassword = (p) =>
  typeof p === "string" && p.length >= 10 && p.length <= 256;
const normalize = (code) =>
  String(code || "")
    .replace(/[-\s]/g, "")
    .toLowerCase();
const makeCode = () =>
  random().slice(0, 32).match(/.{4}/g).join("-").toUpperCase();
const sessionRequest = (body) =>
  new Request("https://account.internal/", {
    method: "POST",
    body: JSON.stringify(body),
  });
export const mailReady = (env) =>
  Boolean(env.RESEND_API_KEY && env.RECOVERY_FROM);
const actualOwner = (a) => a.ctx.id.toString();

function invalidate(sql) {
  for (const table of ["sessions", "google_sessions", "credentials_window"])
    sql.exec("DELETE FROM " + table);
  for (const k of ["reset", "recovery", "resetTries", "loginOtp", "loginSends"]) set(sql, k, null);
}
async function replacePassword(a, password) {
  if (!validPassword(password))
    fail(400, "password", "Escolha uma senha de 10 a 256 caracteres.");
  const sql = sqlOf(a),
    salt = random(),
    hash = await passwordHash(password, salt),
    code = makeCode(),
    recovery = await digest(normalize(code));
  a.ctx.storage.transactionSync(() => {
    invalidate(sql);
    sql.exec(
      "UPDATE profile SET salt=?,verifier=? WHERE singleton=1",
      salt,
      hash,
    );
    set(sql, "recovery", recovery);
  });
  return code;
}
async function sendCode(a, email) {
  if (!mailReady(a.env))
    fail(
      503,
      "mail",
      "O envio por e-mail ainda não está configurado. Use seu código de recuperação ou entre pelo Google vinculado.",
    );
  const sql = sqlOf(a),
    person = personOf(sql);
  const old = JSON.parse(get(sql, "reset") || "null"),
    now = Date.now();
  if (!person?.verifier || person.email !== email || old?.sent > now - 60000)
    return;
  const code = random().slice(0, 12).toUpperCase();
  const challenges = JSON.stringify({
    hash: await digest(normalize(code)),
    sent: now,
  });
  set(sql, "reset", challenges);
  await deliver(a, email, "reset", challenges, "Redefinição de senha do RevolutX",
    "Seu código de recuperação é " + code + ". Ele vale por 15 minutos.");
}

async function deliver(a, email, key, record, subject, text) {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + a.env.RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: a.env.RECOVERY_FROM,
        to: [email],
        reply_to: "revolutx.ai@gmail.com",
        subject,
        text: text + " Digite-o apenas no RevolutX. Se não solicitou, ignore este e-mail. Nunca compartilhe o código.",
      }),
    });
    if (!res.ok) throw Error();
  } catch {
    const sql = sqlOf(a);
    if (get(sql, key) === record) set(sql, key, null);
    console.warn("Falha no envio de código. Confira o remetente e o serviço de e-mail.");
  }
}

function loginDigits() {
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value);
  while (value[0] >= 4294000000);
  return String(value[0] % 1000000).padStart(6, "0");
}

// A database snapshot alone must not allow enumeration of a short code.
async function loginProof(env, email, sent, code) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", bytes.encode(env.LOGIN_CODE_SECRET || env.RESEND_API_KEY),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC", key, bytes.encode(JSON.stringify(["rx-login-v1", email, sent, code])),
  );
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

async function emailLogin(a, form, requestCode) {
  if (!mailReady(a.env)) fail(503, "mail", "Envio indisponível. Use sua senha ou o Google.");
  const sql = sqlOf(a), now = Date.now(), { email, code } = form;
  const known = personOf(sql)?.email === email;
  if (requestCode) {
    const sends = JSON.parse(get(sql, "loginSends") || "[]").filter(t => t > now - 900000);
    if (known && sends.length < 5 && !sends.some(t => t > now - 60000)) {
      const digits = loginDigits();
      const record = JSON.stringify({
        sent: now, tries: 0, proof: await loginProof(a.env, email, now, digits),
      });
      set(sql, "loginSends", JSON.stringify([...sends, now]));
      set(sql, "loginOtp", record);
      a.ctx.waitUntil(deliver(a, email, "loginOtp", record, "Código de entrada no RevolutX",
        "Seu código de entrada é " + digits + ". Ele vale por 10 minutos e só pode ser usado uma vez."));
    }
    return Response.json({ ok: true });
  }
  const otp = JSON.parse(get(sql, "loginOtp") || "null");
  const deny = () => fail(401, "credentials", "Código inválido ou expirado. Confira o último e-mail recebido.");
  if (!known || !otp || otp.sent <= now - 600000 || otp.tries >= 5) return deny();
  if (!/^\d{6}$/.test(code) || otp.proof !== await loginProof(a.env, email, otp.sent, code)) {
    set(sql, "loginOtp", ++otp.tries >= 5 ? null : JSON.stringify(otp));
    return deny();
  }
  // Account.fetch serializes auth operations, including concurrent submissions.
  if (!get(sql, "loginOtp")) return deny();
  set(sql, "loginOtp", null);
  return createSession(sql, form.id, false);
}
async function recover(a, form) {
  const sql = sqlOf(a),
    tries = JSON.parse(get(sql, "resetTries") || "null");
  const window =
    tries?.start > Date.now() - 900000
      ? tries
      : { count: 0, start: Date.now() };
  if (++window.count > 6)
    fail(429, "busy", "Aguarde 15 minutos antes de tentar novamente.");
  if (personOf(sql)) set(sql, "resetTries", JSON.stringify(window));
  const old = JSON.parse(get(sql, "reset") || "null"),
    hash = await digest(normalize(form.code));
  const gmail =
    form.gmailProof &&
    form.email.endsWith("@gmail.com") &&
    [get(sql, "target"), get(sql, "googleId")].every(
      (id) => !id || id === form.gmailProof,
    );
  const match =
    gmail ||
    hash === get(sql, "recovery") ||
    (old?.sent > Date.now() - 900000 && hash === old.hash);
  if (!match || !personOf(sql)?.verifier || personOf(sql).email !== form.email)
    fail(400, "code", "E-mail ou código inválido ou expirado.");
  const code = await replacePassword(a, form.password);
  return Response.json({ ok: true, code });
}

// Only another Durable Object can call these paths. The Worker has an exact public route allowlist.
async function directory(a, email, action, form) {
  const key = await digest("email:" + email);
  const stub = a.env.ACCOUNTS.get(a.env.ACCOUNTS.idFromName("native:" + key));
  const res = await stub.fetch("https://account.internal/private/" + action, {
    method: "POST",
    body: JSON.stringify(form),
  });
  const value = await res.json();
  if (!res.ok) fail(res.status, value.code, value.error);
  return value;
}
const googleRecord = (sql) =>
  sql.exec("SELECT * FROM google_proof WHERE singleton=1").toArray()[0];
function ensureIdle(sql) {
  if (
    sql
      .exec(
        "SELECT 1 FROM turns WHERE state='pending' AND started>? UNION ALL SELECT 1 FROM media_counts WHERE done=0 AND started>? LIMIT 1",
        Date.now() - 150000,
        Date.now() - 150000,
      )
      .toArray().length
  )
    fail(
      409,
      "busy",
      "Aguarde o processamento atual terminar e tente de novo.",
    );
}
function purge(a) {
  const sql = sqlOf(a);
  const tables = [
    "sessions",
    "google_sessions",
    "credentials_window",
    "records",
    "profile",
    "google_proof",
    "studio_profile",
    "web_push_devices",
    "web_push_identity",
    "turns",
    "media_counts",
    "videos",
    "identity_meta",
  ];
  const present = new Set(
    sql
      .exec("SELECT name FROM sqlite_master WHERE type='table'")
      .toArray()
      .map((r) => r.name),
  );
  a.ctx.storage.transactionSync(() => {
    for (const table of tables)
      if (present.has(table)) sql.exec("DELETE FROM " + table);
    set(sql, "scope", random());
  });
}
async function clearKeys(a) {
  const st = a.ctx.storage;
  for (const k of [
    "ownerTier",
    "stripeCustomer:test",
    "stripeAttempt:test",
    "stripeCustomer:live",
    "stripeAttempt:live",
    "stripeCustomer:test:prisma",
    "stripeAttempt:test:prisma",
    "stripeCustomer:test:apex",
    "stripeAttempt:test:apex",
  ]) {
    if (st.delete) await st.delete(k);
    else await st.put(k, null);
  }
  if (st.deleteAlarm) await st.deleteAlarm();
}
function paymentOwner(a) {
  return get(sqlOf(a), "processorOwner") || actualOwner(a);
}
export function restoreBilling(a) {
  const owner = paymentOwner(a);
  if (a.billing.owner !== owner)
    a.billing = new Billing(a.ctx.storage, a.env, owner);
}
function isMoving(sql) {
  return !!get(sql, "moving");
}
export function guardAccount(a, path) {
  const sql = sqlOf(a);
  if (
    (isMoving(sql) || get(sql, "importing")) &&
    !["/api/auth/logout", "/api/auth/google"].includes(path)
  )
    fail(
      409,
      "link_busy",
      "Conclua a vinculação entrando novamente pelo Google.",
    );
}
export async function directoryCall(a, op, request) {
  const sql = sqlOf(a),
    { id, password, after, transfer } = await request.json();
  if (!/^[0-9a-f]{64}$/.test(id)) invalid();
  const target = get(sql, "target");
  if (target && target !== id) conflict();
  if (op === "remove") {
    if (target === id && !isMoving(sql)) {
      set(sql, "target", null);
      set(sql, "redirect", null);
    }
    return Response.json({ ok: true });
  }
  if (op === "bind") {
    set(sql, "target", id);
    if (!personOf(sql)) {
      set(sql, "redirect", "yes");
      return Response.json({ linked: true });
    }
    if (!password) return Response.json({ collision: true });
    await confirmPassword(sql, password, id);
    ensureIdle(sql);
    const member = await a.billing.membership();
    return Response.json({
      existing: !!member.existing,
      customer: member.customer,
      owner: paymentOwner(a),
      scope: get(sql, "scope"),
    });
  }
  if (target !== id) conflict();
  if (op === "prepare") {
    await confirmPassword(sql, password, id);
    ensureIdle(sql);
    const m = await a.billing.membership();
    if (m.existing && !transfer) conflict();
    if (!m.existing) await a.billing.closePending();
    const p = personOf(sql);
    if (!p?.verifier) conflict();
    const profile = sql
      .exec(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='studio_profile'",
      )
      .toArray()[0]
      ? sql.exec("SELECT value FROM studio_profile WHERE id=1").toArray()[0]
          ?.value
      : null;
    set(sql, "moving", id);
    const day = Math.floor((Date.now() - 10800000) / 86400000);
    const turns = sql
      .exec(
        "SELECT id,day,started,state,tier FROM turns WHERE day=? AND state='done'",
        day,
      )
      .toArray();
    const media = sql
      .exec(
        "SELECT id,kind,day,started FROM media_counts WHERE day=? AND done=1",
        day,
      )
      .toArray();
    return Response.json({
      salt: p.salt,
      verifier: p.verifier,
      profile,
      customer: m.customer,
      owner: paymentOwner(a),
      recovery: get(sql, "recovery"),
      scope: get(sql, "scope"),
      turns,
      media,
    });
  }
  if (get(sql, "moving") !== id) conflict();
  if (op === "read") return syncRecords(sql, sessionRequest({ after }));
  if (op === "finish") {
    await clearKeys(a);
    purge(a);
    set(sql, "target", id);
    set(sql, "redirect", "yes");
    return Response.json({ ok: true });
  }
  invalid();
}

async function googleEntry(a, form) {
  const sql = sqlOf(a),
    { email, id, linkPassword: password } = form;
  const previous = personOf(sql);
  if (previous && previous.email.toLowerCase() !== email)
    fail(
      409,
      "email_changed",
      "O endereço desta conta Google mudou. Entre em contato com o suporte para não separar seus dados.",
    );
  if (get(sql, "googleId") && get(sql, "googleId") !== id) conflict();
  const binding = await directory(a, email, "bind", { id, password });
  if (binding.collision && !form.separate) pending();
  if (binding.collision && get(sql, "importing")) pending();
  if (!binding.linked && !binding.collision) {
    ensureIdle(sql);
    const own = await a.billing.membership();
    const resume = JSON.parse(get(sql, "importing") || "null");
    if (!resume && own.existing && binding.existing) conflict();
    const transfer = resume
      ? resume.transfer
      : !!binding.customer && (!!binding.existing || !own.customer);
    if (transfer && !resume) await a.billing.closePending();
    const emailScope = await digest("email:" + email);
    const copy = await directory(a, email, "prepare", {
      id,
      password,
      transfer,
    });
    set(sql, "importing", JSON.stringify({ transfer }));
    // Read bounded pages. A retry replays the import using the same record versions.
    let cursor = Number(get(sql, "importCursor") || 0);
    for (let page = 0; ; page++) {
      if (page >= 180)
        fail(
          409,
          "resume",
          "Parte do histórico foi copiada. Entre novamente pelo Google para continuar a transferência.",
        );
      const data = await directory(a, email, "read", { id, after: cursor });
      a.ctx.storage.transactionSync(() => {
        for (const row of data.rows) {
          sql.exec(
            "INSERT OR REPLACE INTO records(kind,id,version,data) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM records WHERE kind=? AND id=? AND version>=?)",
            row.kind,
            row.id,
            row.version,
            JSON.stringify(row.data),
            row.kind,
            row.id,
            row.version,
          );
        }
        set(sql, "importCursor", data.cursor);
      });
      if (!data.more) break;
      cursor = data.cursor;
    }
    if (transfer) {
      set(sql, "processorOwner", copy.owner);
      await a.ctx.storage.put(a.billing.customerKey, copy.customer);
      await a.ctx.storage.put(a.billing.attemptKey, null);
      restoreBilling(a);
    }
    a.ctx.storage.transactionSync(() => {
      invalidate(sql);
      sql.exec(
        "INSERT OR REPLACE INTO profile VALUES(1,?,?,?)",
        email,
        copy.salt,
        copy.verifier,
      );
      set(sql, "recovery", copy.recovery);
      set(sql, "mergedScope", copy.scope || emailScope);
      for (const row of copy.turns)
        sql.exec(
          "INSERT OR IGNORE INTO turns(id,day,started,state,tier) VALUES(?,?,?,?,?)",
          row.id,
          row.day,
          row.started,
          row.state,
          row.tier,
        );
      for (const row of copy.media)
        sql.exec(
          "INSERT OR IGNORE INTO media_counts(id,kind,day,started,done) VALUES(?,?,?,?,1)",
          row.id,
          row.kind,
          row.day,
          row.started,
        );
      if (copy.profile) {
        sql.exec(
          "CREATE TABLE IF NOT EXISTS studio_profile(id INTEGER PRIMARY KEY,value TEXT NOT NULL)",
        );
        const original = JSON.parse(copy.profile);
        const current = sql
          .exec("SELECT value FROM studio_profile WHERE id=1")
          .toArray()[0];
        if (current) {
          const chosen = JSON.parse(current.value);
          if (!chosen.birth) chosen.birth = original.birth;
          if (!chosen.name) chosen.name = original.name;
          if (!chosen.photo && chosen.portrait === "person") {
            chosen.photo = original.photo;
            chosen.portrait = original.portrait;
          }
          if (chosen.pet === "off") {
            chosen.pet = original.pet;
            chosen.finish = original.finish;
          }
          chosen.version++;
          sql.exec(
            "UPDATE studio_profile SET value=? WHERE id=1",
            JSON.stringify(chosen),
          );
        } else sql.exec("INSERT INTO studio_profile VALUES(1,?)", copy.profile);
      }
    });
    await directory(a, email, "finish", { id });
  }
  if (!binding.collision) {
    set(sql, "importCursor", null);
    set(sql, "importing", null);
  }
  set(sql, "googleId", id);
  set(sql, "collision", binding.collision ? "yes" : null);
  return authenticate(sql, sessionRequest(form), "google");
}

export async function authAction(a, request, action) {
  const sql = sqlOf(a),
    form = await request.json();
  if (action === "google" && form.googleLogin) return googleEntry(a, form);
  if (action !== "google" && get(sql, "redirect")) {
    if (action === "register")
      fail(
        409,
        "registered",
        "Use o acesso existente. Se entrou pelo Google, defina uma senha em Conta e segurança.",
      );
    return new Response(null, {
      headers: { "X-RX-Route": get(sql, "target") },
    });
  }
  if (action === "code-request" || action === "code-login")
    return emailLogin(a, form, action === "code-request");
  if (action === "recover") {
    if (!mailReady(a.env))
      fail(
        503,
        "mail",
        "Use o código de recuperação salvo ou o Google vinculado.",
      );
    a.ctx.waitUntil(sendCode(a, form.email).catch(() => {}));
    return Response.json({ ok: true });
  }
  if (action === "reset") return recover(a, form);
  if (action === "login" && personOf(sql) && personOf(sql).email !== form.email)
    fail(401, "credentials", "E-mail ou senha incorretos.");
  const response = await authenticate(sql, sessionRequest(form), action);
  if (action === "register") {
    const code = makeCode();
    set(sql, "recovery", await digest(normalize(code)));
    return Response.json({ ...(await response.json()), code });
  }
  return response;
}
export function conflictPresent(a) {
  const sql = sqlOf(a);
  return !!(get(sql, "collision") || (get(sql, "target") && personOf(sql)));
}
export async function protectCheckout(a, id) {
  const sql = sqlOf(a);
  if (conflictPresent(a)) pending();
  if (googleRecord(sql) && !get(sql, "googleId") && a.env.ACCOUNTS) {
    const entry = await directory(
      a,
      personOf(sql).email.toLowerCase(),
      "bind",
      { id },
    );
    if (entry.collision) {
      set(sql, "collision", "yes");
      pending();
    }
    set(sql, "googleId", id);
  }
}

export async function securityAction(a, request) {
  const sql = sqlOf(a),
    form = await request.json(),
    person = personOf(sql);
  const { action, accountId: id } = form;
  if (!person) invalid();
  if (action === "status")
    return Response.json({
      sessions: activeSessions(sql),
      password: !!person.verifier,
      google: !!googleRecord(sql),
      recovery: !!get(sql, "recovery"),
      email: person.email,
      collision: conflictPresent(a),
      mail: mailReady(a.env),
    });
  if (!["erase", "password", "code", "revoke"].includes(action)) invalid();
  if (form.verified) {
    if (!googleRecord(sql)) invalid();
  } else await confirmPassword(sql, form.password, id);
  if (action === "revoke") {
    const key = await checkSession(
      sql,
      request.headers.get("X-Session"),
      false,
    );
    sql.exec("DELETE FROM sessions WHERE hash<>?", key);
    sql.exec("DELETE FROM google_sessions WHERE hash<>?", key);
    set(sql, "loginOtp", null);
    return Response.json({ revoked: true });
  }
  if (action === "password") {
    if (googleRecord(sql)) await protectCheckout(a, id);
    const code = await replacePassword(a, form.next);
    const session = await (await createSession(sql, id, form.verified)).json();
    return Response.json({ session, code });
  }
  if (action === "code") {
    if (!person.verifier) invalid();
    const code = makeCode();
    set(sql, "recovery", await digest(normalize(code)));
    return Response.json({ code });
  }
  if (form.confirmation !== "EXCLUIR") invalid();
  ensureIdle(sql);
  const member = await a.billing.membership();
  if (member.existing)
    fail(
      409,
      "manage",
      "A assinatura ainda está ativa ou pendente. Abra Planos e uso, gerencie a renovação e aguarde o encerramento antes de excluir a conta.",
    );
  await a.billing.closePending();
  const checked = await a.billing.membership();
  if (checked.existing) conflict();
  if (googleRecord(sql))
    await directory(a, person.email.toLowerCase(), "remove", { id });
  const scope = get(sql, "scope") || id;
  const merged = get(sql, "mergedScope") || null;
  const collision = get(sql, "target");
  await clearKeys(a);
  purge(a);
  if (collision) {
    set(sql, "target", collision);
    set(sql, "redirect", "yes");
  }
  set(sql, "processorOwner", actualOwner(a) + "-" + random().slice(0, 24));
  restoreBilling(a);
  return Response.json({ deleted: true, scope, merged });
}
export const sandboxReady = (env) =>
  /^(sk|rk)_test_/.test(env.STRIPE_TEST_SECRET_KEY || "");
export async function sandbox(a, request, owner) {
  if (!owner)
    fail(
      403,
      "forbidden",
      "Somente o proprietário pode executar a verificação.",
    );
  if (!sandboxReady(a.env) || a.env.STRIPE_MODE === "test")
    fail(
      503,
      "setup",
      "Configure STRIPE_TEST_SECRET_KEY nos segredos do Worker para testar sem cobranças.",
    );
  const data = await request.json();
  const env = testSettings(a.env);
  if (!canBill(env, "prisma") || !canBill(env, "apex"))
    fail(503, "setup", "Confira as configurações do ambiente de teste.");
  if (!["prisma", "apex"].includes(data.tier)) invalid();
  const billing = new Billing(
    a.ctx.storage,
    env,
    actualOwner(a) + ":" + data.tier,
  );
  billing.customerKey += ":" + data.tier;
  billing.attemptKey += ":" + data.tier;
  if (data.action === "status") {
    const status = await billing.membership();
    return Response.json({
      tier: status.tier,
      existing: !!status.existing,
      manage: !!status.customer,
      ending: status.ending === true,
    });
  }
  if (data.action !== "portal" && data.action !== "checkout") invalid();
  const result =
    data.action === "checkout"
      ? await billing.checkout(data.tier)
      : await billing.portal();
  const url = new URL(result.url);
  if (
    url.protocol !== "https:" ||
    url.host !==
      (data.action === "portal" ? "billing.stripe.com" : "checkout.stripe.com")
  )
    invalid();
  return Response.json(result);
}

function testSettings(settings) {
  return {
    ...settings,
    STRIPE_MODE: "test",
    STRIPE_SECRET_KEY: settings.STRIPE_TEST_SECRET_KEY,
    STRIPE_PRICE_ID: "price_1UliXnR311Aeeikx3FdLobzK",
    STRIPE_APEX_PRICE_ID: "price_1UliYhR311AeeikxJ2GeOR0y",
  };
}
let previousCheck;
export async function verifyCheckout(env) {
  if (previousCheck?.until > Date.now()) return previousCheck.result;
  const result = await Promise.all([
    checkPrices(env),
    sandboxReady(env) ? checkPrices(testSettings(env)) : null,
  ]).then(([production, sandbox]) => ({ production, sandbox }));
  previousCheck = { until: Date.now() + 120000, result };
  return result;
}
