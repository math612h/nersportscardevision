CREATE OR REPLACE FUNCTION public.save_result_import(_division uuid,_key text,_import jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Kun admins kan gemme imports.'; END IF;
 IF _key IS NULL OR _key NOT IN ('pro_race','pro_qualifying','am_race','am_qualifying','both_race','both_qualifying') THEN RAISE EXCEPTION 'Ugyldig import.'; END IF;
 UPDATE public.divisions SET settings=COALESCE(settings,'{}') || jsonb_build_object('imports',COALESCE(settings->'imports','{}') || jsonb_build_object(_key,_import)) WHERE id=_division RETURNING settings INTO result;
 IF NOT FOUND THEN RAISE EXCEPTION 'Afdeling findes ikke.'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.save_result_import(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_result_import(uuid,text,jsonb) TO authenticated,service_role;