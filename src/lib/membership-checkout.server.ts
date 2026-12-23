import type Stripe from "stripe";

// Only the Stripe calls the retry path needs, so the recovery rules can be tested without Stripe.
export type MembershipStripe = {
  checkout: { sessions: {
    list(params: Stripe.Checkout.SessionListParams): Promise<{ data: Stripe.Checkout.Session[] }>;
    retrieve(id: string): Promise<Stripe.Checkout.Session>;
    create(params: Stripe.Checkout.SessionCreateParams, options: { idempotencyKey: string }): Promise<Stripe.Checkout.Session>;
  } };
};

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).filter((k) => record[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(record[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

// Stripe rejects a reused key when the parameters differ. The key is therefore the order
// plus a fingerprint of the exact parameters: identical retries and concurrent requests
// still collapse into one session, while a changed parameter set gets its own stable key.
export async function membershipCheckoutKey(orderId: string, params: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(params)));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `membership-${orderId}-${hex.slice(0, 32)}`;
}

// Sessions Stripe already holds for this order, whatever key created them.
// A completed one wins over an open one; expired sessions cannot be paid and are ignored.
export async function findMembershipSession(stripe: MembershipStripe, customerId: string, orderId: string, orderCreatedAt: string) {
  const created = Math.floor(new Date(orderCreatedAt).getTime() / 1000) - 300;
  const { data } = await stripe.checkout.sessions.list({ customer: customerId, created: { gte: created }, limit: 100 });
  const mine = data.filter((s) => s.metadata?.["membership_order_id"] === orderId);
  const found = mine.find((s) => s.status === "complete") ?? mine.find((s) => s.status === "open");
  return found ? stripe.checkout.sessions.retrieve(found.id) : null;
}

// A new session is created only after Stripe confirms no payable or paid session exists for the order.
export async function openMembershipSession(stripe: MembershipStripe, input: {
  orderId: string; orderCreatedAt: string; customerId: string; params: Stripe.Checkout.SessionCreateParams;
}): Promise<{ session: Stripe.Checkout.Session; reused: boolean }> {
  const existing = await findMembershipSession(stripe, input.customerId, input.orderId, input.orderCreatedAt);
  if (existing) return { session: existing, reused: true };
  const session = await stripe.checkout.sessions.create(input.params, { idempotencyKey: await membershipCheckoutKey(input.orderId, input.params) });
  return { session, reused: false };
}
