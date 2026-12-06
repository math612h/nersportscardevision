DO $repair$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef('public.protest_participants(uuid,text)'::regprocedure);
 definition:=replace(definition,'public.league_server_key(c.server_setup,r->>''car_class'',r->>''driver_category'')=_server','public.result_server_key(c.server_setup,r)=_server');
 definition:=replace(definition,'AND public.league_server_key(c.server_setup,e.car_class,e.driver_category)=_server','AND COALESCE((SELECT public.result_server_key(c.server_setup,result.value) FROM jsonb_array_elements(COALESCE(c.settings->''results'',''[]''::jsonb)) result(value) WHERE result.value->>''user_id''=e.user_id::text AND result.value->>''car_class''=e.car_class AND NOT COALESCE((result.value->>''joiner'')::boolean,false) LIMIT 1),public.league_server_key(c.server_setup,e.car_class,e.driver_category))=_server');
 EXECUTE definition;
END $repair$;
CREATE OR REPLACE FUNCTION public.require_remaining_protest_parties() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.protests WHERE id=OLD.protest_id AND server_key IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM public.protest_involved WHERE protest_id=OLD.protest_id) THEN RAISE EXCEPTION 'Sagen skal fortsat have mindst én involveret kører.'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER require_remaining_protest_parties AFTER DELETE ON public.protest_involved DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.require_remaining_protest_parties();
REVOKE ALL ON FUNCTION public.require_remaining_protest_parties() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.require_remaining_protest_parties() TO service_role;