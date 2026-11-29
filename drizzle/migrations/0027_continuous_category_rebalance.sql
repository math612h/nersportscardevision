CREATE OR REPLACE FUNCTION public.league_class_rebalance_plan(_league_id uuid, _car_class text)
RETURNS TABLE(entry_id uuid, new_category text, new_number int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  _cfgs jsonb; _cats text[]; _k int; _n int; _i int := 0; r record; _cat text;
  _from int; _to int; _used int[]; _num int;
  _ids uuid[] := '{}'; _newcats text[] := '{}'; _nums int[] := '{}';
BEGIN
  SELECT class_configs INTO _cfgs FROM public.leagues WHERE id = _league_id;
  SELECT array_agg(cat ORDER BY CASE cat WHEN 'Pro' THEN 0 WHEN 'Pro-Am' THEN 1 WHEN 'Am' THEN 2 WHEN 'Open' THEN 3 ELSE 4 END, cat)
    INTO _cats
    FROM (SELECT DISTINCT COALESCE(c->>'driver_category','') AS cat
            FROM jsonb_array_elements(COALESCE(_cfgs,'[]'::jsonb)) c
           WHERE c->>'car_class' = _car_class) s;
  _k := COALESCE(array_length(_cats,1),0);
  IF _k = 0 THEN RETURN; END IF;

  SELECT count(*) INTO _n FROM public.entries e
   WHERE e.league_id = _league_id AND e.car_class = _car_class AND e.division_id IS NULL
     AND e.withdrawn_at IS NULL AND COALESCE(e.waitlist,false) = false;
  IF _n = 0 THEN RETURN; END IF;

  SELECT COALESCE(array_agg(e.car_number), '{}') INTO _used FROM public.entries e
   WHERE e.league_id = _league_id AND e.division_id IS NULL AND e.withdrawn_at IS NULL
     AND e.car_number IS NOT NULL
     AND (e.car_class <> _car_class OR COALESCE(e.waitlist,false));

  FOR r IN
    SELECT e.id, e.car_number FROM public.entries e
      LEFT JOIN public.user_class_ratings u
        ON u.user_id = e.user_id AND u.car_class = e.car_class
       AND COALESCE((u.components->>'has_leaderboard_data')::boolean,false) AND u.confidence > 0
     WHERE e.league_id = _league_id AND e.car_class = _car_class AND e.division_id IS NULL
       AND e.withdrawn_at IS NULL AND COALESCE(e.waitlist,false) = false
     ORDER BY u.score DESC NULLS LAST, e.created_at, e.id
  LOOP
    _cat := _cats[1 + floor(_i * _k::numeric / _n)::int];
    SELECT (c->>'number_from')::int, (c->>'number_to')::int INTO _from, _to
      FROM jsonb_array_elements(_cfgs) c
     WHERE c->>'car_class' = _car_class AND COALESCE(c->>'driver_category','') = _cat LIMIT 1;
    _ids := _ids || r.id; _newcats := _newcats || _cat;
    IF r.car_number IS NOT NULL AND (_from IS NULL OR _to IS NULL OR r.car_number BETWEEN _from AND _to)
       AND NOT (r.car_number = ANY(_used)) THEN
      _nums := _nums || r.car_number; _used := _used || r.car_number;
    ELSE
      _nums := _nums || NULL::int;
    END IF;
    _i := _i + 1;
  END LOOP;

  FOR _i IN 1..array_length(_ids,1) LOOP
    IF _nums[_i] IS NULL THEN
      SELECT (c->>'number_from')::int, (c->>'number_to')::int INTO _from, _to
        FROM jsonb_array_elements(_cfgs) c
       WHERE c->>'car_class' = _car_class AND COALESCE(c->>'driver_category','') = _newcats[_i] LIMIT 1;
      SELECT min(g) INTO _num FROM generate_series(COALESCE(_from,1), COALESCE(_to,999)) g
       WHERE NOT (g = ANY(_used));
      _nums[_i] := _num;
      IF _num IS NOT NULL THEN _used := _used || _num; END IF;
    END IF;
  END LOOP;

  RETURN QUERY SELECT a.id, a.cat, a.num FROM unnest(_ids, _newcats, _nums) AS a(id, cat, num);
END;
$$;

CREATE OR REPLACE FUNCTION public.rebalance_league_class(_league_id uuid, _car_class text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE _l record;
BEGIN
  SELECT car_lock_never, car_lock_at INTO _l FROM public.leagues WHERE id = _league_id;
  -- Flyt kun kørere frem til bil-låsen; uden fastsat bil-lås tildeles kun manglende numre.
  IF FOUND AND NOT COALESCE(_l.car_lock_never,false) AND _l.car_lock_at IS NOT NULL AND _l.car_lock_at > now() THEN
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

REVOKE ALL ON FUNCTION public.league_class_rebalance_plan(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rebalance_league_class(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.league_class_rebalance_plan(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rebalance_league_class(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.trg_rebalance_league_class()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;
  IF TG_OP <> 'DELETE' AND NEW.league_id IS NOT NULL AND NEW.division_id IS NULL THEN
    PERFORM public.rebalance_league_class(NEW.league_id, NEW.car_class);
  END IF;
  IF TG_OP <> 'INSERT' AND OLD.league_id IS NOT NULL AND OLD.division_id IS NULL
     AND (TG_OP = 'DELETE' OR OLD.car_class IS DISTINCT FROM NEW.car_class OR OLD.league_id IS DISTINCT FROM NEW.league_id) THEN
    PERFORM public.rebalance_league_class(OLD.league_id, OLD.car_class);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS rebalance_league_class_trg ON public.entries;
CREATE TRIGGER rebalance_league_class_trg
  AFTER INSERT OR DELETE OR UPDATE OF withdrawn_at, waitlist, car_class, league_id ON public.entries
  FOR EACH ROW EXECUTE FUNCTION public.trg_rebalance_league_class();

-- Kørere vælger ikke selv nummer: det tildeles automatisk efter indsættelsen.
CREATE OR REPLACE FUNCTION public.enforce_entry_signup_rules()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _league record; _approved boolean; _cfg jsonb; _split boolean; _cap int; _taken int; _prev_car text;
BEGIN
  IF auth.uid() IS NULL OR private.has_role(auth.uid(), 'admin'::app_role) THEN
    RETURN NEW;
  END IF;
  IF NEW.league_id IS NULL OR NEW.division_id IS NOT NULL THEN
    RAISE EXCEPTION 'Du kan kun tilmelde dig en liga.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id, class_configs, signup_opens_at, approved_only, published, car_lock_never, car_lock_at
    INTO _league FROM public.leagues WHERE id = NEW.league_id;
  IF NOT FOUND OR COALESCE(_league.published, false) = false THEN
    RAISE EXCEPTION 'Ligaen findes ikke.' USING ERRCODE = 'check_violation';
  END IF;
  IF _league.signup_opens_at IS NOT NULL AND _league.signup_opens_at > now() THEN
    RAISE EXCEPTION 'Tilmelding er ikke åbnet endnu.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(approved, false) INTO _approved FROM public.profiles WHERE id = NEW.user_id;
  _approved := COALESCE(_approved, false);
  IF COALESCE(_league.approved_only, false) AND NOT _approved THEN
    RAISE EXCEPTION 'Denne liga er kun åben for godkendte profiler.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT c INTO _cfg FROM jsonb_array_elements(COALESCE(_league.class_configs, '[]'::jsonb)) c
   WHERE c->>'car_class' = NEW.car_class
     AND COALESCE(c->>'driver_category', '') = COALESCE(NEW.driver_category, '') LIMIT 1;
  IF _cfg IS NULL THEN
    RAISE EXCEPTION 'Ugyldig klasse eller kategori.' USING ERRCODE = 'check_violation';
  END IF;

  NEW.car_number := NULL;

  IF NOT COALESCE(_league.car_lock_never, false)
     AND _league.car_lock_at IS NOT NULL AND _league.car_lock_at <= now() THEN
    SELECT e.car_model INTO _prev_car FROM public.entries e
     WHERE e.league_id = NEW.league_id AND e.user_id = NEW.user_id AND e.car_class = NEW.car_class
       AND e.division_id IS NULL AND e.withdrawn_at IS NOT NULL
       AND NULLIF(btrim(e.car_model), '') IS NOT NULL
     ORDER BY e.withdrawn_at DESC LIMIT 1;
    IF _prev_car IS NOT NULL AND NEW.car_model IS DISTINCT FROM _prev_car THEN
      RAISE EXCEPTION 'Du har tidligere kørt % i denne klasse og skal tilmelde dig med samme bil.', _prev_car
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  SELECT count(DISTINCT COALESCE(c->>'driver_category', '')) > 1 INTO _split
    FROM jsonb_array_elements(_league.class_configs) c WHERE c->>'car_class' = NEW.car_class;
  IF _split THEN
    _cap := NULLIF(GREATEST(COALESCE((_cfg->>'max_drivers')::int, 0), 0), 0);
  ELSE
    SELECT CASE WHEN bool_or(COALESCE((c->>'max_drivers')::int, 0) <= 0) THEN NULL
                ELSE sum((c->>'max_drivers')::int) END INTO _cap
      FROM jsonb_array_elements(_league.class_configs) c WHERE c->>'car_class' = NEW.car_class;
  END IF;
  IF _cap IS NOT NULL THEN
    SELECT count(*) INTO _taken FROM public.entries e
     WHERE e.league_id = NEW.league_id AND e.car_class = NEW.car_class
       AND (NOT _split OR COALESCE(e.driver_category, '') = COALESCE(NEW.driver_category, ''))
       AND COALESCE(e.waitlist, false) = false AND e.withdrawn_at IS NULL;
  END IF;
  NEW.waitlist := COALESCE(NEW.waitlist, false) OR NOT _approved OR (_cap IS NOT NULL AND _taken >= _cap);
  NEW.withdrawn_at := NULL;
  RETURN NEW;
END;
$function$;