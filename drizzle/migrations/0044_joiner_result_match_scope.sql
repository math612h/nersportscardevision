DO $repair$
DECLARE definition text; before text := ' SELECT COALESCE(jsonb_agg(value),''[]'') INTO pending FROM jsonb_array_elements(_rows) WHERE COALESCE((value->>''joiner'')::boolean,false) AND (_user IS NULL OR value->>''user_id''=_user::text) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(merged) old WHERE old->>''user_id''=value->>''user_id'' AND old->>''car_class''=value->>''car_class'');';
BEGIN
 definition:=pg_get_functiondef('public.replace_joiner_results(uuid,jsonb,uuid)'::regprocedure);
 IF position(before in definition)=0 THEN RAISE EXCEPTION 'Unexpected joiner function'; END IF;
 definition:=replace(definition,before,' SELECT COALESCE(jsonb_agg(incoming.value),''[]'') INTO pending FROM jsonb_array_elements(_rows) incoming(value) WHERE COALESCE((incoming.value->>''joiner'')::boolean,false) AND (_user IS NULL OR incoming.value->>''user_id''=_user::text) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(merged) existing(value) WHERE existing.value->>''user_id''=incoming.value->>''user_id'' AND existing.value->>''car_class''=incoming.value->>''car_class'');');
 EXECUTE definition;
END $repair$;