/**
 * Single source for product name and canonical URL fallbacks in Edge Functions.
 * Mirrors `src/config/app.settings.json` (imported at deploy/bundle time).
 */
import appSettings from "../../../src/config/app.settings.json" with { type: "json" };

export const APP_NAME = appSettings.name;

/** Used when `NEXT_PUBLIC_SITE_URL` is not set (cron / batch edge functions). */
export const SITE_URL_FALLBACK = "https://jurisjobs.ro";

/** Used when `VAPID_SUBJECT` is not set in Edge secrets. */
export const VAPID_SUBJECT_FALLBACK = "mailto:noreply@jurisjobs.ro";

export function siteNameFromEnv(): string {
  return Deno.env.get("SITE_NAME") ?? APP_NAME;
}

export function siteUrlFromEnv(fallback: string = SITE_URL_FALLBACK): string {
  return (Deno.env.get("NEXT_PUBLIC_SITE_URL") ?? fallback).replace(/\/$/, "");
}