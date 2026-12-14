import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import appSettings from "@/config/app.settings.json";

/** Matches forbidden legacy product-name spellings (legal + jobs with optional separator). */
const LEGACY_BRAND_RE = /legal[\s_-]?jobs/i;

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

const SCAN_DIRS = ["src", "public", "supabase/functions", "e2e"] as const;

const SCAN_FILES = ["AGENTS.md", "supabase/openapi.json"] as const;

const SKIP_FILE_NAMES = new Set(["brand-name-guard.test.ts", "package-lock.json"]);

function walkFiles(dir: string, acc: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === "node_modules" || ent.name === ".git") continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkFiles(full, acc);
    } else if (!SKIP_FILE_NAMES.has(ent.name)) {
      acc.push(full);
    }
  }
  return acc;
}

function collectOffenders(): string[] {
  const offenders: string[] = [];

  for (const dirName of SCAN_DIRS) {
    const dir = path.join(REPO_ROOT, dirName);
    if (!statSync(dir).isDirectory()) continue;
    for (const file of walkFiles(dir)) {
      const rel = path.relative(REPO_ROOT, file);
      const content = readFileSync(file, "utf8");
      if (LEGACY_BRAND_RE.test(content)) offenders.push(rel);
    }
  }

  for (const rel of SCAN_FILES) {
    const file = path.join(REPO_ROOT, rel);
    const content = readFileSync(file, "utf8");
    if (LEGACY_BRAND_RE.test(content)) offenders.push(rel);
  }

  return offenders.sort();
}

describe("JurisJobs branding guard", () => {
  it("app.settings.json product name is JurisJobs", () => {
    expect(appSettings.name).toBe("JurisJobs");
  });

  it("edge notification templates use APP_NAME and SITE_URL_FALLBACK", () => {
    const templatesPath = path.join(REPO_ROOT, "supabase/functions/_shared/templates/index.ts");
    const templates = readFileSync(templatesPath, "utf8");
    expect(templates).toContain("APP_NAME");
    expect(templates).toContain("SITE_URL_FALLBACK");
    expect(templates).not.toMatch(LEGACY_BRAND_RE);
  });

  it("no legacy product-name references in scanned trees", () => {
    expect(collectOffenders()).toEqual([]);
  });
});