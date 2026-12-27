CREATE OR REPLACE FUNCTION public.trg_refresh_class_ratings_after_leaderboard_delete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE cc text;
BEGIN
 FOR cc IN SELECT DISTINCT deleted_rows.car_class FROM old_leaderboard_rows deleted_rows JOIN auth.users existing_user ON existing_user.id=deleted_rows.user_id WHERE deleted_rows.car_class IS NOT NULL LOOP
  PERFORM public.refresh_all_user_class_ratings(cc);
 END LOOP;
 RETURN NULL;
END $$;
DO $$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef('public.refresh_all_user_class_ratings(text)'::regprocedure);
 definition:=replace(definition, ') users WHERE EXISTS (SELECT 1 FROM auth.users WHERE id = users.user_id)', ') rating_users WHERE EXISTS (SELECT 1 FROM auth.users existing_user WHERE existing_user.id = rating_users.user_id)');
 EXECUTE definition;
END $$;