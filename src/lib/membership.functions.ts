import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const env = z.enum(["sandbox", "live"]);
const leagueInput = z.object({ leagueId: z.string().uuid(), sessionId: z.string().regex(/^cs_(test|live)_/).max(255).optional(), environment: env });

export const getMembershipStatus = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => leagueInput.parse(i))
  .handler(async ({ data, context }) => {
    try {
      if (data.sessionId) {
        // The return URL only refreshes the verified webhook entitlement. It cannot
        // activate membership or enroll a driver, even if it says payment succeeded.
        const { data: order, error } = await context.supabase.from("membership_orders").select("id")
          .eq("stripe_session_id", data.sessionId).eq("environment", data.environment).eq("league_id", data.leagueId).maybeSingle();
        if (error || !order) throw new Error("Kontingentordren blev ikke fundet for denne liga.");
      }
      const { data: active, error } = await context.supabase.rpc("my_membership_active");
      if (error) throw new Error(error.message);
      const { data: orders } = await context.supabase.from("membership_orders").select("status")
        .eq("league_id", data.leagueId).eq("environment", data.environment).order("created_at", { ascending: false }).limit(1);
      return { active: !!active, orderStatus: orders?.[0]?.status ?? null, error: null };
    } catch (e) {
      return { active: false, orderStatus: null, error: e instanceof Error ? e.message : "Kontingent kunne ikke verificeres." };
    }
  });

export const createMembershipCheckout = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ leagueId: z.string().uuid(), environment: env, origin: z.string().url().max(300), email: z.string().trim().email().max(254).optional() }).parse(i))
  .handler(async ({ data, context }): Promise<{ clientSecret: string } | { error: string }> => {
    try {
      const { createStripeClient } = await import("./stripe.server");
      const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
      const origin = new URL(data.origin);
      const hosts = ["lmudanmark.dk", "www.lmudanmark.dk", "lmudanmark-dk.lovable.app", "localhost", "127.0.0.1"];
      const local = ["localhost", "127.0.0.1"].includes(origin.hostname);
      const projectHost = origin.hostname.endsWith(".lovable.app") && origin.hostname.includes("2054928e-8e3d-43f6-95a7-df5aedf97bab");
      if ((!hosts.includes(origin.hostname) && !projectHost) || (!local && origin.protocol !== "https:") || origin.username || origin.password) throw new Error("Ugyldig returadresse.");
      const [{ data: cfg }, { data: league }, { data: roles }, { data: profile }] = await Promise.all([
        sb.from("membership_checkout_settings").select("*").eq("environment", data.environment).single(),
        context.supabase.from("leagues").select("membership_required,published,signup_opens_at,approved_only").eq("id", data.leagueId).single(),
        context.supabase.from("user_roles").select("role").eq("user_id", context.userId),
        context.supabase.from("profiles").select("approved").eq("id", context.userId).single(),
      ]);
      if (!cfg?.enabled || !cfg.stripe_account_id) throw new Error("Kontingentbetaling er endnu ikke aktiveret af kassereren.");
      if (!league?.membership_required || !league.published || !league.signup_opens_at || new Date(league.signup_opens_at).getTime() > Date.now()) throw new Error("Tilmelding er lukket.");
      if (roles?.some((r) => r.role === "guest") || (league.approved_only && !profile?.approved)) throw new Error("Din profil kan ikke tilmelde sig denne liga.");
      const stripe = createStripeClient(data.environment);
      const account = await stripe.accounts.retrieveCurrent();
      if (account.id !== cfg.stripe_account_id) throw new Error("Stripe-forbindelsen matcher ikke kontingentopsætningen.");
      const { data: orderId, error: reserveError } = await sb.rpc("membership_create_order", { _user: context.userId, _league: data.leagueId, _env: data.environment, _account: account.id });
      if (reserveError || typeof orderId !== "string") throw new Error(reserveError?.message ?? "Ordren kunne ikke oprettes.");
      const { data: order, error: orderError } = await sb.from("membership_orders").select("*").eq("id", orderId).single();
      if (orderError || !order) throw new Error("Ordren kunne ikke læses.");
      if (order.stripe_session_id) {
        const existing = await stripe.checkout.sessions.retrieve(order.stripe_session_id);
        if (existing.status === "open" && existing.client_secret) return { clientSecret: existing.client_secret };
        if (existing.status === "expired") {
          const expired = await sb.from("membership_orders").update({ status: "expired" }).eq("id", order.id).eq("status", "pending");
          if (expired.error) throw new Error(expired.error.message);
        }
        throw new Error("Betalingen er afsluttet eller udløbet. Opdatér siden før du prøver igen.");
      }
      const { data: { user } } = await context.supabase.auth.getUser();
      const contactEmail = user?.email && user.email_confirmed_at ? user.email : data.email;
      if (!contactEmail) throw new Error("Udfyld din e-mail før betaling.");
      const savedEmail = await sb.from("membership_orders").update({ contact_email: contactEmail }).eq("id", order.id);
      if (savedEmail.error) throw new Error(savedEmail.error.message);
      // Customers must carry userId for finance/search/portal identity.
      let customerId: string | undefined;
      const found = await stripe.customers.search({ query: `metadata['userId']:'${context.userId}'`, limit: 1 });
      customerId = found.data[0]?.id;
      if (!customerId && user?.email && user.email_confirmed_at) {
        const existing = await stripe.customers.list({ email: user.email, limit: 1 });
        const customer = existing.data[0];
        if (customer) {
          await stripe.customers.update(customer.id, { metadata: { ...customer.metadata, userId: context.userId } });
          customerId = customer.id;
        }
      }
      if (!customerId) customerId = (await stripe.customers.create({ email: contactEmail, metadata: { userId: context.userId } })).id;
      const metadata = { kind: "membership", membership_order_id: order.id, userId: context.userId, rate_id: order.rate_id };
      // Preserve the established, confirmed no-sales-VAT setup; do not change financial/tax approvals.
      const { data: tax } = await sb.from("fin_settings").select("vat_confirmed_at,vat_note").eq("id", 1).single();
      if (!tax?.vat_confirmed_at || !tax.vat_note?.includes("uden salgsmoms")) throw new Error("Kontingent kræver kassererens bekræftede momsopsætning.");
      const params = {
        mode: "payment", ui_mode: "embedded_page", customer: customerId,
        return_url: `${origin.origin}/ligaer/${data.leagueId}?membership_session={CHECKOUT_SESSION_ID}&membership_mode=${data.environment}`,
        expires_at: Math.floor(new Date(order.expires_at).getTime() / 1000),
        line_items: [{ price_data: { currency: "dkk", unit_amount: Number(order.amount_minor), product_data: { name: `Kontingent til LMU Danmark (${order.period_months} måneder)`, metadata: { kind: "membership" } } }, quantity: 1 }],
        metadata, payment_intent_data: { description: "Kontingent til LMU Danmark", metadata },
        managed_payments: { enabled: false },
      };
      // The key follows the exact parameters, and Stripe is asked for an existing session for
      // this order first, so a retry after a parameter change can never add a second payment.
      const { openMembershipSession } = await import("./membership-checkout.server");
      const { session } = await openMembershipSession(stripe, { orderId: order.id, orderCreatedAt: order.created_at, customerId, params: params as any });
      // Only one session may be attached to an order; a concurrent request that lost the claim gives way.
      const saved = await sb.from("membership_orders").update({ stripe_session_id: session.id }).eq("id", order.id).is("stripe_session_id", null).select("id");
      if (saved.error) throw new Error(saved.error.message);
      let active = session;
      if (!saved.data?.length) {
        const { data: current, error: currentError } = await sb.from("membership_orders").select("stripe_session_id").eq("id", order.id).single();
        if (currentError || !current?.stripe_session_id) throw new Error("Ordren kunne ikke læses.");
        if (current.stripe_session_id !== session.id) {
          if (session.status === "open") await stripe.checkout.sessions.expire(session.id);
          active = await stripe.checkout.sessions.retrieve(current.stripe_session_id);
        }
      }
      if (active.status !== "open") throw new Error("Betalingen er afsluttet eller udløbet. Opdatér siden før du prøver igen.");
      if (!active.client_secret) throw new Error("Stripe returnerede ikke en betalingsformular.");
      return { clientSecret: active.client_secret };
    } catch (e) {
      const { getStripeErrorMessage } = await import("./stripe.server");
      return { error: getStripeErrorMessage(e) };
    }
  });

export const membershipCheckoutSettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ environment: env.optional(), enabled: z.boolean().optional() }).parse(i))
  .handler(async ({ data, context }) => {
    const { data: roles, error } = await context.supabase.rpc("fin_my_roles");
    if (error || !roles?.length) throw new Error("Ingen økonomiadgang.");
    const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
    if (data.environment && typeof data.enabled === "boolean") {
      if (!roles.includes("finance_admin")) throw new Error("Kun økonomiadministrator kan ændre kontingentbetaling.");
      const { createStripeClient } = await import("./stripe.server");
      const account = data.enabled ? await createStripeClient(data.environment).accounts.retrieveCurrent() : null;
      const saved = await sb.from("membership_checkout_settings").update({ enabled: data.enabled,
        ...(account ? { stripe_account_id: account.id } : {}), updated_by: context.userId, updated_at: new Date().toISOString() }).eq("environment", data.environment);
      if (saved.error) throw new Error(saved.error.message);
    }
    const result = await sb.from("membership_checkout_settings").select("environment,enabled");
    if (result.error) throw new Error(result.error.message);
    return result.data;
  });