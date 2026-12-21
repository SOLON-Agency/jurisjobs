/**
 * Shared fail-closed evaluator for the single Vercel `emails-enabled` feature flag.
 *
 * Calls the Next.js internal endpoint `GET ${NEXT_PUBLIC_SITE_URL}/api/internal/flags/emails`
 * authenticated with `INTERNAL_FLAG_SECRET`.
 *
 * Fail-closed: returns `false` if env vars are missing, the URL is invalid,
 * the request times out (3 s), or the endpoint returns anything other than
 * HTTP 200 with `{ enabled: true }`.
 */

const FLAG_FETCH_TIMEOUT_MS = 3000;

export async function isEmailSendingEnabled(): Promise<boolean> {
  const siteUrl = Deno.env.get("NEXT_PUBLIC_SITE_URL")?.trim().replace(/\/+$/, "");
  const secret = Deno.env.get("INTERNAL_FLAG_SECRET")?.trim();

  if (!siteUrl || !/^https?:\/\//i.test(siteUrl) || !secret) {
    console.warn(
      "email-flag: NEXT_PUBLIC_SITE_URL or INTERNAL_FLAG_SECRET not configured — failing closed (emails disabled)."
    );
    return false;
  }

  try {
    const res = await fetch(`${siteUrl}/api/internal/flags/emails`, {
      method: "GET",
      headers: {
        "x-internal-flag-secret": secret,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(FLAG_FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      console.warn(
        `email-flag: flag endpoint responded ${res.status} — failing closed (emails disabled).`
      );
      return false;
    }

    const data = (await res.json()) as { enabled?: unknown };
    return data?.enabled === true;
  } catch (err) {
    console.warn(
      "email-flag: failed to evaluate emails-enabled flag — failing closed (emails disabled):",
      err instanceof Error ? err.message : String(err)
    );
    return false;
  }
}
