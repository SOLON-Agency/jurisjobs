import { emailsEnabledFlag } from "@/flags";

/**
 * Server-side: evaluates the `emails-enabled` Vercel feature flag (`src/flags.ts`).
 * Fail-closed: returns `false` if evaluation throws or `FLAGS` is unconfigured.
 */
export async function getEmailsEnabled(): Promise<boolean> {
  try {
    return Boolean(await emailsEnabledFlag());
  } catch {
    return false;
  }
}
