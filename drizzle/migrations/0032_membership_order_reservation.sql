CREATE OR REPLACE FUNCTION public.membership_create_order(_user uuid,_league uuid,_env text,_account text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.membership_orders; r public.fin_membership_rates; l public.leagues; cfg public.membership_checkout_settings;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('membership_order|'||_user||'|'||_env||'|'||_account));
 SELECT * INTO cfg FROM public.membership_checkout_settings WHERE environment=_env;
 IF NOT coalesce(cfg.enabled,false) OR cfg.stripe_account_id IS DISTINCT FROM _account THEN RAISE EXCEPTION 'Kontingentbetaling er ikke aktiveret'; END IF;
 SELECT * INTO l FROM public.leagues WHERE id=_league;
 IF l.id IS NULL OR NOT l.membership_required OR NOT l.published OR l.signup_opens_at IS NULL OR l.signup_opens_at>now() THEN RAISE EXCEPTION 'Tilmelding er lukket'; END IF;
 IF EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user AND role='guest') OR (l.approved_only AND NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=_user AND approved)) THEN RAISE EXCEPTION 'Profilen kan ikke tilmelde sig'; END IF;
 IF EXISTS(SELECT 1 FROM public.membership_orders WHERE user_id=_user AND environment=_env AND stripe_account_id=_account AND status='paid' AND valid_until>now()) THEN RAISE EXCEPTION 'Kontingent er allerede betalt'; END IF;
 SELECT * INTO o FROM public.membership_orders WHERE user_id=_user AND league_id=_league AND environment=_env AND stripe_account_id=_account AND status='pending' AND expires_at>now() ORDER BY created_at LIMIT 1;
 IF o.id IS NOT NULL THEN RETURN o.id; END IF;
 UPDATE public.membership_orders SET status='expired' WHERE user_id=_user AND environment=_env AND stripe_account_id=_account AND status='pending' AND expires_at<=now();
 SELECT * INTO r FROM public.fin_membership_rates WHERE effective_from <= (now() AT TIME ZONE 'Europe/Copenhagen')::date ORDER BY effective_from DESC,created_at DESC LIMIT 1;
 IF r.id IS NULL OR r.amount_minor <= 0 OR lower(r.currency)<>'dkk' OR r.period_months NOT BETWEEN 1 AND 24 THEN RAISE EXCEPTION 'Ingen gyldig kontingentsats'; END IF;
 INSERT INTO public.membership_orders(user_id,league_id,environment,stripe_account_id,rate_id,amount_minor,period_months) VALUES(_user,_league,_env,_account,r.id,r.amount_minor,r.period_months) RETURNING id INTO o.id;
 RETURN o.id;
END $$;
REVOKE ALL ON FUNCTION public.membership_create_order(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.membership_create_order(uuid,uuid,text,text) TO service_role;