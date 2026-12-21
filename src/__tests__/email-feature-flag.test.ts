import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mockEmailsEnabledFlag = vi.fn<() => Promise<boolean>>();

vi.mock("@/flags", () => ({
  emailsEnabledFlag: () => mockEmailsEnabledFlag(),
}));

import { getEmailsEnabled } from "@/lib/email-feature";
import { GET } from "@/app/api/internal/flags/emails/route";

describe("getEmailsEnabled (emails-enabled Vercel feature flag)", () => {
  beforeEach(() => {
    mockEmailsEnabledFlag.mockReset();
  });

  it("returns false when flag evaluates to false", async () => {
    mockEmailsEnabledFlag.mockResolvedValue(false);
    await expect(getEmailsEnabled()).resolves.toBe(false);
  });

  it("returns true when flag evaluates to true", async () => {
    mockEmailsEnabledFlag.mockResolvedValue(true);
    await expect(getEmailsEnabled()).resolves.toBe(true);
  });

  it("fails closed (returns false) when flag evaluation throws", async () => {
    mockEmailsEnabledFlag.mockRejectedValue(new Error("Vercel Flags unreachable"));
    await expect(getEmailsEnabled()).resolves.toBe(false);
  });
});

describe("GET /api/internal/flags/emails", () => {
  const originalSecret = process.env.INTERNAL_FLAG_SECRET;

  beforeEach(() => {
    mockEmailsEnabledFlag.mockReset();
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.INTERNAL_FLAG_SECRET;
    } else {
      process.env.INTERNAL_FLAG_SECRET = originalSecret;
    }
  });

  it("returns 503 with Cache-Control: no-store when INTERNAL_FLAG_SECRET is unset", async () => {
    delete process.env.INTERNAL_FLAG_SECRET;
    const res = await GET(new Request("https://jurisjobs.ro/api/internal/flags/emails"));
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 401 when header is missing or invalid", async () => {
    process.env.INTERNAL_FLAG_SECRET = "test-secret-value-123";

    const missing = await GET(new Request("https://jurisjobs.ro/api/internal/flags/emails"));
    expect(missing.status).toBe(401);
    expect(missing.headers.get("Cache-Control")).toBe("no-store");

    const wrong = await GET(
      new Request("https://jurisjobs.ro/api/internal/flags/emails", {
        headers: { "x-internal-flag-secret": "wrong-secret" },
      }),
    );
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 200 with { enabled } and Cache-Control: no-store when authorized", async () => {
    process.env.INTERNAL_FLAG_SECRET = "test-secret-value-123";
    mockEmailsEnabledFlag.mockResolvedValue(false);

    const resOff = await GET(
      new Request("https://jurisjobs.ro/api/internal/flags/emails", {
        headers: { "x-internal-flag-secret": "test-secret-value-123" },
      }),
    );
    expect(resOff.status).toBe(200);
    expect(resOff.headers.get("Cache-Control")).toBe("no-store");
    await expect(resOff.json()).resolves.toEqual({ enabled: false });

    mockEmailsEnabledFlag.mockResolvedValue(true);
    const resOn = await GET(
      new Request("https://jurisjobs.ro/api/internal/flags/emails", {
        headers: { "x-internal-flag-secret": "test-secret-value-123" },
      }),
    );
    expect(resOn.status).toBe(200);
    await expect(resOn.json()).resolves.toEqual({ enabled: true });
  });

  it("fails closed to { enabled: false } when flag evaluation throws", async () => {
    process.env.INTERNAL_FLAG_SECRET = "test-secret-value-123";
    mockEmailsEnabledFlag.mockRejectedValue(new Error("boom"));

    const res = await GET(
      new Request("https://jurisjobs.ro/api/internal/flags/emails", {
        headers: { "x-internal-flag-secret": "test-secret-value-123" },
      }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ enabled: false });
  });
});

describe("Supabase Edge Functions email flag gating contract", () => {
  const rootDir = process.cwd();

  it("gates both sendResendEmail and sendResendTemplateEmail inside _shared/resend.ts", () => {
    const src = fs.readFileSync(
      path.join(rootDir, "supabase/functions/_shared/resend.ts"),
      "utf-8",
    );
    const matches = src.match(/isEmailSendingEnabled()/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(2);
    expect(src).toContain("EmailsDisabledError");
  });

  it("every Edge Function calling api.resend.com directly checks isEmailSendingEnabled", () => {
    const functionsDir = path.join(rootDir, "supabase/functions");
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (entry.name.endsWith(".ts")) out.push(full);
      }
      return out;
    };

    const tsFiles = walk(functionsDir);
    const directResendFiles = tsFiles.filter((f) =>
      fs.readFileSync(f, "utf-8").includes("api.resend.com"),
    );

    expect(directResendFiles.length).toBeGreaterThan(0);
    for (const file of directResendFiles) {
      const content = fs.readFileSync(file, "utf-8");
      expect(content, `${file} calls api.resend.com without checking isEmailSendingEnabled`).toContain(
        "isEmailSendingEnabled",
      );
    }
  });

  it("gates send-email, notifications, newsletter-notify, and unclaimed-companies-nudge", () => {
    for (const fn of [
      "send-email",
      "notifications",
      "newsletter-notify",
      "unclaimed-companies-nudge",
    ]) {
      const src = fs.readFileSync(
        path.join(rootDir, "supabase/functions", fn, "index.ts"),
        "utf-8",
      );
      expect(src, `${fn} should check isEmailSendingEnabled`).toContain("isEmailSendingEnabled");
    }
  });
});
