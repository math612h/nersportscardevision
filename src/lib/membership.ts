export type MembershipMode = "sandbox" | "live";

/** Membership can replace an available signup action, never open registration itself. */
export function membershipSignupAction(input: { gated: boolean; active: boolean; available: boolean }) {
  return input.available && input.gated && !input.active ? "payment" : "signup";
}

export function membershipIsActive(grant: { environment: MembershipMode; stripe_account_id: string; status: string; valid_from: string | null; valid_until: string | null }, account: string, now: number) {
  return grant.environment === "live" && grant.stripe_account_id === account && grant.status === "paid"
    && !!grant.valid_from && !!grant.valid_until
    && new Date(grant.valid_from).getTime() <= now && new Date(grant.valid_until).getTime() > now;
}

export interface MembershipOrderIdentity {
  id: string; user_id: string; environment: string; stripe_account_id: string;
  amount_minor: number; currency: string; stripe_session_id: string | null;
}

/** All values are verified against Stripe on the server, never taken from the return URL. */
export function verifyMembershipSession(order: MembershipOrderIdentity, session: {
  id: string; mode: string | null; livemode: boolean; currency: string | null; amount_total: number | null;
  metadata: Record<string, string> | null; payment_status: string;
}, account: string) {
  if (!["sandbox", "live"].includes(order.environment) || order.stripe_account_id !== account || session.livemode !== (order.environment === "live")
    || session.mode !== "payment" || session.id !== order.stripe_session_id
    || session.metadata?.["kind"] !== "membership" || session.metadata?.["membership_order_id"] !== order.id
    || session.metadata?.["userId"] !== order.user_id || session.currency?.toLowerCase() !== order.currency.toLowerCase()
    || session.amount_total !== Number(order.amount_minor)) throw new Error("Kontingentbetalingens oplysninger stemmer ikke med ordren.");
  return session.payment_status === "paid";
}

export function membershipReturnState(active: boolean, orderStatus: string | null) {
  return active ? "ready" : orderStatus === "expired" || orderStatus === "failed" || orderStatus === "refunded" ? "retry" : "pending";
}