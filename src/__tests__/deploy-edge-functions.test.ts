import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

const root = process.cwd();

/** Functions that enforce their own auth with verify_jwt disabled at the gateway (config.toml). */
function selfAuthFunctionsFromConfig(): Set<string> {
  const config = fs.readFileSync(path.join(root, "supabase/config.toml"), "utf8");
  const names = new Set<string>();
  const blocks = config.split(/\n\[functions\./);
  for (const block of blocks.slice(1)) {
    const nameMatch = block.match(/^([^\]]+)\]/);
    if (!nameMatch) continue;
    const name = nameMatch[1];
    if (/verify_jwt\s*=\s*false/.test(block)) names.add(name);
  }
  return names;
}

function noVerifyJwtFromDeployScript(): Set<string> {
  const script = fs.readFileSync(path.join(root, "scripts/deploy-edge-functions.js"), "utf8");
  const match = script.match(/const NO_VERIFY_JWT = new Set\(\[([\s\S]*?)\]\)/);
  if (!match) throw new Error("Could not parse NO_VERIFY_JWT from deploy-edge-functions.js");
  const slugs = [...match[1].matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
  return new Set(slugs);
}

/** Eight functions whose gateway JWT check was aligned with in-function auth (cron + internal senders). */
export const MANUAL_UNAUTH_POST_401_FUNCTIONS = [
  "send-browser",
  "send-sms",
  "notifications-daily-digest",
  "notifications-profile-nudge",
  "notifications-job-expiry-tomorrow",
  "notifications-matchmaking",
  "notifications-release-detect",
  "unclaimed-companies-nudge",
] as const;

describe("deploy-edge-functions.js NO_VERIFY_JWT", () => {
  it("matches every function with verify_jwt = false in supabase/config.toml", () => {
    const fromConfig = selfAuthFunctionsFromConfig();
    const fromScript = noVerifyJwtFromDeployScript();
    expect(fromScript.size).toBe(fromConfig.size);
    for (const name of fromConfig) {
      expect(fromScript.has(name)).toBe(true);
    }
    for (const name of fromScript) {
      expect(fromConfig.has(name)).toBe(true);
    }
  });

  it("includes the eight functions documented for manual unauthenticated POST → 401 probes", () => {
    const fromScript = noVerifyJwtFromDeployScript();
    for (const slug of MANUAL_UNAUTH_POST_401_FUNCTIONS) {
      expect(fromScript.has(slug)).toBe(true);
    }
  });
});