ALTER TABLE public.leagues
  ADD COLUMN IF NOT EXISTS category_lock_at timestamptz NULL;

CREATE OR REPLACE FUNCTION public.rebalance_league_class(_league_id uuid, _car_class text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  _l record;
  _can_rebalance boolean;
BEGIN
  SELECT car_lock_never, car_lock_at, category_lock_at INTO _l
    FROM public.leagues WHERE id = _league_id;

  -- Separat lås for divisionsfordelingen; falder tilbage til bil-låsen hvis ikke sat.
  _can_rebalance := FOUND AND (
    (_l.category_lock_at IS NOT NULL AND _l.category_lock_at > now())
    OR (_l.category_lock_at IS NULL AND NOT COALESCE(_l.car_lock_never, false)
        AND _l.car_lock_at IS NOT NULL AND _l.car_lock_at > now())
  );

  IF _can_rebalance THEN
    UPDATE public.entries e SET car_number = NULL
      FROM public.league_class_rebalance_plan(_league_id, _car_class) p
     WHERE e.id = p.entry_id AND e.car_number IS DISTINCT FROM p.new_number;
    UPDATE public.entries e SET driver_category = p.new_category, car_number = p.new_number
      FROM public.league_class_rebalance_plan(_league_id, _car_class) p
     WHERE e.id = p.entry_id
       AND (e.driver_category IS DISTINCT FROM p.new_category OR e.car_number IS DISTINCT FROM p.new_number);
  ELSE
    UPDATE public.entries e SET car_number = p.new_number
      FROM public.league_class_rebalance_plan(_league_id, _car_class) p
     WHERE e.id = p.entry_id AND e.car_number IS NULL AND p.new_number IS NOT NULL
       AND e.driver_category IS NOT DISTINCT FROM p.new_category;
  END IF;
END;
$$;