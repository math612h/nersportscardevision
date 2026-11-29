CREATE OR REPLACE FUNCTION private.fin_rule_content(r public.fin_category_rules) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('name',r.name,'priority',r.priority,'match_type',r.match_type,'match_key',r.match_key,'match_value',r.match_value,
    'category',r.category,'account_code',r.account_code,'environment',r.environment,'active',r.active,'note',r.note)
$$;

CREATE OR REPLACE FUNCTION private.fin_guard_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE approving boolean := coalesce(current_setting('fin.approving_rules', true), '') = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT approving THEN NEW.approved_at := NULL; NEW.approved_by := NULL; END IF;
    UPDATE public.fin_settings SET rules_approved_at = NULL, rules_approved_by = NULL, auto_posting_enabled = false WHERE id = 1 AND (rules_approved_at IS NOT NULL OR auto_posting_enabled);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.fin_settings SET rules_approved_at = NULL, rules_approved_by = NULL, auto_posting_enabled = false WHERE id = 1 AND (rules_approved_at IS NOT NULL OR auto_posting_enabled);
    RETURN OLD;
  END IF;
  IF private.fin_rule_content(NEW) IS DISTINCT FROM private.fin_rule_content(OLD) THEN
    NEW.approved_at := NULL; NEW.approved_by := NULL;
    UPDATE public.fin_settings SET rules_approved_at = NULL, rules_approved_by = NULL, auto_posting_enabled = false WHERE id = 1 AND (rules_approved_at IS NOT NULL OR auto_posting_enabled);
  ELSIF NOT approving AND (NEW.approved_at IS DISTINCT FROM OLD.approved_at OR NEW.approved_by IS DISTINCT FROM OLD.approved_by) THEN
    RAISE EXCEPTION 'Regler kan kun godkendes via godkendelseshandlingen';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_rules_guard ON public.fin_category_rules;
CREATE TRIGGER fin_rules_guard BEFORE INSERT OR UPDATE OR DELETE ON public.fin_category_rules FOR EACH ROW EXECUTE FUNCTION private.fin_guard_rules();

CREATE OR REPLACE FUNCTION private.fin_guard_rules_settings() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.rules_approved_at IS NOT NULL AND NEW.rules_approved_at IS DISTINCT FROM OLD.rules_approved_at
     AND coalesce(current_setting('fin.approving_rules', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Regler kan kun godkendes via godkendelseshandlingen';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_settings_rules_guard ON public.fin_settings;
CREATE TRIGGER fin_settings_rules_guard BEFORE UPDATE ON public.fin_settings FOR EACH ROW EXECUTE FUNCTION private.fin_guard_rules_settings();

CREATE OR REPLACE FUNCTION public.fin_approve_rules(_approver_name text, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); now_ts timestamptz := now(); ids uuid[];
BEGIN
  IF uid IS NULL OR NOT private.fin_has_role(uid, ARRAY['finance_admin']) THEN RAISE EXCEPTION 'Kun økonomiadministratorer kan godkende regler'; END IF;
  SELECT array_agg(id ORDER BY id) INTO ids FROM public.fin_category_rules WHERE active;
  IF ids IS NULL THEN RAISE EXCEPTION 'Der er ingen aktive regler at godkende'; END IF;
  PERFORM set_config('fin.approving_rules', 'on', true);
  UPDATE public.fin_category_rules SET approved_at = now_ts, approved_by = uid WHERE id = ANY(ids);
  UPDATE public.fin_settings SET rules_approved_at = now_ts, rules_approved_by = uid WHERE id = 1;
  INSERT INTO public.fin_approvals(subject_type, subject_id, approver_id, approver_name, decision, note)
    VALUES ('rules', now_ts::text, uid, _approver_name, 'approved', coalesce(_note || ' · ', '') || 'Regler: ' || array_to_string(ids, ', '));
  PERFORM set_config('fin.approving_rules', 'off', true);
  RETURN jsonb_build_object('approved_at', now_ts, 'rule_ids', to_jsonb(ids));
END $$;
REVOKE ALL ON FUNCTION public.fin_approve_rules(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fin_approve_rules(text, text) TO authenticated;

-- One-time carry-over: honor the recorded approval only for active rules provably unchanged since it
-- (no content change, insert or delete of any rule after the approval, approver is finance_admin).
SELECT set_config('fin.approving_rules', 'on', true);
UPDATE public.fin_category_rules r SET approved_at = s.rules_approved_at, approved_by = s.rules_approved_by
FROM public.fin_settings s
WHERE s.id = 1 AND r.active AND r.approved_at IS NULL AND s.rules_approved_at IS NOT NULL
  AND private.fin_has_role(s.rules_approved_by, ARRAY['finance_admin'])
  AND r.created_at <= s.rules_approved_at
  AND NOT EXISTS (
    SELECT 1 FROM public.fin_audit_log a
    WHERE a.created_at > s.rules_approved_at
      AND (a.details->'new' ? 'match_type' OR a.details->'old' ? 'match_type')
      AND (a.action <> 'update' OR EXISTS (
        SELECT 1 FROM jsonb_object_keys(a.details->'new') k
        WHERE k IN ('name','priority','match_type','match_key','match_value','category','account_code','environment','active','note')
          AND a.details->'old'->k IS DISTINCT FROM a.details->'new'->k)));
SELECT set_config('fin.approving_rules', 'off', true);