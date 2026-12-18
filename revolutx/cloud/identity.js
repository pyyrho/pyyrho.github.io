import { googlePhoto } from "../js/profile-options.js";
import { syncGoogleProfile } from "./profile.js";
import { ServiceError } from "./billing.js";
const utf8 = new TextEncoder();
const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
export const digest = async (text) =>
  hex(await crypto.subtle.digest("SHA-256", utf8.encode(text)));
export const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const badLogin = () =>
  new ServiceError(401, "credentials", "E-mail ou senha incorretos.");
const denied = () =>
  new ServiceError(401, "login", "Entre novamente para continuar.");
const decode = (value) =>
  Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
let googleKeys,
  refreshAt = 0;
export async function googleIdentity(jwt, client, nonce) {
  if (!client)
    throw new ServiceError(
      503,
      "setup",
      "A entrada pelo Google aguarda configuração.",
    );
  try {
    const parts = jwt.split(".");
    if (parts.length !== 3) throw Error();
    const header = JSON.parse(new TextDecoder().decode(decode(parts[0])));
    if (header.alg !== "RS256" || !header.kid) throw Error();
    if (!googleKeys || Date.now() >= refreshAt) {
      const res = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw Error();
      googleKeys = (await res.json()).keys;
      refreshAt = Date.now() + 300000;
    }
    const jwk = googleKeys.find((k) => k.kid === header.kid && k.kty === "RSA");
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    if (
      !(await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        key,
        decode(parts[2]),
        utf8.encode(parts.slice(0, 2).join(".")),
      ))
    )
      throw Error();
    const data = JSON.parse(new TextDecoder().decode(decode(parts[1])));
    if (
      !["accounts.google.com", "https://accounts.google.com"].includes(
        data.iss,
      ) ||
      data.aud !== client ||
      (nonce !== undefined && nonce !== data.nonce) ||
      !Number.isFinite(data.exp) ||
      data.exp * 1000 <= Date.now() ||
      data.iat * 1000 > Date.now() + 60000 ||
      data.email_verified !== true ||
      typeof data.sub !== "string" ||
      !data.sub ||
      typeof data.email !== "string" ||
      !data.email ||
      !Number.isFinite(data.iat)
    )
      throw Error();
    return {
      id: await digest("google:" + data.sub),
      email: data.email,
      issuedAt: data.iat,
      name:
        typeof data.name === "string"
          ? data.name
              .replace(/[\u0000-\u001f]/g, " ")
              .trim()
              .slice(0, 48)
          : "",
      picture: googlePhoto(data.picture),
    };
  } catch {
    throw denied();
  }
}
export async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: utf8.encode(salt),
        iterations: 100000,
        hash: "SHA-256",
      },
      key,
      256,
    ),
  );
}
export function initIdentity(sql) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS identity_meta (name TEXT PRIMARY KEY, value TEXT NOT NULL)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS google_sessions (hash TEXT PRIMARY KEY)",
  );

  sql.exec(
    "CREATE TABLE IF NOT EXISTS google_proof (singleton INTEGER PRIMARY KEY, email TEXT NOT NULL)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS profile (singleton INTEGER PRIMARY KEY, email TEXT, salt TEXT, verifier TEXT)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, created INTEGER)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS credentials_window (id INTEGER PRIMARY KEY, started INTEGER, attempts INTEGER)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS records (seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, id TEXT, version TEXT, data TEXT, UNIQUE(kind,id))",
  );
}
export const personOf = (sql) =>
  sql.exec("SELECT * FROM profile WHERE singleton=1").toArray()[0];
export async function confirmPassword(sql, password, id) {
  const person = personOf(sql);
  if (typeof password !== "string" || password.length > 256 || !password)
    throw badLogin();
  const now = Date.now();
  sql.exec(
    "INSERT INTO credentials_window VALUES(1,?,1) ON CONFLICT(id) DO UPDATE SET attempts=CASE WHEN started<? THEN 1 ELSE attempts+1 END, started=CASE WHEN started<? THEN excluded.started ELSE started END",
    now,
    now - 300000,
    now - 300000,
  );
  if (
    sql.exec("SELECT attempts FROM credentials_window").toArray()[0].attempts >
    12
  )
    throw new ServiceError(
      429,
      "busy",
      "Aguarde cinco minutos antes de tentar novamente.",
    );
  const supplied = await passwordHash(password, person?.salt || id);
  const expected = person?.verifier || "0".repeat(64);
  let diff = 0;
  for (let i = 0; i < 64; i++)
    diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  if (!person?.verifier || diff !== 0) throw badLogin();
  sql.exec("DELETE FROM credentials_window");
}
export async function authenticate(sql, request, action) {
  const { email, password, id, name, picture } = await request.json();
  const profile = () => personOf(sql);
  const person = profile();
  if (action === "login") {
    await confirmPassword(sql, password, id);
  } else if (action === "register") {
    const salt = random(),
      verifier = await passwordHash(password, salt);
    if (profile())
      throw new ServiceError(
        409,
        "registered",
        "Não foi possível criar essa conta. Se já tem cadastro, entre com sua senha.",
      );
    sql.exec("INSERT INTO profile VALUES(1,?,?,?)", email, salt, verifier);
  } else if (!person)
    sql.exec("INSERT INTO profile VALUES(1,?,NULL,NULL)", email);
  if (action === "google") {
    sql.exec("INSERT OR REPLACE INTO google_proof VALUES(1,?)", email);
    sql.exec("UPDATE profile SET email=? WHERE singleton=1", email);
    syncGoogleProfile(sql, {
      email,
      name: name || "",
      photo: googlePhoto(picture),
    });
  }
  return createSession(sql, id, action === "google");
}
const lifetime = 30 * 24 * 60 * 60 * 1000;
export function activeSessions(sql) {
  const now = Date.now();
  sql.exec(
    "DELETE FROM sessions WHERE created IS NULL OR created<=? OR created>?",
    now - lifetime,
    now,
  );
  sql.exec(
    "DELETE FROM sessions WHERE rowid IN (SELECT rowid FROM sessions ORDER BY created DESC, rowid DESC LIMIT -1 OFFSET 12)",
  );
  sql.exec(
    "DELETE FROM google_sessions WHERE NOT EXISTS (SELECT 1 FROM sessions WHERE sessions.hash=google_sessions.hash)",
  );
  return sql.exec("SELECT count(*) AS total FROM sessions").toArray()[0].total;
}
export async function createSession(sql, id, google = false) {
  const person = personOf(sql);
  if (!person) throw denied();
  const secret = random(),
    hash = await digest(secret);
  sql.exec("INSERT INTO sessions VALUES(?,?)", hash, Date.now());
  if (google)
    sql.exec("INSERT OR REPLACE INTO google_sessions VALUES(?)", hash);
  activeSessions(sql);
  const uuid =
    sql.exec("SELECT value FROM identity_meta WHERE name='scope'").toArray()[0]
      ?.value || id;
  const migrated = sql
    .exec("SELECT value FROM identity_meta WHERE name='mergedScope'")
    .toArray()[0]?.value;
  return Response.json({
    token: "rx1." + id + "." + secret,
    user: { uuid, username: person.email, ...(migrated ? { migrated } : {}) },
  });
}
export async function checkSession(sql, secret, logout) {
  const key = await digest(secret);
  const now = Date.now();
  const known = sql
    .exec("SELECT created FROM sessions WHERE hash=?", key)
    .toArray()[0];
  if (!known) throw denied();
  const expired =
    !Number.isSafeInteger(known.created) ||
    known.created <= now - lifetime ||
    known.created > now;
  if (logout || expired) {
    sql.exec("DELETE FROM sessions WHERE hash=?", key);
    sql.exec("DELETE FROM google_sessions WHERE hash=?", key);
  }
  if (expired) throw denied();
  return key;
}
export async function syncRecords(sql, request) {
  const body = await request.json().catch(() => null);
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    (body.after !== undefined &&
      (!Number.isSafeInteger(body.after) || body.after < 0)) ||
    (body.row !== undefined && (!body.row || body.after !== undefined))
  )
    throw new ServiceError(400, "invalid", "Pedido de sincronização inválido.");
  const { after } = body;
  if (
    body.batch !== undefined &&
    (!Array.isArray(body.batch) ||
      body.batch.length < 1 ||
      body.batch.length > 96 ||
      body.row !== undefined ||
      after !== undefined)
  )
    throw new ServiceError(400, "invalid", "Lote de sincronização inválido.");
  const pending = body.batch || (body.row ? [body.row] : []);
  for (const row of pending) {
    if (
      !row ||
      !["thread", "msg", "memory", "pref", "favorite"].includes(row.kind) ||
      typeof row.id !== "string" ||
      !/^[\w-]{1,100}$/.test(row.id) ||
      typeof row.version !== "string" ||
      !/^[a-z0-9]{10}-[a-f0-9-]{36}$/.test(row.version) ||
      !(
        row.data === null ||
        (typeof row.data === "object" &&
          !Array.isArray(row.data) &&
          !Object.hasOwn(row.data, "__proto__") &&
          !Object.hasOwn(row.data, "constructor") &&
          row.data.id === row.id)
      )
    )
      throw new ServiceError(400, "invalid", "Registro inválido.");
  }
  // Validate the entire batch before writing. The ordered writes are synchronous
  // so SQLite-backed Durable Objects commit them together before yielding.
  for (const row of pending) {
    sql.exec(
      "INSERT OR REPLACE INTO records(kind,id,version,data) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM records WHERE kind=? AND id=? AND version>=?)",
      row.kind,
      row.id,
      row.version,
      JSON.stringify(row.data),
      row.kind,
      row.id,
      row.version,
    );
  }
  if (pending.length)
    return Response.json({
      ok: true,
      ...(body.batch ? { accepted: pending.length } : {}),
    });
  const rows = sql
    .exec(
      "SELECT * FROM records WHERE seq>? ORDER BY seq LIMIT 8",
      Number.isSafeInteger(after) ? after : 0,
    )
    .toArray();
  return Response.json({
    rows: rows.map(({ kind, id, version, data }) => ({
      kind,
      id,
      version,
      data: JSON.parse(data),
    })),
    cursor: rows.at(-1)?.seq || after || 0,
    more: rows.length === 8,
  });
}
