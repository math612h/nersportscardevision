import type { StripeEnv } from "@/lib/stripe.server";
import type { CategoryRule } from "./categorize";
import { ACC } from "./accounts";
import { planReceipt, replayBalanceSummary, type ReceiptBt, type ReceiptContext, type ReceiptPlan } from "./stripe-auto";

export const STRIPE_ACCOUNT = "default";
const BUCKET = "accounting-docs";

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

async function loadSettings() {
  const sb = await admin();
  const [{ data: s }, { data: rules }] = await Promise.all([
    sb.from("fin_settings").select("*").eq("id", 1).maybeSingle(),
    sb.from("fin_category_rules").select("*"),
  ]);
  return { cutoffAt: s?.cutoff_at && s?.cutoff_approved_at ? new Date(s.cutoff_at) : null, rules: (rules ?? []) as CategoryRule[] };
}

const idOf = (v: any): string | null => (typeof v === "string" ? v : v?.id ?? null);

/** Build the classification context from objects already stored by the sync plus the site's own records. */
export async function receiptContextFromStore(env: StripeEnv, bt: any): Promise<ReceiptContext> {
  const sb = await admin();
  const chargeId = idOf(bt.source);
  let charge: any = typeof bt.source === "object" && bt.source?.object === "charge" ? bt.source : null;
  if (chargeId) {
    const { data } = await sb.from("fin_stripe_objects").select("data").eq("environment", env).eq("stripe_account_id", STRIPE_ACCOUNT).eq("stripe_id", chargeId).maybeSingle();
    if (data?.data) charge = data.data;
  }
  const piId = idOf(charge?.payment_intent);
  const piInline = typeof charge?.payment_intent === "object" ? charge.payment_intent : null;
  let pi = piInline;
  if (piId && !pi) {
    const { data } = await sb.from("fin_stripe_objects").select("data").eq("environment", env).eq("stripe_account_id", STRIPE_ACCOUNT).eq("stripe_id", piId).maybeSingle();
    pi = data?.data ?? null;
  }
  const { data: sess } = chargeId
    ? await sb.from("fin_stripe_objects").select("data").eq("environment", env).eq("stripe_account_id", STRIPE_ACCOUNT).eq("object_type", "checkout_session").eq("source_id", chargeId).limit(2)
    : { data: [] };
  const session = sess?.length === 1 ? sess[0].data : null;
  const metadata: Record<string, string> = { ...(charge?.metadata ?? {}), ...(pi?.metadata ?? {}), ...(session?.metadata ?? {}) };
  const sessionId = session?.id ?? pi?.payment_details?.order_reference ?? null;

  const ors = [piId && `stripe_payment_intent_id.eq.${piId}`, sessionId && `stripe_session_id.eq.${sessionId}`].filter(Boolean).join(",");
  const { data: donations } = ors
    ? await sb.from("donations").select("id, source, stripe_payment_intent_id, stripe_session_id").or(ors)
    : { data: [] };
  let booking: any = null;
  if (metadata.booking_id && /^[0-9a-f-]{36}$/i.test(metadata.booking_id)) {
    ({ data: booking } = await sb.from("coaching_bookings").select("id, status, stripe_payment_intent_id, stripe_session_id").eq("id", metadata.booking_id).maybeSingle());
  } else if (piId) {
    const { data } = await sb.from("coaching_bookings").select("id, status, stripe_payment_intent_id, stripe_session_id").eq("stripe_payment_intent_id", piId).limit(2);
    booking = data?.length === 1 ? data[0] : null;
  }
  const { data: membershipCfg } = await sb.from("membership_checkout_settings").select("stripe_account_id").eq("environment", env).maybeSingle();
  const { data: membership } = ors && membershipCfg?.stripe_account_id
    ? await sb.from("membership_orders").select("id,user_id,environment,status,paid_at,stripe_payment_intent_id,stripe_session_id")
      .eq("environment", env).eq("stripe_account_id", membershipCfg.stripe_account_id).or(ors).maybeSingle()
    : { data: null };
  return {
    environment: env, metadata, description: pi?.description ?? charge?.description ?? null,
    paymentIntentId: piId, checkoutSessionId: sessionId, chargeId,
    donations: donations ?? [], booking: booking ?? null, membership: membership ?? null,
  };
}

/** Private, deterministic evidence file per balance transaction; reused on retries. */
async function ensureEvidence(env: StripeEnv, plan: Extract<ReceiptPlan, { kind: "receipt" }>): Promise<string> {
  const sb = await admin();
  const btId = String(plan.evidence.balance_transaction);
  const path = `stripe-evidence/${STRIPE_ACCOUNT}/${env}/${btId}.json`;
  const found = await sb.from("fin_documents").select("id").eq("storage_path", path).maybeSingle();
  if (found.data?.id) return found.data.id;
  const body = new TextEncoder().encode(JSON.stringify(plan.evidence, null, 2));
  const up = await sb.storage.from(BUCKET).upload(path, body, { contentType: "application/json", upsert: false });
  if (up.error && !/exists|duplicate/i.test(up.error.message)) throw new Error(`Bilag kunne ikke gemmes: ${up.error.message}`);
  const sha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", body))).map((b) => b.toString(16).padStart(2, "0")).join("");
  await sb.from("fin_documents").upsert({
    storage_path: path, filename: `stripe-${btId}.json`, mime_type: "application/json", size_bytes: body.byteLength, sha256: sha,
    kind: "receipt", description: `Automatisk Stripe-bilag ${btId} (${plan.category})`, uploaded_by: null,
  }, { onConflict: "storage_path", ignoreDuplicates: true });
  const again = await sb.from("fin_documents").select("id").eq("storage_path", path).single();
  if (again.error) throw new Error(again.error.message);
  return again.data.id;
}

function toReceiptBt(bt: any): ReceiptBt {
  return { id: bt.id, amount: bt.amount, fee: bt.fee, net: bt.net, currency: bt.currency, created: bt.created,
    reporting_category: bt.reporting_category, type: bt.type, status: bt.status };
}

/** Plan and (unless dryRun) record one receipt. Returns null when the BT is not a post-cutoff receipt. */
export async function handleReceipt(env: StripeEnv, bt: any, opts: { dryRun: boolean; cfg?: Awaited<ReturnType<typeof loadSettings>> }) {
  const cfg = opts.cfg ?? (await loadSettings());
  const ctx = await receiptContextFromStore(env, bt);
  const plan = planReceipt(toReceiptBt(bt), ctx, { cutoffAt: cfg.cutoffAt, rules: cfg.rules, account: STRIPE_ACCOUNT });
  if (plan.kind === "skip" || plan.kind === "historical") return { plan, result: null as any };
  if (plan.kind === "review" || opts.dryRun) return { plan, result: null as any };
  const sb = await admin();
  const docId = await ensureEvidence(env, plan);
  const { data, error } = await sb.rpc("fin_record_stripe_receipt", {
    _env: env, _account: STRIPE_ACCOUNT, _bt_id: bt.id, _bt_created: new Date(bt.created * 1000).toISOString(),
    _date: plan.date, _description: plan.description, _lines: plan.lines, _explanation: plan.explanation,
    _rule_id: plan.rule?.id ?? null, _evidence: plan.evidence, _document_id: docId,
  });
  if (error) throw new Error(error.message);
  return { plan, result: data };
}

/** Dry run or replay of every stored, unposted post-cutoff receipt. */
export async function runReceiptReplay(env: StripeEnv, dryRun: boolean) {
  const sb = await admin();
  const cfg = await loadSettings();
  if (!cfg.cutoffAt) return { error: "Skæringspunktet er ikke godkendt", rows: [] };
  const { data: bts } = await sb.from("fin_stripe_objects").select("data").eq("environment", env).eq("stripe_account_id", STRIPE_ACCOUNT)
    .eq("object_type", "balance_transaction").gte("stripe_created_at", cfg.cutoffAt.toISOString()).order("stripe_created_at").limit(500);
  const { data: entries } = await sb.from("fin_journal_entries").select("source_key, status").eq("source_type", "stripe_bt")
    .eq("environment", env).eq("stripe_account_id", STRIPE_ACCOUNT);
  const status = new Map<string, string>((entries ?? []).map((e: any) => [e.source_key, e.status]));
  const rows: any[] = [];
  let projectedNet = 0;
  for (const { data: bt } of bts ?? []) {
    if (bt?.reporting_category !== "charge" || !(bt.amount > 0)) continue;
    const base = { bt: bt.id, date: new Date(bt.created * 1000).toISOString(), gross: bt.amount, fee: bt.fee, net: bt.net };
    if (status.get(bt.id) === "posted") { rows.push({ ...base, result: "already_posted" }); continue; }
    try {
      const { plan, result } = await handleReceipt(env, bt, { dryRun, cfg });
      if (dryRun && plan.kind === "receipt") projectedNet += bt.net;
      rows.push({ ...base, result: result?.result ?? (plan.kind === "receipt" ? "would_record" : plan.kind),
        category: plan.kind === "receipt" ? plan.category : null, reason: plan.kind === "receipt" ? null : (plan as any).reason,
        lines: plan.kind === "receipt" ? plan.lines : null, blockers: result?.blockers ?? null });
    } catch (e) {
      rows.push({ ...base, result: "error", reason: e instanceof Error ? e.message : String(e) });
    }
  }
  const { data: bal } = await sb.from("fin_journal_lines").select("debit_minor, credit_minor, fin_journal_entries!inner(status)")
    .eq("account_code", ACC.stripe).eq("fin_journal_entries.status", "posted");
  const posted1010 = (bal ?? []).reduce((s: number, l: any) => s + Number(l.debit_minor) - Number(l.credit_minor), 0);
  return { dryRun, rows, ...replayBalanceSummary(dryRun, posted1010, projectedNet) };
}
