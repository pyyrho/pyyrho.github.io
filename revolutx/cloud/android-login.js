import { digest, googleIdentity, random } from "./identity.js";
import { ServiceError } from "./billing.js";

// Only an opaque, single-use handle travels in the return intent. It cannot
// redeem the login without the secret held by the initiating installation.
// Neither the handle nor the Google credential is stored in plaintext.
const valid = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const reject = () => {
  throw new ServiceError(
    400,
    "expired",
    "A entrada expirou. Comece novamente pelo aplicativo.",
  );
};
const utf = new TextEncoder();
async function keyFor(code) {
  return crypto.subtle.importKey(
    "raw",
    utf.encode(code.slice(0, 32)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
export async function exchangeAndroid(env, body, issue) {
  let { code, credential, challenge, verifier } = body || {};
  if (issue) {
    if (
      !valid(challenge) ||
      typeof credential !== "string" ||
      credential.length > 10000
    )
      reject();
    const identity = await googleIdentity(
      credential,
      env.GOOGLE_CLIENT_ID,
      challenge,
    );
    if (identity.issuedAt * 1000 < Date.now() - 300000) reject();
    code = random();
  } else {
    if (!valid(code) || !valid(verifier)) reject();
    challenge = await digest(verifier);
  }
  const id = await digest(code);
  const stub = env.ACCOUNTS.get(
    env.ACCOUNTS.idFromName("android-login:" + id[0]),
  );
  const key = await keyFor(code);
  const sealed = async () => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: utf.encode(challenge) },
      key,
      utf.encode(credential),
    );
    return btoa(String.fromCharCode(...iv, ...new Uint8Array(ciphertext)));
  };
  const res = await stub.fetch("https://account.internal/android-ticket", {
    method: "POST",
    body: JSON.stringify({
      id,
      challenge,
      payload: issue ? await sealed() : null,
    }),
  });
  if (!res.ok) reject();
  if (issue) return Response.json({ code });
  const bytes = Uint8Array.from(atob(await res.text()), (s) => s.charCodeAt(0));
  try {
    const decoded = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: bytes.slice(0, 12),
        additionalData: utf.encode(challenge),
      },
      key,
      bytes.slice(12),
    );
    return Response.json({ credential: new TextDecoder().decode(decoded) });
  } catch {
    reject();
  }
}
export function sweepTickets(sql) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, challenge TEXT, payload TEXT, expires INTEGER)",
  );
  sql.exec("DELETE FROM tickets WHERE expires<=?", Date.now());
  return sql.exec("SELECT min(expires) AS next FROM tickets").toArray()[0].next;
}
export async function androidTicket(storage, { id, challenge, payload }) {
  const sql = storage.sql;
  const next = sweepTickets(sql);
  if (payload) {
    const expiry = Date.now() + 90000;
    if (!next) await storage.setAlarm(expiry + 1000);
    sql.exec(
      "INSERT INTO tickets VALUES(?,?,?,?)",
      id,
      challenge,
      payload,
      expiry,
    );
    return new Response(null, { status: 204 });
  }
  // Atomic consumption. A failed verifier cannot discard someone else's login.
  const hit = sql
    .exec(
      "DELETE FROM tickets WHERE id=? AND challenge=? AND expires>? RETURNING payload",
      id,
      challenge,
      Date.now(),
    )
    .toArray()[0];
  return hit ? new Response(hit.payload) : new Response(null, { status: 400 });
}
