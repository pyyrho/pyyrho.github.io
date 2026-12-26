import { digest } from "./identity.js";
import { ServiceError } from "./billing.js";
import { plans } from "../js/plan-catalog.js";

// This fingerprint is an identifier, never a credential. The public Worker verifies
// the Google signature, audience, issuer and email before forwarding the identity.
// The account's separate email/password, guest and legacy namespaces cannot opt in.
const defaultOwner =
  "afeaa95bf9008fadd380623d43fe56c9a3ce6358b25a666df17b43338f79eeba";
export async function verifiedOwner(sql, env, request) {
  if (!request.headers.has("X-Session")) return false;
  const profile = sql
    .exec("SELECT email,verifier FROM profile WHERE singleton=1")
    .toArray()[0];
  if (!profile?.email) return false;
  if (
    // Passwordless e-mail sessions are never proof of Google sign-in.
    !sql
      .exec(
        "SELECT 1 FROM google_sessions WHERE hash=?",
        await digest(request.headers.get("X-Session")),
      )
      .toArray().length
  )
    return false;
  const row = sql
    .exec("SELECT email FROM google_proof WHERE singleton=1")
    .toArray()[0];
  if (!row || row.email !== profile.email) return false;
  const email = row.email.toLowerCase().trim();
  if (!/^[^@\s]+@gmail\.com$/.test(email)) return false;
  const fingerprint = await digest("revolutx:owner:v1:" + email);
  return fingerprint === (env.REVOLUTX_OWNER_DIGEST ?? defaultOwner);
}

export async function ownerMembership(storage, isOwner, request) {
  const path = new URL(request.url).pathname;
  if (path === "/api/owner-plan") {
    if (!isOwner)
      throw new ServiceError(
        403,
        "forbidden",
        "Recurso disponível apenas para o proprietário.",
      );
    const data = await request.json().catch(() => null);
    if (typeof data?.tier !== "string" || !Object.hasOwn(plans, data.tier))
      throw new ServiceError(400, "invalid", "Escolha um plano válido.");
    await storage.put("ownerTier", data.tier);
    return Response.json({ tier: data.tier });
  }
  if (!isOwner) return null;
  if (path === "/api/checkout")
    throw new ServiceError(
      409,
      "owner",
      "Escolha o plano para testar sem assinatura.",
    );
  const tier = await storage.get("ownerTier");
  return { owner: true, tier: Object.hasOwn(plans, tier) ? tier : "apex" };
}
