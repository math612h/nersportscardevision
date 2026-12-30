-- Drivers can move to another car class until the league's car lock.
-- The old sign-up is ended and a new one inserted in one transaction, so every sign-up trigger applies
-- and results in the old class keep their entry.
CREATE FUNCTION public.change_my_entry_class(_league uuid,_car_class text,_driver_category text,_car_model text,_team uuid,_accept_waitlist boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
DECLARE l record; old public.entries; new_waitlist boolean;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Du skal være logget ind.' USING ERRCODE='42501'; END IF;
 SELECT car_lock_never,car_lock_at INTO l FROM public.leagues WHERE id=_league FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ligaen findes ikke.' USING ERRCODE='check_violation'; END IF;
 IF NOT COALESCE(l.car_lock_never,false) AND l.car_lock_at IS NOT NULL AND l.car_lock_at<=now() AND NOT private.has_role(auth.uid(),'admin'::app_role) THEN
  RAISE EXCEPTION 'Bilvalget er låst, så klassen kan ikke længere ændres.' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO old FROM public.entries WHERE league_id=_league AND user_id=auth.uid() AND division_id IS NULL AND withdrawn_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Du er ikke tilmeldt denne liga.' USING ERRCODE='check_violation'; END IF;
 IF old.car_class=_car_class THEN RAISE EXCEPTION 'Du er allerede tilmeldt denne klasse.' USING ERRCODE='check_violation'; END IF;
 IF NULLIF(btrim(_car_model),'') IS NULL THEN RAISE EXCEPTION 'Vælg din bil.' USING ERRCODE='check_violation'; END IF;
 IF _team IS NOT NULL AND NOT private.is_team_member(_team,auth.uid()) THEN RAISE EXCEPTION 'Du kan kun vælge et team, du selv er medlem af.' USING ERRCODE='42501'; END IF;

 UPDATE public.entries SET withdrawn_at=now(),waitlist=false WHERE id=old.id;
 UPDATE public.league_team_lineup SET effective_until=now() WHERE league_id=_league AND user_id=auth.uid() AND effective_until IS NULL;
 INSERT INTO public.entries(league_id,user_id,driver_name,car_class,driver_category,car_model,team_id,waitlist)
 VALUES(_league,auth.uid(),old.driver_name,_car_class,_driver_category,btrim(_car_model),_team,false) RETURNING waitlist INTO new_waitlist;
 IF new_waitlist AND NOT COALESCE(old.waitlist,false) AND NOT COALESCE(_accept_waitlist,false) THEN
  RAISE EXCEPTION 'Klassen er fyldt. Du har beholdt din nuværende plads.' USING ERRCODE='check_violation';
 END IF;
 RETURN jsonb_build_object('waitlist',COALESCE(new_waitlist,false));
END $fn$;
REVOKE ALL ON FUNCTION public.change_my_entry_class(uuid,text,text,text,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.change_my_entry_class(uuid,text,text,text,uuid,boolean) TO authenticated;
