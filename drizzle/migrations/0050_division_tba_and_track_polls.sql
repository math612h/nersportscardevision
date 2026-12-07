ALTER TABLE public.divisions
  ADD COLUMN IF NOT EXISTS track_mode text NOT NULL DEFAULT 'fixed',
  ADD COLUMN IF NOT EXISTS tba_reveal_at timestamptz,
  ADD COLUMN IF NOT EXISTS poll_options jsonb,
  ADD COLUMN IF NOT EXISTS poll_opens_at timestamptz,
  ADD COLUMN IF NOT EXISTS poll_closes_at timestamptz,
  ADD COLUMN IF NOT EXISTS track_resolved_at timestamptz;

CREATE TABLE public.division_track_secrets (
  division_id uuid PRIMARY KEY REFERENCES public.divisions(id) ON DELETE CASCADE,
  track text NOT NULL,
  layout text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.division_track_secrets TO authenticated;
GRANT ALL ON public.division_track_secrets TO service_role;
ALTER TABLE public.division_track_secrets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage track secrets" ON public.division_track_secrets FOR ALL TO authenticated
  USING (private.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (private.has_role(auth.uid(), 'admin'::public.app_role));

CREATE TABLE public.division_poll_votes (
  division_id uuid NOT NULL REFERENCES public.divisions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  option_index int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (division_id, user_id)
);
GRANT SELECT ON public.division_poll_votes TO authenticated;
GRANT ALL ON public.division_poll_votes TO service_role;
ALTER TABLE public.division_poll_votes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own vote" ON public.division_poll_votes FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.admin_set_division_track_plan(
  _division_id uuid, _mode text, _track text, _layout text,
  _reveal_at timestamptz, _options jsonb, _opens_at timestamptz, _closes_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  IF NOT private.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Kun admins'; END IF;
  IF _mode NOT IN ('fixed','tba','poll') THEN RAISE EXCEPTION 'Ugyldig type'; END IF;
  IF _mode = 'fixed' THEN
    DELETE FROM division_track_secrets WHERE division_id = _division_id;
    UPDATE divisions SET track_mode='fixed', track=_track, layout=_layout, tba_reveal_at=NULL,
      poll_options=NULL, poll_opens_at=NULL, poll_closes_at=NULL, track_resolved_at=NULL WHERE id=_division_id;
  ELSIF _mode = 'tba' THEN
    IF _track IS NULL OR _reveal_at IS NULL THEN RAISE EXCEPTION 'Vælg bane og afsløringsdato'; END IF;
    INSERT INTO division_track_secrets(division_id, track, layout) VALUES (_division_id, _track, _layout)
      ON CONFLICT (division_id) DO UPDATE SET track=EXCLUDED.track, layout=EXCLUDED.layout, updated_at=now();
    UPDATE divisions SET track_mode='tba', track=CASE WHEN _reveal_at <= now() THEN _track END,
      layout=CASE WHEN _reveal_at <= now() THEN _layout END, tba_reveal_at=_reveal_at,
      poll_options=NULL, poll_opens_at=NULL, poll_closes_at=NULL,
      track_resolved_at=CASE WHEN _reveal_at <= now() THEN now() END WHERE id=_division_id;
  ELSE
    n := coalesce(jsonb_array_length(_options), 0);
    IF n < 2 OR n > 4 THEN RAISE EXCEPTION 'Vælg 2-4 baner'; END IF;
    IF _opens_at IS NULL OR _closes_at IS NULL OR _closes_at <= _opens_at THEN RAISE EXCEPTION 'Ugyldige afstemningstider'; END IF;
    IF EXISTS (SELECT 1 FROM division_poll_votes WHERE division_id=_division_id)
       AND (SELECT poll_options FROM divisions WHERE id=_division_id) IS DISTINCT FROM _options THEN
      RAISE EXCEPTION 'Banerne kan ikke ændres, når der er afgivet stemmer';
    END IF;
    DELETE FROM division_track_secrets WHERE division_id = _division_id;
    UPDATE divisions SET track_mode='poll', track=NULL, layout=NULL, tba_reveal_at=NULL,
      poll_options=_options, poll_opens_at=_opens_at, poll_closes_at=_closes_at, track_resolved_at=NULL WHERE id=_division_id;
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_set_division_track_plan(uuid,text,text,text,timestamptz,jsonb,timestamptz,timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_division_track_plan(uuid,text,text,text,timestamptz,jsonb,timestamptz,timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_division_tracks(_league_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d record; best bigint; pick int; opt jsonb;
BEGIN
  UPDATE divisions dv SET track=s.track, layout=s.layout, track_resolved_at=now()
    FROM division_track_secrets s
   WHERE s.division_id=dv.id AND dv.league_id=_league_id AND dv.track_mode='tba'
     AND dv.track_resolved_at IS NULL AND dv.tba_reveal_at <= now();
  FOR d IN SELECT id, poll_options FROM divisions WHERE league_id=_league_id AND track_mode='poll'
       AND track_resolved_at IS NULL AND poll_closes_at <= now() FOR UPDATE LOOP
    SELECT max(c) INTO best FROM (SELECT count(*) c FROM division_poll_votes WHERE division_id=d.id GROUP BY option_index) x;
    IF best IS NULL THEN
      pick := floor(random() * jsonb_array_length(d.poll_options))::int;
    ELSE
      SELECT v.option_index INTO pick FROM division_poll_votes v WHERE v.division_id=d.id
        GROUP BY v.option_index HAVING count(*)=best ORDER BY random() LIMIT 1;
    END IF;
    opt := d.poll_options -> pick;
    UPDATE divisions SET track=opt->>'track', layout=nullif(opt->>'layout',''), track_resolved_at=now() WHERE id=d.id;
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.resolve_division_tracks(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.cast_division_poll_vote(_division_id uuid, _option_index int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Log ind for at stemme'; END IF;
  SELECT * INTO d FROM divisions WHERE id=_division_id;
  IF d.id IS NULL OR d.track_mode <> 'poll' THEN RAISE EXCEPTION 'Ingen afstemning'; END IF;
  IF now() < d.poll_opens_at OR now() >= d.poll_closes_at OR d.track_resolved_at IS NOT NULL THEN RAISE EXCEPTION 'Afstemningen er ikke åben'; END IF;
  IF _option_index < 0 OR _option_index >= jsonb_array_length(d.poll_options) THEN RAISE EXCEPTION 'Ugyldig bane'; END IF;
  IF NOT EXISTS (SELECT 1 FROM entries e WHERE e.league_id=d.league_id AND e.user_id=auth.uid()
                 AND e.withdrawn_at IS NULL AND e.waitlist=false) THEN
    RAISE EXCEPTION 'Kun tilmeldte kørere i ligaen kan stemme';
  END IF;
  IF EXISTS (SELECT 1 FROM division_poll_votes WHERE division_id=_division_id AND user_id=auth.uid()) THEN
    RAISE EXCEPTION 'Du har allerede stemt';
  END IF;
  INSERT INTO division_poll_votes(division_id,user_id,option_index) VALUES (_division_id, auth.uid(), _option_index);
END $$;
REVOKE EXECUTE ON FUNCTION public.cast_division_poll_vote(uuid,int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cast_division_poll_vote(uuid,int) TO authenticated;

CREATE OR REPLACE FUNCTION public.division_poll_results(_division_id uuid)
RETURNS TABLE(option_index int, votes bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.option_index, count(*) FROM division_poll_votes v WHERE v.division_id=_division_id GROUP BY v.option_index
$$;
GRANT EXECUTE ON FUNCTION public.division_poll_results(uuid) TO anon, authenticated;