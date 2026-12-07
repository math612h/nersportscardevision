REVOKE EXECUTE ON FUNCTION public.recompute_all_elo() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_class_percentiles(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_team_percentiles() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.recompute_donation_tier(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recompute_all_elo() TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_class_percentiles(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_team_percentiles() TO service_role;
GRANT EXECUTE ON FUNCTION public.recompute_donation_tier(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.guard_client_privileged_writes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR private.has_role(auth.uid(), 'admin'::app_role) THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'teams' THEN
    IF NEW.discord_role_id IS DISTINCT FROM OLD.discord_role_id
      OR NEW.discord_category_id IS DISTINCT FROM OLD.discord_category_id
      OR NEW.discord_text_channel_id IS DISTINCT FROM OLD.discord_text_channel_id
      OR NEW.discord_voice_channel_id IS DISTINCT FROM OLD.discord_voice_channel_id
      OR NEW.discord_synced_at IS DISTINCT FROM OLD.discord_synced_at
      OR NEW.discord_welcome_sent_at IS DISTINCT FROM OLD.discord_welcome_sent_at THEN
      RAISE EXCEPTION 'Discord-felter kan kun ændres af systemet' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'division_reserve_offers' THEN
    IF (to_jsonb(NEW) - ARRAY['status','updated_at','responded_at']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','updated_at','responded_at']) THEN
      RAISE EXCEPTION 'Kun svar på tilbuddet kan ændres' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'league_team_lineup' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status IS DISTINCT FROM 'invited'::league_team_lineup_status THEN
        RAISE EXCEPTION 'Nye lineup-kørere skal starte som inviteret' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT (NEW.user_id = auth.uid() AND OLD.status = 'invited'::league_team_lineup_status
              AND NEW.status IN ('accepted'::league_team_lineup_status, 'declined'::league_team_lineup_status)) THEN
        RAISE EXCEPTION 'Kun den inviterede kører kan svare' USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'league_team_entries' THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'withdrawn'::league_team_entry_status THEN
      RAISE EXCEPTION 'Holdtilmeldingen bekræftes af systemet' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_client_privileged_writes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_client_writes ON public.teams;
CREATE TRIGGER guard_client_writes BEFORE UPDATE ON public.teams FOR EACH ROW EXECUTE FUNCTION public.guard_client_privileged_writes();
DROP TRIGGER IF EXISTS guard_client_writes ON public.division_reserve_offers;
CREATE TRIGGER guard_client_writes BEFORE UPDATE ON public.division_reserve_offers FOR EACH ROW EXECUTE FUNCTION public.guard_client_privileged_writes();
DROP TRIGGER IF EXISTS guard_client_writes ON public.league_team_lineup;
CREATE TRIGGER guard_client_writes BEFORE INSERT OR UPDATE ON public.league_team_lineup FOR EACH ROW EXECUTE FUNCTION public.guard_client_privileged_writes();
DROP TRIGGER IF EXISTS guard_client_writes ON public.league_team_entries;
CREATE TRIGGER guard_client_writes BEFORE UPDATE ON public.league_team_entries FOR EACH ROW EXECUTE FUNCTION public.guard_client_privileged_writes();

DROP POLICY IF EXISTS "coach_profiles owner update" ON public.coach_profiles;
CREATE POLICY "coach_profiles owner update" ON public.coach_profiles FOR UPDATE TO authenticated
  USING ((auth.uid() = user_id AND private.has_role(auth.uid(), 'coach'::app_role)) OR private.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK ((auth.uid() = user_id AND private.has_role(auth.uid(), 'coach'::app_role)) OR private.has_role(auth.uid(), 'admin'::app_role));