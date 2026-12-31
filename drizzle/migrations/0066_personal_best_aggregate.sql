CREATE OR REPLACE FUNCTION private.normalize_lmu_patch(raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $fn$
  SELECT CASE
    WHEN NULLIF(btrim(raw), '') IS NULL THEN NULL
    ELSE split_part(btrim(raw), '.', 1) || '.' ||
      CASE
        WHEN array_length(string_to_array(btrim(raw), '.'), 1) = 2
         AND length(split_part(btrim(raw), '.', 2)) >= 3
        THEN left(split_part(btrim(raw), '.', 2), 1)
        ELSE COALESCE(NULLIF(split_part(btrim(raw), '.', 2), ''), '0')
      END
  END;
$fn$;

REVOKE ALL ON FUNCTION private.normalize_lmu_patch(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.normalize_lmu_patch(text) TO service_role;

CREATE OR REPLACE FUNCTION public.driver_personal_bests(
  _user_id uuid DEFAULT NULL,
  _driver_name text DEFAULT NULL,
  _patch text DEFAULT NULL
)
RETURNS TABLE(
  track text,
  layout text,
  car_class text,
  car_model text,
  best_lap_ms integer,
  recorded_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, private, pg_catalog
AS $fn$
  WITH ranked AS (
    SELECT lt.*,
      row_number() OVER (
        PARTITION BY lt.track, lt.layout, lt.car_class
        ORDER BY lt.best_lap_ms ASC, COALESCE(lt.recorded_at, lt.created_at) ASC, lt.id ASC
      ) AS rn
    FROM public.leaderboard_times lt
    WHERE (
        (_user_id IS NOT NULL AND lt.user_id = _user_id)
        OR (_driver_name IS NOT NULL AND lower(lt.driver_name) = lower(btrim(_driver_name)))
      )
      AND (_patch IS NULL OR private.normalize_lmu_patch(lt.game_version) = _patch)
  )
  SELECT ranked.track, ranked.layout, ranked.car_class, ranked.car_model,
    ranked.best_lap_ms, COALESCE(ranked.recorded_at, ranked.created_at) AS recorded_at
  FROM ranked
  WHERE rn = 1
  ORDER BY car_class, track, layout;
$fn$;

COMMENT ON FUNCTION public.driver_personal_bests(uuid, text, text) IS
  'Fastest lap per raw track/layout/class for a driver; the app merges track aliases after this compact lookup.';

REVOKE ALL ON FUNCTION public.driver_personal_bests(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_personal_bests(uuid, text, text) TO service_role;
