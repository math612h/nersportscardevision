CREATE OR REPLACE FUNCTION public.save_result_import(_division uuid,_key text,_import jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Kun admins kan gemme imports.'; END IF;
 IF _key IS NULL OR _key NOT IN ('pro_race','pro_qualifying','am_race','am_qualifying') THEN RAISE EXCEPTION 'Ugyldig import.'; END IF;
 UPDATE public.divisions SET settings=COALESCE(settings,'{}') || jsonb_build_object('imports',COALESCE(settings->'imports','{}') || jsonb_build_object(_key,_import)) WHERE id=_division RETURNING settings INTO result;
 IF NOT FOUND THEN RAISE EXCEPTION 'Afdeling findes ikke.'; END IF;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.patch_division_settings(_division uuid,_patch jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Kun admins kan ændre afdelinger.'; END IF;
 IF jsonb_typeof(_patch)<>'object' OR _patch-ARRAY['temperature','weather','event_settings','completed','results_published','results_published_at','results_confirmed','results_confirmed_at','server_results_confirmed']::text[]<>'{}'::jsonb THEN RAISE EXCEPTION 'Ugyldige afdelingsindstillinger.'; END IF;
 UPDATE public.divisions SET settings=COALESCE(settings,'{}') || _patch WHERE id=_division RETURNING settings INTO result;
 IF NOT FOUND THEN RAISE EXCEPTION 'Afdeling findes ikke.'; END IF;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.recalculate_league_results(_league uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.divisions; total integer:=0;
BEGIN
 IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Kun admins kan genberegne resultater.'; END IF;
 FOR d IN SELECT * FROM public.divisions WHERE league_id=_league ORDER BY id FOR UPDATE LOOP
 IF jsonb_array_length(COALESCE(d.settings->'results','[]'))=0 THEN CONTINUE; END IF;
 PERFORM public.persist_server_results(d.id,'both',d.settings->'results',NULL,NULL);
 total:=total+jsonb_array_length(d.settings->'results');
 END LOOP;
 RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.save_result_import(uuid,text,jsonb),public.patch_division_settings(uuid,jsonb),public.recalculate_league_results(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_result_import(uuid,text,jsonb),public.patch_division_settings(uuid,jsonb),public.recalculate_league_results(uuid) TO authenticated,service_role;