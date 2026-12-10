-- =============================================================================
-- Security hardening: SECURITY DEFINER exposure, claim-token minting and
-- profiles.role self-promotion.
--
-- Tightening only: no table/column drops, no data changes, RLS stays enabled
-- everywhere, and every function keeps its signature and return type.
--
-- Background: Supabase's default privileges grant EXECUTE on new public
-- functions to `anon` and `authenticated` explicitly. Earlier migrations ran
-- `REVOKE ALL ... FROM PUBLIC`, which does NOT remove those explicit grants, so
-- several "service-role only" functions were still callable by anyone via
-- /rest/v1/rpc/*. This migration revokes the role grants explicitly.
--
-- See docs/SECURITY.md (2026-12-10 entry) for the caller audit.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. issue_company_claim_token
--    Hole: the admin check only ran when auth.uid() IS NOT NULL, so an anon
--    caller (anon key, no session) skipped it and could mint or overwrite the
--    claim code of any unclaimed company, then claim it.
--    Fix: allow only (a) the service role (unclaimed-companies-nudge Edge
--    Function), (b) a direct database session with no request JWT (postgres /
--    pg_cron / SQL editor), or (c) a signed-in user whose profile role is
--    'admin' (dashboard/admin/unclaimed/new server action). Everyone else is
--    rejected, and anon loses EXECUTE entirely.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_company_claim_token(p_company_id uuid)
 RETURNS TABLE(code text, token uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_is_claimed  boolean;
  v_raw_code    text;
  v_code_hash   text;
  v_token       uuid;
  v_jwt_role    text := nullif(auth.role(), '');
BEGIN
  -- Gate: service role, direct DB session (no request JWT), or verified admin.
  IF v_jwt_role IS DISTINCT FROM 'service_role' AND v_jwt_role IS NOT NULL THEN
    IF auth.uid() IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'admin'::public.user_role
    ) THEN
      RAISE EXCEPTION 'Permission denied: admin role required'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT c.is_claimed INTO v_is_claimed
  FROM public.companies c
  WHERE c.id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found';
  END IF;

  IF v_is_claimed THEN
    RAISE EXCEPTION 'Company is already claimed';
  END IF;

  -- Generate 6-digit numeric code (zero-padded)
  v_raw_code  := lpad((floor(random() * 1000000)::int)::text, 6, '0');
  v_code_hash := encode(sha256(v_raw_code::bytea), 'hex');
  v_token     := gen_random_uuid();

  INSERT INTO public.company_claim_tokens
    (company_id, code_hash, token, expires_at, consumed_at, failed_attempts, last_attempt_at)
  VALUES
    (p_company_id, v_code_hash, v_token, now() + interval '7 days', NULL, 0, NULL)
  ON CONFLICT (company_id) DO UPDATE
    SET code_hash       = EXCLUDED.code_hash,
        token           = EXCLUDED.token,
        expires_at      = EXCLUDED.expires_at,
        consumed_at     = NULL,
        failed_attempts = 0,
        last_attempt_at = NULL;

  RETURN QUERY SELECT v_raw_code AS code, v_token AS token;
END;
$function$;

REVOKE ALL     ON FUNCTION public.issue_company_claim_token(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.issue_company_claim_token(uuid) TO authenticated, service_role;


-- -----------------------------------------------------------------------------
-- 1b. admin_* RPCs — same NULL-bypass class of bug.
--     `IF (SELECT role ... WHERE id = auth.uid()) <> 'admin'` evaluates to NULL
--     (not TRUE) when there is no session or no profile row, so the RAISE was
--     skipped: anon could list every user's email (admin_list_users), change
--     anyone's role including to admin (admin_set_user_role) and approve skills.
--     Fix: NOT EXISTS(admin profile) check + revoke anon. Bodies otherwise
--     unchanged. Callers: src/app/dashboard/admin/{users,skills} (admin session).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_users()
 RETURNS TABLE(id uuid, full_name text, email text, role user_role, created_at timestamp with time zone, avatar_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'admin'::public.user_role
  ) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.full_name,
    au.email::TEXT,
    p.role,
    p.created_at,
    p.avatar_url
  FROM public.profiles p
  JOIN auth.users au ON au.id = p.id
  ORDER BY p.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_skill_approval(p_skill_id uuid, p_is_approved boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'admin'::public.user_role
  ) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.skills SET is_approved = p_is_approved WHERE id = p_skill_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_user_role(p_user_id uuid, p_role user_role)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'admin'::public.user_role
  ) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.profiles SET role = p_role WHERE id = p_user_id;
END;
$function$;

REVOKE ALL     ON FUNCTION public.admin_list_users()                       FROM PUBLIC, anon;
REVOKE ALL     ON FUNCTION public.admin_set_skill_approval(uuid, boolean)  FROM PUBLIC, anon;
REVOKE ALL     ON FUNCTION public.admin_set_user_role(uuid, public.user_role) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_list_users()                       TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.admin_set_skill_approval(uuid, boolean)  TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.admin_set_user_role(uuid, public.user_role) TO authenticated, service_role;


-- -----------------------------------------------------------------------------
-- 2. profiles.role self-promotion
--    Hole: "Users can update own profile" only checks auth.uid() = id, and
--    anon/authenticated hold table-level UPDATE (so every column, incl. role and
--    the trigger-maintained completeness score). A signed-in user could set
--    their own role to 'admin' / 'premium_employer'.
--    Fix: BEFORE INSERT OR UPDATE guard trigger. When the statement runs as an
--    API role (anon / authenticated):
--      - changing `role` is rejected (42501). Admins change roles through
--        admin_set_user_role(), which runs as the function owner and is
--        therefore not affected by this guard;
--      - `completeness` and `created_at` silently keep their old values
--        (completeness is recomputed by the completeness triggers, which run
--        as the function owner);
--      - an INSERT is forced to role 'user' / completeness 0 (no INSERT policy
--        exists today; this is defence in depth).
--    Normal edits (full_name, headline, bio, location, experience_level,
--    is_public, avatar_url, cv_url, phone, notification prefs) are untouched.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_guard_privileged_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
BEGIN
  -- Only statements issued directly by API roles are restricted. SECURITY
  -- DEFINER functions (admin_set_user_role, recompute_profile_completeness,
  -- handle_new_user), service_role and postgres are not.
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role         := 'user'::public.user_role;
    NEW.completeness := 0;
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Permission denied: profile role can only be changed by an administrator'
      USING ERRCODE = '42501';
  END IF;

  NEW.completeness := OLD.completeness;
  NEW.created_at   := OLD.created_at;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.profiles_guard_privileged_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_guard_privileged_columns ON public.profiles;
CREATE TRIGGER profiles_guard_privileged_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_guard_privileged_columns();


-- -----------------------------------------------------------------------------
-- 3. SECURITY DEFINER exposure
-- -----------------------------------------------------------------------------

-- 3a. application_notification_recipient — called with the applicant's JWT by
--     the job-application and application-withdrawn Edge Functions, which only
--     read poster_user_id / poster_name. It already requires the caller to have
--     applied to the job, but it also handed the poster's private email to any
--     applicant. Keep the signature, stop returning the email (NULL), revoke anon.
CREATE OR REPLACE FUNCTION public.application_notification_recipient(p_job_id uuid)
 RETURNS TABLE(poster_email text, poster_name text, poster_user_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.applications a
    WHERE a.job_id = p_job_id
      AND a.user_id = auth.uid()
  ) THEN
    RETURN;
  END IF;

  -- Prefer an active company member (owner first).
  -- poster_email is intentionally NULL: recipients' emails are resolved
  -- server-side by the notifications Edge Function (service role).
  RETURN QUERY
  SELECT
    NULL::text AS poster_email,
    COALESCE(
      u.raw_user_meta_data->>'full_name',
      'Angajator'
    ) AS poster_name,
    u.id AS poster_user_id
  FROM public.job_listings jl
  INNER JOIN public.company_users cu ON cu.company_id = jl.company_id
  INNER JOIN auth.users u ON u.id = cu.user_id
  WHERE jl.id = p_job_id
  ORDER BY
    CASE cu.role WHEN 'owner'::public.company_role THEN 0 ELSE 1 END,
    cu.invited_at ASC NULLS LAST
  LIMIT 1;

  IF FOUND THEN
    RETURN;
  END IF;

  -- Fallback: company creator (dashboard / wizard set created_by).
  RETURN QUERY
  SELECT
    NULL::text AS poster_email,
    COALESCE(
      u.raw_user_meta_data->>'full_name',
      'Angajator'
    ) AS poster_name,
    u.id AS poster_user_id
  FROM public.job_listings jl
  INNER JOIN public.companies c ON c.id = jl.company_id
  INNER JOIN auth.users u ON u.id = c.created_by
  WHERE jl.id = p_job_id
    AND c.created_by IS NOT NULL
  LIMIT 1;
END;
$function$;

REVOKE ALL     ON FUNCTION public.application_notification_recipient(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.application_notification_recipient(uuid) TO authenticated, service_role;

-- 3b. Service-role only (Edge Functions with the service key; no user caller):
--     job_poster_recipient  → jobs-lifecycle, notifications-job-expiry-tomorrow
--     alerts_matching_job   → alerts-job-match
REVOKE ALL     ON FUNCTION public.job_poster_recipient(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL     ON FUNCTION public.alerts_matching_job(uuid)  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.job_poster_recipient(uuid) TO service_role;
GRANT  EXECUTE ON FUNCTION public.alerts_matching_job(uuid)  TO service_role;

-- 3c. Internal only: verify_claim_code is called exclusively from inside
--     claim_company() (which runs as the owner). No app / Edge caller.
REVOKE ALL     ON FUNCTION public.verify_claim_code(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.verify_claim_code(uuid, text) TO service_role;

-- 3d. Signed-in callers only (already check auth.uid() or are used in
--     authenticated-only RLS policies):
--     claim_company            → src/services/companies.service.ts (claim page)
--     company_has_no_owner     → company_users INSERT policy (authenticated)
--     can_submit_form_response → form_responses INSERT policy (authenticated)
REVOKE ALL     ON FUNCTION public.claim_company(uuid, text)             FROM PUBLIC, anon;
REVOKE ALL     ON FUNCTION public.company_has_no_owner(uuid)            FROM PUBLIC, anon;
REVOKE ALL     ON FUNCTION public.can_submit_form_response(uuid, uuid)  FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.claim_company(uuid, text)             TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.company_has_no_owner(uuid)            TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.can_submit_form_response(uuid, uuid)  TO authenticated, service_role;

-- 3e. Trigger functions — never called over the API. Postgres does not check
--     EXECUTE when a trigger fires, so revoking does not affect the triggers.
REVOKE ALL ON FUNCTION public.handle_new_user()                         FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_on_application_status_change()     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_on_new_application()               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_profile_completeness_application()    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_profile_completeness_by_company_id()  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_profile_completeness_company()        FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_profile_completeness_company_users()  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_profile_completeness_self()           FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_profile_completeness_user_id()        FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_update_job_applications_count()       FROM PUBLIC, anon, authenticated;
-- SECURITY INVOKER trigger helpers (also flagged for mutable search_path, 3f)
REVOKE ALL ON FUNCTION public.set_updated_at()                          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.blog_posts_set_updated_at()               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.newsletter_subscribers_set_updated_at()   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.faq_set_updated_at()                      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_update_job_benefits_count()            FROM PUBLIC, anon, authenticated;

-- 3f. function_search_path_mutable (advisor 0011)
ALTER FUNCTION public.set_updated_at()                        SET search_path = public, pg_temp;
ALTER FUNCTION public.blog_posts_set_updated_at()             SET search_path = public, pg_temp;
ALTER FUNCTION public.newsletter_subscribers_set_updated_at() SET search_path = public, pg_temp;
ALTER FUNCTION public.faq_set_updated_at()                    SET search_path = public, pg_temp;
ALTER FUNCTION public.fn_update_job_benefits_count()          SET search_path = public, pg_temp;

-- 3g. Intentionally left callable (documented, not changed):
--     is_company_member(uuid, company_role) — used inside the job_listings
--       SELECT policy for {anon, authenticated}; revoking anon would break the
--       public job board. Returns false for anon (auth.uid() IS NULL).
--     increment_company_visits / increment_company_engages — public counters
--       (src/services/companies.service.ts trackCompanyVisit/Engage). They only
--       increment a counter; abuse is a rate-limiting concern, tracked separately.
