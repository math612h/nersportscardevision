ALTER TABLE public.division_practice_sessions ADD COLUMN server_key text CHECK (server_key IN ('server1','server2'));
ALTER TABLE public.briefing_raised_hands ADD COLUMN server_key text NOT NULL DEFAULT 'server1' CHECK (server_key IN ('server1','server2'));
CREATE INDEX briefing_hands_server_idx ON public.briefing_raised_hands(division_id,server_key);
CREATE OR REPLACE FUNCTION public.division_member_servers(_division uuid,_user uuid) RETURNS TABLE(server_key text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 WITH context AS (SELECT d.id,d.league_id,l.server_setup,l.class_configs FROM public.divisions d JOIN public.leagues l ON l.id=d.league_id WHERE d.id=_division), approved AS (SELECT id FROM public.profiles WHERE id=_user AND approved=true), member_classes AS (
 SELECT public.league_server_key(c.server_setup,e.car_class,e.driver_category) AS key FROM context c JOIN public.entries e ON e.league_id=c.league_id JOIN approved a ON a.id=e.user_id WHERE NOT e.waitlist AND e.withdrawn_at IS NULL AND (e.division_id IS NULL OR e.division_id=c.id)
 UNION ALL
 SELECT min(public.league_server_key(c.server_setup,cfg->>'car_class',cfg->>'driver_category')) AS key FROM context c JOIN public.league_team_entries te ON te.league_id=c.league_id JOIN public.league_team_lineup lineup ON lineup.league_team_entry_id=te.id JOIN approved a ON a.id=lineup.user_id CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.class_configs,'[]')) cfg WHERE te.status::text='confirmed' AND lineup.status::text='accepted' AND lineup.effective_until IS NULL AND (lineup.effective_from IS NULL OR lineup.effective_from<=now()) AND cfg->>'car_class'=te.car_class GROUP BY te.id HAVING count(DISTINCT public.league_server_key(c.server_setup,cfg->>'car_class',cfg->>'driver_category'))=1
 ) SELECT DISTINCT key FROM member_classes
$$;
REVOKE ALL ON FUNCTION public.division_member_servers(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.division_member_servers(uuid,uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.get_division_lobby(_division_id uuid) RETURNS TABLE(server_name text,lobby_code text,lobby_password text,am_server_name text,am_lobby_code text,am_lobby_password text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); d public.divisions; privileged boolean; can1 boolean:=false; can2 boolean:=false; key text; start_at timestamptz; opens_at timestamptz;
BEGIN
 IF uid IS NULL THEN RETURN; END IF;
 SELECT * INTO d FROM public.divisions WHERE id=_division_id;
 IF NOT FOUND THEN RETURN; END IF;
 privileged:=private.has_role(uid,'admin') OR public.is_steward(uid);
 IF privileged THEN can1:=true; can2:=true;
 ELSE
 FOR key IN SELECT member.server_key FROM public.division_member_servers(_division_id,uid) member LOOP
 start_at:=CASE WHEN key='server2' THEN COALESCE(d.am_race_date,d.race_date) ELSE d.race_date END;
 IF start_at IS NULL THEN CONTINUE; END IF;
 SELECT least(start_at,COALESCE(min(ps.starts_at),start_at))-interval '3 hours' INTO opens_at FROM public.division_practice_sessions ps WHERE ps.division_id=d.id AND (ps.server_key IS NULL OR ps.server_key=key);
 IF now()>=opens_at AND now()<=start_at+interval '12 hours' THEN
 IF key='server1' THEN can1:=true; ELSE can2:=true; END IF;
 END IF;
 END LOOP;
 END IF;
 IF NOT can1 AND NOT can2 THEN RETURN; END IF;
 RETURN QUERY SELECT CASE WHEN can1 THEN dl.server_name END,CASE WHEN can1 THEN dl.lobby_code END,CASE WHEN can1 THEN dl.lobby_password END,CASE WHEN can2 THEN dl.am_server_name END,CASE WHEN can2 THEN dl.am_lobby_code END,CASE WHEN can2 THEN dl.am_lobby_password END FROM public.division_lobbies dl WHERE dl.division_id=d.id;
END $$;
CREATE OR REPLACE FUNCTION public.get_division_practice_credentials(_division_id uuid) RETURNS TABLE(id uuid,lobby_code text,lobby_password text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); privileged boolean;
BEGIN
 IF uid IS NULL THEN RETURN; END IF;
 privileged:=private.has_role(uid,'admin') OR public.is_steward(uid);
 RETURN QUERY SELECT ps.id,ps.lobby_code,ps.lobby_password FROM public.division_practice_sessions ps WHERE ps.division_id=_division_id AND (privileged OR (EXISTS(SELECT 1 FROM public.division_member_servers(_division_id,uid) member WHERE ps.server_key IS NULL OR member.server_key=ps.server_key) AND ps.starts_at IS NOT NULL AND now()>=ps.starts_at-interval '3 hours' AND now()<=ps.starts_at+interval '6 hours'));
END $$;
CREATE OR REPLACE FUNCTION public.get_practice_session_credentials(_session_id uuid) RETURNS TABLE(id uuid,lobby_code text,lobby_password text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE division uuid;
BEGIN
 SELECT division_id INTO division FROM public.division_practice_sessions WHERE division_practice_sessions.id=_session_id;
 RETURN QUERY SELECT c.id,c.lobby_code,c.lobby_password FROM public.get_division_practice_credentials(division) c WHERE c.id=_session_id;
END $$;
CREATE OR REPLACE FUNCTION public.briefing_access(_division uuid,_server text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.divisions; setup jsonb; start_at timestamptz; privileged boolean; opens_at timestamptz; allowed boolean;
BEGIN
 IF auth.uid() IS NULL OR _server IS NULL OR _server NOT IN ('server1','server2') THEN RETURN jsonb_build_object('allowed',false); END IF;
 SELECT * INTO d FROM public.divisions WHERE id=_division;
 SELECT server_setup INTO setup FROM public.leagues WHERE id=d.league_id;
 privileged:=private.has_role(auth.uid(),'admin') OR public.is_steward(auth.uid());
 start_at:=CASE WHEN _server='server2' THEN COALESCE(d.am_race_date,d.race_date) ELSE d.race_date END;
 opens_at:=start_at-make_interval(mins=>COALESCE((d.settings->'event_settings'->>'briefing_open_minutes_before')::integer,20));
 allowed:=privileged OR (EXISTS(SELECT 1 FROM public.division_member_servers(_division,auth.uid()) member WHERE member.server_key=_server) AND now()>=opens_at AND now()<=start_at+interval '12 hours');
 RETURN jsonb_build_object('allowed',COALESCE(allowed,false),'server_name',COALESCE(NULLIF(btrim(setup->>(_server || '_name')),''),CASE WHEN _server='server1' THEN 'Pro-serveren' ELSE 'Am-serveren' END),'opens_at',opens_at,'closes_at',start_at+interval '12 hours');
END $$;
REVOKE ALL ON FUNCTION public.briefing_access(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.briefing_access(uuid,text) TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.get_division_lobby(uuid),public.get_division_practice_credentials(uuid),public.get_practice_session_credentials(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_division_lobby(uuid),public.get_division_practice_credentials(uuid),public.get_practice_session_credentials(uuid) TO authenticated,service_role;