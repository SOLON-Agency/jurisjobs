// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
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
  it("falls back to the legacy keys when no new keys are injected", () => {
    expect(getSecretKey(legacyOnly)).toBe(LEGACY_SERVICE);
    expect(getPublishableKey(legacyOnly)).toBe(LEGACY_ANON);
  });

  it("prefers the `default` new key over the legacy key", () => {
    expect(getSecretKey(both)).toBe(NEW_SECRET);
    expect(getPublishableKey(both)).toBe(NEW_PUBLISHABLE);
  });

  it("uses the first valid entry when there is no `default`", () => {
    const env = envOf({ SUPABASE_SECRET_KEYS: JSON.stringify({ svc: NEW_SECRET_OTHER }) });
    expect(getSecretKey(env)).toBe(NEW_SECRET_OTHER);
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

  it("EDGE_PREFER_LEGACY_KEYS=1 forces the legacy keys (rollback lever)", () => {
    const env = envOf({
      SUPABASE_SERVICE_ROLE_KEY: LEGACY_SERVICE,
      SUPABASE_ANON_KEY: LEGACY_ANON,
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: NEW_SECRET }),
      SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: NEW_PUBLISHABLE }),
      EDGE_PREFER_LEGACY_KEYS: "1",
    });
    expect(getSecretKey(env)).toBe(LEGACY_SERVICE);
    expect(getPublishableKey(env)).toBe(LEGACY_ANON);
  });

  it("EDGE_PREFER_LEGACY_KEYS still uses the new key when no legacy key exists", () => {
    const env = envOf({
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: NEW_SECRET }),
      EDGE_PREFER_LEGACY_KEYS: "true",
    });
    expect(getSecretKey(env)).toBe(NEW_SECRET);
  });
});

describe("isInternalCaller", () => {
  it("accepts the legacy key as a Bearer token", () => {
    expect(isInternalCaller(req({ Authorization: `Bearer ${LEGACY_SERVICE}` }), both)).toBe(true);
    expect(isInternalCaller(req({ Authorization: `bearer ${LEGACY_SERVICE}` }), legacyOnly)).toBe(true);
  });

  it("accepts a new secret key in the apikey header (any named key)", () => {
    expect(isInternalCaller(req({ apikey: NEW_SECRET }), both)).toBe(true);
    expect(isInternalCaller(req({ apikey: NEW_SECRET_OTHER }), both)).toBe(true);
  });

  it("accepts a new secret key sent as a Bearer token (migration tolerance)", () => {
    expect(isInternalCaller(req({ Authorization: `Bearer ${NEW_SECRET}` }), both)).toBe(true);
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
  it("keeps the legacy Authorization: Bearer form for legacy keys", () => {
    expect(internalHeaders(undefined, legacyOnly)).toEqual({
      Authorization: `Bearer ${LEGACY_SERVICE}`,
      "Content-Type": "application/json",
    });
  });

  it("sends a new sb_secret_ key in `apikey` (not as Bearer)", () => {
    const h = internalHeaders(undefined, both);
    expect(h).toEqual({ apikey: NEW_SECRET, "Content-Type": "application/json" });
    expect(h.Authorization).toBeUndefined();
  });

  it("round-trips: headers built by the sender are accepted by the receiver", () => {
    for (const env of [legacyOnly, both]) {
      const headers = internalHeaders(undefined, env);
      expect(isInternalCaller(req(headers), env)).toBe(true);
    }
  });

  it("accepts custom extra headers", () => {
    expect(internalHeaders({ "X-Test": "1" }, both)).toEqual({ apikey: NEW_SECRET, "X-Test": "1" });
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
