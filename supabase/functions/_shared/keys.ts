/**
 * Supabase API-key helpers for Edge Functions.
 *
 * Supabase injects these variables into every Edge Function (the `SUPABASE_`
 * prefix is reserved, so they can NOT be set as custom secrets):
 *   - SUPABASE_SECRET_KEYS       JSON dict `{ "default": "sb_secret_..." }`
 *   - SUPABASE_PUBLISHABLE_KEYS  JSON dict `{ "default": "sb_publishable_..." }`
 *   - SUPABASE_SERVICE_ROLE_KEY  legacy `service_role` JWT (deprecated)
 *   - SUPABASE_ANON_KEY          legacy `anon` JWT (deprecated)
 *
 * New keys are preferred; the legacy keys are the fallback, so the functions
 * work before, during and after the move to the new keys.
 *
 * Optional rollback lever (a normal custom secret, read on every request, no
 * redeploy needed): `EDGE_PREFER_LEGACY_KEYS=1` makes outgoing calls use the
 * legacy keys even when new keys exist. Incoming calls accept both either way.
 *
 * Never log a key. Nothing in this file prints one.
 */

export type EnvGetter = (name: string) => string | undefined;

const defaultEnv: EnvGetter = (name) => {
  // deno-lint-ignore no-explicit-any
  const deno = (globalThis as any).Deno;
  return deno?.env?.get?.(name) ?? undefined;
};

/** Parse a `{ name: key }` JSON dictionary; returns [] on missing/invalid input. */
function parseKeyDict(raw: string | undefined, prefix: string): { name: string; key: string }[] {
  if (!raw?.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    return Object.entries(parsed as Record<string, unknown>)
      .filter(([, v]) => typeof v === "string" && (v as string).trim() !== "" && (v as string).startsWith(prefix))
      .map(([name, v]) => ({ name, key: (v as string).trim() }));
  } catch {
    return [];
  }
}

/** The key named `default`, otherwise the first valid entry. */
function pickDefault(entries: { name: string; key: string }[]): string {
  return (entries.find((e) => e.name === "default") ?? entries[0])?.key ?? "";
}

function preferLegacy(env: EnvGetter): boolean {
  const v = env("EDGE_PREFER_LEGACY_KEYS")?.trim().toLowerCase();
  return v === "1" || v === "true";
}

function legacyOrEmpty(env: EnvGetter, name: string): string {
  return env(name)?.trim() ?? "";
}

/** Server-side key that bypasses RLS: new `sb_secret_` key, else legacy `service_role`. "" if none. */
export function getSecretKey(env: EnvGetter = defaultEnv): string {
  const legacy = legacyOrEmpty(env, "SUPABASE_SERVICE_ROLE_KEY");
  if (preferLegacy(env) && legacy) return legacy;
  const fresh = pickDefault(parseKeyDict(env("SUPABASE_SECRET_KEYS"), "sb_secret_"));
  return fresh || legacy;
}

/** Client-safe key (RLS applies): new `sb_publishable_` key, else legacy `anon`. "" if none. */
export function getPublishableKey(env: EnvGetter = defaultEnv): string {
  const legacy = legacyOrEmpty(env, "SUPABASE_ANON_KEY");
  if (preferLegacy(env) && legacy) return legacy;
  const fresh = pickDefault(parseKeyDict(env("SUPABASE_PUBLISHABLE_KEYS"), "sb_publishable_"));
  return fresh || legacy;
}

/** Every secret-level key that is accepted from an internal caller. */
function acceptedInternalKeys(env: EnvGetter): string[] {
  const keys = parseKeyDict(env("SUPABASE_SECRET_KEYS"), "sb_secret_").map((e) => e.key);
  const legacy = legacyOrEmpty(env, "SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) keys.push(legacy);
  return keys;
}

/**
 * Constant-time string comparison (does not short-circuit on the first
 * differing byte; only the longer length is observable).
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  const len = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < len; i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

function matchesAny(candidate: string, keys: string[]): boolean {
  if (!candidate) return false;
  // Check every key (no early exit) so timing does not reveal which one matched.
  let ok = false;
  for (const k of keys) {
    if (timingSafeEqualStrings(candidate, k)) ok = true;
  }
  return ok;
}

/**
 * True when the request carries a project secret-level key:
 *   - legacy style: `Authorization: Bearer <service_role key>`
 *   - new style:    `apikey: <sb_secret_ key>` (a new key in the Bearer header is tolerated too)
 * A user JWT or a publishable/anon key never matches.
 */
export function isInternalCaller(req: Request, env: EnvGetter = defaultEnv): boolean {
  const keys = acceptedInternalKeys(env);
  if (keys.length === 0) return false;
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const apikey = (req.headers.get("apikey") ?? "").trim();
  const a = matchesAny(bearer, keys);
  const b = matchesAny(apikey, keys);
  return a || b;
}

/**
 * Headers for a function-to-function call. New `sb_secret_` keys are not JWTs
 * and travel in `apikey`; the legacy key keeps the original
 * `Authorization: Bearer` form.
 */
export function internalHeaders(
  extra: Record<string, string> = { "Content-Type": "application/json" },
  env: EnvGetter = defaultEnv,
): Record<string, string> {
  const key = getSecretKey(env);
  if (key.startsWith("sb_secret_")) return { apikey: key, ...extra };
  return { Authorization: `Bearer ${key}`, ...extra };
}
