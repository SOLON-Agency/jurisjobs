import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getEmailsEnabled } from "@/lib/email-feature";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

function secretsMatch(provided: string, expected: string): boolean {
  const providedHash = createHash("sha256").update(provided, "utf8").digest();
  const expectedHash = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(providedHash, expectedHash);
}

/**
 * Internal server-to-server endpoint for Supabase Edge Functions to read
 * the single Vercel `emails-enabled` feature flag.
 *
 * Protected by `INTERNAL_FLAG_SECRET` via `x-internal-flag-secret` header.
 * Fail-closed: returns 503 if unconfigured, 401 if unauthorized.
 */
export async function GET(request: Request) {
  const expectedSecret = process.env.INTERNAL_FLAG_SECRET?.trim();
  if (!expectedSecret) {
    return NextResponse.json(
      { error: "INTERNAL_FLAG_SECRET not configured" },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const providedSecret = request.headers.get("x-internal-flag-secret")?.trim() ?? "";
  if (!providedSecret || !secretsMatch(providedSecret, expectedSecret)) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const enabled = await getEmailsEnabled();
  return NextResponse.json({ enabled }, { status: 200, headers: NO_STORE_HEADERS });
}
