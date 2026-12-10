# Database security notes

Canonical log of database-level security fixes. Add newest entries at the top.

## Rules that apply to every new migration

- **Revoke API roles explicitly.** Supabase's default privileges grant `EXECUTE` on every new
  `public` function to `anon` and `authenticated` by name. `REVOKE ALL ... FROM PUBLIC` does
  **not** remove those grants. Write `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated;`
  and then `GRANT EXECUTE` only to the roles that need it.
- **NULL-safe admin checks.** Never write `IF (SELECT role FROM profiles WHERE id = auth.uid()) <> 'admin'`.
  With no session that comparison is `NULL`, the `IF` is skipped and the check passes. Use
  `IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN RAISE ...`.
- **Do not gate on `auth.uid() IS NOT NULL`.** An anon caller has no uid; service-role callers should be
  identified with `auth.role() = 'service_role'`, not by the absence of a uid.
- **Trigger functions** are never called over the API: revoke `EXECUTE` from `PUBLIC, anon, authenticated`
  (Postgres does not check `EXECUTE` when a trigger fires).
- **`SET search_path`** on every function (`public, pg_temp` or `''` with fully qualified names).
- **`profiles.role` and `profiles.completeness`** are protected by the
  `profiles_guard_privileged_columns` trigger. Change roles only through `admin_set_user_role()`.

## 2026-12-10: SECURITY DEFINER hardening

Migration: `supabase/migrations/20261210160000_db_security_definer_hardening.sql`

| Hole | Fix |
| --- | --- |
| `issue_company_claim_token` skipped its admin check when `auth.uid() IS NULL`, so anyone with the public anon key could mint or overwrite a company's claim code and take the company over. | Allowed only for `service_role`, a direct DB session with no request JWT (postgres / pg_cron), or a signed-in admin. `EXECUTE` revoked from `anon`. |
| `admin_list_users`, `admin_set_user_role`, `admin_set_skill_approval` used `<> 'admin'`, which is `NULL` for anon, so the check was skipped (list every user's email, change anyone's role, approve skills). | `NOT EXISTS` admin check; `EXECUTE` revoked from `anon`. |
| `profiles.role` self-promotion: the own-row UPDATE policy plus table-level `UPDATE` let a user set `role = 'admin'` (or `premium_employer`) and their own `completeness`. | `BEFORE INSERT OR UPDATE` trigger `profiles_guard_privileged_columns`: API roles cannot change `role`; `completeness` / `created_at` keep their old values. |
| `job_poster_recipient` (poster email) and `alerts_matching_job` (all alert rows) were callable by anon/authenticated despite "service-role only" comments. | Revoked from `PUBLIC, anon, authenticated`; `service_role` only. |
| `application_notification_recipient` returned the poster's email to any applicant. | Returns `poster_email = NULL` (callers only use `poster_user_id` / `poster_name`); anon revoked. |
| `verify_claim_code` callable directly. | Internal only (called from `claim_company`). |
| `claim_company`, `company_has_no_owner`, `can_submit_form_response` callable by anon. | `authenticated` + `service_role` only. |
| 10 SECURITY DEFINER trigger functions callable over `/rest/v1/rpc`. | Revoked from API roles. |
| 5 functions with a mutable `search_path`. | `SET search_path = public, pg_temp`. |

Intentionally still callable by `anon`: `is_company_member` (used in the public `job_listings`
SELECT policy) and `increment_company_visits` / `increment_company_engages` (public counters).

Caller audit: every `.rpc(` in `src/` and `supabase/functions/` plus every `pg_cron` job was checked
(`admin_*` → admin dashboard session; `issue_company_claim_token` → admin server action +
`unclaimed-companies-nudge` service role; `claim_company` → claim page session;
`application_notification_recipient` → `job-application` / `application-withdrawn` user JWT;
`job_poster_recipient` → `jobs-lifecycle`, `notifications-job-expiry-tomorrow` service role;
`alerts_matching_job` → `alerts-job-match` service role; cron jobs only call Edge Functions over HTTP).
