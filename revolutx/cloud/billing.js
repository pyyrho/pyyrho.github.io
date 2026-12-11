import { credential } from "./providers.js";
import { monthlyCentavos } from "../js/plan-catalog.js";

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
function stripeMode(env) {
  return env.STRIPE_MODE === "test" ? "test" : "live";
}
function validKey(env) {
  return new RegExp("^(sk|rk)_" + stripeMode(env) + "_").test(
    env.STRIPE_SECRET_KEY || "",
  );
}
export const canBill = (env) =>
  Boolean(
    validKey(env) &&
      env.STRIPE_PRICE_ID &&
      credential(env, "groq") &&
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
function matchesPrice(price, env) {
  return (
    price?.id === env.STRIPE_PRICE_ID &&
    price.currency === "brl" &&
    price.unit_amount === monthlyCentavos &&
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
  async membership() {
    const customer = await this.storage.get(this.customerKey);
    if (!customer) return { tier: "essential", customer: null };
    const env = this.env;
    if (!env.STRIPE_PRICE_ID || !env.STRIPE_SECRET_KEY) throw unavailable();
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
      const eligible =
        sub.status === "active" &&
        sub.items.data.length === 1 &&
        item.quantity === 1 &&
        matchesPrice(item.price, env) &&
        sub.current_period_end > Date.now() / 1000 &&
        invoice?.status === "paid" &&
        invoice.customer === customer &&
        invoice.subscription === sub.id &&
        invoice.currency === "brl" &&
        invoice.amount_paid >= monthlyCentavos &&
        invoice.charge;
      if (eligible) {
        const charge = await stripe(
          env,
          "charges/" + encodeURIComponent(invoice.charge),
        );
        if (
          charge.paid &&
          !charge.disputed &&
          charge.amount_refunded === 0 &&
          charge.customer === customer
        ) {
          return {
            tier: "prisma",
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
  async checkout() {
    // Serialize creation within the account and persist the attempt before calling Stripe.
    const next = this.queue.then(() => this.openCheckout());
    this.queue = next.catch(() => {});
    return next;
  }
  async openCheckout() {
    const env = this.env;
    if (!canBill(env)) throw unavailable();
    const membership = await this.membership();
    if (membership.existing)
      throw new ServiceError(
        409,
        "manage",
        "Sua conta já tem uma assinatura. Abra o gerenciamento para consultar o pagamento.",
      );
    const price = await stripe(
      env,
      "prices/" + encodeURIComponent(env.STRIPE_PRICE_ID),
    );
    if (!price.active || !matchesPrice(price, env)) throw unavailable();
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
      if (prior.status === "open" && prior.url) return { url: prior.url };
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
    if (!attempt) {
      attempt = { key: crypto.randomUUID(), at: Date.now() };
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
    return { url: session.url };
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
    return { url: result.url };
  }
}
