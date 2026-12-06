ALTER TABLE public.leagues ADD COLUMN protest_open_delay_hours numeric NOT NULL DEFAULT 1 CHECK (protest_open_delay_hours >= 0 AND protest_open_delay_hours <= 168), ADD COLUMN protest_window_hours numeric NOT NULL DEFAULT 24 CHECK (protest_window_hours > 0 AND protest_window_hours <= 720);
ALTER TABLE public.divisions ADD COLUMN protest_open_delay_hours numeric CHECK (protest_open_delay_hours >= 0 AND protest_open_delay_hours <= 168), ADD COLUMN protest_window_hours numeric CHECK (protest_window_hours > 0 AND protest_window_hours <= 720);
ALTER TABLE public.protests ADD COLUMN server_key text CHECK (server_key IN ('server1','server2')), ADD COLUMN server_name_snapshot text, ADD COLUMN race_start_at timestamptz, ADD COLUMN window_opens_at timestamptz, ADD COLUMN window_closes_at timestamptz;
CREATE INDEX protests_division_server_idx ON public.protests(division_id,server_key);
CREATE OR REPLACE FUNCTION public.league_server_key(_setup jsonb, _class text, _category text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
 SELECT CASE WHEN COALESCE(_setup->'server2_classes','[]'::jsonb) ? (btrim(COALESCE(_class,'')) || '|' || btrim(COALESCE(_category,''))) OR COALESCE(_setup->'server2_classes','[]'::jsonb) ? (btrim(COALESCE(_class,'')) || '|') THEN 'server2' ELSE 'server1' END
$$;
REVOKE ALL ON FUNCTION public.league_server_key(jsonb,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.league_server_key(jsonb,text,text) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.protest_participants(_division uuid, _server text) RETURNS TABLE(user_id uuid,driver_name text,car_class text,driver_category text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 WITH context AS (
 SELECT d.*, l.server_setup, CASE WHEN _server='server2' THEN COALESCE(d.am_race_date,d.race_date) ELSE d.race_date END AS start_at
 FROM public.divisions d JOIN public.leagues l ON l.id=d.league_id WHERE d.id=_division
 ), raced AS (
 SELECT (r->>'user_id')::uuid AS uid, COALESCE(r->>'driver_name','Kører') AS name, r->>'car_class' AS cls, r->>'driver_category' AS cat
 FROM context c CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.settings->'results','[]'::jsonb)) r
 WHERE r->>'user_id' IS NOT NULL AND COALESCE((r->>'joiner')::boolean,false)=false AND COALESCE((r->>'dns')::boolean,false)=false AND COALESCE(r->>'status','') NOT IN ('dns','joiner')
 AND public.league_server_key(c.server_setup,r->>'car_class',r->>'driver_category')=_server
 ), registered AS (
 SELECT e.user_id,e.driver_name,e.car_class,e.driver_category
 FROM context c JOIN public.entries e ON e.league_id=c.league_id
 WHERE (e.division_id IS NULL OR e.division_id=c.id) AND NOT e.waitlist
 AND e.created_at <= c.start_at AND (e.withdrawn_at IS NULL OR e.withdrawn_at >= c.start_at)
 AND public.league_server_key(c.server_setup,e.car_class,e.driver_category)=_server
 AND NOT EXISTS (SELECT 1 FROM public.division_absences a WHERE a.division_id=c.id AND a.user_id=e.user_id)
 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(c.settings->'results','[]'::jsonb)) r WHERE r->>'user_id'=e.user_id::text AND r->>'car_class'=e.car_class AND (COALESCE((r->>'dns')::boolean,false) OR r->>'status' IN ('dns','joiner')))
 ) SELECT DISTINCT ON (uid,cls) uid,name,cls,cat FROM (SELECT uid,name,cls,cat,0 AS priority FROM raced UNION ALL SELECT user_id,driver_name,car_class,driver_category,1 FROM registered) p ORDER BY uid,cls,priority
$$;
REVOKE ALL ON FUNCTION public.protest_participants(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.protest_participants(uuid,text) TO service_role;
CREATE OR REPLACE FUNCTION public.protest_context(_division uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE d record; result jsonb:='[]'; k text; start_at timestamptz; opens_at timestamptz; closes_at timestamptz; participants jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Log ind for at se protestmuligheder.'; END IF;
 SELECT dv.*, l.server_setup,l.published, l.protest_open_delay_hours AS league_delay,l.protest_window_hours AS league_window INTO d FROM public.divisions dv JOIN public.leagues l ON l.id=dv.league_id WHERE dv.id=_division;
 IF NOT FOUND OR (NOT d.published AND NOT private.has_role(auth.uid(),'admin')) THEN RAISE EXCEPTION 'Afdeling ikke tilgængelig.'; END IF;
 FOREACH k IN ARRAY ARRAY['server1','server2'] LOOP
 start_at:=CASE WHEN k='server2' THEN COALESCE(d.am_race_date,d.race_date) ELSE d.race_date END;
 opens_at:= start_at + make_interval(secs => (COALESCE(d.protest_open_delay_hours,d.league_delay)*3600)::double precision);
 closes_at:=opens_at + make_interval(secs => (COALESCE(d.protest_window_hours,d.league_window)*3600)::double precision);
 IF EXISTS (SELECT 1 FROM public.protest_participants(_division,k) p WHERE p.user_id=auth.uid()) THEN
 SELECT COALESCE(jsonb_agg(to_jsonb(p)),'[]') INTO participants FROM public.protest_participants(_division,k) p WHERE p.user_id<>auth.uid();
 result:=result || jsonb_build_array(jsonb_build_object('server_key',k,'server_name',COALESCE(NULLIF(btrim(d.server_setup->>(k || '_name')),''),CASE WHEN k='server1' THEN 'Pro-serveren' ELSE 'Am-serveren' END),'race_start_at',start_at,'opens_at',opens_at,'closes_at',closes_at,'participants',participants));
 END IF;
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.protest_context(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.protest_context(uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.guard_protest_submission() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d record; used integer;
BEGIN
 IF TG_OP='UPDATE' THEN
 IF NEW.division_id IS DISTINCT FROM OLD.division_id OR NEW.submitted_by IS DISTINCT FROM OLD.submitted_by OR NEW.server_key IS DISTINCT FROM OLD.server_key OR NEW.race_start_at IS DISTINCT FROM OLD.race_start_at OR NEW.window_opens_at IS DISTINCT FROM OLD.window_opens_at OR NEW.window_closes_at IS DISTINCT FROM OLD.window_closes_at OR NEW.server_name_snapshot IS DISTINCT FROM OLD.server_name_snapshot THEN RAISE EXCEPTION 'Sagens deltagelse og frist kan ikke ændres.'; END IF;
 RETURN NEW;
 END IF;
 IF auth.uid() IS NULL OR NEW.submitted_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Protesten skal indsendes af dig selv.'; END IF;
 IF NEW.server_key IS NULL THEN RAISE EXCEPTION 'Vælg løbets server.'; END IF;
 SELECT dv.*, l.server_setup,l.published,l.protest_tickets_per_season,l.protest_open_delay_hours AS league_delay,l.protest_window_hours AS league_window INTO d FROM public.divisions dv JOIN public.leagues l ON l.id=dv.league_id WHERE dv.id=NEW.division_id;
 IF NOT FOUND OR (NOT d.published AND NOT private.has_role(auth.uid(),'admin')) THEN RAISE EXCEPTION 'Afdeling ikke tilgængelig.'; END IF;
 NEW.race_start_at:=CASE WHEN NEW.server_key='server2' THEN COALESCE(d.am_race_date,d.race_date) ELSE d.race_date END;
 NEW.window_opens_at:=NEW.race_start_at + make_interval(secs=>(COALESCE(d.protest_open_delay_hours,d.league_delay)*3600)::double precision);
 NEW.window_closes_at:=NEW.window_opens_at + make_interval(secs=>(COALESCE(d.protest_window_hours,d.league_window)*3600)::double precision);
 IF NEW.race_start_at IS NULL OR now()<NEW.window_opens_at OR now()>=NEW.window_closes_at THEN RAISE EXCEPTION 'Protestvinduet er ikke åbent for denne server.'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.protest_participants(NEW.division_id,NEW.server_key) p WHERE p.user_id=auth.uid()) THEN RAISE EXCEPTION 'Kun deltagere på denne server kan indsende protest.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(d.league_id::text || auth.uid()::text,0));
 SELECT count(*) INTO used FROM public.protests p JOIN public.divisions dv ON dv.id=p.division_id WHERE dv.league_id=d.league_id AND p.submitted_by=auth.uid() AND p.status='ruled' AND p.verdict_outcome='no_penalty';
 IF used>=d.protest_tickets_per_season THEN RAISE EXCEPTION 'Du har ingen protest-billetter tilbage i denne liga.'; END IF;
 IF NEW.status::text <> 'submitted' AND NEW.status::text <> 'open' THEN RAISE EXCEPTION 'En ny protest må ikke være afgjort.'; END IF;
 NEW.verdict_outcome:=NULL; NEW.verdict_details:=NULL; NEW.verdict_reason:=NULL; NEW.ruled_by:=NULL; NEW.ruled_at:=NULL;
 NEW.server_name_snapshot:=COALESCE(NULLIF(btrim(d.server_setup->>(NEW.server_key || '_name')),''),CASE WHEN NEW.server_key='server1' THEN 'Pro-serveren' ELSE 'Am-serveren' END);
 RETURN NEW;
END $$;
CREATE TRIGGER guard_protest_submission BEFORE INSERT OR UPDATE ON public.protests FOR EACH ROW EXECUTE FUNCTION public.guard_protest_submission();
CREATE OR REPLACE FUNCTION public.guard_protest_party() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.protests; participant record;
BEGIN
 SELECT * INTO p FROM public.protests WHERE id=NEW.protest_id;
 IF TG_OP='UPDATE' THEN
 IF NEW.protest_id IS DISTINCT FROM OLD.protest_id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.driver_name IS DISTINCT FROM OLD.driver_name THEN RAISE EXCEPTION 'Sagens involverede kan ikke ændres.'; END IF;
 RETURN NEW;
 END IF;
 IF p.server_key IS NULL THEN RAISE EXCEPTION 'Denne historiske sag kan ikke få nye involverede.'; END IF;
 IF now()>=p.window_closes_at OR now()<p.window_opens_at THEN RAISE EXCEPTION 'Protestvinduet er lukket.'; END IF;
 IF NEW.user_id=p.submitted_by THEN RAISE EXCEPTION 'Du kan ikke indklage dig selv.'; END IF;
 SELECT * INTO participant FROM public.protest_participants(p.division_id,p.server_key) x WHERE x.user_id=NEW.user_id LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Den indklagede skal deltage på samme server.'; END IF;
 NEW.driver_name:=participant.driver_name;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_protest_party BEFORE INSERT OR UPDATE ON public.protest_involved FOR EACH ROW EXECUTE FUNCTION public.guard_protest_party();
CREATE OR REPLACE FUNCTION public.submit_server_protest(_division uuid,_server text,_involved uuid[],_description text,_lap integer DEFAULT NULL,_corner text DEFAULT NULL,_video text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pid uuid; uid uuid; names text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Log ind for at indsende protest.'; END IF;
 IF _server NOT IN ('server1','server2') OR _server IS NULL THEN RAISE EXCEPTION 'Ugyldig server.'; END IF;
 IF length(btrim(_description)) NOT BETWEEN 1 AND 2000 OR _description IS NULL OR COALESCE(_lap,1)<1 OR length(COALESCE(_corner,''))>50 OR length(COALESCE(_video,''))>500 OR (NULLIF(_video,'') IS NOT NULL AND _video !~* '^https?://') THEN RAISE EXCEPTION 'Kontrollér beskrivelse, omgang og video-link.'; END IF;
 IF cardinality(_involved) IS NULL OR cardinality(_involved)<1 OR cardinality(_involved)>50 THEN RAISE EXCEPTION 'Vælg mindst én involveret kører.'; END IF;
 INSERT INTO public.protests(division_id,submitted_by,server_key,description,lap_number,corner,video_url,involved_drivers) VALUES (_division,auth.uid(),_server,btrim(_description),_lap,NULLIF(btrim(_corner),''),NULLIF(btrim(_video),''),'') RETURNING id INTO pid;
 FOR uid IN SELECT DISTINCT unnest(_involved) LOOP
 IF uid IS NULL THEN RAISE EXCEPTION 'Ugyldig kører.'; END IF;
 INSERT INTO public.protest_involved(protest_id,user_id,driver_name) VALUES(pid,uid,'');
 END LOOP;
 SELECT string_agg(driver_name,', ' ORDER BY driver_name) INTO names FROM public.protest_involved WHERE protest_id=pid;
 UPDATE public.protests SET involved_drivers=names WHERE id=pid;
 RETURN pid;
END $$;
REVOKE ALL ON FUNCTION public.submit_server_protest(uuid,text,uuid[],text,integer,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.submit_server_protest(uuid,text,uuid[],text,integer,text,text) TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.guard_protest_submission(),public.guard_protest_party() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.guard_protest_submission(),public.guard_protest_party() TO service_role;