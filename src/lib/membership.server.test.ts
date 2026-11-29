import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  order: { id: "order", user_id: "driver", environment: "live", stripe_account_id: "acct", amount_minor: 15000, currency: "dkk", stripe_session_id: "cs_live_fixture", stripe_payment_intent_id: "pi_fixture", paid_at: null as string | null, status: "pending" },
  retrieve: vi.fn(), payment: vi.fn(), account: vi.fn(), rpc: vi.fn(), from: vi.fn(), updates: [] as Record<string, unknown>[],
}));
vi.mock("./stripe.server", () => ({ createStripeClient: () => ({ checkout: { sessions: { retrieve: mocks.retrieve } }, paymentIntents: { retrieve: mocks.payment }, accounts: { retrieveCurrent: mocks.account } }) }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }));
import { handleMembershipWebhook, reconcileMembershipSession } from "./membership.server";

beforeEach(() => {
  vi.clearAllMocks(); mocks.updates.length = 0; mocks.order.status = "pending"; mocks.order.paid_at = null;
  mocks.retrieve.mockResolvedValue({ id: "cs_live_fixture", mode: "payment", livemode: true, currency: "dkk", amount_total: 15000, payment_status: "paid", status: "complete", payment_intent: "pi_fixture", metadata: { kind: "membership", membership_order_id: "order", userId: "driver" } });
  mocks.payment.mockResolvedValue({ status: "succeeded", amount_received: 15000, currency: "dkk", livemode: true, metadata: { membership_order_id: "order", userId: "driver" }, latest_charge: { amount_refunded: 0 } });
  mocks.account.mockResolvedValue({ id: "acct" });
  mocks.rpc.mockImplementation(async () => {
    const status = mocks.order.status === "refunded" ? "refunded" : mocks.order.status === "paid" ? "already_paid" : "paid";
    if (status === "paid") mocks.order.status = "paid";
    return { data: { status }, error: null };
  });
  mocks.from.mockImplementation(() => {
    const chain: any = {
      select: () => chain, eq: () => chain,
      maybeSingle: async () => ({ data: mocks.order, error: null }),
      update: (patch: Record<string, unknown>) => { mocks.updates.push(patch); return chain; },
      then: (resolve: (value: unknown) => void) => resolve({ data: null, error: null }),
    };
    return chain;
  });
});

describe("verified membership checkout settlement boundary", () => {
  it("a verified paid webhook activates without enrolling", async () => {
    expect(await handleMembershipWebhook("checkout.session.completed", { id: "cs_live_fixture", metadata: { kind: "membership" } }, "live")).toBe("paid");
    expect(mocks.rpc).toHaveBeenCalledWith("membership_settle", expect.objectContaining({ _amount: 15000, _user: "driver", _account: "acct", _env: "live" }));
    expect(mocks.from.mock.calls.every(([table]) => table === "membership_orders")).toBe(true);
  });
  it("return/recovery checks cannot activate a pending order outside a paid webhook", async () => {
    expect(await reconcileMembershipSession("cs_live_fixture", "live", "driver")).toBe("pending");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("completed but delayed/unpaid checkout stays pending", async () => {
    const s = await mocks.retrieve(); mocks.retrieve.mockResolvedValue({ ...s, payment_status: "unpaid" });
    expect(await handleMembershipWebhook("checkout.session.completed", { id: "cs_live_fixture", metadata: { kind: "membership" } }, "live")).toBe("pending");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("delayed success and duplicate verified delivery use the idempotent SQL activation", async () => {
    const event = { id: "cs_live_fixture", metadata: { kind: "membership" } };
    await handleMembershipWebhook("checkout.session.async_payment_succeeded", event, "live");
    await handleMembershipWebhook("checkout.session.completed", event, "live");
    expect(mocks.order.status).toBe("paid"); expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
  it("rejects another user's return before calling Stripe", async () => {
    await expect(reconcileMembershipSession("cs_live_fixture", "live", "other")).rejects.toThrow("anden bruger");
    expect(mocks.retrieve).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("rejects mismatched account/mode without activation", async () => {
    mocks.account.mockResolvedValue({ id: "other" });
    await expect(reconcileMembershipSession("cs_live_fixture", "live")).rejects.toThrow("stemmer ikke");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("records expiry without activating", async () => {
    const s = await mocks.retrieve(); mocks.retrieve.mockResolvedValue({ ...s, payment_status: "unpaid", status: "expired" });
    expect(await reconcileMembershipSession("cs_live_fixture", "live")).toBe("expired");
    expect(mocks.updates).toContainEqual({ status: "expired" }); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("revokes entitlement for verified refunds, including partial refunds", async () => {
    const pi = await mocks.payment(); mocks.payment.mockResolvedValue({ ...pi, latest_charge: { amount_refunded: 5000 } });
    expect(await reconcileMembershipSession("cs_live_fixture", "live")).toBe("refunded");
    expect(mocks.updates[0]).toMatchObject({ status: "refunded", refunded_minor: 5000 }); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("does not intercept donation/coaching completion", async () => {
    await handleMembershipWebhook("checkout.session.completed", { id: "donation", metadata: { kind: "donation" } }, "live");
    await handleMembershipWebhook("checkout.session.completed", { id: "coaching", metadata: { kind: "coaching" } }, "live");
    expect(mocks.retrieve).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled();
  });
});