CREATE OR REPLACE FUNCTION public.cleanup_deleted_profile_ratings() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 DELETE FROM public.leaderboard_times WHERE user_id=OLD.id;
 DELETE FROM public.user_class_ratings WHERE user_id=OLD.id;
 DELETE FROM public.user_class_rating_history WHERE user_id=OLD.id;
 DELETE FROM public.notifications WHERE user_id=OLD.id;
 DELETE FROM public.device_tokens WHERE user_id=OLD.id;
 DELETE FROM public.admin_activity_seen WHERE user_id=OLD.id;
 DELETE FROM public.division_absences WHERE user_id=OLD.id;
 DELETE FROM public.division_poll_votes WHERE user_id=OLD.id;
 DELETE FROM public.fin_user_roles WHERE user_id=OLD.id;
 DELETE FROM public.team_applications WHERE user_id=OLD.id;
 DELETE FROM public.team_invitations WHERE user_id=OLD.id;
 DELETE FROM public.team_members WHERE user_id=OLD.id;
 DELETE FROM public.protest_involved WHERE user_id=OLD.id;
 UPDATE public.analytics_events SET user_id=NULL WHERE user_id=OLD.id;
 RETURN OLD;
END $$;