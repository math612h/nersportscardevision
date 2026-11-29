import { ACC, CATEGORY_ACCOUNT, type Category } from "./accounts";
import { isBalanced, type Line } from "./ledger";
import type { CategoryRule } from "./categorize";

/** What the database tells us about a payment (all optional; missing data => review). */
export interface ReceiptContext {
  environment: "sandbox" | "live";
  metadata: Record<string, string>;
  description: string | null;
  paymentIntentId: string | null;
  checkoutSessionId: string | null;
  chargeId: string | null;
  /** donations rows linked by payment intent or checkout session */
  donations: { id: string; source: string | null; stripe_payment_intent_id: string | null; stripe_session_id: string | null }[];
  /** coaching booking named by metadata.booking_id, or linked by payment intent (legacy) */
  booking: { id: string; status: string; stripe_payment_intent_id: string | null; stripe_session_id: string | null } | null;
  membership?: { id: string; user_id: string; environment: "sandbox" | "live"; status: string; paid_at: string | null; stripe_payment_intent_id: string | null; stripe_session_id: string | null } | null;
}

export type Classification =
  | { status: "matched"; category: Category; basis: string; sourceIds: Record<string, string> }
  | { status: "review"; reason: string };

const LEGACY_DONATION = "Donation til LMU Danmark";
const LEGACY_COACHING = /^Coaching-session \(\d+ min\)$/;

function linked(row: { stripe_payment_intent_id: string | null; stripe_session_id: string | null }, ctx: ReceiptContext) {
  return (!!ctx.paymentIntentId && row.stripe_payment_intent_id === ctx.paymentIntentId)
    || (!!ctx.checkoutSessionId && row.stripe_session_id === ctx.checkoutSessionId);
}

/**
 * Classify an incoming Stripe payment from authoritative records only. Never looks at the amount.
 * The donations row with source='coaching' is the supporter-tier mirror of a coaching payment, not a donation.
 */
export function classifyReceipt(ctx: ReceiptContext): Classification {
  const kind = ctx.metadata.kind;
  const realDonations = ctx.donations.filter((d) => linked(d, ctx) && d.source !== "coaching");
  const mirrors = ctx.donations.filter((d) => linked(d, ctx) && d.source === "coaching");
  const booking = ctx.booking && linked(ctx.booking, ctx) ? ctx.booking : null;
  const membership = ctx.membership && linked(ctx.membership, ctx) ? ctx.membership : null;
  const ids = (extra: Record<string, string>) => {
    const o: Record<string, string> = { ...extra };
    if (ctx.paymentIntentId) o.payment_intent = ctx.paymentIntentId;
    if (ctx.checkoutSessionId) o.checkout_session = ctx.checkoutSessionId;
    if (ctx.chargeId) o.charge = ctx.chargeId;
    return o;
  };

  if (kind === "membership") {
    if (!membership || !membership.paid_at || !["paid", "refunded"].includes(membership.status) || membership.environment !== ctx.environment
      || membership.id !== ctx.metadata["membership_order_id"] || membership.user_id !== ctx.metadata["userId"]
      || booking || ctx.donations.length) return { status: "review", reason: "Kontingent mangler en entydig, verificeret betalt ordre" };
    return { status: "matched", category: "membership", basis: "Stripe kind=membership + verificeret kontingentordre", sourceIds: ids({ membership_order: membership.id }) };
  }
  if (membership) return { status: "review", reason: "Modstridende kontingentmetadata" };
  if (kind === "coaching") {
    if (!ctx.metadata.booking_id) return { status: "review", reason: "Coaching-betaling uden booking_id i metadata" };
    if (!ctx.booking || ctx.booking.id !== ctx.metadata.booking_id) return { status: "review", reason: "Coaching-bookingen findes ikke" };
    if (!booking) return { status: "review", reason: "Coaching-bookingen er knyttet til en anden betaling" };
    if (realDonations.length) return { status: "review", reason: "Betalingen er både registreret som coaching og donation" };
    return { status: "matched", category: "coaching", basis: "Stripe-metadata kind=coaching + matchende coachingbooking",
      sourceIds: ids({ coaching_booking: booking.id, ...(mirrors[0] ? { supporter_mirror: mirrors[0].id } : {}) }) };
  }
  if (kind === "donation") {
    if (booking || mirrors.length) return { status: "review", reason: "Donationen er også knyttet til en coachingbooking" };
    if (realDonations.length !== 1) return { status: "review", reason: realDonations.length ? "Flere donationsrækker for samme betaling" : "Ingen donationsrække for betalingen" };
    return { status: "matched", category: "donation", basis: "Stripe-metadata kind=donation + matchende donationsrække",
      sourceIds: ids({ donation: realDonations[0].id }) };
  }
  if (kind) return { status: "review", reason: `Betalingstypen "${kind}" bogføres ikke automatisk` };

  // Legacy: exact description AND exactly one authoritative linked record, nothing conflicting.
  if (ctx.description === LEGACY_DONATION && realDonations.length === 1 && !booking && !mirrors.length) {
    return { status: "matched", category: "donation", basis: `Præcis beskrivelse "${LEGACY_DONATION}" + matchende donationsrække`,
      sourceIds: ids({ donation: realDonations[0].id }) };
  }
  if (ctx.description && LEGACY_COACHING.test(ctx.description) && booking && !realDonations.length) {
    return { status: "matched", category: "coaching", basis: `Præcis beskrivelse "${ctx.description}" + matchende coachingbooking`,
      sourceIds: ids({ coaching_booking: booking.id }) };
  }
  return { status: "review", reason: "Kan ikke klassificeres entydigt ud fra Stripe og hjemmesidens registreringer" };
}

export interface ReceiptBt {
  id: string; amount: number; fee: number; net: number; currency: string; created: number;
  reporting_category: string; type: string; status?: string;
}

export type ReceiptPlan =
  | {
      kind: "receipt";
      category: Category;
      rule: CategoryRule | null;
      lines: Line[];
      description: string;
      explanation: string;
      date: string;
      evidence: Record<string, unknown>;
    }
  | { kind: "skip"; reason: string } // not a receipt; existing path handles it
  | { kind: "historical"; reason: string }
  | { kind: "review"; reason: string };

/** Approved, active rule for the category in this environment. Unapproved or inactive rules are ignored. */
export function ruleForCategory(rules: CategoryRule[], category: Category, env: "sandbox" | "live") {
  const ok = rules.filter((r) => r.active && (r as any).approved_at && r.category === category && (!r.environment || r.environment === env));
  const accounts = new Set(ok.map((r) => r.account_code));
  if (accounts.size > 1) return { error: "Flere godkendte regler med forskellige konti" as const };
  return { rule: ok.sort((a, b) => a.priority - b.priority)[0] ?? null };
}

function dkDate(unix: number) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Copenhagen" }).format(new Date(unix * 1000));
}

export function planReceipt(
  bt: ReceiptBt,
  ctx: ReceiptContext,
  opts: { cutoffAt: Date | null; rules: CategoryRule[]; account: string },
): ReceiptPlan {
  if (bt.reporting_category !== "charge" || bt.amount <= 0) return { kind: "skip", reason: "Ikke en indbetaling" };
  if (!opts.cutoffAt) return { kind: "review", reason: "Skæringspunkt er ikke godkendt" };
  if (bt.created * 1000 < opts.cutoffAt.getTime()) return { kind: "historical", reason: "Før skæringspunktet – kun dokumentation" };
  if (bt.currency.toLowerCase() !== "dkk") return { kind: "review", reason: `Valuta ${bt.currency.toUpperCase()} kræver dokumenteret omregning` };
  if (![bt.amount, bt.fee, bt.net].every(Number.isInteger) || bt.net !== bt.amount - bt.fee || bt.fee < 0) {
    return { kind: "review", reason: "Brutto, gebyr og netto stemmer ikke" };
  }
  const c = classifyReceipt(ctx);
  if (c.status === "review") return { kind: "review", reason: c.reason };
  const rr = ruleForCategory(opts.rules, c.category, ctx.environment);
  if ("error" in rr && rr.error) return { kind: "review", reason: rr.error };
  if (c.category === "membership" && rr.rule && rr.rule.account_code !== ACC.membership) return { kind: "review", reason: "Kontingentreglen skal bruge konto 4000" };
  const income = rr.rule?.account_code ?? CATEGORY_ACCOUNT[c.category];
  const label = c.category === "membership" ? "Kontingent" : c.category === "coaching" ? "Coaching" : "Donation";
  const lines: Line[] = [{ account: ACC.stripe, debit: bt.net, credit: 0, memo: `${label} netto` }];
  if (bt.fee > 0) lines.push({ account: ACC.fees, debit: bt.fee, credit: 0, memo: "Stripe-gebyr" });
  lines.push({ account: income, debit: 0, credit: bt.amount, memo: `${label} brutto` });
  if (!isBalanced(lines)) return { kind: "review", reason: "Posteringen balancerer ikke" };
  const date = dkDate(bt.created);
  return {
    kind: "receipt",
    category: c.category,
    rule: rr.rule,
    lines,
    date,
    description: `${label} via Stripe ${bt.id}`,
    explanation: `${c.basis}${rr.rule ? `; regel "${rr.rule.name}"` : "; ingen godkendt regel endnu"}`,
    evidence: {
      type: "stripe_receipt_evidence",
      version: 1,
      environment: ctx.environment,
      stripe_account: opts.account,
      balance_transaction: bt.id,
      date,
      created_utc: new Date(bt.created * 1000).toISOString(),
      currency: bt.currency.toUpperCase(),
      gross_minor: bt.amount,
      fee_minor: bt.fee,
      net_minor: bt.net,
      category: c.category,
      income_account: income,
      classification_basis: c.basis,
      source_ids: c.sourceIds,
    },
  };
}

/**
 * Balance summary for a receipt replay. `posted1010` is read after the run, so after a real
 * replay it already includes what was posted; only a dry run adds the would-be net on top.
 */
export function replayBalanceSummary(dryRun: boolean, posted1010: number, wouldRecordNet: number) {
  return { posted1010, projected1010: dryRun ? posted1010 + wouldRecordNet : null };
}
