-- Saving a division's results fired three full rating recomputes per row (delete + insert), which exceeded the 8 s request limit.
-- The result writers now defer those row triggers and refresh every affected rating once.
-- Results never change lap times, so the stored leaderboard component is reused and only the results component is recalculated.
CREATE OR REPLACE FUNCTION private.refresh_ratings_after_results(_league uuid,_users uuid[],_classes text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
DECLARE x record;
BEGIN
 PERFORM set_config('app.defer_result_ratings','off',true);
 IF COALESCE(cardinality(_users),0)=0 THEN RETURN; END IF;

 -- Drivers without a usable stored rating get the full calculation; it also skips deleted accounts.
 FOR x IN SELECT DISTINCT p.u,p.c FROM unnest(_users,_classes) p(u,c) WHERE p.u IS NOT NULL AND p.c IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM public.user_class_ratings r WHERE r.user_id=p.u AND r.car_class=p.c AND r.components ?& ARRAY['leaderboard_score','has_leaderboard_data','leaderboard_version_count']) LOOP
  PERFORM public.refresh_user_class_rating(x.u,x.c);
 END LOOP;
 FOR x IN SELECT DISTINCT p.u,p.c FROM unnest(_users,_classes) p(u,c) WHERE p.u IS NOT NULL AND p.c IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM public.user_league_ratings r WHERE r.user_id=p.u AND r.league_id=_league AND r.car_class=p.c AND r.components ?& ARRAY['leaderboard_score','has_leaderboard_data']) LOOP
  PERFORM public.refresh_user_league_rating(x.u,_league,x.c);
 END LOOP;

 -- Class rating: lap times decide when present, otherwise results.
 WITH pairs AS (SELECT DISTINCT p.u,p.c FROM unnest(_users,_classes) p(u,c)),
 platform AS (SELECT car_class,avg(position) AS pos FROM public.league_results WHERE session_type='race' AND car_class=ANY(_classes) GROUP BY car_class),
 own AS (SELECT user_id,car_class,avg(position) AS pos FROM public.league_results WHERE session_type='race' AND user_id=ANY(_users) GROUP BY user_id,car_class),
 calc AS (SELECT r.id,(r.components->>'has_leaderboard_data')::boolean AS has_lb,(r.components->>'leaderboard_score')::numeric AS lb,o.pos IS NOT NULL AS has_res,
  CASE WHEN o.pos IS NOT NULL AND pl.pos>0 THEN 50+50*(pl.pos-o.pos)/pl.pos ELSE 50 END AS res
  FROM pairs p JOIN public.user_class_ratings r ON r.user_id=p.u AND r.car_class=p.c LEFT JOIN own o ON o.user_id=p.u AND o.car_class=p.c LEFT JOIN platform pl ON pl.car_class=p.c)
 UPDATE public.user_class_ratings r SET score=round(CASE WHEN c.has_lb THEN c.lb ELSE c.res END,2),
  confidence=CASE WHEN c.has_lb THEN r.confidence WHEN c.has_res THEN 0.5 ELSE 0 END,
  components=r.components || jsonb_build_object('score',round(CASE WHEN c.has_lb THEN c.lb ELSE c.res END,2),'results_score',round(c.res,2),'has_results_data',c.has_res),updated_at=now()
 FROM calc c WHERE r.id=c.id;
 FOR x IN SELECT DISTINCT c FROM unnest(_classes) c WHERE c IS NOT NULL LOOP PERFORM public.refresh_class_percentiles(x.c); END LOOP;

 -- League rating: 20% lap times, 80% results.
 WITH pairs AS (SELECT DISTINCT p.u,p.c FROM unnest(_users,_classes) p(u,c)),
 platform AS (SELECT car_class,avg(position) AS pos FROM public.league_results WHERE session_type='race' AND car_class=ANY(_classes) GROUP BY car_class),
 own AS (SELECT user_id,car_class,avg(position) AS pos FROM public.league_results WHERE session_type='race' AND user_id=ANY(_users) GROUP BY user_id,car_class),
 calc AS (SELECT p.u,p.c,(r.components->>'has_leaderboard_data')::boolean AS has_lb,(r.components->>'leaderboard_score')::numeric AS lb,o.pos IS NOT NULL AS has_res,
  CASE WHEN o.pos IS NOT NULL AND pl.pos>0 THEN 50+50*(pl.pos-o.pos)/pl.pos ELSE 50 END AS res
  FROM pairs p JOIN public.user_league_ratings r ON r.user_id=p.u AND r.league_id=_league AND r.car_class=p.c LEFT JOIN own o ON o.user_id=p.u AND o.car_class=p.c LEFT JOIN platform pl ON pl.car_class=p.c)
 UPDATE public.user_league_ratings r SET score=round(0.2*c.lb+0.8*c.res,2),
  confidence=(CASE WHEN c.has_lb THEN 0.5 ELSE 0 END)+(CASE WHEN c.has_res THEN 0.5 ELSE 0 END),
  components=r.components || jsonb_build_object('score',round(0.2*c.lb+0.8*c.res,2),'results_score',round(c.res,2),'has_results_data',c.has_res),updated_at=now()
 FROM calc c WHERE r.user_id=c.u AND r.league_id=_league AND r.car_class=c.c;

 -- Teams: a round counts when at least two accepted lineup drivers took part.
 FOR x IN SELECT DISTINCT e.team_id FROM unnest(_users,_classes) p(u,c) JOIN public.entries e ON e.user_id=p.u AND e.car_class=p.c AND e.league_id=_league
  WHERE e.team_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.team_ratings r WHERE r.team_id=e.team_id AND r.components ?& ARRAY['leaderboard_score','has_leaderboard_data']) LOOP
  PERFORM public.refresh_team_rating(x.team_id);
 END LOOP;
 WITH affected AS (SELECT DISTINCT e.team_id FROM unnest(_users,_classes) p(u,c) JOIN public.entries e ON e.user_id=p.u AND e.car_class=p.c AND e.league_id=_league WHERE e.team_id IS NOT NULL),
 rounds AS (SELECT te.team_id,avg(lr.position) AS pos FROM public.league_team_entries te
  JOIN public.league_team_lineup tl ON tl.league_team_entry_id=te.id AND tl.status='accepted'
  JOIN public.league_results lr ON lr.league_id=te.league_id AND lr.car_class=te.car_class AND lr.user_id=tl.user_id AND lr.position IS NOT NULL
  WHERE te.status<>'withdrawn' GROUP BY te.league_id,lr.round,te.car_class,te.team_id HAVING count(*)>=2),
 platform AS (SELECT avg(pos) AS pos FROM rounds), own AS (SELECT team_id,avg(pos) AS pos FROM rounds GROUP BY team_id),
 calc AS (SELECT r.team_id,(r.components->>'has_leaderboard_data')::boolean AS has_lb,(r.components->>'leaderboard_score')::numeric AS lb,o.pos IS NOT NULL AS has_res,
  CASE WHEN o.pos IS NOT NULL AND pl.pos>0 THEN 50+50*(pl.pos-o.pos)/pl.pos ELSE 50 END AS res
  FROM affected a JOIN public.team_ratings r ON r.team_id=a.team_id LEFT JOIN own o ON o.team_id=a.team_id CROSS JOIN platform pl)
 UPDATE public.team_ratings r SET score=round(0.2*c.lb+0.8*c.res,2),
  confidence=(CASE WHEN c.has_lb THEN 0.5 ELSE 0 END)+(CASE WHEN c.has_res THEN 0.5 ELSE 0 END),
  components=r.components || jsonb_build_object('score',round(0.2*c.lb+0.8*c.res,2),'results_score',round(c.res,2),'has_results_data',c.has_res),updated_at=now()
 FROM calc c WHERE r.team_id=c.team_id;
 PERFORM public.refresh_team_percentiles();
END $fn$;
REVOKE ALL ON FUNCTION private.refresh_ratings_after_results(uuid,uuid[],text[]) FROM PUBLIC,anon,authenticated;

-- Row triggers stay for single-row changes, but step aside while a bulk writer is running.
DO $repair$
DECLARE f text; definition text; patched text;
BEGIN
 FOREACH f IN ARRAY ARRAY['trg_refresh_team_rating_on_results','trg_refresh_class_rating_on_results','trg_refresh_rating_on_league_results'] LOOP
  definition:=pg_get_functiondef(('public.'||f||'()')::regprocedure);
  patched:=regexp_replace(definition,'\nBEGIN\n',E'\nBEGIN\n  IF current_setting(''app.defer_result_ratings'',true)=''on'' THEN RETURN NULL; END IF;\n');
  IF patched=definition THEN RAISE EXCEPTION 'Could not patch %',f; END IF;
  EXECUTE patched;
 END LOOP;

 definition:=pg_get_functiondef('public.persist_server_results(uuid,text,jsonb,jsonb,integer)'::regprocedure);
 patched:=replace(definition,'confirmations jsonb;','confirmations jsonb; rating_users uuid[]; rating_classes text[];');
 patched:=replace(patched,' DELETE FROM public.league_results WHERE division_id=_division AND',E' SELECT array_agg(lr.user_id),array_agg(lr.car_class) INTO rating_users,rating_classes FROM public.league_results lr WHERE lr.division_id=_division;\n PERFORM set_config(''app.defer_result_ratings'',''on'',true);\n DELETE FROM public.league_results WHERE division_id=_division AND');
 patched:=replace(patched,E'\n RETURN s;\n',E'\n SELECT rating_users || array_agg(lr.user_id),rating_classes || array_agg(lr.car_class) INTO rating_users,rating_classes FROM public.league_results lr WHERE lr.division_id=_division;\n PERFORM private.refresh_ratings_after_results(d.league_id,rating_users,rating_classes);\n RETURN s;\n');
 IF position('rating_users uuid[]' IN patched)=0 OR position('defer_result_ratings' IN patched)=0 OR position('refresh_ratings_after_results' IN patched)=0 THEN RAISE EXCEPTION 'Could not patch persist_server_results'; END IF;
 EXECUTE patched;

 definition:=pg_get_functiondef('public.replace_joiner_results(uuid,jsonb,uuid)'::regprocedure);
 patched:=replace(definition,'round_number integer;','round_number integer; rating_users uuid[]; rating_classes text[];');
 patched:=replace(patched,' DELETE FROM public.league_results WHERE division_id=_division AND',E' SELECT array_agg(lr.user_id),array_agg(lr.car_class) INTO rating_users,rating_classes FROM public.league_results lr WHERE lr.division_id=_division AND lr.status=''joiner'' AND (_user IS NULL OR lr.user_id=_user);\n PERFORM set_config(''app.defer_result_ratings'',''on'',true);\n DELETE FROM public.league_results WHERE division_id=_division AND');
 patched:=regexp_replace(patched,'\n END LOOP;\nEND \$function\$',E'\n END LOOP;\n SELECT rating_users || array_agg(lr.user_id),rating_classes || array_agg(lr.car_class) INTO rating_users,rating_classes FROM public.league_results lr WHERE lr.division_id=_division AND lr.status=''joiner'' AND (_user IS NULL OR lr.user_id=_user);\n PERFORM private.refresh_ratings_after_results(d.league_id,rating_users,rating_classes);\nEND $function$');
 IF position('rating_users uuid[]' IN patched)=0 OR position('defer_result_ratings' IN patched)=0 OR position('refresh_ratings_after_results' IN patched)=0 THEN RAISE EXCEPTION 'Could not patch replace_joiner_results'; END IF;
 EXECUTE patched;
END $repair$;
