ALTER TABLE public.leagues ADD COLUMN membership_required boolean NOT NULL DEFAULT false;
CREATE TABLE public.membership_checkout_settings (
 environment text PRIMARY KEY CHECK(environment IN ('sandbox','live')),
 stripe_account_id text, enabled boolean NOT NULL DEFAULT false,
 updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.membership_checkout_settings TO authenticated;
GRANT ALL ON public.membership_checkout_settings TO service_role;
ALTER TABLE public.membership_checkout_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY membership_settings_fin_read ON public.membership_checkout_settings FOR SELECT TO authenticated USING (cardinality(public.fin_my_roles()) > 0);
INSERT INTO public.membership_checkout_settings(environment) VALUES ('sandbox'),('live');
CREATE TABLE public.membership_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id),
 league_id uuid NOT NULL REFERENCES public.leagues(id), environment text NOT NULL CHECK(environment IN ('sandbox','live')),
 stripe_account_id text NOT NULL, rate_id uuid NOT NULL REFERENCES public.fin_membership_rates(id),
 amount_minor bigint NOT NULL CHECK(amount_minor > 0), currency text NOT NULL DEFAULT 'dkk' CHECK(currency='dkk'),
 period_months integer NOT NULL CHECK(period_months BETWEEN 1 AND 24),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','expired','failed','refunded')),
 stripe_session_id text, stripe_payment_intent_id text, paid_at timestamptz, valid_from timestamptz, valid_until timestamptz,
 refunded_minor bigint NOT NULL DEFAULT 0 CHECK(refunded_minor >= 0), expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(environment,stripe_account_id,stripe_session_id),
 UNIQUE(environment,stripe_account_id,stripe_payment_intent_id)
);
GRANT SELECT ON public.membership_orders TO authenticated;
GRANT ALL ON public.membership_orders TO service_role;
ALTER TABLE public.membership_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY membership_orders_own_read ON public.membership_orders FOR SELECT TO authenticated USING(user_id=auth.uid());
CREATE INDEX membership_orders_entitlement ON public.membership_orders(user_id,environment,stripe_account_id,status);
CREATE OR REPLACE FUNCTION public.membership_active_internal(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.membership_orders o JOIN public.membership_checkout_settings s ON s.environment='live' AND s.stripe_account_id=o.stripe_account_id
 WHERE o.user_id=_user AND o.environment='live' AND o.status='paid' AND o.valid_from <= now() AND o.valid_until > now());
$$;
REVOKE ALL ON FUNCTION public.membership_active_internal(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.membership_active_internal(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.my_membership_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.membership_active_internal(auth.uid()); $$;
REVOKE ALL ON FUNCTION public.my_membership_active() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.my_membership_active() TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.membership_settle(_order uuid,_account text,_env text,_session text,_pi text,_user uuid,_amount bigint,_currency text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.membership_orders; start_at timestamptz;
BEGIN
 SELECT * INTO o FROM public.membership_orders WHERE id=_order FOR UPDATE;
 IF o.id IS NULL OR o.stripe_account_id IS DISTINCT FROM _account OR o.environment IS DISTINCT FROM _env OR o.stripe_session_id IS DISTINCT FROM _session
 OR o.user_id IS DISTINCT FROM _user OR o.amount_minor IS DISTINCT FROM _amount OR o.currency IS DISTINCT FROM lower(_currency) OR coalesce(_pi,'') !~ '^pi_' THEN RAISE EXCEPTION 'Membership payment mismatch'; END IF;
 IF o.stripe_payment_intent_id IS NOT NULL AND o.stripe_payment_intent_id <> _pi THEN RAISE EXCEPTION 'Payment intent mismatch'; END IF;
 IF o.status='paid' THEN RETURN jsonb_build_object('status','already_paid'); END IF;
 IF o.status='refunded' THEN RETURN jsonb_build_object('status','refunded'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('membership|'||o.user_id||'|'||_account||'|'||_env));
 SELECT greatest(now(),coalesce(max(valid_until),now())) INTO start_at FROM public.membership_orders
 WHERE user_id=o.user_id AND environment=_env AND stripe_account_id=_account AND status='paid';
 UPDATE public.membership_orders SET status='paid',stripe_payment_intent_id=_pi,paid_at=now(),valid_from=start_at,valid_until=start_at+make_interval(months=>o.period_months) WHERE id=_order;
 RETURN jsonb_build_object('status','paid');
END $$;
REVOKE ALL ON FUNCTION public.membership_settle(uuid,text,text,text,text,uuid,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.membership_settle(uuid,text,text,text,text,uuid,bigint,text) TO service_role;
CREATE OR REPLACE FUNCTION public.membership_enrollment_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE league uuid; uid uuid; gated boolean; needs_check boolean := false;
BEGIN
 IF TG_TABLE_NAME='entries' THEN
  league:=NEW.league_id; uid:=NEW.user_id;
  IF TG_OP='INSERT' THEN needs_check:=NEW.withdrawn_at IS NULL;
  ELSE needs_check:=NEW.withdrawn_at IS NULL AND (OLD.withdrawn_at IS NOT NULL OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.league_id IS DISTINCT FROM OLD.league_id OR NEW.division_id IS DISTINCT FROM OLD.division_id OR (OLD.waitlist AND NOT NEW.waitlist)); END IF;
 ELSIF TG_TABLE_NAME='league_team_lineup' THEN
  SELECT league_id INTO league FROM public.league_team_entries WHERE id=NEW.league_team_entry_id; uid:=NEW.user_id;
  IF TG_OP='INSERT' THEN needs_check:=NEW.status <> 'declined' AND NEW.effective_until IS NULL;
  ELSE needs_check:=NEW.status <> 'declined' AND NEW.effective_until IS NULL AND (NEW.status IS DISTINCT FROM OLD.status OR OLD.effective_until IS NOT NULL OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.league_team_entry_id IS DISTINCT FROM OLD.league_team_entry_id); END IF;
 END IF;
 SELECT membership_required INTO gated FROM public.leagues WHERE id=league;
 IF needs_check AND coalesce(gated,false) AND NOT public.membership_active_internal(uid) THEN RAISE EXCEPTION 'Betal kontingent før tilmelding til denne liga.'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.membership_enrollment_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER membership_entry_guard BEFORE INSERT OR UPDATE ON public.entries FOR EACH ROW EXECUTE FUNCTION public.membership_enrollment_guard();
CREATE TRIGGER membership_lineup_guard BEFORE INSERT OR UPDATE ON public.league_team_lineup FOR EACH ROW EXECUTE FUNCTION public.membership_enrollment_guard();