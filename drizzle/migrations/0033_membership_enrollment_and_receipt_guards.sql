CREATE OR REPLACE FUNCTION public.membership_check_enrollment(_league uuid,_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE l public.leagues;
BEGIN
 SELECT * INTO l FROM public.leagues WHERE id=_league;
 IF coalesce(l.membership_required,false) THEN
  IF NOT l.published OR l.signup_opens_at IS NULL OR l.signup_opens_at>now() THEN RAISE EXCEPTION 'Tilmelding er lukket'; END IF;
  IF NOT public.membership_active_internal(_user) THEN RAISE EXCEPTION 'Betal kontingent før tilmelding til denne liga.'; END IF;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.membership_check_enrollment(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.membership_check_enrollment(uuid,uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.membership_enrollment_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE league uuid; uid uuid; needs_check boolean := false;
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
 IF needs_check THEN PERFORM public.membership_check_enrollment(league,uid); END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.membership_finance_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.membership_orders; r public.fin_category_rules; bt jsonb;
BEGIN
 IF NEW.status='posted' AND NEW.proposal->>'category'='membership' THEN
  SELECT * INTO o FROM public.membership_orders WHERE id=(NEW.proposal->'source_ids'->>'membership_order')::uuid;
  SELECT * INTO r FROM public.fin_category_rules WHERE id=NEW.category_rule_id;
  SELECT data INTO bt FROM public.fin_stripe_objects WHERE environment=NEW.environment AND stripe_account_id=NEW.stripe_account_id AND stripe_id=NEW.source_key AND object_type='balance_transaction';
  IF NEW.environment<>'live' OR o.id IS NULL OR o.environment<>'live' OR o.paid_at IS NULL OR o.status NOT IN ('paid','refunded')
    OR o.stripe_payment_intent_id IS DISTINCT FROM (NEW.proposal->'source_ids'->>'payment_intent')
    OR NOT EXISTS(SELECT 1 FROM public.membership_checkout_settings WHERE environment='live' AND stripe_account_id=o.stripe_account_id)
    OR r.id IS NULL OR r.category<>'membership' OR r.account_code<>'4000' OR NOT r.active OR r.approved_at IS NULL OR (r.environment IS NOT NULL AND r.environment<>'live')
    OR bt IS NULL OR (bt->>'amount')::bigint<>o.amount_minor OR (bt->>'amount')::bigint<>(NEW.proposal->>'gross_minor')::bigint
    OR (bt->>'fee')::bigint<>(NEW.proposal->>'fee_minor')::bigint OR (bt->>'net')::bigint<>(NEW.proposal->>'net_minor')::bigint
    OR lower(bt->>'currency')<>'dkk' THEN RAISE EXCEPTION 'Kontingentpost mangler verificeret betaling, regel eller Stripe-bilag'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.membership_finance_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER membership_finance_guard BEFORE INSERT OR UPDATE ON public.fin_journal_entries FOR EACH ROW EXECUTE FUNCTION public.membership_finance_guard();