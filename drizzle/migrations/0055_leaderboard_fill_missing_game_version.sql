-- Spilversionen opdateres automatisk hos alle, så en tid kørt efter den nyeste
-- patch første gang blev set, hører altid til den patch – også når filen
-- mangler versionsnummeret.
CREATE OR REPLACE FUNCTION public.lmu_game_version_at(_at timestamptz)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH known AS (
    SELECT v.game_version, public.lmu_game_version_sort_key(v.game_version) AS k
    FROM (
      SELECT DISTINCT game_version
      FROM public.leaderboard_times
      WHERE game_version IS NOT NULL
    ) v
  ),
  newest AS (
    SELECT k[1:2] AS patch
    FROM known
    WHERE cardinality(k) >= 2
    ORDER BY k[1:2] DESC
    LIMIT 1
  ),
  patch_versions AS (
    SELECT known.game_version
    FROM known, newest
    WHERE cardinality(known.k) >= 2 AND known.k[1:2] = newest.patch
  ),
  patch_rows AS (
    SELECT t.game_version, t.recorded_at
    FROM public.leaderboard_times t
    WHERE t.game_version IN (SELECT game_version FROM patch_versions)
      AND t.recorded_at IS NOT NULL
  )
  SELECT p.game_version
  FROM patch_rows p
  WHERE _at IS NOT NULL
    AND _at >= (SELECT min(recorded_at) FROM patch_rows)
    AND p.recorded_at <= _at
  ORDER BY p.recorded_at DESC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.lmu_game_version_at(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lmu_game_version_at(timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.leaderboard_fill_game_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.game_version IS NOT NULL AND btrim(NEW.game_version) <> '' THEN
    RETURN NEW;
  END IF;
  NEW.game_version := public.lmu_game_version_at(NEW.recorded_at);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.leaderboard_fill_game_version() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_leaderboard_fill_game_version ON public.leaderboard_times;
CREATE TRIGGER trg_leaderboard_fill_game_version
BEFORE INSERT ON public.leaderboard_times
FOR EACH ROW EXECUTE FUNCTION public.leaderboard_fill_game_version();