# Branch environments — TEST vs PROD

Canonical reference for humans and AI agents. Git branches map to Vercel deployment scopes, Supabase projects, page title prefixes, and Vercel Flags.

---

## Environment matrix

| Context | Git branch | Vercel scope | Public URL | Supabase project ref | Browser title prefix | Vercel Flags |
|---------|------------|--------------|------------|----------------------|----------------------|--------------|
| **TEST** | `test` | Preview | `https://jobboard-sand.vercel.app/` | `uccivcdtfpevtykirkuw` | `[TEST] ` | Preview `FLAGS` / `FLAGS_SECRET` |
| **PROD** | `main` | Production | Production domain (`NEXT_PUBLIC_SITE_URL` in Vercel Production) | `uccivcdtfpevtykirkuw` | _(none)_ | Production `FLAGS` / `FLAGS_SECRET` |
| **Local** | `test` or `main` | Development (flags only) | `http://localhost:3000` | Active branch selects project | `[TEST] ` on `test`, none on `main` | Development `FLAGS` / `FLAGS_SECRET` |

```mermaid
flowchart LR
  subgraph git [Git branches]
    testBranch[test]
    mainBranch[main]
  end
  subgraph vercel [Vercel]
    previewEnv[Preview env vars]
    prodEnv[Production env vars]
    devEnv[Development env vars]
  end
  subgraph supabase [Supabase]
    sharedDb["uccivcdtfpevtykirkuw (shared by test and main)"]
  end
  testBranch --> previewEnv --> sharedDb
  mainBranch --> prodEnv --> sharedDb
  devEnv --> localDev[Local npm run dev]
  testBranch --> localDev
  mainBranch --> localDev
```

---

## Agent quick rules

1. **On branch `test`**, never assume production data — queries hit `uccivcdtfpevtykirkuw` (same project as main until a dedicated preview DB is provisioned).
2. **On branch `main`**, migrations and Edge Function deploys from pre-commit target `uccivcdtfpevtykirkuw` (production).
3. **Locally**, `npm run vercel:env` and pre-commit always pull **Development** Vercel Flags — not Preview or Production flag values.
4. **`NEXT_PUBLIC_TITLE_PREFIX`** drives the `[TEST] ` browser/social title prefix via `src/lib/page-title.ts` — do not hardcode `[TEST]` in page metadata.
5. **Cursor MCP** (`.cursor/mcp.json`) is wired to the **jurisjobs** Supabase project (`uccivcdtfpevtykirkuw`).
6. **Schema changes** apply to Supabase project `uccivcdtfpevtykirkuw`. TEST and PROD share that project until a dedicated preview database exists, so a migration is not applied twice.

---

## Local env files (layered)

Three gitignored files plus one composed output:

| File | Purpose | Committed template |
|------|---------|-------------------|
| **`.env.local`** | Shared tooling on your machine (CLI token, Development flags, localhost URL) | `.env.local.example` |
| **`.env.test`** | TEST Supabase + `[TEST]` title prefix (branch `test`) | `.env.test.example` |
| **`.env.prod`** | PROD Supabase (branch `main`) | `.env.prod.example` |
| **`.env`** | **Generated** — do not edit; composed by `npm run env:sync` | _(none — auto-written)_ |

Setup:

```bash
cp .env.local.example .env.local
cp .env.test.example   .env.test
cp .env.prod.example   .env.prod
# fill in values (see checklist below)
npm run env:sync       # writes .env from .env.local + .env.test|.env.prod
```

`npm run vercel:env` merges Development `FLAGS` / `FLAGS_SECRET` into **`.env.local`**, then runs `env:sync`.

Override branch detection: `SUPABASE_ENV=test` or `SUPABASE_ENV=main`.

### What to fill in — `.env.local`

| Variable | Required | Where to get it |
|----------|----------|-----------------|
| `NEXT_PUBLIC_SITE_URL` | Yes | Keep `http://localhost:3000` for `npm run dev` |
| `SUPABASE_ACCESS_TOKEN` | Yes (pre-commit deploy/migrate) | [Supabase → Account → Access Tokens](https://supabase.com/dashboard/account/tokens) |
| `FLAGS` | Optional | `npm run vercel:env` after `npx vercel link` |
| `FLAGS_SECRET` | Optional | Same as `FLAGS` |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Optional | Supabase Edge secrets / Web Push setup |
| `E2E_TEST_EMAIL` / `E2E_TEST_PASSWORD` | Optional | Test user for E2E suite |
| `RESEND_*` | Optional | Local reference only — production mail uses Edge secrets (being removed from Vercel) |

### What to fill in — `.env.test`

| Variable | Required | Where to get it |
|----------|----------|-----------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | `https://uccivcdtfpevtykirkuw.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase Dashboard → project **uccivcdtfpevtykirkuw** → Settings → API |
| `SUPABASE_DB_PASSWORD` | Yes (migrations on `test`) | Same project → Settings → Database |
| `NEXT_PUBLIC_TITLE_PREFIX` | Yes | `[TEST]` |

Mirror these in **Vercel → Preview** scope (plus `NEXT_PUBLIC_SITE_URL=https://jobboard-sand.vercel.app/`).

### What to fill in — `.env.prod`

| Variable | Required | Where to get it |
|----------|----------|-----------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | `https://uccivcdtfpevtykirkuw.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase Dashboard → project **uccivcdtfpevtykirkuw** → Settings → API |
| `SUPABASE_DB_PASSWORD` | Yes (migrations on `main`) | Same project → Settings → Database |

Do **not** set `NEXT_PUBLIC_TITLE_PREFIX`. Mirror values in **Vercel → Production** scope.

---

## Pre-commit hook (`.githooks/pre-commit`)

| Step | Action | Branch target |
|------|--------|---------------|
| 0 | `node scripts/sync-branch-environment.js` | Compose `.env` from `.env.local` + branch file |
| 1 | `npm run codegen` | Types from branch `SUPABASE_PROJECT_ID` |
| 2 | `vercel env pull --environment=development` → merge `.env.local` | Development flags only |
| 3 | `node scripts/sync-branch-environment.js` again | Re-compose `.env` |
| 4 | `npm run build` — mandatory; failure aborts the commit before deployments | — |
| 5 | Deploy changed Edge Functions | `test` / `main` → `uccivcdtfpevtykirkuw` |
| 6 | Push staged migrations | Same project as step 5 |

Other steps may be skipped with `SKIP_ENV_SYNC=1`, `SKIP_CODEGEN=1`, `SKIP_VERCEL_ENV_PULL=1`, `SKIP_DEPLOY=1`, or `SKIP_MIGRATIONS=1`. The build has no opt-out (`SKIP_BUILD` is ignored). Do not bypass the hook with `git commit --no-verify` when the build fails.

**After merge / branch switch (git hooks):**

| Hook | When | Action |
|------|------|--------|
| `post-merge` | `git pull` finishes a merge | `env:sync` → `npm run codegen` |
| `post-checkout` | `git checkout` switches branches | `env:sync` |

Hook opt-outs: `SKIP_ENV_SYNC=1`, `SKIP_CODEGEN=1`.

---

## Vercel dashboard checklist

Configure in **Vercel → Project → Settings → Environment Variables**.

### Preview (branch `test` deployments)

| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_SITE_URL` | `https://jobboard-sand.vercel.app/` |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://uccivcdtfpevtykirkuw.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | _(TEST anon key)_ |
| `NEXT_PUBLIC_TITLE_PREFIX` | `[TEST]` |
| `FLAGS` | Preview-scoped value (auto when using Vercel Flags) |
| `FLAGS_SECRET` | Preview-scoped secret (**Sensitive**) |

### Production (branch `main`)

| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_SITE_URL` | _(production domain)_ |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://uccivcdtfpevtykirkuw.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | _(PROD anon key)_ |
| `FLAGS` | Production-scoped value |
| `FLAGS_SECRET` | Production-scoped secret (**Sensitive**) |

Do **not** set `NEXT_PUBLIC_TITLE_PREFIX` on Production.

### Development (local `vercel env pull`)

| Variable | Value |
|----------|-------|
| `FLAGS` | Development-scoped value |
| `FLAGS_SECRET` | Development secret |

Supabase URL/keys for Development scope are optional — local active values come from `env:sync` + dual `.env` keys.

### Flags CLI (per scope)

```bash
vercel flags enable favourites -e preview
vercel flags enable favourites -e production
vercel flags list -e development
```

Use **separate** `FLAGS_SECRET` values per scope. See `.agents/skills/flags-sdk/SKILL.md`.

---

## Supabase Edge Function secrets

TEST and PROD currently share one Supabase project (`uccivcdtfpevtykirkuw`), so Edge Function secrets are set once on that project. Vercel Preview and Production still keep separate site URLs and flag values. When a second Supabase project is provisioned, set the same secret names there too.

| Secret | Used by |
|--------|---------|
| `EDGE_USE_NEW_KEYS` (optional) | Opt-in: `1` / `true` / `yes` / `on` (case-insensitive, trimmed) makes Edge Functions **send** new API keys; unset = legacy keys when present. No effect after legacy keys are revoked |
| `CRON_SECRET` | Scheduled Edge Functions |
| `RESEND_API_KEY` / `RESEND_FROM` | Email channel |
| `NEXT_PUBLIC_SITE_URL` | Link builders in emails |
| `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web Push |

### Supabase API keys (injected, not custom secrets)

The `SUPABASE_` prefix is reserved: `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEYS` and `SUPABASE_PUBLISHABLE_KEYS` can **not** be set with `supabase secrets set` or in the Dashboard — Supabase injects them into every Edge Function. Functions read them only through `supabase/functions/_shared/keys.ts`: **outbound** calls default to legacy keys; set `EDGE_USE_NEW_KEYS` to opt into new keys. **Inbound** auth accepts legacy Bearer, legacy in `apikey`, and any named `sb_secret_` entry in `apikey` or Bearer (`isInternalCaller`). To rotate the secret key, create/rotate it in Dashboard → Settings → API Keys; no Edge secret needs to be edited.

**Post-deploy manual probes (unauthenticated `POST`, expect `401`, not `500`):** `send-browser`, `send-sms`, `notifications-daily-digest`, `notifications-profile-nudge`, `notifications-job-expiry-tomorrow`, `notifications-matchmaking`, `notifications-release-detect`, `unclaimed-companies-nudge`. These functions use `verify_jwt = false` at the gateway and enforce auth inside the handler; `scripts/deploy-edge-functions.js` must pass `--no-verify-jwt` for each (see `src/__tests__/deploy-edge-functions.test.ts`).

### Secrets leaving Vercel

`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET` and `RESEND_*` are being **removed from Vercel** (Production and Preview). No Next.js code reads them: the web app uses only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Do not re-add them. Edge-only values (`RESEND_API_KEY`, `RESEND_FROM`, …) live in Supabase Edge Function secrets; the Supabase API keys are injected by the platform.

On TEST, use the sandbox site URL (`https://jobboard-sand.vercel.app/`). On PROD, use the production domain.

Pre-commit deploys Edge Functions only to the **branch-matched** project.

---

## Page title prefix

Implemented in [`src/lib/page-title.ts`](../src/lib/page-title.ts):

- `getPageTitlePrefix()` — reads `NEXT_PUBLIC_TITLE_PREFIX`
- `formatPageTitle(title)` — prepends prefix for full titles
- `buildTitleTemplate(brandName)` — root layout `%s | Brand` template
- `withTitlePrefix(metadata)` — wraps `generateMetadata` return values

Preview Vercel env sets `NEXT_PUBLIC_TITLE_PREFIX=[TEST]`. Local `env:sync` on branch `test` does the same.

---

## Related docs

- [`AGENTS.md`](../AGENTS.md) — secrets table, Edge Functions inventory
- [`README.md`](../README.md) — onboarding
- [`src/AGENTS.md`](../src/AGENTS.md) — code conventions
- [`src/PATTERNS.md`](../src/PATTERNS.md) — page-title pattern index

---

## Outgoing email kill switch (`emails-enabled`)

All outgoing transactional, notification, newsletter, and cron emails are gated behind a single boolean Vercel feature flag: **`emails-enabled`** (`src/flags.ts` → `emailsEnabledFlag`, default `false` / fail-closed).

### How it works across layers

1. **Next.js (Vercel)**: evaluates `emailsEnabledFlag` via `@flags-sdk/vercel` (`src/lib/email-feature.ts` → `getEmailsEnabled()`).
2. **Internal flag endpoint**: `GET /api/internal/flags/emails` returns `{ enabled: boolean }` with `Cache-Control: no-store`, authenticated via the `x-internal-flag-secret` header against `INTERNAL_FLAG_SECRET` (constant-time SHA-256 + `timingSafeEqual`).
3. **Supabase Edge Functions (Deno)**: `supabase/functions/_shared/email-flag.ts` (`isEmailSendingEnabled()`) queries `${NEXT_PUBLIC_SITE_URL}/api/internal/flags/emails` with a 3-second timeout and **fails closed to `false`** on missing config, non-200 status, timeout, or network error.
   - **Defense-in-depth**: `supabase/functions/_shared/resend.ts` enforces `isEmailSendingEnabled()` inside both `sendResendEmail` and `sendResendTemplateEmail`.
   - **Clean skip behavior**: `send-email`, `notifications` (strips `"email"` channel while preserving in-app feed & browser push), `newsletter-notify` (skips without setting `blog_posts.notified_at`), `unclaimed-companies-nudge` (exits early without logging `company_claim_nudge_log`), and `alerts-job-match` (does not advance `alerts.last_sent_at` when email is skipped).

### Required secrets

| Secret | Where to set | Purpose |
|--------|--------------|---------|
| `INTERNAL_FLAG_SECRET` | Vercel (Production, Preview, Development) + Supabase Edge Function secrets | Shared secret authenticating Edge Function requests to `/api/internal/flags/emails` |
| `NEXT_PUBLIC_SITE_URL` | Supabase Edge Function secrets (already set) | Production app origin (e.g. `https://jurisjobs.ro`) |

Because `test` and `main` share one Supabase project (`uccivcdtfpevtykirkuw`), toggling `emails-enabled` in **Vercel Production** controls all Supabase Edge Functions and cron jobs.
