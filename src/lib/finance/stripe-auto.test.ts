import { describe, expect, it } from "vitest";
import { classifyReceipt, planReceipt, replayBalanceSummary, type ReceiptContext } from "./stripe-auto";
import type { CategoryRule } from "./categorize";

const cutoffAt = new Date("2026-11-09T23:00:00Z"); // 10 Nov 2026 00:00 Europe/Copenhagen
const rule = (category: "donation" | "coaching", account: string, approved = true, active = true): CategoryRule =>
  ({ id: category, name: category, priority: 10, match_type: "metadata", match_key: "kind", match_value: category,
    category, account_code: account, environment: null, active, approved_at: approved ? "2026-11-30" : null } as any);
const rules = [rule("donation", "4100"), rule("coaching", "4300")];

// Real Live data (read-only snapshot)
const donationBt = { id: "txn_3UfosJCrPDla0FjN10F2qO1c", amount: 15000, fee: 405, net: 14595, currency: "dkk", created: 1795646476, reporting_category: "charge", type: "charge" };
const donationCtx: ReceiptContext = {
  environment: "live", metadata: { kind: "donation", amount_dkk: "150" }, description: "Donation til LMU Danmark",
  paymentIntentId: "pi_3UfosJCrPDla0FjN1CF7Mfjv", checkoutSessionId: "cs_live_don", chargeId: "ch_don",
  donations: [{ id: "8fd4", source: "donation", stripe_payment_intent_id: "pi_3UfosJCrPDla0FjN1CF7Mfjv", stripe_session_id: "cs_live_don" }],
  booking: null,
};
const coachingBt = { id: "txn_3UewvgCrPDla0FjN1JxZuiDB", amount: 5000, fee: 255, net: 4745, currency: "dkk", created: 1795439109, reporting_category: "charge", type: "charge" };
const coachingCtx: ReceiptContext = {
  environment: "live", metadata: { kind: "coaching", booking_id: "14fa104a-8295-43c8-8a89-a6c157521888" }, description: "Coaching-session (60 min)",
  paymentIntentId: "pi_3UewvgCrPDla0FjN1euiLIl3", checkoutSessionId: "cs_live_coach", chargeId: "ch_coach",
  donations: [{ id: "b835", source: "coaching", stripe_payment_intent_id: "pi_3UewvgCrPDla0FjN1euiLIl3", stripe_session_id: "cs_live_coach" }],
  booking: { id: "14fa104a-8295-43c8-8a89-a6c157521888", status: "confirmed", stripe_payment_intent_id: "pi_3UewvgCrPDla0FjN1euiLIl3", stripe_session_id: "cs_live_coach" },
};
const opts = { cutoffAt, rules, account: "default" };

describe("automatic Stripe receipts", () => {
  it("25 Nov donation 150 / 4.05 / 145.95 → 1010 net, 6400 fee, 4100 gross", () => {
    const p = planReceipt(donationBt, donationCtx, opts);
    expect(p.kind).toBe("receipt");
    if (p.kind !== "receipt") return;
    expect(p.lines).toEqual([
      { account: "1010", debit: 14595, credit: 0, memo: "Donation netto" },
      { account: "6400", debit: 405, credit: 0, memo: "Stripe-gebyr" },
      { account: "4100", debit: 0, credit: 15000, memo: "Donation brutto" },
    ]);
    expect(p.date).toBe("2026-11-25");
    expect(p.evidence).toMatchObject({ balance_transaction: donationBt.id, gross_minor: 15000, fee_minor: 405, net_minor: 14595, currency: "DKK", category: "donation" });
  });

  it("23 Nov coaching 50 / 2.55 / 47.45 is coaching despite the supporter mirror", () => {
    const p = planReceipt(coachingBt, coachingCtx, opts);
    expect(p.kind).toBe("receipt");
    if (p.kind !== "receipt") return;
    expect(p.category).toBe("coaching");
    expect(p.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["1010", 4745, 0], ["6400", 255, 0], ["4300", 0, 5000]]);
  });

  it("both receipts bring Stripe 1010 from 1.374,74 to 1.568,14 kr.", () => {
    const nets = [planReceipt(donationBt, donationCtx, opts), planReceipt(coachingBt, coachingCtx, opts)]
      .map((p) => (p.kind === "receipt" ? p.lines.find((l) => l.account === "1010")!.debit : 0));
    expect(137474 + nets[0] + nets[1]).toBe(156814);
  });

  it("never books anything before the cutoff", () => {
    expect(planReceipt({ ...donationBt, created: Math.floor(cutoffAt.getTime() / 1000) - 1 }, donationCtx, opts).kind).toBe("historical");
    expect(planReceipt({ ...donationBt, created: Math.floor(cutoffAt.getTime() / 1000) }, donationCtx, opts).kind).toBe("receipt");
  });

  it("leaves refunds, payouts and fees to the existing paths", () => {
    expect(planReceipt({ ...donationBt, reporting_category: "refund", amount: -15000, net: -15000, fee: 0 }, donationCtx, opts).kind).toBe("skip");
    expect(planReceipt({ ...donationBt, reporting_category: "payout", amount: -15000, net: -15000, fee: 0 }, donationCtx, opts).kind).toBe("skip");
  });

  it("sends conflicts and missing records to review instead of guessing", () => {
    expect(classifyReceipt({ ...coachingCtx, booking: null }).status).toBe("review");
    expect(classifyReceipt({ ...coachingCtx, donations: [{ ...coachingCtx.donations[0], source: "donation" }] }).status).toBe("review");
    expect(classifyReceipt({ ...donationCtx, donations: [] }).status).toBe("review");
    expect(classifyReceipt({ ...donationCtx, metadata: { kind: "membership" } }).status).toBe("review");
    expect(classifyReceipt({ ...donationCtx, metadata: {}, description: "Støtte" }).status).toBe("review");
  });

  it("legacy description works only when exact and backed by one linked record", () => {
    expect(classifyReceipt({ ...donationCtx, metadata: {} })).toMatchObject({ status: "matched", category: "donation" });
    expect(classifyReceipt({ ...donationCtx, metadata: {}, description: "Donation til LMU Danmark " }).status).toBe("review");
  });

  it("ignores the amount: same amount, different records give different categories", () => {
    const sameAmount = { ...coachingBt, amount: 15000, fee: 405, net: 14595 };
    const p = planReceipt(sameAmount, coachingCtx, opts);
    expect(p.kind === "receipt" && p.category).toBe("coaching");
  });

  it("uses no unapproved or inactive rule", () => {
    const p = planReceipt(donationBt, donationCtx, { ...opts, rules: [rule("donation", "4100", false), rule("donation", "4100", true, false)] });
    expect(p.kind === "receipt" && p.rule).toBe(null);
  });

  it("rejects inconsistent gross/fee/net and foreign currency", () => {
    expect(planReceipt({ ...donationBt, net: 14596 }, donationCtx, opts).kind).toBe("review");
    expect(planReceipt({ ...donationBt, currency: "eur" }, donationCtx, opts).kind).toBe("review");
  });
});

describe("replayBalanceSummary", () => {
  it("dry run projects 1.374,74 + 193,40 = 1.568,14 kr.", () => {
    expect(replayBalanceSummary(true, 137474, 19340)).toEqual({ posted1010: 137474, projected1010: 156814 });
  });
  it("real replay shows the actual posted balance, never adds net again", () => {
    expect(replayBalanceSummary(false, 156814, 19340)).toEqual({ posted1010: 156814, projected1010: null });
  });
});

describe("verified membership receipts", () => {
  const ctx: ReceiptContext = { ...donationCtx, donations: [], metadata: { kind: "membership", membership_order_id: "order-1", userId: "driver-1" },
    membership: { id: "order-1", user_id: "driver-1", environment: "live", status: "paid", paid_at: "2026-11-29", stripe_payment_intent_id: donationCtx.paymentIntentId, stripe_session_id: donationCtx.checkoutSessionId } };
  const membershipRule = { ...rule("donation", "4000"), category: "membership", match_value: "membership" } as CategoryRule;
  it("uses actual gross/fee/net with 4000 income and private evidence identity", () => {
    const p = planReceipt(donationBt, ctx, { ...opts, rules: [membershipRule] });
    expect(p.kind).toBe("receipt");
    if (p.kind !== "receipt") throw new Error("Missing plan");
    expect(p.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["1010", 14595, 0], ["6400", 405, 0], ["4000", 0, 15000]]);
    expect(p.evidence["source_ids"]).toMatchObject({ membership_order: "order-1" });
  });
  it("never infers membership from amount or unverified metadata", () => {
    expect(classifyReceipt({ ...ctx, membership: null }).status).toBe("review");
    expect(classifyReceipt({ ...ctx, membership: ctx.membership ? { ...ctx.membership, status: "pending", paid_at: null } : null }).status).toBe("review");
    expect(classifyReceipt({ ...ctx, membership: ctx.membership ? { ...ctx.membership, environment: "sandbox" } : null }).status).toBe("review");
  });
  it("requires an approved 4000 account rule without approving it", () => {
    const p = planReceipt(donationBt, ctx, { ...opts, rules: [] });
    expect(p.kind === "receipt" && p.rule).toBe(null);
    expect(planReceipt(donationBt, ctx, { ...opts, rules: [{ ...membershipRule, account_code: "4100" }] }).kind).toBe("review");
  });
});
