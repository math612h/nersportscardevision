ALTER TABLE public.divisions ADD COLUMN IF NOT EXISTS sort_order integer;
UPDATE public.divisions d SET sort_order = s.rn FROM (SELECT id, row_number() OVER (PARTITION BY league_id ORDER BY race_date NULLS LAST, created_at) AS rn FROM public.divisions) s WHERE s.id = d.id;
CREATE OR REPLACE FUNCTION public.patch_division_settings(_division uuid,_patch jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Kun admins kan ændre afdelinger.'; END IF;
 IF jsonb_typeof(_patch)<>'object' OR _patch-ARRAY['temperature','weather','weather_mode','event_settings','completed','results_published','results_published_at','results_confirmed','results_confirmed_at','server_results_confirmed']::text[]<>'{}'::jsonb THEN RAISE EXCEPTION 'Ugyldige afdelingsindstillinger.'; END IF;
 UPDATE public.divisions SET settings=COALESCE(settings,'{}') || _patch WHERE id=_division RETURNING settings INTO result;
 IF NOT FOUND THEN RAISE EXCEPTION 'Afdeling findes ikke.'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.patch_division_settings(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.patch_division_settings(uuid,jsonb) TO authenticated,service_role;