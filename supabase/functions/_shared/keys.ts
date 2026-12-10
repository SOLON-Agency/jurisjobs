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
 * **Outbound (sending):** legacy keys are the safe default so deploy order never
 * breaks function-to-function calls. Set custom secret `EDGE_USE_NEW_KEYS` to an
 * opt-in value (`1`, `true`, `yes`, `on`, case-insensitive, trimmed) to prefer
 * the new `sb_secret_` / `sb_publishable_` keys when present. If legacy keys are
 * missing (after revocation), new keys are used automatically. The flag has no
 * effect once legacy keys are gone.
 *
 * **Inbound (accepting):** `isInternalCaller` accepts the legacy key as
 * `Authorization: Bearer …`, any named `sb_secret_` entry in `apikey` or Bearer,
 * and (widened vs gateway-only Bearer) the legacy key in `apikey` too — so
 * callers are not rejected during migration. User JWTs and publishable/anon
 * keys never match.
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
      .map(([name, v]) => {
        if (typeof v !== "string") return null;
        const key = v.trim();
        if (key === "" || !key.startsWith(prefix)) return null;
        return { name, key };
      })
      .filter((e): e is { name: string; key: string } => e !== null);
  } catch {
    return [];
  }
}

/** The key named `default`, otherwise the first valid entry. */
function pickDefault(entries: { name: string; key: string }[]): string {
  return (entries.find((e) => e.name === "default") ?? entries[0])?.key ?? "";
}

/** True when outgoing calls should prefer new keys over legacy (opt-in secret). */
export function edgeUseNewKeysEnabled(env: EnvGetter = defaultEnv): boolean {
  const v = env("EDGE_USE_NEW_KEYS")?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

function legacyOrEmpty(env: EnvGetter, name: string): string {
  return env(name)?.trim() ?? "";
}

/** Server-side key that bypasses RLS: legacy `service_role` by default, else new `sb_secret_`. "" if none. */
export function getSecretKey(env: EnvGetter = defaultEnv): string {
  const legacy = legacyOrEmpty(env, "SUPABASE_SERVICE_ROLE_KEY");
  const fresh = pickDefault(parseKeyDict(env("SUPABASE_SECRET_KEYS"), "sb_secret_"));
  if (edgeUseNewKeysEnabled(env)) return fresh || legacy;
  return legacy || fresh;
}

/** Client-safe key (RLS applies): legacy `anon` by default, else new `sb_publishable_`. "" if none. */
export function getPublishableKey(env: EnvGetter = defaultEnv): string {
  const legacy = legacyOrEmpty(env, "SUPABASE_ANON_KEY");
  const fresh = pickDefault(parseKeyDict(env("SUPABASE_PUBLISHABLE_KEYS"), "sb_publishable_"));
  if (edgeUseNewKeysEnabled(env)) return fresh || legacy;
  return legacy || fresh;
}

/** Every secret-level key that is accepted from an internal caller (all named entries + legacy). */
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
 *   - legacy also accepted in `apikey` (migration / client-library tolerance)
 *   - new style:    `apikey: <sb_secret_ key>` (any named dict entry; Bearer tolerated too)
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