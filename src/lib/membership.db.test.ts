import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

// Execute the actual migration functions/triggers in an isolated PostgreSQL engine.
// No project connection, live settings, payments, or journals are used by these tests.
let db: PGlite;
const user = "00000000-0000-0000-0000-000000000001";
const league = "00000000-0000-0000-0000-000000000002";
const rate = "00000000-0000-0000-0000-000000000003";

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '${user}'::uuid $$;
    CREATE TABLE public.profiles(id uuid PRIMARY KEY, approved boolean DEFAULT true);
    CREATE TABLE public.leagues(id uuid PRIMARY KEY, published boolean DEFAULT true, signup_opens_at timestamptz DEFAULT now()-interval '1 day', approved_only boolean DEFAULT false);
    CREATE TABLE public.fin_membership_rates(id uuid PRIMARY KEY, amount_minor bigint, currency text, period_months integer, effective_from date, created_at timestamptz DEFAULT now());
    CREATE TABLE public.user_roles(user_id uuid,role text);
    CREATE FUNCTION public.fin_my_roles() RETURNS text[] LANGUAGE sql AS $$ SELECT '{}'::text[] $$;
    CREATE TABLE public.entries(user_id uuid, league_id uuid, division_id uuid, withdrawn_at timestamptz, waitlist boolean DEFAULT false);
    CREATE TABLE public.league_team_entries(id uuid PRIMARY KEY, league_id uuid);
    CREATE TABLE public.league_team_lineup(user_id uuid, league_team_entry_id uuid, status text, effective_until timestamptz);
    CREATE TABLE public.fin_journal_entries(status text,proposal jsonb,category_rule_id uuid,environment text,stripe_account_id text,source_key text);
    CREATE TABLE public.fin_category_rules(id uuid,category text,account_code text,active boolean,approved_at timestamptz,environment text);
    CREATE TABLE public.fin_stripe_objects(environment text,stripe_account_id text,stripe_id text,object_type text,data jsonb);
    INSERT INTO public.profiles(id) VALUES('${user}');
    INSERT INTO public.leagues(id) VALUES('${league}');
    INSERT INTO public.fin_membership_rates VALUES('${rate}',15000,'DKK',6,'2026-11-10',now());
  `);
  for (const filename of ["0031_league_membership_payments.sql", "0032_membership_order_reservation.sql", "0033_membership_enrollment_and_receipt_guards.sql", "0034_membership_pending_checkout_reuse.sql"]) {
    await db.exec(await readFile(`drizzle/migrations/${filename}`, "utf8"));
  }
}, 30000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.exec(`DELETE FROM public.entries; DELETE FROM public.league_team_lineup; DELETE FROM public.membership_orders;
    DELETE FROM public.fin_journal_entries; DELETE FROM public.fin_category_rules; DELETE FROM public.fin_stripe_objects;
    UPDATE public.leagues SET membership_required=false,signup_opens_at=now()-interval '1 day';
    UPDATE public.membership_checkout_settings SET enabled=false,stripe_account_id='acct_test';`);
});

async function paidOrder(mode = "live") {
  const result = await db.query<{ id: string }>(`INSERT INTO public.membership_orders(user_id,league_id,environment,stripe_account_id,rate_id,amount_minor,period_months,stripe_session_id) VALUES($1,$2,$3,'acct_test',$4,15000,6,'cs_fixture') RETURNING id`, [user, league, mode, rate]);
  const id = result.rows[0]?.id;
  if (!id) throw new Error("Missing fixture");
  return id;
}
async function settle(id: string, mode = "live", amount = 15000) {
  return db.query(`SELECT public.membership_settle($1,'acct_test',$2,'cs_fixture','pi_fixture',$3,$4,'dkk') AS result`, [id, mode, user, amount]);
}

describe("membership SQL boundaries", () => {
  it("defaults existing/new leagues to ungated and checkout off", async () => {
    expect((await db.query<{ membership_required: boolean }>("SELECT membership_required FROM public.leagues")).rows[0]?.membership_required).toBe(false);
    expect((await db.query<{ enabled: boolean }>("SELECT enabled FROM public.membership_checkout_settings")).rows.every((r) => !r.enabled)).toBe(true);
    await expect(db.query(`INSERT INTO public.entries(user_id,league_id) VALUES($1,$2)`, [user, league])).resolves.toBeDefined();
  });
  it("blocks unpaid direct enrollment and active team lineups", async () => {
    await db.exec("UPDATE public.leagues SET membership_required=true");
    await expect(db.query(`INSERT INTO public.entries(user_id,league_id) VALUES($1,$2)`, [user, league])).rejects.toThrow("Betal kontingent");
    await db.query(`INSERT INTO public.league_team_entries VALUES($1,$2) ON CONFLICT DO NOTHING`, [rate, league]);
    await expect(db.query(`INSERT INTO public.league_team_lineup VALUES($1,$2,'accepted',null)`, [user, rate])).rejects.toThrow("Betal kontingent");
  });
  it("activates exactly six calendar months once despite duplicate deliveries", async () => {
    const id = await paidOrder();
    await settle(id);
    const before = (await db.query<{ valid_until: Date; six_months: boolean }>("SELECT valid_until,valid_until=valid_from+interval '6 months' AS six_months FROM public.membership_orders")).rows[0];
    await settle(id);
    const after = (await db.query<{ valid_until: Date }>("SELECT valid_until FROM public.membership_orders")).rows[0];
    expect(before?.six_months).toBe(true);
    expect(String(after?.valid_until)).toBe(String(before?.valid_until));
    expect((await db.query<{ active: boolean }>("SELECT public.my_membership_active() AS active")).rows[0]?.active).toBe(true);
    await db.exec("UPDATE public.leagues SET membership_required=true");
    await expect(db.query(`INSERT INTO public.entries(user_id,league_id) VALUES($1,$2)`, [user, league])).resolves.toBeDefined();
  });
  it("rejects price mismatch without activation", async () => {
    const id = await paidOrder();
    await expect(settle(id, "live", 14999)).rejects.toThrow("mismatch");
    expect((await db.query<{ active: boolean }>("SELECT public.my_membership_active() AS active")).rows[0]?.active).toBe(false);
  });
  it("isolates test payments from production enrollment", async () => {
    const id = await paidOrder("sandbox"); await settle(id, "sandbox");
    await db.exec("UPDATE public.leagues SET membership_required=true");
    expect((await db.query<{ active: boolean }>("SELECT public.my_membership_active() AS active")).rows[0]?.active).toBe(false);
    await expect(db.query(`INSERT INTO public.entries(user_id,league_id) VALUES($1,$2)`, [user, league])).rejects.toThrow("Betal kontingent");
  });
  it("closed registration stays closed even after verified payment", async () => {
    const id = await paidOrder(); await settle(id);
    await db.exec("UPDATE public.leagues SET membership_required=true,signup_opens_at=null");
    await expect(db.query(`INSERT INTO public.entries(user_id,league_id) VALUES($1,$2)`, [user, league])).rejects.toThrow("lukket");
  });
  it("refund revokes entitlement and late duplicate paid delivery cannot restore it", async () => {
    const id = await paidOrder(); await settle(id);
    await db.exec("UPDATE public.membership_orders SET status='refunded',refunded_minor=15000");
    await settle(id);
    expect((await db.query<{ active: boolean }>("SELECT public.my_membership_active() AS active")).rows[0]?.active).toBe(false);
    expect((await db.query<{ status: string }>("SELECT status FROM public.membership_orders")).rows[0]?.status).toBe("refunded");
  });
  it("reserves a server-priced 150 DKK order once and reuses pending checkout", async () => {
    await db.exec("UPDATE public.membership_checkout_settings SET enabled=true; UPDATE public.leagues SET membership_required=true;");
    const a = await db.query<{ id: string }>(`SELECT public.membership_create_order($1,$2,'live','acct_test') AS id`, [user, league]);
    const b = await db.query<{ id: string }>(`SELECT public.membership_create_order($1,$2,'live','acct_test') AS id`, [user, league]);
    expect(a.rows[0]?.id).toBe(b.rows[0]?.id);
    const row = (await db.query<{ amount_minor: number; period_months: number }>("SELECT amount_minor,period_months FROM public.membership_orders")).rows[0];
    expect(Number(row?.amount_minor)).toBe(15000); expect(row?.period_months).toBe(6);
  });
  it.each([null, "2099-01-01T00:00:00Z"])("blocks membership checkout before registration opens (%s), even in a published league", async (opensAt) => {
    await db.exec("UPDATE public.membership_checkout_settings SET enabled=true; UPDATE public.leagues SET membership_required=true,published=true;");
    await db.query("UPDATE public.leagues SET signup_opens_at=$1", [opensAt]);
    await expect(db.query(`SELECT public.membership_create_order($1,$2,'live','acct_test')`, [user, league])).rejects.toThrow("lukket");
    expect((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM public.membership_orders")).rows[0]?.count).toBe(0);
  });
  it("ordinary authenticated callers cannot activate or price membership orders", async () => {
    const r = await db.query<{ settle: boolean; reserve: boolean }>(`SELECT has_function_privilege('authenticated','public.membership_settle(uuid,text,text,text,text,uuid,bigint,text)','EXECUTE') AS settle,has_function_privilege('authenticated','public.membership_create_order(uuid,uuid,text,text)','EXECUTE') AS reserve`);
    expect(r.rows[0]).toEqual({ settle: false, reserve: false });
    await db.exec("SET ROLE authenticated");
    await expect(db.query(`INSERT INTO public.membership_orders(user_id,league_id,environment,stripe_account_id,rate_id,amount_minor,period_months) VALUES($1,$2,'live','acct_test',$3,1,6)`, [user, league, rate])).rejects.toThrow("permission denied");
    await db.exec("RESET ROLE");
  });
  it("does not abandon a pending delayed checkout after its UI expiry", async () => {
    const id = await paidOrder();
    await db.exec("UPDATE public.membership_checkout_settings SET enabled=true; UPDATE public.leagues SET membership_required=true; UPDATE public.membership_orders SET expires_at=now()-interval '1 day';");
    const result = await db.query<{ id: string }>(`SELECT public.membership_create_order($1,$2,'live','acct_test') AS id`, [user, league]);
    expect(result.rows[0]?.id).toBe(id);
  });
  it("membership posting requires an approved 4000 rule and verified Stripe evidence", async () => {
    const id = await paidOrder(); await settle(id);
    await db.query(`INSERT INTO public.fin_category_rules VALUES($1,'membership','4000',true,null,'live')`, [rate]);
    await db.query(`INSERT INTO public.fin_stripe_objects VALUES('live','default','txn_fixture','balance_transaction',$1)`, [JSON.stringify({ amount: 15000, fee: 405, net: 14595, currency: "dkk" })]);
    const evidence = { category: "membership", gross_minor: 15000, fee_minor: 405, net_minor: 14595, source_ids: { membership_order: id, payment_intent: "pi_fixture" } };
    const insert = () => db.query(`INSERT INTO public.fin_journal_entries VALUES('posted',$1,$2,'live','default','txn_fixture')`, [JSON.stringify(evidence), rate]);
    await expect(insert()).rejects.toThrow("verificeret");
    await db.exec("UPDATE public.fin_category_rules SET approved_at=now()");
    await expect(insert()).resolves.toBeDefined();
    await db.exec("UPDATE public.fin_category_rules SET account_code='4100'");
    await expect(insert()).rejects.toThrow("verificeret");
  });
  it("membership accounting rejects wrong mode and mismatched amounts", async () => {
    const id = await paidOrder(); await settle(id);
    await db.query(`INSERT INTO public.fin_category_rules VALUES($1,'membership','4000',true,now(),'live')`, [rate]);
    const evidence = { category: "membership", gross_minor: 15000, fee_minor: 405, net_minor: 14595, source_ids: { membership_order: id, payment_intent: "pi_fixture" } };
    await db.query(`INSERT INTO public.fin_stripe_objects VALUES('live','default','txn_fixture','balance_transaction',$1)`, [JSON.stringify({ amount: 14999, fee: 405, net: 14594, currency: "dkk" })]);
    await expect(db.query(`INSERT INTO public.fin_journal_entries VALUES('posted',$1,$2,'live','default','txn_fixture')`, [JSON.stringify(evidence), rate])).rejects.toThrow("verificeret");
    await expect(db.query(`INSERT INTO public.fin_journal_entries VALUES('posted',$1,$2,'sandbox','default','txn_fixture')`, [JSON.stringify(evidence), rate])).rejects.toThrow("verificeret");
  });
});