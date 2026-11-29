CREATE UNIQUE INDEX IF NOT EXISTS fin_documents_storage_path_unique ON public.fin_documents (storage_path);

-- Records one classified Stripe receipt (balance transaction) with its evidence document, atomically and at most once
-- per (Stripe account, mode, balance transaction id). Posts only when every established control allows it.
CREATE OR REPLACE FUNCTION public.fin_record_stripe_receipt(
  _env text, _account text, _bt_id text, _bt_created timestamptz, _date date, _description text,
  _lines jsonb, _explanation text, _rule_id uuid, _evidence jsonb, _document_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE existing public.fin_journal_entries; new_id uuid; s public.fin_settings; l jsonb; i int := 0; auto boolean; blockers text[] := '{}';
BEGIN
  IF _env NOT IN ('sandbox','live') THEN RAISE EXCEPTION 'invalid env'; END IF;
  IF jsonb_array_length(coalesce(_lines,'[]'::jsonb)) < 2 THEN RAISE EXCEPTION 'Mangler posteringslinjer'; END IF;
  SELECT * INTO s FROM public.fin_settings WHERE id = 1;
  IF s.cutoff_at IS NULL OR s.cutoff_approved_at IS NULL THEN RAISE EXCEPTION 'Skæringspunktet er ikke godkendt'; END IF;
  IF _bt_created < s.cutoff_at THEN RAISE EXCEPTION 'Før skæringspunktet – må ikke bogføres'; END IF;

  IF NOT coalesce(s.auto_posting_enabled,false) THEN blockers := blockers || 'Automatisk bogføring er slået fra'; END IF;
  IF s.rules_approved_at IS NULL THEN blockers := blockers || 'Kategoriseringsreglerne er ikke godkendt'; END IF;
  IF s.vat_confirmed_at IS NULL THEN blockers := blockers || 'Momsforhold er ikke bekræftet'; END IF;
  auto := cardinality(blockers) = 0;

  PERFORM pg_advisory_xact_lock(hashtext('fin_bt|' || _account || '|' || _env || '|' || _bt_id));

  SELECT * INTO existing FROM public.fin_journal_entries
   WHERE source_type = 'stripe_bt' AND coalesce(stripe_account_id,'') = _account AND coalesce(environment,'') = _env AND source_key = _bt_id;

  IF existing.id IS NOT NULL THEN
    IF existing.status = 'posted' THEN RETURN jsonb_build_object('result','already_posted','entry_id',existing.id); END IF;
    DELETE FROM public.fin_journal_lines WHERE entry_id = existing.id;
    UPDATE public.fin_journal_entries SET description = _description, entry_date = _date, needs_review = false, review_reason = NULL,
      rule_explanation = _explanation, category_rule_id = _rule_id, proposal = _evidence,
      document_ids = CASE WHEN _document_id IS NULL OR _document_id = ANY(document_ids) THEN document_ids ELSE document_ids || _document_id END
     WHERE id = existing.id;
    new_id := existing.id;
  ELSE
    INSERT INTO public.fin_journal_entries(entry_date, description, kind, source_type, source_key, environment, stripe_account_id,
      needs_review, rule_explanation, category_rule_id, proposal, document_ids)
    VALUES (_date, _description, 'stripe', 'stripe_bt', _bt_id, _env, _account, false, _explanation, _rule_id, _evidence,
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