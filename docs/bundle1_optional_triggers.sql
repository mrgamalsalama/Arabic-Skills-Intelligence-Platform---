-- =============================================================================
-- Bundle 1 Optional PostgreSQL Triggers (Defense-in-Depth Layer)
-- =============================================================================
-- These three triggers mirror the mandatory application-layer transactional
-- enforcement implemented across all repositories and Zod validators in Bundle 1.
-- They can be applied by a DBA with DDL privileges without conflicting with
-- `drizzle-kit push` (Drizzle does not manage PostgreSQL triggers).
-- =============================================================================

-- 1. Prevent creating or transitioning any remediation_plans row into 'pending'
--    while still allowing historical 'pending' rows to be read or transitioned out.
CREATE OR REPLACE FUNCTION public.enforce_no_new_pending_remediation_plan()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    RAISE EXCEPTION 'creating_remediation_plan_with_pending_status_forbidden'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.status = 'pending' AND OLD.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'transitioning_remediation_plan_to_pending_status_forbidden'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_remediation_no_new_pending ON public.remediation_plans;
CREATE TRIGGER trg_remediation_no_new_pending
  BEFORE INSERT OR UPDATE OF status
  ON public.remediation_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_no_new_pending_remediation_plan();

-- 2. Enforce scope immutability on remediation_plans (organization_id, student_id, skill_id
--    cannot be mutated after plan creation).
CREATE OR REPLACE FUNCTION public.enforce_remediation_plan_scope_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.skill_id IS DISTINCT FROM OLD.skill_id THEN
    RAISE EXCEPTION 'remediation_plan_scope_is_immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_remediation_scope_immutable ON public.remediation_plans;
CREATE TRIGGER trg_remediation_scope_immutable
  BEFORE UPDATE OF organization_id, student_id, skill_id
  ON public.remediation_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_remediation_plan_scope_immutability();

-- 3. Enforce learning_sessions.remediation_plan_id matches the same
--    (organization_id, student_id, skill_id) under a FOR SHARE row lock.
CREATE OR REPLACE FUNCTION public.enforce_learning_session_plan_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.remediation_plan_id IS NOT NULL THEN
    PERFORM 1
    FROM public.remediation_plans
    WHERE id = NEW.remediation_plan_id
      AND organization_id = NEW.organization_id
      AND student_id = NEW.student_id
      AND skill_id = NEW.skill_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'learning_session_plan_scope_mismatch'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_learning_session_plan_scope ON public.learning_sessions;
CREATE TRIGGER trg_learning_session_plan_scope
  BEFORE INSERT OR UPDATE OF remediation_plan_id, organization_id, student_id, skill_id
  ON public.learning_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_learning_session_plan_scope();
