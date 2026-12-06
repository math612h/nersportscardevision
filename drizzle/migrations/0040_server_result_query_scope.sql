DO $repair$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef('public.save_server_results(uuid,text,jsonb,jsonb,integer)'::regprocedure);
 IF position(E'AS $function$\nDECLARE' in definition)=0 THEN RAISE EXCEPTION 'Unexpected result function definition'; END IF;
 definition:=replace(definition,E'AS $function$\nDECLARE',E'AS $function$\n#variable_conflict use_column\nDECLARE');
 EXECUTE definition;
END $repair$;