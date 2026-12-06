DO $repair$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef('public.briefing_access(uuid,text)'::regprocedure);
 definition:=replace(definition,'briefing_open_minutes_before'')::integer,20)','briefing_open_minutes_before'')::integer,30)');
 definition:=replace(definition,' SELECT * INTO d FROM public.divisions WHERE id=_division;',E' SELECT * INTO d FROM public.divisions WHERE id=_division;\n IF NOT FOUND THEN RETURN jsonb_build_object(''allowed'',false); END IF;');
 EXECUTE definition;
END $repair$;
CREATE OR REPLACE FUNCTION public.raise_briefing_hand(_division uuid,_server text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT COALESCE((public.briefing_access(_division,_server)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Du har ikke adgang til denne briefing.'; END IF;
 INSERT INTO public.briefing_raised_hands(division_id,user_id,server_key,raised_at) VALUES(_division,auth.uid(),_server,now()) ON CONFLICT(division_id,user_id) DO UPDATE SET server_key=EXCLUDED.server_key,raised_at=EXCLUDED.raised_at;
END $$;
REVOKE ALL ON FUNCTION public.raise_briefing_hand(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.raise_briefing_hand(uuid,text) TO authenticated,service_role;
ALTER POLICY "Users can raise their own hand" ON public.briefing_raised_hands TO authenticated WITH CHECK(auth.uid()=user_id AND COALESCE((public.briefing_access(division_id,server_key)->>'allowed')::boolean,false));
ALTER POLICY "Division participants and admins view raised hands" ON public.briefing_raised_hands TO authenticated USING(COALESCE((public.briefing_access(division_id,server_key)->>'allowed')::boolean,false));