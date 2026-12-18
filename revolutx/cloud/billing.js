import { credential } from "./providers.js";
import { plans, isPaid } from "../js/plan-catalog.js";

export class ServiceError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const unavailable = () =>
  new ServiceError(
    503,
    "billing_unavailable",
    "A cobrança está temporariamente indisponível. Tente novamente em instantes.",
  );
function paymentLink(raw, host) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw unavailable();
  }
  if (url.origin !== "https://" + host || url.username || url.password)
    throw unavailable();
  return url.href;
}
function stripeMode(env) {
  return env.STRIPE_MODE === "test" ? "test" : "live";
}
function validKey(env) {
  return new RegExp("^(sk|rk)_" + stripeMode(env) + "_").test(
    env.STRIPE_SECRET_KEY || "",
  );
}
function priceId(env, tier) {
  return tier === "apex" ? env.STRIPE_APEX_PRICE_ID : env.STRIPE_PRICE_ID;
}
export const canBill = (env, tier = "prisma") =>
  Boolean(
    isPaid(tier) &&
    validKey(env) &&
    priceId(env, tier) &&
    env.STRIPE_PRICE_ID !== env.STRIPE_APEX_PRICE_ID &&
    credential(env, tier === "apex" ? "gemini" : "groq") &&
    env.APP_URL,
  );

async function stripe(env, path, params = {}, key = "") {
  if (!validKey(env)) throw unavailable();
  const fields = new URLSearchParams(params);
  const post = Boolean(key);
  const res = await fetch(
    "https://api.stripe.com/v1/" +
      path +
      (!post && fields.size ? "?" + fields : ""),
    {
      method: post ? "POST" : "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(7000),
      headers: {
        Authorization: "Bearer " + env.STRIPE_SECRET_KEY,
        "Stripe-Version": "2024-06-20",
        ...(post
          ? {
              "Content-Type": "application/x-www-form-urlencoded",
              "Idempotency-Key": key,
            }
          : {}),
      },
      body: post ? fields : undefined,
    },
  );
  if (!res.ok) throw unavailable();
  return res.json();
}
function matchesPrice(price, env, tier) {
  return (
    isPaid(tier) &&
    price?.id &&
    price.id === priceId(env, tier) &&
    price.currency === "brl" &&
    price.unit_amount === plans[tier].monthly &&
    price.recurring?.interval === "month" &&
    price.recurring.interval_count === 1 &&
    price.recurring.usage_type === "licensed"
  );
}
export class Billing {
  constructor(storage, env, owner) {
    this.storage = storage;
    this.env = env;
    this.owner = owner;
    this.customerKey = "stripeCustomer:" + stripeMode(env);
    this.attemptKey = "stripeAttempt:" + stripeMode(env);
    this.queue = Promise.resolve();
  }
  async closePending() {
    const attempt = await this.storage.get(this.attemptKey);
    if (!attempt) return;
    if (!attempt.session)
      throw new ServiceError(
        409,
        "pending",
        "Finalize a verificação do pagamento antes de continuar.",
      );
    const path = "checkout/sessions/" + encodeURIComponent(attempt.session);
    const prior = await stripe(this.env, path);
    if (prior.status === "open") {
      const closed = await stripe(
        this.env,
        path + "/expire",
        {},
        "rx:expire:" + attempt.key,
      );
      if (closed.status !== "expired") throw unavailable();
    } else if (prior.status === "complete") {
      const sub =
        prior.subscription &&
        (await stripe(
          this.env,
          "subscriptions/" + encodeURIComponent(prior.subscription),
        ));
      if (!sub || !["canceled", "incomplete_expired"].includes(sub.status))
        throw new ServiceError(
          409,
          "manage",
          "Gerencie sua assinatura antes de continuar.",
        );
    } else if (prior.status !== "expired") throw unavailable();
  }
  async membership() {
    const customer = await this.storage.get(this.customerKey);
    if (!customer) return { tier: "essential", customer: null };
    const env = this.env;
    if (
      (!env.STRIPE_PRICE_ID && !env.STRIPE_APEX_PRICE_ID) ||
      !env.STRIPE_SECRET_KEY
    )
      throw unavailable();
    const result = await stripe(env, "subscriptions", {
      customer,
      status: "all",
      limit: "100",
      "expand[]": "data.latest_invoice",
    });
    let existing = false;
    for (const sub of result.data) {
      if (
        sub.customer !== customer ||
        sub.metadata?.revolutx_owner !== this.owner ||
        ["canceled", "incomplete_expired"].includes(sub.status)
      )
        continue;
      existing = true;
      const invoice = sub.latest_invoice,
        item = sub.items.data[0];
      const tier =
        item?.price?.id === env.STRIPE_APEX_PRICE_ID ? "apex" : "prisma";
      const eligible =
        sub.status === "active" &&
        sub.items.data.length === 1 &&
        item.quantity === 1 &&
        matchesPrice(item.price, env, tier) &&
        sub.current_period_end > Date.now() / 1000 &&
        invoice?.status === "paid" &&
        invoice.customer === customer &&
        invoice.subscription === sub.id &&
        invoice.currency === "brl" &&
        invoice.amount_paid >= plans[tier].monthly &&
        invoice.charge;
      if (eligible) {
        const charge = await stripe(
          env,
          "charges/" + encodeURIComponent(invoice.charge),
        );
        if (
          charge.id === invoice.charge &&
          charge.livemode === (stripeMode(env) === "live") &&
          charge.status === "succeeded" &&
          charge.paid === true &&
          charge.captured === true &&
          charge.refunded === false &&
          charge.disputed === false &&
          charge.currency === "brl" &&
          Number.isSafeInteger(charge.amount_captured) &&
          charge.amount_captured >= plans[tier].monthly &&
          (charge.invoice == null || charge.invoice === invoice.id) &&
          charge.amount_refunded === 0 &&
          charge.customer === customer
        ) {
          return {
            tier,
            customer,
            existing: true,
            paidThrough: sub.current_period_end * 1000,
            ending: Boolean(sub.cancel_at_period_end || sub.cancel_at),
          };
        }
      }
    }
    if (result.has_more) throw unavailable();
    return { tier: "essential", customer, existing };
  }
  async checkout(tier = "prisma") {
    // Serialize creation within the account and persist the attempt before calling Stripe.
    const next = this.queue.then(() => this.openCheckout(tier));
    this.queue = next.catch(() => {});
    return next;
  }
  async openCheckout(tier) {
    const env = this.env;
    if (!canBill(env, tier)) throw unavailable();
    const membership = await this.membership();
    if (membership.existing)
      throw new ServiceError(
        409,
        "manage",
        "Sua conta já tem uma assinatura. Abra o gerenciamento para consultar o pagamento.",
      );
    const price = await stripe(
      env,
      "prices/" + encodeURIComponent(priceId(env, tier)),
    );
    if (!price.active || !matchesPrice(price, env, tier)) throw unavailable();
    let customer = membership.customer;
    if (!customer) {
      const created = await stripe(
        env,
        "customers",
        { "metadata[revolutx_owner]": this.owner },
        "rx:customer:" + this.owner,
      );
      customer = created.id;
      await this.storage.put(this.customerKey, customer);
    }
    let attempt = await this.storage.get(this.attemptKey);
    if (attempt?.session) {
      const prior = await stripe(
        env,
        "checkout/sessions/" + encodeURIComponent(attempt.session),
      );
      if (prior.status === "open" && prior.url) {
        if (
          (attempt.tier || "prisma") === tier &&
          (!attempt.price || attempt.price === price.id)
        )
          return { url: paymentLink(prior.url, "checkout.stripe.com") };
        // A second live checkout could produce two subscriptions.
        const expired = await stripe(
          env,
          "checkout/sessions/" +
            encodeURIComponent(attempt.session) +
            "/expire",
          {},
          "rx:expire:" + attempt.key,
        );
        if (expired.status !== "expired") throw unavailable();
      }
      if (prior.status === "complete") {
        const subscription =
          prior.subscription &&
          (await stripe(
            env,
            "subscriptions/" + encodeURIComponent(prior.subscription),
          ));
        if (
          !subscription ||
          !["canceled", "incomplete_expired"].includes(subscription.status)
        )
          throw new ServiceError(
            409,
            "pending",
            "Seu pagamento está sendo conferido. Atualize o plano ou consulte o portal.",
          );
      }
      attempt = null;
    }
    if (
      attempt &&
      ((attempt.tier || "prisma") !== tier ||
        (attempt.price && attempt.price !== price.id))
    )
      throw new ServiceError(
        409,
        "pending",
        "Abra novamente o pagamento do " +
          plans[attempt.tier || "prisma"].name +
          " para verificar a tentativa interrompida antes de mudar de plano.",
      );
    if (!attempt) {
      attempt = {
        key: crypto.randomUUID(),
        at: Date.now(),
        tier,
        price: price.id,
      };
      await this.storage.put(this.attemptKey, attempt);
    }
    const session = await stripe(
      env,
      "checkout/sessions",
      {
        mode: "subscription",
        customer,
        client_reference_id: this.owner,
        "payment_method_types[0]": "card",
        "line_items[0][price]": price.id,
        "line_items[0][quantity]": "1",
        "subscription_data[metadata][revolutx_owner]": this.owner,
        success_url: env.APP_URL + "#planos/retorno",
        cancel_url: env.APP_URL + "#planos",
      },
      "rx:checkout:" + attempt.key,
    );
    await this.storage.put(this.attemptKey, {
      ...attempt,
      session: session.id,
    });
    return { url: paymentLink(session.url, "checkout.stripe.com") };
  }
  async portal() {
    const customer = await this.storage.get(this.customerKey);
    if (!customer || !this.env.APP_URL)
      throw new ServiceError(
        409,
        "no_customer",
        "Sua conta ainda não iniciou uma assinatura.",
      );
    const result = await stripe(
      this.env,
      "billing_portal/sessions",
      { customer, return_url: this.env.APP_URL + "#planos/retorno" },
      "rx:portal:" + crypto.randomUUID(),
    );
    return { url: paymentLink(result.url, "billing.stripe.com") };
  }
}

// Read-only diagnostics. Never return product IDs, customer records, keys or provider errors.
export async function checkPrices(env) {
  const result = {};
  async function check(tier) {
    if (!canBill(env, tier)) return false;
    try {
      const price = await stripe(
        env,
        "prices/" + encodeURIComponent(priceId(env, tier)),
      );
      return (
        price.active === true &&
        price.livemode === (stripeMode(env) === "live") &&
        !!matchesPrice(price, env, tier)
      );
    } catch {
      return false;
    }
  }
  async function portal() {
    if (!validKey(env)) return "unknown";
    try {
      const reply = await stripe(env, "billing_portal/configurations", {
        is_default: "true",
        limit: "1",
      });
      const config = reply.data?.[0],
        features = config?.features;
      if (
        !config?.active ||
        !config?.is_default ||
        config.livemode !== (stripeMode(env) === "live")
      )
        return "not_ready";
      return features?.subscription_cancel?.enabled &&
        features.subscription_cancel.mode === "at_period_end" &&
        features?.payment_method_update?.enabled &&
        !features?.subscription_update?.enabled
        ? "ready"
        : "review";
    } catch {
      return "unknown";
    }
  }
  [result.prisma, result.apex, result.portal] = await Promise.all([
    check("prisma"),
    check("apex"),
    portal(),
  ]);
  return result;
}
