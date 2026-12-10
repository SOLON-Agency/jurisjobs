import fs from "fs";
import path from "path";
import { describe, it, expect } from "vitest";

/**
 * Static guard for supabase/migrations/20261210160000_db_security_definer_hardening.sql.
 * The repo has no live-DB test harness, so these assertions lock in the grants and
 * checks that close the 2026-12-10 security findings (see docs/SECURITY.md).
 * Behaviour was verified against a scratch Postgres 17 with Supabase-like roles.
 */
const migrationPath = path.resolve(
  process.cwd(),
  "supabase/migrations/20261210160000_db_security_definer_hardening.sql"
);
const sql = fs.readFileSync(migrationPath, "utf-8");
const norm = sql.replace(/\s+/g, " ");

const fnBody = (name: string): string => {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, `${name} is redefined`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf("$function$;", start);
  return sql.slice(start, end);
};

describe("DB security hardening migration", () => {
  it("never skips the issue_company_claim_token gate for anon callers", () => {
    const body = fnBody("issue_company_claim_token");
    expect(body).not.toMatch(/IF auth\.uid\(\) IS NOT NULL THEN/);
    expect(body).toMatch(/auth\.uid\(\) IS NULL OR NOT EXISTS/);
    expect(norm).toMatch(
      /REVOKE ALL ON FUNCTION public\.issue_company_claim_token\(uuid\) FROM PUBLIC, anon;/
    );
  });

  it.each(["admin_list_users", "admin_set_skill_approval", "admin_set_user_role"])(
    "%s uses a NULL-safe admin check and is revoked from anon",
    (name) => {
      const body = fnBody(name);
      expect(body).not.toMatch(/<> 'admin'/);
      expect(body).toMatch(/IF NOT EXISTS/);
      expect(norm).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}\\([^)]*\\) FROM PUBLIC, anon;`));
    }
  );

  it("guards profiles.role with a BEFORE INSERT OR UPDATE trigger", () => {
    expect(norm).toMatch(
      /CREATE TRIGGER profiles_guard_privileged_columns BEFORE INSERT OR UPDATE ON public\.profiles/
    );
    expect(fnBody("profiles_guard_privileged_columns")).toMatch(/NEW\.role IS DISTINCT FROM OLD\.role/);
  });

  it("stops returning the poster email from application_notification_recipient", () => {
    const body = fnBody("application_notification_recipient");
    expect(body).not.toMatch(/u\.email/);
  });

  it.each(["job_poster_recipient(uuid)", "alerts_matching_job(uuid)", "verify_claim_code(uuid, text)"])(
    "%s is service-role only",
    (sig) => {
      const escaped = sig.replace(/[()]/g, "\\$&");
      expect(norm).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${escaped} FROM PUBLIC, anon, authenticated;`));
    }
  );

  it.each([
    "handle_new_user",
    "notify_on_application_status_change",
    "notify_on_new_application",
    "trg_profile_completeness_application",
    "trg_profile_completeness_by_company_id",
    "trg_profile_completeness_company",
    "trg_profile_completeness_company_users",
    "trg_profile_completeness_self",
    "trg_profile_completeness_user_id",
    "trg_update_job_applications_count",
  ])("trigger function %s is not executable over the API", (name) => {
    expect(norm).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}\\(\\) FROM PUBLIC, anon, authenticated;`));
  });

  it.each([
    "set_updated_at",
    "blog_posts_set_updated_at",
    "newsletter_subscribers_set_updated_at",
    "faq_set_updated_at",
    "fn_update_job_benefits_count",
  ])("%s has a fixed search_path", (name) => {
    expect(norm).toMatch(new RegExp(`ALTER FUNCTION public\\.${name}\\(\\) SET search_path = public, pg_temp;`));
  });

  it("keeps the change tightening-only (no table/column drops, no data DML)", () => {
    expect(sql).not.toMatch(/DROP\s+(TABLE|COLUMN|POLICY|FUNCTION)/i);
    expect(sql).not.toMatch(/DISABLE ROW LEVEL SECURITY/i);
    expect(sql).not.toMatch(/^\s*(DELETE FROM|TRUNCATE)/im);
  });
});
