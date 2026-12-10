// @vitest-environment node
import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  edgeUseNewKeysEnabled,
  getPublishableKey,
  getSecretKey,
  internalHeaders,
  isInternalCaller,
  timingSafeEqualStrings,
  type EnvGetter,
} from "../../supabase/functions/_shared/keys";

// Fake, non-secret placeholder values only.
const LEGACY_SERVICE = "legacy-service-role-jwt-placeholder";
const LEGACY_ANON = "legacy-anon-jwt-placeholder";
const NEW_SECRET = "sb_secret_placeholder_default";
const NEW_SECRET_OTHER = "sb_secret_placeholder_other";
const NEW_PUBLISHABLE = "sb_publishable_placeholder_default";

const root = process.cwd();

function envOf(vars: Record<string, string | undefined>): EnvGetter {
  return (name) => vars[name];
}

const legacyOnly = envOf({
  SUPABASE_SERVICE_ROLE_KEY: LEGACY_SERVICE,
  SUPABASE_ANON_KEY: LEGACY_ANON,
});

const both = envOf({
  SUPABASE_SERVICE_ROLE_KEY: LEGACY_SERVICE,
  SUPABASE_ANON_KEY: LEGACY_ANON,
  SUPABASE_SECRET_KEYS: JSON.stringify({ other: NEW_SECRET_OTHER, default: NEW_SECRET }),
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: NEW_PUBLISHABLE }),
});

function req(headers: Record<string, string>): Request {
  return new Request("https://example.test/functions/v1/notifications", { method: "POST", headers });
}

describe("getSecretKey / getPublishableKey", () => {
  it("defaults to legacy keys when both legacy and new keys exist", () => {
    expect(getSecretKey(both)).toBe(LEGACY_SERVICE);
    expect(getPublishableKey(both)).toBe(LEGACY_ANON);
  });

  it("falls back to the legacy keys when no new keys are injected", () => {
    expect(getSecretKey(legacyOnly)).toBe(LEGACY_SERVICE);
    expect(getPublishableKey(legacyOnly)).toBe(LEGACY_ANON);
  });

  it("opts in to new keys when EDGE_USE_NEW_KEYS is enabled", () => {
    const withFlag = envOf({
      SUPABASE_SERVICE_ROLE_KEY: LEGACY_SERVICE,
      SUPABASE_ANON_KEY: LEGACY_ANON,
      SUPABASE_SECRET_KEYS: JSON.stringify({ other: NEW_SECRET_OTHER, default: NEW_SECRET }),
      SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: NEW_PUBLISHABLE }),
      EDGE_USE_NEW_KEYS: "1",
    });
    expect(getSecretKey(withFlag)).toBe(NEW_SECRET);
    expect(getPublishableKey(withFlag)).toBe(NEW_PUBLISHABLE);
  });

  it("uses the first valid entry when there is no `default`", () => {
    const env = envOf({ SUPABASE_SECRET_KEYS: JSON.stringify({ svc: NEW_SECRET_OTHER }) });
    expect(getSecretKey(env)).toBe(NEW_SECRET_OTHER);
  });

  it("trims padded JSON values before validating the sb_secret_ prefix", () => {
    const padded = ` ${NEW_SECRET} `;
    const env = envOf({
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: padded }),
    });
    expect(getSecretKey(env)).toBe(NEW_SECRET);
  });

  it("ignores malformed JSON, non-dicts and values without the expected prefix", () => {
    for (const raw of ["not json", "[]", "null", JSON.stringify({ default: LEGACY_SERVICE })]) {
      const env = envOf({ SUPABASE_SERVICE_ROLE_KEY: LEGACY_SERVICE, SUPABASE_SECRET_KEYS: raw });
      expect(getSecretKey(env)).toBe(LEGACY_SERVICE);
    }
  });

  it("returns an empty string when nothing is configured", () => {
    expect(getSecretKey(envOf({}))).toBe("");
    expect(getPublishableKey(envOf({}))).toBe("");
  });

  it("falls back to new keys when legacy is absent even without the opt-in flag", () => {
    const env = envOf({
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: NEW_SECRET }),
      SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: NEW_PUBLISHABLE }),
    });
    expect(getSecretKey(env)).toBe(NEW_SECRET);
    expect(getPublishableKey(env)).toBe(NEW_PUBLISHABLE);
  });
});

describe("edgeUseNewKeysEnabled", () => {
  it.each([
    ["1", true],
    ["TRUE", true],
    [" yes ", true],
    ["On", true],
    ["0", false],
    ["false", false],
    ["no", false],
    ["", false],
    [undefined, false],
  ] as const)("EDGE_USE_NEW_KEYS=%j → %s", (value, expected) => {
    expect(edgeUseNewKeysEnabled(envOf({ EDGE_USE_NEW_KEYS: value }))).toBe(expected);
  });
});

describe("isInternalCaller", () => {
  it("accepts the legacy key as a Bearer token", () => {
    expect(isInternalCaller(req({ Authorization: `Bearer ${LEGACY_SERVICE}` }), both)).toBe(true);
    expect(isInternalCaller(req({ Authorization: `bearer ${LEGACY_SERVICE}` }), legacyOnly)).toBe(true);
  });

  it("accepts the legacy service_role key in the apikey header (widened inbound path)", () => {
    expect(isInternalCaller(req({ apikey: LEGACY_SERVICE }), legacyOnly)).toBe(true);
  });

  it("accepts a new secret key in the apikey header (any named key)", () => {
    expect(isInternalCaller(req({ apikey: NEW_SECRET }), both)).toBe(true);
    expect(isInternalCaller(req({ apikey: NEW_SECRET_OTHER }), both)).toBe(true);
  });

  it("accepts a new secret key sent as a Bearer token (migration tolerance)", () => {
    expect(isInternalCaller(req({ Authorization: `Bearer ${NEW_SECRET}` }), both)).toBe(true);
  });

  it("accepts when only one of Bearer or apikey matches (both headers present)", () => {
    expect(
      isInternalCaller(
        req({
          Authorization: "Bearer some.user.jwt",
          apikey: NEW_SECRET,
        }),
        both,
      ),
    ).toBe(true);
    expect(
      isInternalCaller(
        req({
          Authorization: `Bearer ${LEGACY_SERVICE}`,
          apikey: LEGACY_ANON,
        }),
        both,
      ),
    ).toBe(true);
  });

  it("rejects user JWTs, publishable/anon keys, wrong keys and anonymous requests", () => {
    expect(isInternalCaller(req({}), both)).toBe(false);
    expect(isInternalCaller(req({ Authorization: "Bearer some.user.jwt" }), both)).toBe(false);
    expect(isInternalCaller(req({ Authorization: "Bearer some.user.jwt", apikey: NEW_PUBLISHABLE }), both)).toBe(false);
    expect(isInternalCaller(req({ apikey: LEGACY_ANON }), both)).toBe(false);
    expect(isInternalCaller(req({ apikey: `${NEW_SECRET}x` }), both)).toBe(false);
    expect(isInternalCaller(req({ Authorization: `Bearer ${LEGACY_SERVICE.slice(0, -1)}` }), both)).toBe(false);
  });

  it("rejects everything (including empty credentials) when no key is configured", () => {
    expect(isInternalCaller(req({ Authorization: "Bearer " }), envOf({}))).toBe(false);
    expect(isInternalCaller(req({ apikey: "" }), envOf({}))).toBe(false);
    expect(isInternalCaller(req({ Authorization: "Bearer undefined" }), envOf({}))).toBe(false);
  });

  it("still accepts the legacy key when new keys are injected too", () => {
    expect(isInternalCaller(req({ Authorization: `Bearer ${LEGACY_SERVICE}` }), both)).toBe(true);
  });
});

describe("internalHeaders", () => {
  it("keeps the legacy Authorization: Bearer form by default when legacy exists", () => {
    expect(internalHeaders(undefined, both)).toEqual({
      Authorization: `Bearer ${LEGACY_SERVICE}`,
      "Content-Type": "application/json",
    });
    expect(internalHeaders(undefined, legacyOnly)).toEqual({
      Authorization: `Bearer ${LEGACY_SERVICE}`,
      "Content-Type": "application/json",
    });
  });

  it("sends a new sb_secret_ key in `apikey` when EDGE_USE_NEW_KEYS opts in", () => {
    const env = envOf({
      SUPABASE_SERVICE_ROLE_KEY: LEGACY_SERVICE,
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: NEW_SECRET }),
      EDGE_USE_NEW_KEYS: "true",
    });
    const h = internalHeaders(undefined, env);
    expect(h).toEqual({ apikey: NEW_SECRET, "Content-Type": "application/json" });
    expect(h.Authorization).toBeUndefined();
  });

  it("round-trips: headers built by the sender are accepted by the receiver", () => {
    for (const env of [legacyOnly, both]) {
      const headers = internalHeaders(undefined, env);
      expect(isInternalCaller(req(headers), env)).toBe(true);
    }
    const newOutbound = envOf({
      SUPABASE_SERVICE_ROLE_KEY: LEGACY_SERVICE,
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: NEW_SECRET }),
      EDGE_USE_NEW_KEYS: "1",
    });
    const headers = internalHeaders(undefined, newOutbound);
    expect(isInternalCaller(req(headers), newOutbound)).toBe(true);
  });

  it("accepts custom extra headers", () => {
    const env = envOf({
      SUPABASE_SERVICE_ROLE_KEY: LEGACY_SERVICE,
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: NEW_SECRET }),
      EDGE_USE_NEW_KEYS: "1",
    });
    expect(internalHeaders({ "X-Test": "1" }, env)).toEqual({ apikey: NEW_SECRET, "X-Test": "1" });
  });
});

describe("timingSafeEqualStrings", () => {
  it("compares equal and unequal strings, including different lengths and non-ASCII", () => {
    expect(timingSafeEqualStrings("abc", "abc")).toBe(true);
    expect(timingSafeEqualStrings("abc", "abd")).toBe(false);
    expect(timingSafeEqualStrings("abc", "abcd")).toBe(false);
    expect(timingSafeEqualStrings("", "")).toBe(true);
    expect(timingSafeEqualStrings("", "a")).toBe(false);
    expect(timingSafeEqualStrings("țară", "țară")).toBe(true);
  });
});

describe("gated Edge Functions (static wiring)", () => {
  it("send-browser and send-sms reject non-internal callers before handling the body", () => {
    for (const slug of ["send-browser", "send-sms"]) {
      const src = readFileSync(path.join(root, `supabase/functions/${slug}/index.ts`), "utf8");
      expect(src).toMatch(/if \(!isInternalCaller\(req\)\)/);
      expect(src).toMatch(/status:\s*401/);
    }
  });

  it("notifications gates legacy to_email on isInternalCaller (403 for others)", () => {
    const src = readFileSync(path.join(root, "supabase/functions/notifications/index.ts"), "utf8");
    expect(src).toMatch(/to_email && !isInternalCaller\(req\)/);
    expect(src).toMatch(/status:\s*403/);
  });
});