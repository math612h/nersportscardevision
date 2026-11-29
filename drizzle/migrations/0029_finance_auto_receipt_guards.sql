CREATE OR REPLACE FUNCTION public.fin_record_stripe_receipt(
  _env text, _account text, _bt_id text, _bt_created timestamptz, _date date, _description text,
  _lines jsonb, _explanation text, _rule_id uuid, _evidence jsonb, _document_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE existing public.fin_journal_entries; new_id uuid; s public.fin_settings; r public.fin_category_rules;
  l jsonb; i int := 0; d bigint := 0; c bigint := 0; ld bigint; lc bigint; auto boolean; blockers text[] := '{}';
BEGIN
  IF _env NOT IN ('sandbox','live') THEN RAISE EXCEPTION 'invalid env'; END IF;
  IF coalesce(_bt_id,'') !~ '^txn_' THEN RAISE EXCEPTION 'Ugyldigt balance transaction id'; END IF;
  IF coalesce(_evidence->>'balance_transaction','') <> _bt_id THEN RAISE EXCEPTION 'Bilagsdata hører ikke til denne transaktion'; END IF;
  IF jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) < 2 THEN RAISE EXCEPTION 'Mangler posteringslinjer'; END IF;
  FOR l IN SELECT * FROM jsonb_array_elements(_lines) LOOP
    ld := (l->>'debit')::bigint; lc := (l->>'credit')::bigint;
    IF ld IS NULL OR lc IS NULL OR ld < 0 OR lc < 0 OR (ld > 0 AND lc > 0) OR (ld = 0 AND lc = 0) THEN RAISE EXCEPTION 'Ugyldig posteringslinje'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.fin_accounts WHERE code = l->>'account') THEN RAISE EXCEPTION 'Ukendt konto %', l->>'account'; END IF;
    d := d + ld; c := c + lc;
  END LOOP;
  IF d = 0 OR d <> c THEN RAISE EXCEPTION 'Posten balancerer ikke (debet %, kredit %)', d, c; END IF;

  SELECT * INTO s FROM public.fin_settings WHERE id = 1;
  IF s.cutoff_at IS NULL OR s.cutoff_approved_at IS NULL THEN RAISE EXCEPTION 'Skæringspunktet er ikke godkendt'; END IF;
  IF _bt_created < s.cutoff_at THEN RAISE EXCEPTION 'Før skæringspunktet – må ikke bogføres'; END IF;

  IF _env <> 'live' THEN blockers := blockers || 'Kun Live-betalinger bogføres automatisk'::text; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fin_journal_entries WHERE kind='opening')
     OR EXISTS (SELECT 1 FROM public.fin_journal_entries WHERE kind='opening' AND status <> 'posted') THEN
    blockers := blockers || 'Åbningsposterne er ikke bogført'::text; END IF;
  IF NOT coalesce(s.auto_posting_enabled,false) THEN blockers := blockers || 'Automatisk bogføring er slået fra'::text; END IF;
  IF s.rules_approved_at IS NULL THEN blockers := blockers || 'Kategoriseringsreglerne er ikke godkendt'::text; END IF;
  IF s.vat_confirmed_at IS NULL THEN blockers := blockers || 'Momsforhold er ikke bekræftet'::text; END IF;
  IF _rule_id IS NOT NULL THEN SELECT * INTO r FROM public.fin_category_rules WHERE id = _rule_id; END IF;
  IF r.id IS NULL OR NOT r.active OR r.approved_at IS NULL THEN
    blockers := blockers || 'Ingen aktiv, godkendt regel for kategorien'::text;
  ELSIF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_lines) x WHERE x->>'account' = r.account_code AND (x->>'credit')::bigint > 0) THEN
    RAISE EXCEPTION 'Indtægtskontoen matcher ikke reglen';
  END IF;
  IF _document_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.fin_documents WHERE id = _document_id) THEN
    blockers := blockers || 'Mangler bilag'::text; END IF;
  auto := cardinality(blockers) = 0;

  -- Same lock and unique key as fin_record_stripe_posting (legacy path)
  PERFORM pg_advisory_xact_lock(hashtext('fin_bt|' || _account || '|' || _env || '|' || _bt_id));
  SELECT * INTO existing FROM public.fin_journal_entries
   WHERE source_type = 'stripe_bt' AND coalesce(stripe_account_id,'') = _account AND coalesce(environment,'') = _env AND source_key = _bt_id;

  IF existing.id IS NOT NULL THEN
    IF existing.status = 'posted' THEN RETURN jsonb_build_object('result','already_posted','entry_id',existing.id); END IF;
    DELETE FROM public.fin_journal_lines WHERE entry_id = existing.id;
    UPDATE public.fin_journal_entries SET description = _description, entry_date = _date, needs_review = false,
      review_reason = CASE WHEN auto THEN NULL ELSE array_to_string(blockers, '; ') END,
      rule_explanation = _explanation, category_rule_id = r.id, proposal = _evidence,
      document_ids = CASE WHEN _document_id IS NULL OR _document_id = ANY(document_ids) THEN document_ids ELSE document_ids || _document_id END
     WHERE id = existing.id;
    new_id := existing.id;
  ELSE
    INSERT INTO public.fin_journal_entries(entry_date, description, kind, source_type, source_key, environment, stripe_account_id,
      needs_review, review_reason, rule_explanation, category_rule_id, proposal, document_ids)
    VALUES (_date, _description, 'stripe', 'stripe_bt', _bt_id, _env, _account, false,
      CASE WHEN auto THEN NULL ELSE array_to_string(blockers, '; ') END, _explanation, r.id, _evidence,
      CASE WHEN _document_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[_document_id] END)
    ON CONFLICT (source_type, coalesce(stripe_account_id,''), coalesce(environment,''), source_key) WHERE source_key IS NOT NULL DO NOTHING
    RETURNING id INTO new_id;
    IF new_id IS NULL THEN RETURN jsonb_build_object('result','duplicate'); END IF;
  END IF;

  FOR l IN SELECT * FROM jsonb_array_elements(_lines) LOOP
    i := i + 1;
    INSERT INTO public.fin_journal_lines(entry_id, line_no, account_code, debit_minor, credit_minor, memo)
    VALUES (new_id, i, l->>'account', (l->>'debit')::bigint, (l->>'credit')::bigint, l->>'memo');
  END LOOP;

  IF auto THEN
    UPDATE public.fin_journal_entries SET posted_automatically = true, status = 'posted' WHERE id = new_id;
    RETURN jsonb_build_object('result','posted','entry_id',new_id);
  END IF;
  RETURN jsonb_build_object('result','draft','entry_id',new_id,'blockers',to_jsonb(blockers));
END $$;
REVOKE ALL ON FUNCTION public.fin_record_stripe_receipt(text,text,text,timestamptz,date,text,jsonb,text,uuid,jsonb,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fin_record_stripe_receipt(text,text,text,timestamptz,date,text,jsonb,text,uuid,jsonb,uuid) TO service_role;