DO $clone$
DECLARE definition text; gate text := ' IF NOT (COALESCE(auth.role(),'''')=''service_role'' OR (auth.uid() IS NOT NULL AND private.has_role(auth.uid(),''admin''))) THEN RAISE EXCEPTION ''Kun admins kan gemme resultater.''; END IF;';
BEGIN
 definition:=pg_get_functiondef('public.save_server_results(uuid,text,jsonb,jsonb,integer)'::regprocedure);
 IF position(gate in definition)=0 THEN RAISE EXCEPTION 'Unexpected result guard'; END IF;
 definition:=replace(definition,'public.save_server_results(','public.persist_server_results(');
 definition:=replace(definition,gate,'');
 EXECUTE definition;
END $clone$;
REVOKE ALL ON FUNCTION public.persist_server_results(uuid,text,jsonb,jsonb,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.persist_server_results(uuid,text,jsonb,jsonb,integer) TO service_role;
COMMENT ON FUNCTION public.persist_server_results(uuid,text,jsonb,jsonb,integer) IS 'Internal locked result writer. Only guarded admin-save and steward-ruling functions may call it; not a user RPC.';
CREATE OR REPLACE FUNCTION public.save_server_results(_division uuid,_server text,_race jsonb,_quali jsonb,_round integer DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT (COALESCE(auth.role(),'')='service_role' OR (auth.uid() IS NOT NULL AND private.has_role(auth.uid(),'admin'))) THEN RAISE EXCEPTION 'Kun admins kan gemme resultater.'; END IF;
 RETURN public.persist_server_results(_division,_server,_race,_quali,_round);
END $$;
CREATE OR REPLACE FUNCTION public.rule_server_protest(_protest uuid,_outcome text,_reason text,_targets uuid[],_seconds numeric DEFAULT 0,_points numeric DEFAULT 0) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.protests; d public.divisions; l public.leagues; details jsonb; applied jsonb:='{}'; old_applied jsonb; uid uuid; r jsonb; old_pen jsonb; new_pen jsonb; adjusted jsonb:='[]'; scope text;
BEGIN
 IF auth.uid() IS NULL OR NOT (private.has_role(auth.uid(),'admin') OR private.has_role(auth.uid(),'steward')) THEN RAISE EXCEPTION 'Kun admins og stewards kan afgøre protester.'; END IF;
 IF _outcome IS NULL OR _outcome NOT IN ('no_penalty','warning','time_penalty','point_penalty','disqualified') OR length(btrim(COALESCE(_reason,''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Kontrollér afgørelsen og begrundelsen.'; END IF;
 SELECT * INTO p FROM public.protests WHERE id=_protest;
 IF NOT FOUND THEN RAISE EXCEPTION 'Protesten findes ikke.'; END IF;
 SELECT * INTO d FROM public.divisions WHERE id=p.division_id FOR UPDATE;
 SELECT * INTO p FROM public.protests WHERE id=_protest FOR UPDATE;
 SELECT * INTO l FROM public.leagues WHERE id=d.league_id;
 IF _outcome<>'no_penalty' AND COALESCE(cardinality(_targets),0)=0 THEN RAISE EXCEPTION 'Vælg mindst én kører.'; END IF;
 IF (_outcome='time_penalty' AND COALESCE(_seconds,0)<=0) OR (_outcome='point_penalty' AND COALESCE(_points,0)<=0) THEN RAISE EXCEPTION 'Angiv en positiv straf.'; END IF;
 FOR uid IN SELECT DISTINCT unnest(_targets) LOOP
 IF uid IS NULL OR (uid IS DISTINCT FROM p.submitted_by AND NOT EXISTS(SELECT 1 FROM public.protest_involved WHERE protest_id=p.id AND user_id=uid)) THEN RAISE EXCEPTION 'Straffe må kun gives til sagens involverede.'; END IF;
 applied:=applied || jsonb_build_object(uid::text,CASE _outcome WHEN 'time_penalty' THEN jsonb_build_object('seconds',_seconds) WHEN 'point_penalty' THEN jsonb_build_object('points',_points) WHEN 'disqualified' THEN jsonb_build_object('dsq',true) ELSE '{}'::jsonb END);
 END LOOP;
 old_applied:=COALESCE(p.verdict_details->'applied_penalties','{}');
 scope:=COALESCE(p.server_key,'both');
 FOR r IN SELECT value FROM jsonb_array_elements(COALESCE(d.settings->'results','[]')) LOOP
 IF scope<>'both' AND public.result_server_key(l.server_setup,r)<>scope THEN CONTINUE; END IF;
 old_pen:=COALESCE(old_applied->(r->>'user_id'),'{}'); new_pen:=COALESCE(applied->(r->>'user_id'),'{}');
 adjusted:=adjusted || jsonb_build_array(r || jsonb_build_object('penalty_seconds',greatest(0,COALESCE((r->>'penalty_seconds')::numeric,0)-COALESCE((old_pen->>'seconds')::numeric,0))+COALESCE((new_pen->>'seconds')::numeric,0),'penalty_points',greatest(0,COALESCE((r->>'penalty_points')::numeric,0)-COALESCE((old_pen->>'points')::numeric,0))+COALESCE((new_pen->>'points')::numeric,0),'dsq',COALESCE((new_pen->>'dsq')::boolean,false) OR (NOT COALESCE((old_pen->>'dsq')::boolean,false) AND COALESCE((r->>'dsq')::boolean,false))));
 END LOOP;
 details:=jsonb_build_object('penalized_user_ids',COALESCE(to_jsonb(_targets),'[]'),'applied_penalties',applied);
 IF _outcome='time_penalty' THEN details:=details || jsonb_build_object('seconds',_seconds); END IF;
 IF _outcome='point_penalty' THEN details:=details || jsonb_build_object('points',_points); END IF;
 UPDATE public.protests SET status='ruled',verdict_outcome=_outcome::public.verdict_outcome,verdict_reason=btrim(_reason),verdict_details=details,ruled_by=auth.uid(),ruled_at=now() WHERE id=_protest;
 -- Replace only the adjusted server copy under the same row lock, allowing an edited ruling to remove its old component.
 UPDATE public.divisions SET settings=settings || jsonb_build_object('results',COALESCE((SELECT jsonb_agg(value) FROM jsonb_array_elements(COALESCE(d.settings->'results','[]')) WHERE scope<>'both' AND public.result_server_key(l.server_setup,value)<>scope),'[]') || adjusted) WHERE id=d.id;
 PERFORM public.persist_server_results(d.id,scope,adjusted,NULL,NULL);
END $$;
REVOKE ALL ON FUNCTION public.rule_server_protest(uuid,text,text,uuid[],numeric,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.rule_server_protest(uuid,text,text,uuid[],numeric,numeric) TO authenticated,service_role;