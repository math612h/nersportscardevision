-- Tightens the plausibility check on member uploads: times planted by the same uploader
-- no longer lower the bar, and classes with few drivers are checked against the whole track.
CREATE OR REPLACE FUNCTION private.guard_leaderboard_upload() RETURNS trigger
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
   WHERE track = NEW.track AND layout IS NOT DISTINCT FROM NEW.layout AND car_class = NEW.car_class
    AND user_id <> NEW.user_id AND uploaded_by IS DISTINCT FROM NEW.uploaded_by
   GROUP BY user_id) best;
 -- More than 7% faster than the third-best of at least five other drivers is not a real lap.
 IF drivers >= 5 THEN
  IF NEW.best_lap_ms < reference_ms * 0.93 THEN RETURN NULL; END IF;
  RETURN NEW;
 END IF;
 -- Too few drivers in the class: compare with every class on the track. The fastest class
 -- is at most about 15% quicker than the slowest, so 20% leaves room for real laps.
 SELECT max(m) FILTER (WHERE rn = 3), max(rn) INTO reference_ms, drivers FROM (
  SELECT min(best_lap_ms) AS m, row_number() OVER (ORDER BY min(best_lap_ms)) AS rn FROM public.leaderboard_times
   WHERE track = NEW.track AND layout IS NOT DISTINCT FROM NEW.layout
    AND user_id <> NEW.user_id AND uploaded_by IS DISTINCT FROM NEW.uploaded_by
   GROUP BY user_id) best;
 IF drivers >= 5 AND NEW.best_lap_ms < reference_ms * 0.80 THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
