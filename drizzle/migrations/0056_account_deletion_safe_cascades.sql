DO $$
DECLARE f regprocedure; definition text;
BEGIN
 FOREACH f IN ARRAY ARRAY['public.refresh_user_class_rating(uuid,text)'::regprocedure,'public.refresh_user_league_rating(uuid,uuid,text)'::regprocedure] LOOP
  definition := pg_get_functiondef(f);
  IF position('IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user_id)' IN definition)=0 THEN
   definition := regexp_replace(definition, E'\\mBEGIN\\M', E'BEGIN\n  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user_id) THEN RETURN; END IF;');
   EXECUTE definition;
  END IF;
 END LOOP;
 definition := pg_get_functiondef('public.refresh_all_user_class_ratings(text)'::regprocedure);
 IF position('WHERE EXISTS (SELECT 1 FROM auth.users WHERE id = users.user_id)' IN definition)=0 THEN
  IF position(') users' IN definition)=0 THEN RAISE EXCEPTION 'Unexpected refresh_all_user_class_ratings body'; END IF;
  definition := replace(definition, ') users', ') users WHERE EXISTS (SELECT 1 FROM auth.users WHERE id = users.user_id)');
  EXECUTE definition;
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.trg_refresh_class_ratings_after_leaderboard_delete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE cc text;
BEGIN
 -- A deleted account cannot receive ratings. Do not recompute the entire field during its cascade.
 FOR cc IN SELECT DISTINCT old.car_class FROM old_leaderboard_rows old JOIN auth.users u ON u.id=old.user_id WHERE old.car_class IS NOT NULL LOOP
  PERFORM public.refresh_all_user_class_ratings(cc);
 END LOOP;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.require_remaining_protest_parties() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.protests WHERE id=OLD.protest_id AND server_key IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM public.protest_involved WHERE protest_id=OLD.protest_id) THEN RAISE EXCEPTION 'Sagen skal fortsat have mindst én involveret kører.'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.cleanup_deleted_profile_ratings() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 DELETE FROM public.user_class_ratings WHERE user_id=OLD.id;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.cleanup_deleted_profile_ratings() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER cleanup_deleted_profile_ratings AFTER DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.cleanup_deleted_profile_ratings();

-- Retain immutable payment snapshots with the original opaque user identifier, not a blocking profile reference.
ALTER TABLE public.membership_orders DROP CONSTRAINT membership_orders_user_id_fkey;
COMMENT ON COLUMN public.membership_orders.user_id IS 'Original account UUID retained for verified payment history after account deletion; intentionally no profile FK.';
-- Preserve group authorship as an opaque identifier; SET NULL cannot satisfy this existing required column.
ALTER TABLE public.chat_groups DROP CONSTRAINT chat_groups_created_by_fkey;
COMMENT ON COLUMN public.chat_groups.created_by IS 'Original author UUID; intentionally no auth FK so account deletion preserves shared chats.';
ALTER TABLE public.donations DROP CONSTRAINT donations_created_by_fkey;
ALTER TABLE public.donations ADD CONSTRAINT donations_created_by_fkey FOREIGN KEY(created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.sponsors DROP CONSTRAINT sponsors_created_by_fkey;
ALTER TABLE public.sponsors ADD CONSTRAINT sponsors_created_by_fkey FOREIGN KEY(created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.division_replays DROP CONSTRAINT division_replays_uploaded_by_fkey;
ALTER TABLE public.division_replays ADD CONSTRAINT division_replays_uploaded_by_fkey FOREIGN KEY(uploaded_by) REFERENCES public.profiles(id) ON DELETE SET NULL;