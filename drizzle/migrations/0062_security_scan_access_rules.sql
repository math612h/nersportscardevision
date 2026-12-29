-- Chat: members may only touch their own read marker and the group's name.
REVOKE UPDATE ON public.chat_group_members, public.chat_groups, public.direct_messages FROM anon, authenticated;
GRANT UPDATE (last_read_at) ON public.chat_group_members TO authenticated;
GRANT UPDATE (name) ON public.chat_groups TO authenticated;
GRANT UPDATE (read_at) ON public.direct_messages TO authenticated;
REVOKE INSERT ON public.direct_messages FROM anon, authenticated;
GRANT INSERT (sender_id, recipient_id, body) ON public.direct_messages TO authenticated;

-- Timestamps and activity markers are set by the database, never by the caller.
REVOKE INSERT, UPDATE ON public.device_tokens, public.coaching_ratings, public.feedback FROM anon, authenticated;
GRANT INSERT (user_id, token_hash, name) ON public.device_tokens TO authenticated;
GRANT INSERT (booking_id, coach_user_id, rater_user_id, stars, comment), UPDATE (booking_id, coach_user_id, rater_user_id, stars, comment) ON public.coaching_ratings TO authenticated;
GRANT INSERT (user_id, message, status), UPDATE (status, admin_notes) ON public.feedback TO authenticated;

CREATE OR REPLACE FUNCTION public.validate_analytics_event() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.session_id IS NULL OR length(NEW.session_id) > 100 THEN RAISE EXCEPTION 'Invalid session_id'; END IF;
  IF NEW.event_type IS NULL OR length(NEW.event_type) > 50 THEN RAISE EXCEPTION 'Invalid event_type'; END IF;
  NEW.path := left(NEW.path, 500);
  NEW.referrer := left(NEW.referrer, 500);
  NEW.user_agent := left(NEW.user_agent, 500);
  IF NEW.duration_ms < 0 OR NEW.duration_ms > 86400000 THEN NEW.duration_ms := NULL; END IF;
  NEW.created_at := now();
  RETURN NEW;
END $$;

-- Server-owned records: the app writes these only through checked server functions.
DROP POLICY IF EXISTS "Admins insert admin_message_log" ON public.admin_message_log;
DROP POLICY IF EXISTS "Admins insert league results" ON public.league_results;
DROP POLICY IF EXISTS "Admins update league results" ON public.league_results;
DROP POLICY IF EXISTS "Admins delete league results" ON public.league_results;
DROP POLICY IF EXISTS "Owner/admin insert team entry" ON public.league_team_entries;
DROP POLICY IF EXISTS "Owner/admin update team entry" ON public.league_team_entries;
DROP POLICY IF EXISTS "Offered user or admin updates reserve offers" ON public.division_reserve_offers;
REVOKE INSERT, UPDATE, DELETE ON public.admin_message_log, public.league_results FROM anon, authenticated;
REVOKE INSERT, UPDATE ON public.league_team_entries FROM anon, authenticated;
REVOKE UPDATE ON public.division_reserve_offers FROM anon, authenticated;

-- Public reads match what the pages show.
DROP POLICY IF EXISTS "News posts are viewable by everyone" ON public.news_posts;
CREATE POLICY "Active news is public" ON public.news_posts FOR SELECT TO anon USING (expires_at > now());
CREATE POLICY "Active news is readable, admins read all" ON public.news_posts FOR SELECT TO authenticated USING (expires_at > now() OR (SELECT private.has_role((SELECT auth.uid()), 'admin')));
DROP POLICY IF EXISTS "News images are viewable by everyone" ON storage.objects;
CREATE POLICY "Active news images are public" ON storage.objects FOR SELECT TO anon, authenticated
 USING (bucket_id = 'news-images' AND EXISTS (SELECT 1 FROM public.news_posts n WHERE n.image_path = objects.name AND n.expires_at > now()));
CREATE POLICY "Admins read all news images" ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id = 'news-images' AND (SELECT private.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Divisions readable by anon" ON public.divisions;
DROP POLICY IF EXISTS "Divisions readable by authenticated" ON public.divisions;
CREATE POLICY "Divisions of published leagues readable by anon" ON public.divisions FOR SELECT TO anon
 USING (EXISTS (SELECT 1 FROM public.leagues l WHERE l.id = divisions.league_id AND l.published));
CREATE POLICY "Divisions of published leagues readable" ON public.divisions FOR SELECT TO authenticated
 USING (EXISTS (SELECT 1 FROM public.leagues l WHERE l.id = divisions.league_id AND l.published) OR (SELECT private.has_role((SELECT auth.uid()), 'admin')));

-- Withdrawn drivers stay visible only when they have race results, which the public standings show.
DROP POLICY IF EXISTS "Entries readable by anon" ON public.entries;
DROP POLICY IF EXISTS "Entries readable by authenticated" ON public.entries;
CREATE POLICY "Active and classified entries readable by anon" ON public.entries FOR SELECT TO anon
 USING (withdrawn_at IS NULL OR EXISTS (SELECT 1 FROM public.league_results r WHERE r.league_id = entries.league_id AND r.user_id = entries.user_id));
CREATE POLICY "Active, classified and own entries readable" ON public.entries FOR SELECT TO authenticated
 USING (withdrawn_at IS NULL OR user_id = (SELECT auth.uid())
  OR EXISTS (SELECT 1 FROM public.league_results r WHERE r.league_id = entries.league_id AND r.user_id = entries.user_id)
  OR (SELECT private.has_role(auth.uid(), 'admin')) OR (SELECT private.has_role(auth.uid(), 'steward')));

DROP POLICY IF EXISTS "Users insert own entries" ON public.entries;
CREATE POLICY "Users insert own entries" ON public.entries FOR INSERT TO authenticated
 WITH CHECK (auth.uid() = user_id AND (team_id IS NULL OR private.is_team_member(team_id, auth.uid()) OR (SELECT private.has_role((SELECT auth.uid()), 'admin'))));

DROP POLICY IF EXISTS "Team entries readable by anon" ON public.league_team_entries;
DROP POLICY IF EXISTS "Team entries readable by auth" ON public.league_team_entries;
CREATE POLICY "Confirmed team entries readable by anon" ON public.league_team_entries FOR SELECT TO anon USING (status = 'confirmed');
CREATE POLICY "Confirmed or own team entries readable" ON public.league_team_entries FOR SELECT TO authenticated
 USING (status = 'confirmed' OR private.is_team_member(team_id, auth.uid()) OR private.is_team_owner(team_id, auth.uid())
  OR (SELECT private.has_role((SELECT auth.uid()), 'admin'))
  OR EXISTS (SELECT 1 FROM public.league_team_lineup l WHERE l.league_team_entry_id = league_team_entries.id AND l.user_id = auth.uid()));

REVOKE SELECT ON public.leaderboard_times, public.broadcast_live_state FROM anon, authenticated;
GRANT SELECT (id, user_id, driver_name, track, layout, car_class, car_model, best_lap_ms, source, division_id, recorded_at, created_at, game_version) ON public.leaderboard_times TO anon, authenticated;
GRANT SELECT (id, platform, is_live, video_id, title, started_at, last_video_id, last_title, last_ended_at, manual_video_id, manual_title, manual_enabled) ON public.broadcast_live_state TO anon, authenticated;

REVOKE SELECT (media_consent) ON public.profiles FROM anon;
CREATE FUNCTION public.my_media_consent() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT COALESCE((SELECT media_consent FROM public.profiles WHERE id = auth.uid()), false) $$;
REVOKE ALL ON FUNCTION public.my_media_consent() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_media_consent() TO authenticated;

-- Closed surveys accept no new answers.
DROP POLICY IF EXISTS "Users insert own or anonymous responses" ON public.survey_responses;
CREATE POLICY "Users answer active surveys" ON public.survey_responses FOR INSERT TO authenticated
 WITH CHECK (EXISTS (SELECT 1 FROM public.surveys s WHERE s.id = survey_responses.survey_id AND s.is_active
  AND (survey_responses.user_id = auth.uid() OR (survey_responses.user_id IS NULL AND s.is_anonymous))));

-- Claims always carry the claimant's own profile name.
CREATE FUNCTION private.fin_set_claimant_name() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' THEN NEW.claimant_name := OLD.claimant_name;
 ELSE NEW.claimant_name := COALESCE((SELECT NULLIF(btrim(display_name), '') FROM public.profiles WHERE id = NEW.claimant_id), 'Ukendt'); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.fin_set_claimant_name() FROM PUBLIC;
CREATE TRIGGER fin_claims_set_name BEFORE INSERT OR UPDATE ON public.fin_reimbursement_claims FOR EACH ROW EXECUTE FUNCTION private.fin_set_claimant_name();

-- An invitation is only valid while the person who sent it still controls the team.
CREATE FUNCTION private.team_inviter_authorized(_team uuid, _inviter uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT private.is_team_owner(_team, _inviter) OR private.has_role(_inviter, 'admin') $$;
REVOKE ALL ON FUNCTION private.team_inviter_authorized(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.team_inviter_authorized(uuid, uuid) TO authenticated, service_role;
CREATE FUNCTION private.guard_invitation_acceptance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
 IF NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted' AND NOT private.team_inviter_authorized(OLD.team_id, OLD.invited_by) THEN
  RAISE EXCEPTION 'Invitationen gælder ikke længere, fordi teamet har fået ny ejer. Bed den nye ejer om en ny invitation.' USING ERRCODE = 'check_violation';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER team_invitations_guard_acceptance BEFORE UPDATE ON public.team_invitations FOR EACH ROW EXECUTE FUNCTION private.guard_invitation_acceptance();
CREATE FUNCTION private.cancel_stale_team_invitations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
 UPDATE public.team_invitations SET status = 'rejected', responded_at = now()
  WHERE team_id = NEW.id AND status = 'pending' AND NOT private.team_inviter_authorized(NEW.id, invited_by);
 RETURN NULL;
END $$;
CREATE TRIGGER teams_cancel_stale_invitations AFTER UPDATE OF owner_id ON public.teams FOR EACH ROW WHEN (OLD.owner_id IS DISTINCT FROM NEW.owner_id) EXECUTE FUNCTION private.cancel_stale_team_invitations();
REVOKE ALL ON FUNCTION private.guard_invitation_acceptance(), private.cancel_stale_team_invitations() FROM PUBLIC;
DROP POLICY IF EXISTS "Admin or self-accepted-invitation insert members" ON public.team_members;
CREATE POLICY "Admin or self-accepted-invitation insert members" ON public.team_members FOR INSERT TO authenticated
 WITH CHECK ((SELECT private.has_role((SELECT auth.uid()), 'admin')) OR (user_id = auth.uid() AND role = 'member' AND EXISTS (
  SELECT 1 FROM public.team_invitations ti WHERE ti.team_id = team_members.team_id AND ti.user_id = auth.uid()
   AND ti.status = 'accepted' AND private.team_inviter_authorized(ti.team_id, ti.invited_by))));

-- Member uploads: implausible laps are skipped and members cannot pose as an official source.
CREATE FUNCTION private.guard_leaderboard_upload() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE reference_ms integer; drivers integer;
BEGIN
 IF auth.uid() IS NOT NULL AND NOT private.has_role(auth.uid(), 'admin') THEN
  NEW.source := 'user'; NEW.division_id := NULL; NEW.created_at := now();
 END IF;
 IF NEW.source <> 'user' THEN RETURN NEW; END IF;
 IF NEW.best_lap_ms < 25000 OR NEW.recorded_at > now() + interval '1 day' THEN RETURN NULL; END IF;
 SELECT max(m) FILTER (WHERE rn = 3), max(rn) INTO reference_ms, drivers FROM (
  SELECT min(best_lap_ms) AS m, row_number() OVER (ORDER BY min(best_lap_ms)) AS rn FROM public.leaderboard_times
   WHERE track = NEW.track AND layout IS NOT DISTINCT FROM NEW.layout AND car_class = NEW.car_class AND user_id <> NEW.user_id
   GROUP BY user_id) best;
 -- More than 7% faster than the third-best of at least five other drivers is not a real lap.
 IF drivers >= 5 AND NEW.best_lap_ms < reference_ms * 0.93 THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_leaderboard_upload() FROM PUBLIC;
CREATE TRIGGER guard_leaderboard_upload BEFORE INSERT ON public.leaderboard_times FOR EACH ROW EXECUTE FUNCTION private.guard_leaderboard_upload();
