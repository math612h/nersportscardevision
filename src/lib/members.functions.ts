import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listAssociationMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: role } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).eq("role", "admin").maybeSingle();
    if (!role) throw new Error("Kun admins har adgang.");
    const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
    const { data: cfg } = await sb.from("membership_checkout_settings").select("stripe_account_id").eq("environment", "live").single();
    if (!cfg?.stripe_account_id) return [];
    const { data: orders, error } = await sb.from("membership_orders").select("user_id, paid_at, valid_until")
      .eq("environment", "live").eq("stripe_account_id", cfg.stripe_account_id).eq("status", "paid");
    if (error) throw new Error(error.message);
    const byUser = new Map<string, { userId: string; firstPaid: string | null; lastPaid: string | null; validUntil: string | null }>();
    for (const o of orders ?? []) {
      const m = byUser.get(o.user_id) ?? { userId: o.user_id, firstPaid: o.paid_at, lastPaid: o.paid_at, validUntil: o.valid_until };
      if (o.paid_at && (!m.firstPaid || o.paid_at < m.firstPaid)) m.firstPaid = o.paid_at;
      if (o.paid_at && (!m.lastPaid || o.paid_at > m.lastPaid)) m.lastPaid = o.paid_at;
      if (o.valid_until && (!m.validUntil || o.valid_until > m.validUntil)) m.validUntil = o.valid_until;
      byUser.set(o.user_id, m);
    }
    const ids = [...byUser.keys()];
    const { data: profiles } = ids.length ? await sb.from("profiles").select("id, display_name").in("id", ids) : { data: [] };
    const names = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
    return [...byUser.values()].map((m) => ({ ...m, name: names.get(m.userId) ?? null }))
      .sort((a, b) => (b.validUntil ?? "").localeCompare(a.validUntil ?? ""));
  });
