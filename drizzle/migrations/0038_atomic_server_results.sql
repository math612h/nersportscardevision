CREATE OR REPLACE FUNCTION public.require_protest_parties() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN IF EXISTS(SELECT 1 FROM public.protests WHERE id=NEW.id AND server_key IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM public.protest_involved WHERE protest_id=NEW.id) THEN RAISE EXCEPTION 'Vælg mindst én indklaget kører. Brug samlet protestindsendelse.'; END IF; RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER require_protest_parties AFTER INSERT ON public.protests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.require_protest_parties();
REVOKE ALL ON FUNCTION public.require_protest_parties() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.require_protest_parties() TO service_role;
CREATE OR REPLACE FUNCTION public.result_server_key(_setup jsonb,_row jsonb) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT CASE WHEN _row->>'source_server'='am' OR _row->>'server_key'='server2' THEN 'server2' WHEN _row->>'source_server'='pro' OR _row->>'server_key'='server1' THEN 'server1' ELSE public.league_server_key(_setup,_row->>'car_class',_row->>'driver_category') END $$;
REVOKE ALL ON FUNCTION public.result_server_key(jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.result_server_key(jsonb,jsonb) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.save_server_results(_division uuid,_server text,_race jsonb,_quali jsonb,_round integer DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.divisions; l public.leagues; s jsonb; merged jsonb; qmerged jsonb; r jsonb; oldrow jsonb; rulings record; seconds numeric; points numeric; disqualified boolean; prepared jsonb:='[]'; confirmations jsonb;
BEGIN
 IF NOT (COALESCE(auth.role(),'')='service_role' OR (auth.uid() IS NOT NULL AND private.has_role(auth.uid(),'admin'))) THEN RAISE EXCEPTION 'Kun admins kan gemme resultater.'; END IF;
 IF _server NOT IN ('server1','server2','both') OR _server IS NULL THEN RAISE EXCEPTION 'Ugyldig server.'; END IF;
 IF (_race IS NOT NULL AND jsonb_typeof(_race)<>'array') OR (_quali IS NOT NULL AND jsonb_typeof(_quali)<>'array') THEN RAISE EXCEPTION 'Ugyldige resultater.'; END IF;
 SELECT * INTO d FROM public.divisions WHERE id=_division FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Afdeling findes ikke.'; END IF;
 SELECT * INTO l FROM public.leagues WHERE id=d.league_id;
 s:=COALESCE(d.settings,'{}');
 IF _race IS NOT NULL THEN
 FOR r IN SELECT value FROM jsonb_array_elements(_race) LOOP
 IF _server<>'both' AND public.result_server_key(l.server_setup,r)<>_server THEN CONTINUE; END IF;
 SELECT value INTO oldrow FROM jsonb_array_elements(COALESCE(s->'results','[]')) WHERE value->>'user_id'=r->>'user_id' AND value->>'car_class'=r->>'car_class' LIMIT 1;
 SELECT COALESCE(sum((p.verdict_details->'applied_penalties'->(r->>'user_id')->>'seconds')::numeric),0) AS seconds, COALESCE(sum((p.verdict_details->'applied_penalties'->(r->>'user_id')->>'points')::numeric),0) AS points, COALESCE(bool_or((p.verdict_details->'applied_penalties'->(r->>'user_id')->>'dsq')::boolean),false) AS dsq INTO rulings FROM public.protests p WHERE p.division_id=_division AND p.status='ruled' AND (p.server_key IS NULL OR p.server_key=public.result_server_key(l.server_setup,r));
 seconds:=greatest(COALESCE((r->>'penalty_seconds')::numeric,0),COALESCE((oldrow->>'penalty_seconds')::numeric,0),rulings.seconds);
 points:=greatest(COALESCE((r->>'penalty_points')::numeric,0),COALESCE((oldrow->>'penalty_points')::numeric,0),rulings.points);
 disqualified:=COALESCE((r->>'dsq')::boolean,false) OR COALESCE((oldrow->>'dsq')::boolean,false) OR rulings.dsq;
 r:=r || jsonb_build_object('penalty_seconds',seconds,'penalty_points',points,'dsq',disqualified,'server_key',public.result_server_key(l.server_setup,r),'effective_ms',CASE WHEN COALESCE((r->>'finish_time_ms')::numeric,0)>0 AND NOT COALESCE((r->>'dns')::boolean,false) AND NOT COALESCE((r->>'dnf')::boolean,false) THEN (r->>'finish_time_ms')::numeric+seconds*1000 ELSE 0 END);
 prepared:=prepared || jsonb_build_array(r);
 END LOOP;
 SELECT COALESCE(jsonb_agg(value),'[]') INTO merged FROM jsonb_array_elements(COALESCE(s->'results','[]')) WHERE _server<>'both' AND public.result_server_key(l.server_setup,value)<>_server;
 merged:=merged || prepared;
 -- Recalculate gross race points by class/category after restored time penalties. Judge point deductions remain separate.
 WITH rows AS (SELECT value AS r, ordinality AS ord FROM jsonb_array_elements(merged) WITH ORDINALITY), active AS (
 SELECT r,ord, max(COALESCE((r->>'laps')::numeric,0)) OVER(PARTITION BY r->>'car_class',r->>'driver_category') AS max_laps FROM rows WHERE NOT COALESCE((r->>'joiner')::boolean,false) AND NOT COALESCE((r->>'dns')::boolean,false) AND (COALESCE((r->>'source_position')::numeric,0)>0 OR COALESCE((r->>'effective_ms')::numeric,0)>0 OR COALESCE((r->>'laps')::numeric,0)>0)
 ), eligible AS (SELECT r,ord,row_number() OVER(PARTITION BY r->>'car_class',r->>'driver_category' ORDER BY COALESCE((r->>'laps')::numeric,0) DESC, CASE WHEN COALESCE((r->>'effective_ms')::numeric,0)>0 THEN (r->>'effective_ms')::numeric ELSE 1e18 END,COALESCE((r->>'source_position')::numeric,1e9),ord) AS pos FROM active WHERE NOT COALESCE((r->>'dsq')::boolean,false) AND COALESCE((r->>'laps')::numeric,0)>=ceil(max_laps*COALESCE((l.points_system->>'min_finish_percent')::numeric,0)/100))
 SELECT COALESCE(jsonb_agg(CASE WHEN COALESCE((rows.r->>'joiner')::boolean,false) THEN rows.r ELSE rows.r || jsonb_build_object('class_position',COALESCE(e.pos,0),'points',CASE WHEN e.pos IS NULL THEN 0 ELSE COALESCE((l.points_system->'points_per_position'->>((e.pos-1)::integer))::numeric,0) END,'status',CASE WHEN COALESCE((rows.r->>'dsq')::boolean,false) THEN 'dsq' ELSE rows.r->>'status' END) END ORDER BY rows.ord),'[]') INTO merged FROM rows LEFT JOIN eligible e ON e.ord=rows.ord;
 s:=s || jsonb_build_object('results',merged,'completed',true,'completed_at',COALESCE(s->>'completed_at',now()::text),'results_confirmed',false,'results_confirmed_at',NULL);
 confirmations:=COALESCE(s->'server_results_confirmed','{}');
 IF _server='both' THEN confirmations:=jsonb_build_object('server1',false,'server2',false); ELSE confirmations:=confirmations || jsonb_build_object(_server,false); END IF;
 s:=s || jsonb_build_object('server_results_confirmed',confirmations);
 END IF;
 IF _quali IS NOT NULL THEN
 SELECT COALESCE(jsonb_agg(value),'[]') INTO qmerged FROM jsonb_array_elements(COALESCE(s->'quali_results','[]')) WHERE _server<>'both' AND public.result_server_key(l.server_setup,value)<>_server;
 SELECT qmerged || COALESCE(jsonb_agg(value || jsonb_build_object('server_key',public.result_server_key(l.server_setup,value))),'[]') INTO qmerged FROM jsonb_array_elements(_quali) WHERE _server='both' OR public.result_server_key(l.server_setup,value)=_server;
 s:=s || jsonb_build_object('quali_results',qmerged);
 END IF;
 UPDATE public.divisions SET settings=s WHERE id=_division;
 -- Shared ledger rows and the display copy commit atomically. Include DNS/DNF and penalties even with no finishing position.
 DELETE FROM public.league_results WHERE division_id=_division AND ((session_type='race' AND _race IS NOT NULL) OR (session_type='qualifying' AND _quali IS NOT NULL));
 FOR r IN SELECT value || jsonb_build_object('session_type','race') FROM jsonb_array_elements(COALESCE(s->'results','[]')) WHERE _race IS NOT NULL UNION ALL SELECT value || jsonb_build_object('session_type','qualifying') FROM jsonb_array_elements(COALESCE(s->'quali_results','[]')) WHERE _quali IS NOT NULL LOOP
 IF r->>'user_id' IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=(r->>'user_id')::uuid) THEN CONTINUE; END IF;
 INSERT INTO public.league_results(user_id,league_id,division_id,round,track,layout,car_class,position,points,session_type,laps,time_penalty_ms,points_penalty,dsq,status,best_lap_ms)
 VALUES((r->>'user_id')::uuid,d.league_id,d.id,_round,COALESCE(d.track,''),d.layout,r->>'car_class',NULLIF(COALESCE((r->>'class_position')::integer,0),0),COALESCE((r->>'points')::numeric,0),r->>'session_type',NULLIF(r->>'laps','')::integer,CASE WHEN r->>'session_type'='race' THEN round(COALESCE((r->>'penalty_seconds')::numeric,0)*1000)::integer ELSE 0 END,CASE WHEN r->>'session_type'='race' THEN COALESCE((r->>'penalty_points')::numeric,0) ELSE 0 END,COALESCE((r->>'dsq')::boolean,false),r->>'status',NULLIF(r->>'best_lap_ms','')::integer);
 END LOOP;
 RETURN s;
END $$;
REVOKE ALL ON FUNCTION public.save_server_results(uuid,text,jsonb,jsonb,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_server_results(uuid,text,jsonb,jsonb,integer) TO authenticated,service_role;