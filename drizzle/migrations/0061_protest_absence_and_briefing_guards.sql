-- A self-declared absence only counts when it was made before the driver's own server started,
-- and never shields a driver from being named until results show who actually raced.
CREATE FUNCTION private.can_mark_division_absent(_division uuid, _user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
 SELECT EXISTS (
  SELECT 1 FROM public.divisions d
  JOIN public.leagues l ON l.id = d.league_id
  JOIN public.entries e ON e.league_id = d.league_id AND (e.division_id IS NULL OR e.division_id = d.id)
  WHERE d.id = _division AND e.user_id = _user AND e.withdrawn_at IS NULL
   AND COALESCE(CASE WHEN public.league_server_key(l.server_setup, e.car_class, e.driver_category) = 'server2'
        THEN COALESCE(d.am_race_date, d.race_date) ELSE d.race_date END, 'infinity'::timestamptz) > now())
$$;
REVOKE ALL ON FUNCTION private.can_mark_division_absent(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_mark_division_absent(uuid, uuid) TO authenticated, service_role;

CREATE FUNCTION public.protest_nameable_drivers(_division uuid, _server text, _honor_absence boolean)
RETURNS TABLE(user_id uuid, driver_name text, car_class text, driver_category text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
 WITH context AS (
 SELECT d.*, l.server_setup, CASE WHEN _server='server2' THEN COALESCE(d.am_race_date,d.race_date) ELSE d.race_date END AS start_at
 FROM public.divisions d JOIN public.leagues l ON l.id=d.league_id WHERE d.id=_division
 ), raced AS (
 SELECT (r->>'user_id')::uuid AS uid, COALESCE(r->>'driver_name','Kører') AS name, r->>'car_class' AS cls, r->>'driver_category' AS cat
 FROM context c CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.settings->'results','[]'::jsonb)) r
 WHERE r->>'user_id' IS NOT NULL AND COALESCE((r->>'joiner')::boolean,false)=false AND COALESCE((r->>'dns')::boolean,false)=false AND COALESCE(r->>'status','') NOT IN ('dns','joiner')
 AND public.result_server_key(c.server_setup,r)=_server
 ), registered AS (
 SELECT e.user_id,e.driver_name,e.car_class,e.driver_category
 FROM context c JOIN public.entries e ON e.league_id=c.league_id
 WHERE (e.division_id IS NULL OR e.division_id=c.id) AND NOT e.waitlist
 AND e.created_at <= c.start_at AND (e.withdrawn_at IS NULL OR e.withdrawn_at >= c.start_at)
 AND COALESCE((SELECT public.result_server_key(c.server_setup,result.value) FROM jsonb_array_elements(COALESCE(c.settings->'results','[]'::jsonb)) result(value) WHERE result.value->>'user_id'=e.user_id::text AND result.value->>'car_class'=e.car_class AND NOT COALESCE((result.value->>'joiner')::boolean,false) LIMIT 1),public.league_server_key(c.server_setup,e.car_class,e.driver_category))=_server
 AND NOT ((_honor_absence OR EXISTS (SELECT 1 FROM raced))
   AND EXISTS (SELECT 1 FROM public.division_absences a WHERE a.division_id=c.id AND a.user_id=e.user_id AND a.created_at < c.start_at))
 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(c.settings->'results','[]'::jsonb)) r WHERE r->>'user_id'=e.user_id::text AND r->>'car_class'=e.car_class AND (COALESCE((r->>'dns')::boolean,false) OR r->>'status' IN ('dns','joiner')))
 ) SELECT DISTINCT ON (uid,cls) uid,name,cls,cat FROM (SELECT uid,name,cls,cat,0 AS priority FROM raced UNION ALL SELECT user_id,driver_name,car_class,driver_category,1 FROM registered) p ORDER BY uid,cls,priority
$$;
REVOKE ALL ON FUNCTION public.protest_nameable_drivers(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protest_nameable_drivers(uuid, text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.protest_participants(_division uuid, _server text)
RETURNS TABLE(user_id uuid, driver_name text, car_class text, driver_category text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
 SELECT * FROM public.protest_nameable_drivers(_division, _server, true)
$$;

CREATE OR REPLACE FUNCTION public.guard_protest_party() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
 SELECT * INTO participant FROM public.protest_nameable_drivers(p.division_id,p.server_key,false) x WHERE x.user_id=NEW.user_id LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Den indklagede skal deltage på samme server.'; END IF;
 NEW.driver_name:=participant.driver_name;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.protest_context(_division uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
 SELECT COALESCE(jsonb_agg(to_jsonb(p)),'[]') INTO participants FROM public.protest_nameable_drivers(_division,k,false) p WHERE p.user_id<>auth.uid();
 result:=result || jsonb_build_array(jsonb_build_object('server_key',k,'server_name',COALESCE(NULLIF(btrim(d.server_setup->>(k || '_name')),''),CASE WHEN k='server1' THEN 'Pro-serveren' ELSE 'Am-serveren' END),'race_start_at',start_at,'opens_at',opens_at,'closes_at',closes_at,'participants',participants));
 END IF;
 END LOOP;
 RETURN result;
END $$;

DROP POLICY IF EXISTS "Users insert own absence" ON public.division_absences;
CREATE POLICY "Users insert own absence" ON public.division_absences FOR INSERT TO authenticated
 WITH CHECK (auth.uid() = user_id AND private.can_mark_division_absent(division_id, auth.uid()));
REVOKE INSERT, UPDATE ON public.division_absences FROM anon, authenticated;
GRANT INSERT (division_id, user_id, reason), UPDATE (reason) ON public.division_absences TO authenticated;

-- Removed briefing participants cannot obtain a new room credential.
CREATE TABLE public.briefing_removals (
 division_id uuid NOT NULL REFERENCES public.divisions(id) ON DELETE CASCADE,
 server_key text NOT NULL CHECK (server_key IN ('server1','server2')),
 user_id uuid NOT NULL,
 removed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (division_id, server_key, user_id)
);
GRANT SELECT, DELETE ON public.briefing_removals TO authenticated;
GRANT ALL ON public.briefing_removals TO service_role;
ALTER TABLE public.briefing_removals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins view briefing removals" ON public.briefing_removals FOR SELECT TO authenticated USING (private.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins readmit participants" ON public.briefing_removals FOR DELETE TO authenticated USING (private.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.briefing_access(_division uuid, _server text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.divisions; setup jsonb; start_at timestamptz; privileged boolean; opens_at timestamptz; allowed boolean;
BEGIN
 IF auth.uid() IS NULL OR _server IS NULL OR _server NOT IN ('server1','server2') THEN RETURN jsonb_build_object('allowed',false); END IF;
 SELECT * INTO d FROM public.divisions WHERE id=_division;
 IF NOT FOUND THEN RETURN jsonb_build_object('allowed',false); END IF;
 SELECT server_setup INTO setup FROM public.leagues WHERE id=d.league_id;
 privileged:=private.has_role(auth.uid(),'admin') OR (public.is_steward(auth.uid())
  AND NOT EXISTS(SELECT 1 FROM public.briefing_removals r WHERE r.division_id=_division AND r.server_key=_server AND r.user_id=auth.uid()));
 start_at:=CASE WHEN _server='server2' THEN COALESCE(d.am_race_date,d.race_date) ELSE d.race_date END;
 opens_at:=start_at-make_interval(mins=>COALESCE((d.settings->'event_settings'->>'briefing_open_minutes_before')::integer,30));
 allowed:=privileged OR (NOT EXISTS(SELECT 1 FROM public.briefing_removals r WHERE r.division_id=_division AND r.server_key=_server AND r.user_id=auth.uid())
  AND EXISTS(SELECT 1 FROM public.division_member_servers(_division,auth.uid()) member WHERE member.server_key=_server) AND now()>=opens_at AND now()<=start_at+interval '12 hours');
 RETURN jsonb_build_object('allowed',COALESCE(allowed,false),'server_name',COALESCE(NULLIF(btrim(setup->>(_server || '_name')),''),CASE WHEN _server='server1' THEN 'Pro-serveren' ELSE 'Am-serveren' END),'opens_at',opens_at,'closes_at',start_at+interval '12 hours');
END $$;

-- Hands are raised only through raise_briefing_hand, which stamps the time itself.
DROP POLICY IF EXISTS "Users can raise their own hand" ON public.briefing_raised_hands;
REVOKE INSERT, UPDATE ON public.briefing_raised_hands FROM anon, authenticated;
