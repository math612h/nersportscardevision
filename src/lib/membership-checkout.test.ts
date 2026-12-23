import { describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { membershipCheckoutKey, openMembershipSession, type MembershipStripe } from "./membership-checkout.server";

const orderId = "d4a2b766-4c39-4ed5-8974-c53d6d16b592";
const base = { mode: "payment", customer: "cus_1", metadata: { membership_order_id: orderId } } as Stripe.Checkout.SessionCreateParams;
const withFlag = { ...base, managed_payments: { enabled: false } } as unknown as Stripe.Checkout.SessionCreateParams;
const sess = (id: string, status: string, order = orderId) =>
  ({ id, status, client_secret: `${id}_secret`, metadata: { membership_order_id: order } }) as unknown as Stripe.Checkout.Session;

function fake(existing: Stripe.Checkout.Session[]) {
  const keys: string[] = [];
  const byKey = new Map<string, Stripe.Checkout.Session>();
  const stripe: MembershipStripe = { checkout: { sessions: {
    list: async () => ({ data: existing }),
    retrieve: async (id) => existing.find((s) => s.id === id)!,
    create: async (_params, { idempotencyKey }) => {
      keys.push(idempotencyKey);
      if (!byKey.has(idempotencyKey)) byKey.set(idempotencyKey, sess(`cs_new_${byKey.size + 1}`, "open"));
      return byKey.get(idempotencyKey)!;
    },
  } } };
  return { stripe, keys };
}
const input = (params: Stripe.Checkout.SessionCreateParams) => ({ orderId, orderCreatedAt: "2026-12-23T19:39:35Z", customerId: "cus_1", params });

describe("membership checkout retry after changed parameters", () => {
  it("keeps one stable key for the same parameters, regardless of property order", async () => {
    const a = await membershipCheckoutKey(orderId, { mode: "payment", customer: "cus_1" });
    const b = await membershipCheckoutKey(orderId, { customer: "cus_1", mode: "payment" });
    expect(a).toBe(b);
    expect(a.startsWith(`membership-${orderId}-`)).toBe(true);
  });
  it("uses a different key once managed_payments is added, and never the old bare key", async () => {
    const before = await membershipCheckoutKey(orderId, base);
    const after = await membershipCheckoutKey(orderId, withFlag);
    expect(after).not.toBe(before);
    expect(after).not.toBe(`membership-${orderId}`);
    expect(await membershipCheckoutKey("other-order", withFlag)).not.toBe(after);
  });
  it("creates once when Stripe holds no session, and repeated or concurrent retries share that session", async () => {
    const { stripe, keys } = fake([]);
    const [one, two] = await Promise.all([openMembershipSession(stripe, input(withFlag)), openMembershipSession(stripe, input(withFlag))]);
    expect(one.reused).toBe(false);
    expect(one.session.id).toBe(two.session.id);
    expect(new Set(keys).size).toBe(1);
  });
  it("reuses an open session for the order instead of creating a second one", async () => {
    const { stripe, keys } = fake([sess("cs_other", "open", "another-order"), sess("cs_open", "open")]);
    const result = await openMembershipSession(stripe, input(withFlag));
    expect(result).toMatchObject({ reused: true, session: { id: "cs_open" } });
    expect(keys).toEqual([]);
  });
  it("never creates a new session when the order already has a completed one", async () => {
    const { stripe, keys } = fake([sess("cs_open", "open"), sess("cs_paid", "complete")]);
    const result = await openMembershipSession(stripe, input(withFlag));
    expect(result).toMatchObject({ reused: true, session: { id: "cs_paid", status: "complete" } });
    expect(keys).toEqual([]);
  });
  it("ignores expired and unrelated sessions and then creates with the fingerprinted key", async () => {
    const { stripe, keys } = fake([sess("cs_old", "expired"), sess("cs_other", "open", "another-order")]);
    const result = await openMembershipSession(stripe, input(withFlag));
    expect(result.reused).toBe(false);
    expect(keys).toEqual([await membershipCheckoutKey(orderId, withFlag)]);
  });
});
