CREATE OR REPLACE FUNCTION public.confirm_server_results(_division uuid,_server text,_confirmed boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.divisions; l public.leagues; flags jsonb; key text; all_confirmed boolean; has_second boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Kun admins kan bekræfte resultater.'; END IF;
 IF _server IS NULL OR _server NOT IN ('server1','server2','both') THEN RAISE EXCEPTION 'Ugyldig server.'; END IF;
 SELECT * INTO d FROM public.divisions WHERE id=_division FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Afdeling findes ikke.'; END IF;
 SELECT * INTO l FROM public.leagues WHERE id=d.league_id;
 flags:=COALESCE(d.settings->'server_results_confirmed',jsonb_build_object('server1',COALESCE((d.settings->>'results_confirmed')::boolean,false),'server2',COALESCE((d.settings->>'results_confirmed')::boolean,false)));
 has_second:=jsonb_array_length(COALESCE(l.server_setup->'server2_classes','[]'))>0;
 FOREACH key IN ARRAY CASE WHEN _server='both' THEN CASE WHEN has_second THEN ARRAY['server1','server2'] ELSE ARRAY['server1'] END ELSE ARRAY[_server] END LOOP
 IF _confirmed AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(d.settings->'results','[]')) r WHERE public.result_server_key(l.server_setup,r)=key AND NOT COALESCE((r->>'joiner')::boolean,false) AND (COALESCE((r->>'class_position')::integer,0)>0 OR COALESCE((r->>'laps')::integer,0)>0)) THEN RAISE EXCEPTION 'Gem løbsresultater for serveren før bekræftelse.'; END IF;
 flags:=flags || jsonb_build_object(key,_confirmed);
 END LOOP;
 all_confirmed:=COALESCE((flags->>'server1')::boolean,false) AND (NOT has_second OR COALESCE((flags->>'server2')::boolean,false));
 UPDATE public.divisions SET settings=COALESCE(settings,'{}') || jsonb_build_object('server_results_confirmed',flags,'results_confirmed',all_confirmed,'results_confirmed_at',CASE WHEN all_confirmed THEN now()::text ELSE NULL END,'results_confirmed_by',auth.uid()) WHERE id=_division;
END $$;
REVOKE ALL ON FUNCTION public.confirm_server_results(uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.confirm_server_results(uuid,text,boolean) TO authenticated,service_role;