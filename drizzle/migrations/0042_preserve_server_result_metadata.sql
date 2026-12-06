DO $repair$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef('public.persist_server_results(uuid,text,jsonb,jsonb,integer)'::regprocedure);
 definition:=replace(definition,'confirmations:=COALESCE(s->''server_results_confirmed'',''{}'');','confirmations:=COALESCE(d.settings->''server_results_confirmed'',jsonb_build_object(''server1'',COALESCE((d.settings->>''results_confirmed'')::boolean,false),''server2'',COALESCE((d.settings->>''results_confirmed'')::boolean,false)));');
 definition:=replace(definition,' DELETE FROM public.league_results WHERE division_id=_division',E' _round:=COALESCE(_round,(SELECT round FROM public.league_results WHERE division_id=_division AND round IS NOT NULL LIMIT 1));\n DELETE FROM public.league_results WHERE division_id=_division');
 definition:=replace(definition,'status,best_lap_ms)', 'status,best_lap_ms,car_model,position_penalty)');
 definition:=replace(definition,'NULLIF(r->>''best_lap_ms'','''')::integer);','NULLIF(r->>''best_lap_ms'','''')::integer,r->>''car_model'',COALESCE((r->>''position_penalty'')::integer,0));');
 EXECUTE definition;
END $repair$;