import { createStripeClient, type StripeEnv } from "./stripe.server";
import { verifyMembershipSession } from "./membership";

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/** Re-read the session from the correct Stripe account; a return URL never grants access. */
export async function reconcileMembershipSession(sessionId: string, env: StripeEnv, owner?: string, allowActivation = false) {
  const sb = await admin();
  const { data: order, error } = await sb.from("membership_orders").select("*")
    .eq("stripe_session_id", sessionId).eq("environment", env).maybeSingle();
  if (error) throw new Error(error.message);
  if (!order) throw new Error("Kontingentordren findes ikke.");
  if (owner && order.user_id !== owner) throw new Error("Betalingen tilhører en anden bruger.");
  const stripe = createStripeClient(env);
  const [session, account] = await Promise.all([stripe.checkout.sessions.retrieve(sessionId), stripe.accounts.retrieveCurrent()]);
  const paid = verifyMembershipSession(order, session, account.id);
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (paid && pi) {
    // Reconcile refunds too, including refunds delivered before session completion.
    const payment = await stripe.paymentIntents.retrieve(pi, { expand: ["latest_charge"] });
    const charge = typeof payment.latest_charge === "object" ? payment.latest_charge : null;
    if (payment.status !== "succeeded" || payment.amount_received !== Number(order.amount_minor)
      || payment.currency !== "dkk" || payment.livemode !== (env === "live")
      || payment.metadata["membership_order_id"] !== order.id || payment.metadata["userId"] !== order.user_id) {
      throw new Error("Kontingentbetalingen kunne ikke verificeres.");
    }
    if (charge && charge.amount_refunded > 0) {
      const result = await sb.from("membership_orders").update({ status: "refunded", refunded_minor: charge.amount_refunded, stripe_payment_intent_id: pi, paid_at: order.paid_at ?? new Date().toISOString() }).eq("id", order.id);
      if (result.error) throw new Error(result.error.message);
      return "refunded";
    }
    if (!allowActivation) return order.status;
    const result = await sb.rpc("membership_settle", {
      _order: order.id, _account: account.id, _env: env, _session: session.id,
      _pi: pi, _user: order.user_id, _amount: Number(order.amount_minor), _currency: "dkk",
    });
    if (result.error) throw new Error(result.error.message);
    const settlement = result.data as { status?: string } | null;
    if (settlement?.status === "refunded") return "refunded";
    if (env === "live") await sendMembershipWelcome(order.id).catch((e) => console.error("Membership welcome email failed", e instanceof Error ? e.message : e));
    return "paid";
  }
  if (session.status === "expired") {
    const result = await sb.from("membership_orders").update({ status: "expired" }).eq("id", order.id).eq("status", "pending");
    if (result.error) throw new Error(result.error.message);
    return "expired";
  }
  return order.status;
}

export async function handleMembershipWebhook(type: string, object: { id: string; metadata?: Record<string, string>; payment_intent?: unknown }, env: StripeEnv) {
  if (type.startsWith("checkout.session.") && object.metadata?.["kind"] === "membership") {
    // Includes completed, delayed success/failure and expiry. Always verify the current Stripe state.
    const state = await reconcileMembershipSession(object.id, env, undefined,
      type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded");
    if (type === "checkout.session.async_payment_failed" && state === "pending") {
      const sb = await admin();
      const result = await sb.from("membership_orders").update({ status: "failed" })
        .eq("environment", env).eq("stripe_session_id", object.id).eq("status", "pending");
      if (result.error) throw new Error(result.error.message);
      return "failed";
    }
    return state;
  }
  if (type === "charge.refunded" || type === "refund.updated" || type === "refund.created") {
    const pi = typeof object.payment_intent === "string" ? object.payment_intent : null;
    if (!pi) return;
    const sb = await admin();
    const { data: order, error } = await sb.from("membership_orders").select("stripe_session_id")
      .eq("environment", env).eq("stripe_payment_intent_id", pi).maybeSingle();
    if (error) throw new Error(error.message);
    if (order?.stripe_session_id) return reconcileMembershipSession(order.stripe_session_id, env);
  }
}

/** Recover missed settlement/refund notifications before the existing daily finance sync. */
export async function reconcileMembershipOrders(env: StripeEnv) {
  const sb = await admin();
  const { data: orders, error } = await sb.from("membership_orders").select("stripe_session_id")
    .eq("environment", env).in("status", ["pending", "paid"]).not("stripe_session_id", "is", null)
    .or(`status.eq.pending,valid_until.gt.${new Date().toISOString()}`).order("created_at").limit(250);
  if (error) throw new Error(error.message);
  let checked = 0;
  const exceptions: string[] = [];
  for (const order of orders ?? []) {
    if (!order.stripe_session_id) continue;
    try { await reconcileMembershipSession(order.stripe_session_id, env); checked++; }
    catch (e) { exceptions.push(e instanceof Error ? e.message : "Kontingent kunne ikke verificeres."); }
  }
  return { checked, exceptions };
}
const daDate = (d: string) => new Date(d).toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Copenhagen" });

/** Sends the welcome email once per paid order (claimed atomically via welcome_email_sent_at). */
export async function sendMembershipWelcome(orderId: string) {
  const sb = await admin();
  const { data: order } = await sb.from("membership_orders").update({ welcome_email_sent_at: new Date().toISOString() })
    .eq("id", orderId).eq("status", "paid").is("welcome_email_sent_at", null).select("user_id, contact_email, paid_at, valid_until").maybeSingle();
  if (!order) return;
  let email = order.contact_email;
  if (!email) {
    const { data } = await sb.auth.admin.getUserById(order.user_id);
    if (data.user?.email && data.user.email_confirmed_at) email = data.user.email;
  }
  if (!email) return;
  const { data: profile } = await sb.from("profiles").select("display_name").eq("id", order.user_id).maybeSingle();
  const { enqueueAppEmail } = await import("./email/enqueue.server");
  await enqueueAppEmail("membership-welcome", email, `membership-welcome-${orderId}`, {
    ...(profile?.display_name ? { name: profile.display_name } : {}),
    joinedAt: daDate(order.paid_at ?? new Date().toISOString()),
    ...(order.valid_until ? { validUntil: daDate(order.valid_until) } : {}),
    statutesUrl: "https://www.lmudanmark.dk/__l5e/assets-v1/4b8c81ea-49ae-40dc-a4eb-767cc713078d/vedtaegter-lmu-danmark.pdf",
  });
}
