import { describe, expect, it } from "vitest";
import { membershipIsActive, membershipReturnState, membershipSignupAction, verifyMembershipSession } from "./membership";

const order = { id: "order", user_id: "driver", environment: "live", stripe_account_id: "acct_live", amount_minor: 15000, currency: "dkk", stripe_session_id: "cs_live_test" };
const session = { id: "cs_live_test", mode: "payment", livemode: true, amount_total: 15000, currency: "dkk", payment_status: "paid", metadata: { kind: "membership", membership_order_id: "order", userId: "driver" } };

describe("membership registration and return", () => {
  it("leaves ungated registration unchanged for unpaid drivers", () => expect(membershipSignupAction({ gated: false, active: false, available: true })).toBe("signup"));
  it("requires payment for an unpaid driver only in an available gated league", () => expect(membershipSignupAction({ gated: true, active: false, available: true })).toBe("payment"));
  it("restores normal signup for paid drivers without signing them up", () => expect(membershipSignupAction({ gated: true, active: true, available: true })).toBe("signup"));
  it("does not replace a closed signup with payment", () => expect(membershipSignupAction({ gated: true, active: false, available: false })).toBe("signup"));
  it("does not trust unpaid checkout completion", () => expect(verifyMembershipSession(order, { ...session, payment_status: "unpaid" }, "acct_live")).toBe(false));
  it("accepts verified paid one-time checkout", () => expect(verifyMembershipSession(order, session, "acct_live")).toBe(true));
  it.each([
    { ...session, livemode: false }, { ...session, amount_total: 14999 }, { ...session, currency: "eur" },
    { ...session, mode: "subscription" }, { ...session, metadata: { ...session.metadata, userId: "other" } },
    { ...session, metadata: { ...session.metadata, membership_order_id: "other" } }, { ...session, id: "cs_live_other" },
  ])("rejects mismatched payment identity", (s) => expect(() => verifyMembershipSession(order, s, "acct_live")).toThrow());
  it("rejects a different Stripe account", () => expect(() => verifyMembershipSession(order, session, "acct_other")).toThrow());
  it("test payments never unlock live membership", () => {
    const grant = { environment: "sandbox" as const, stripe_account_id: "acct_live", status: "paid", valid_from: "2026-11-29T00:00:00Z", valid_until: "2027-05-29T00:00:00Z" };
    expect(membershipIsActive(grant, "acct_live", Date.parse("2026-11-30"))).toBe(false);
    expect(membershipIsActive({ ...grant, environment: "live" }, "acct_live", Date.parse("2026-11-30"))).toBe(true);
    expect(membershipIsActive({ ...grant, environment: "live", status: "refunded" }, "acct_live", Date.parse("2026-11-30"))).toBe(false);
    expect(membershipIsActive({ ...grant, environment: "live" }, "acct_live", Date.parse("2027-05-29"))).toBe(false);
  });
  it("refreshes entitlement on return, distinguishes pending and expired, never enrolls", () => {
    expect(membershipReturnState(false, "pending")).toBe("pending");
    expect(membershipReturnState(false, "expired")).toBe("retry");
    expect(membershipReturnState(true, "paid")).toBe("ready");
  });
});