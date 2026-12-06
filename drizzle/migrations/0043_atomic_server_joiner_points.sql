CREATE OR REPLACE FUNCTION public.replace_joiner_results(_division uuid,_rows jsonb,_user uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.divisions; merged jsonb; pending jsonb; r jsonb; round_number integer;
BEGIN
 SELECT * INTO d FROM public.divisions WHERE id=_division FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Afdeling findes ikke.'; END IF;
 SELECT round INTO round_number FROM public.league_results WHERE division_id=_division AND round IS NOT NULL LIMIT 1;
 SELECT COALESCE(jsonb_agg(value),'[]') INTO merged FROM jsonb_array_elements(COALESCE(d.settings->'results','[]')) WHERE NOT COALESCE((value->>'joiner')::boolean,false) OR (_user IS NOT NULL AND value->>'user_id'<>_user::text);
 SELECT COALESCE(jsonb_agg(value),'[]') INTO pending FROM jsonb_array_elements(_rows) WHERE COALESCE((value->>'joiner')::boolean,false) AND (_user IS NULL OR value->>'user_id'=_user::text) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(merged) old WHERE old->>'user_id'=value->>'user_id' AND old->>'car_class'=value->>'car_class');
 UPDATE public.divisions SET settings=COALESCE(settings,'{}') || jsonb_build_object('results',merged || pending) WHERE id=_division;
 DELETE FROM public.league_results WHERE division_id=_division AND session_type='race' AND status='joiner' AND (_user IS NULL OR user_id=_user);
 FOR r IN SELECT value FROM jsonb_array_elements(pending) LOOP
 IF r->>'user_id' IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=(r->>'user_id')::uuid) THEN CONTINUE; END IF;
 INSERT INTO public.league_results(user_id,league_id,division_id,round,track,layout,car_class,position,points,session_type,status,time_penalty_ms,points_penalty,dsq)
 VALUES((r->>'user_id')::uuid,d.league_id,d.id,round_number,COALESCE(d.track,d.name,'Ukendt'),d.layout,r->>'car_class',NULL,COALESCE((r->>'points')::numeric,0),'race','joiner',0,0,false);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.replace_joiner_results(uuid,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.replace_joiner_results(uuid,jsonb,uuid) TO service_role;