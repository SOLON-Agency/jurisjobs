# AGENTS.md — JurisJobs

Guidance for AI assistants and human contributors working on this repository.

---

## Next.js and React (read this first)

<!-- BEGIN:nextjs-agent-rules -->
**This is not the Next.js from generic training data.** The app targets **Next.js 16.x** and **React 19.x** (see `package.json`). App Router conventions, metadata APIs, and bundling details may differ from older docs.

Before changing routing, data fetching, or config:

1. Prefer the official docs for the **installed** major version: [Next.js documentation](https://nextjs.org/docs).
2. Heed deprecation warnings from `next build` and ESLint (`eslint-config-next`).
3. Do not assume file locations or APIs from pre-v15 tutorials without verifying against this repo and current docs.

**Dependency upgrades:** use the project skill `/update-dependencies` (`.agents/skills/update-dependencies/`). Keep `next` and `eslint-config-next` aligned; use Node `^22.22.2 || ^24.15.0 || >=26.0.0` as specified in `package.json`; pin MUI to v7 and TypeScript to ~5.9. Keep ESLint on v9 while the React, import, and JSX accessibility plugins used by `eslint-config-next` declare peer ranges ending at ESLint 9.
<!-- END:nextjs-agent-rules -->

---

## What this product is

- **Name / brand:** **JurisJobs**, stored as `name` in `src/config/app.settings.json`. Use that name in docs, metadata, and new UI copy.
- **Domain:** Legal-career job board (Romanian copy in metadata and many UI strings).
- **Locale / market defaults:** `locale: "ro"`, `currency: "RON"` in app settings; keep new user-facing copy consistent unless explicitly internationalizing.

---

## Tech stack

| Area | Choice |
|------|--------|
| Framework | Next.js (App Router), TypeScript **strict** |
| Client server-state cache | Redux Toolkit + RTK Query (`src/store/`) |
| UI | MUI v7 + Emotion (`sx`, `@emotion/styled` where used) |
| Global CSS | Tailwind CSS v4 (`@import "tailwindcss"` in `src/app/globals.css`) |
| Forms / validation | react-hook-form, `@hookform/resolvers`, Zod |
| Auth & data | Supabase (`@supabase/supabase-js`, `@supabase/ssr`) |
| Rich text | TipTap |
| Charts | Recharts |
| Motion | Framer Motion |
| Markdown | react-markdown |
| Tests | Vitest + jsdom + Testing Library (`src/__tests__/`) |
| Lint | ESLint 9 flat config, `eslint-config-next` (core-web-vitals + typescript) |

---

## Repository layout (high level)

- **`src/app/`** — App Router: route groups `(public)`, `(auth)`; plain `dashboard/` segment; API route handlers under `src/app/api/`.
- **`src/components/`** — Feature and layout UI (prefer **named exports** for shared components).
  - **`src/components/common/JJBanner.tsx`** — Shared CTA-section and contextual-notice presentation; see `src/PATTERNS.md` for its API.
  - **`src/components/common/JJCard.tsx`** — Extensible outlined card surface with an animated, reduced-motion-aware border hover effect; see `src/PATTERNS.md`.
  - **`src/components/common/JJButton.tsx`** and **`JJIconButton.tsx`** — Shared action and icon-only button foundations; use for new buttons and migrate legacy usages when editing them.
  - **`src/components/common/JJLink.tsx`** — Shared textual link with animated underline hover; use for inline links (not buttons, logos, or card hit targets). Styles live in `src/styles/jj-link.css`.
  - **`src/components/forms/`** — All form components live here (not in `dashboard/` or co-located with trigger components).
    - `AddEditCompany.tsx`, `AddEditJob.tsx`, `AddEditExperience.tsx`, `AddEditEducation.tsx`, `AddEditForm.tsx`, `AddEditBlogPost.tsx`, `AddEditFaq.tsx` — dashboard CRUD forms.
    - `ApplicationForm.tsx`, `WithdrawApplicationForm.tsx` — job application and withdrawal.
    - **`src/components/forms/validations/`** — one Zod schema per form domain, including job, company, profile, auth, alerts, blog, FAQ, newsletter, and applications.
- **`src/services/`** — Data access: async functions that take a typed `SupabaseClient<Database>` (and other params); keep side effects and Supabase shape here rather than duplicating in pages.
- **`src/hooks/`** — Client hooks (`useAuth`, `useSupabase`, etc.).
- **`src/lib/`** — Supabase factories (`client`, `server`, `middleware`, `static`), utilities, SEO helpers.
- **`src/theme/`** — MUI theme, palette, `ThemeRegistry`.
- **`src/types/`** — `database.ts` (Supabase TS types), **`database.zod.ts`** (generated Zod mirrors via `npm run codegen`), shared app types (`index.ts`).
- **`src/config/app.settings.json`** — Product name, salary defaults, feature flags, brand colors.
- **`supabase/`** — `migrations/`, `config.toml`, Edge Functions under `supabase/functions/`.
- **`middleware.ts`** (repo root) — Session refresh and auth redirects.

Path alias: **`@/*` → `./src/*`** (`tsconfig.json`).

### Contributor documentation (`/src`)

| File | Purpose |
|------|---------|
| **`src/AGENTS.md`** | `/src` conventions: Supabase client usage, forms, services boundary, hooks, animation |
| **`src/PATTERNS.md`** | Copy-paste snippets and **Pattern Index** (reference implementations per concern) |

Keep these aligned when patterns change; avoid documenting behaviour in only one place.

### Repository reconnaissance references

- **[`technical-map.md`](technical-map.md)** — evidence-based structure, stack, feature, environment, workflow, and risk map.
- **[`user-roles-and-functionalities.md`](user-roles-and-functionalities.md)** — global role inventory and current role-specific capabilities for product research.

---

## Branch environments (TEST vs PROD)

**Canonical reference:** [`docs/ENVIRONMENTS.md`](docs/ENVIRONMENTS.md)

| Git branch | Vercel scope | URL | Supabase project | Title prefix |
|------------|--------------|-----|------------------|--------------|
| `test` | Preview | `https://jobboard-sand.vercel.app/` | `uccivcdtfpevtykirkuw` | `[TEST] ` via `NEXT_PUBLIC_TITLE_PREFIX` |
| `main` | Production | Production domain | `uccivcdtfpevtykirkuw` | none |
| Local (either branch) | Development (flags only) | `http://localhost:3000` | Active branch via `npm run env:sync` | `[TEST] ` on `test` only |

- Pre-commit runs `env:sync`, pulls **Development** flags, then deploys migrations/Edge Functions to the **branch-matched** Supabase project.
- Do **not** hardcode `[TEST]` in page metadata — use `src/lib/page-title.ts`.
- Cursor MCP (`.cursor/mcp.json`) targets the **TEST** project ref.

---

## Supabase usage (project rules)

1. **Browser client:** `createClient` from `src/lib/supabase/client.ts` — use only in `"use client"` components.
2. **Server Components / Route Handlers / Server Actions:** `createClient` from `src/lib/supabase/server.ts` (cookie-based session; the `setAll` `catch` block in RSC is intentional — see the code comment).
3. **Static/ISR pages:** `createClient` from `src/lib/supabase/static.ts` (anon, no cookies).
4. **Middleware:** `updateSession` in `src/lib/supabase/middleware.ts` — refreshes the session token on every request and enforces:
   - `/dashboard/*` → redirect to `/login` if unauthenticated (preserves `?redirect=` for the callback).
   - `/login`, `/register` → redirect to `/dashboard` if already authenticated.
5. **No service-role key in the Next.js app — ever.** All application code uses the user's session plus RLS. Privileged data access (e.g. resolving a job poster's user id for notifications) uses a `SECURITY DEFINER` Postgres RPC (`application_notification_recipient`), not `auth.admin` or a service-role client. Every new RPC must follow the grant and admin-check rules in [`docs/SECURITY.md`](docs/SECURITY.md).

> **`src/lib/supabase/admin.ts` has been deleted.** Do not recreate it in the web app. If a new feature genuinely cannot work under RLS, write a `SECURITY DEFINER` function in a migration and call it via `.rpc()`.

**Auth callback:** `src/app/(auth)/auth/callback/route.ts` exchanges the OAuth/email code for a session then redirects.

### Transactional email (Resend via Edge Functions)

- **Job applications:** the **`job-application`** Edge Function (`supabase/functions/job-application/index.ts`) runs after a successful apply. The applicant’s JWT is required. It dispatches `application_new` through **`notifications`**. HTML is built in `_shared/templates/`, not in Resend dashboard templates. The function uses the service-role key only internally (never in the Next.js app).
- **Other transactional mail:** **`send-email`** (`supabase/functions/send-email/index.ts`) — profile updated, company created, custom test email. Callers use `supabase.functions.invoke()` with the user session JWT so DB access stays under RLS.

**`send-email` events** (pass as `event` in the JSON body):

| Event | Required body fields | Description |
|-------|---------------------|-------------|
| `profile_updated` | _(none)_ | Profile-update confirmation to the authenticated user |
| `company_created` | `company_id: string` | Company-creation welcome email to the authenticated user |
| `custom_email` | `to`, `subject`, `body` | Test / ad-hoc send (recipient must match auth user email) |

**Job application emails (client or route handler):**
```ts
void supabase.functions
  .invoke("job-application", { body: { job_id: jobId } })
  .catch((err: unknown) => console.warn("job-application:", err));
```

**Shared utilities** live in `supabase/functions/_shared/`:
- `cors.ts` — CORS headers and OPTIONS handler
- `email-templates.ts` — `buildEmail`, `detailRow`, `infoTable` HTML helpers
- `notification-types.ts` — Deno-compatible mirror of `src/lib/notifications/types.ts` (all type keys, groups, defaults)
- `templates/index.ts` — per-notification-type template registry; exports `{ buildEmail, buildShort, buildInApp }` per type
- `keys.ts` — Supabase API-key helpers (`getSecretKey`, `getPublishableKey`, `isInternalCaller`, `internalHeaders`); new `sb_secret_` / `sb_publishable_` keys first, legacy keys as fallback

**API keys in Edge Functions (`_shared/keys.ts`):** never read `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_ANON_KEY` directly. Use `getSecretKey()`, `getPublishableKey()`, `isInternalCaller(req)` (constant-time check for internal callers) and `internalHeaders()` (headers for function-to-function calls). **Outbound:** legacy `service_role` / `anon` keys are the default when present; set custom secret `EDGE_USE_NEW_KEYS` to `1`, `true`, `yes` or `on` (trimmed, case-insensitive) to prefer new `sb_secret_` / `sb_publishable_` keys from the injected JSON dictionaries (`default` entry). After legacy keys are revoked, new keys are used automatically; the flag then has no effect. **Inbound:** `isInternalCaller` accepts legacy Bearer, legacy in `apikey` (widened for migration), and any named `sb_secret_` key in `apikey` or Bearer. New `sb_secret_` outbound calls use the `apikey` header; legacy outbound keeps `Authorization: Bearer`. **Switch back from new keys:** unset `EDGE_USE_NEW_KEYS` (no redeploy).

**Required custom Supabase secrets** (set with `supabase secrets set`; the `SUPABASE_` prefix is reserved, so the Supabase API keys can **not** be set here — the platform injects them):
- `RESEND_API_KEY` — Resend API key
- `RESEND_FROM` — verified sender, e.g. `"JurisJobs <noreply@yourdomain.com>"`
- `NEXT_PUBLIC_SITE_URL` — canonical origin, e.g. `"https://legaljobs.ro"` (same value as the Next.js env var)
- `VAPID_PRIVATE_KEY` — VAPID private key for Web Push (generated with `web-push generate-vapid-keys`)
- `VAPID_SUBJECT` — VAPID contact URI, e.g. `"mailto:noreply@legaljobs.ro"`

> `RESEND_TEMPLATE_JOB_CREATOR` and `RESEND_TEMPLATE_JOB_CANDIDAT` have been **removed** — all HTML is now built internally via `_shared/templates/`.

### Edge Functions inventory

| Function | Status | Auth | Notes |
|----------|--------|------|-------|
| `send-email` | **Active** | user JWT | Profile / company / custom transactional HTML emails under RLS. |
| `send-browser` | **Active** | service-role key | Sends Web Push to all `push_subscriptions` of a user; deletes stale entries on 410/404. |
| `send-sms` | **Active** (mock) | service-role key | Logs SMS and inserts an SMS-tagged `notifications` row; ready for Twilio swap. |
| `job-application` | **Active** | user JWT (applicant) | Post-apply notification via typed dispatcher (`application_new`). |
| `application-withdrawn` | **Active** | user JWT (applicant) | Notifies job poster when candidate withdraws (`application_withdrawn`). |
| `application-rejected` | **Active** | user JWT (recruiter) | Notifies candidate when application is rejected (`application_rejected`). |
| `company-followers-notify` | **Active** | user JWT (recruiter) | Notifies company followers on profile update or new job. |
| `alerts-job-match` | **Active** | user JWT (recruiter) | Notifies alert owners when a matching job is published. |
| `newsletter-notify` | **Active** | user JWT (admin) | Emails active newsletter subscribers the first time a blog post is published. |
| `notifications` | **Active** | user JWT **or** service-role key | Central dispatcher: accepts `{ type, recipients, data, channels?, idempotency_key? }`, fans out to channel senders, always inserts `public.notifications` row. |
| `jobs-lifecycle` | **Active** | `CRON_SECRET` bearer | Daily cron; auto-publishes drafts and expires overdue jobs; notifies poster. |
| `notifications-daily-digest` | **Active** | `CRON_SECRET` bearer | Daily cron (05:00); dispatches `daily_digest` to all users. |
| `notifications-profile-nudge` | **Active** | `CRON_SECRET` bearer | Daily cron (05:05); nudges users with `completeness < 90`. |
| `notifications-job-expiry-tomorrow` | **Active** | `CRON_SECRET` bearer | Daily cron (06:00); notifies poster + favouriters + candidates of expiring jobs. |
| `notifications-release-detect` | **Active** | `CRON_SECRET` bearer | Every 6 h; compares `package.json` version to `app_state.last_announced_version`; inserts draft `app_release_announcements` on bump. |
| `notifications-matchmaking` | **Active** | `CRON_SECRET` bearer | Daily cron (05:15 UTC); compares companies + profiles edited in last 24h by approved competency overlap; inserts/updates `public.matches`; re-notifies both sides only when overlap set changes. |
| `unclaimed-companies-nudge` | **Active** | `CRON_SECRET` bearer | Weekday cron (06:00 UTC, Monday–Saturday); emails contacts about unclaimed company profiles. |

Every function listed in `supabase/config.toml` sets `verify_jwt = false` and validates auth inside the function.

### OpenAPI & Interactive Documentation

- **Schema:** Machine-readable OpenAPI 3.0 specification is available at [`supabase/openapi.json`](supabase/openapi.json) and served live at `/api/docs/openapi.json`.
- **Swagger UI:** Interactive API documentation and endpoint testing UI is accessible at `/api/docs`.
- **Validation:** CI/CD and unit tests (`src/__tests__/openapi.test.ts`) validate that `supabase/openapi.json` is synced with all Edge Functions in `supabase/functions/` and listed in `AGENTS.md`.

### API Versioning Strategy

- **URL Path Versioning:** All Edge Functions follow standard URL path versioning (`/functions/v1/<function-name>`).
- **Breaking Changes:** When a non-backwards-compatible interface change is introduced, a new version path (`/functions/v2/<function-name>`) will be created while maintaining the previous version during a deprecation window.
- **Non-breaking Changes:** Additive fields to request or response payloads remain within the existing `/v1` path.
- **Deprecation Policy:** Deprecated endpoints will be marked with `deprecated: true` in `supabase/openapi.json` prior to removal.


#### `notifications` edge function — new typed dispatcher

All notification dispatch must go through this function. Resend templates are no longer used.

**Body fields:**

| Field | Type | Required | Default |
|-------|------|----------|---------|
| `type` | `NotificationTypeKey` | ✅ | — |
| `recipients` | `string[]` (user IDs) | ✅ | — |
| `data` | `Record<string, unknown>` | ✅ | — |
| `channels` | `NotificationChannel[]` | — | all enabled |
| `idempotency_key` | `string` | — | — |

**From React (via helper):**
```ts
import { dispatchNotification } from "@/lib/notifications/dispatch";
import { NOTIFICATION_TYPES } from "@/lib/notifications/types";

await dispatchNotification(supabase, {
  type: NOTIFICATION_TYPES.JOB_PUBLISHED,
  recipients: [jobPosterId],
  data: { job_title: "Avocat senior", job_id: "…" },
  idempotencyKey: `job-published/${jobId}`,
});
```

**Profile preference columns** (migration `20260514190000_notifications_v2`):
- `profiles.notifications_email boolean DEFAULT true`
- `profiles.notifications_sms boolean DEFAULT false`
- `profiles.notifications_browser boolean DEFAULT false`
- `profiles.notification_preferences jsonb DEFAULT '{}'` — shape: `{ "<type_key>": { "email": bool, "browser": bool, "sms": bool } }`. Missing keys fall back to `NOTIFICATION_DEFAULTS` in `src/lib/notifications/types.ts`.

### Notification types & defaults

Defined in `src/lib/notifications/types.ts` (mirrored in `supabase/functions/_shared/notification-types.ts`).

| Type key | Group | Email | Browser | SMS |
|----------|-------|-------|---------|-----|
| `account_created` | Cont | ✅ | ✅ | ❌ |
| `account_deletion_scheduled` | Cont | ✅ | ✅ | ❌ |
| `password_reset_ok` | Cont | ✅ | ❌ | ❌ |
| `profile_updated` | Profil | ✅ | ❌ | ❌ |
| `daily_digest` | Profil | ✅ | ❌ | ❌ |
| `profile_nudge` | Profil | ✅ | ✅ | ❌ |
| `company_created` | Companie | ✅ | ✅ | ❌ |
| `company_updated` | Companie | ✅ | ✅ | ❌ |
| `company_archived` | Companie | ✅ | ✅ | ❌ |
| `company_deleted` | Companie | ✅ | ✅ | ❌ |
| `company_favorited` | Companie | ✅ | ✅ | ❌ |
| `company_engagement_up` | Companie | ✅ | ❌ | ❌ |
| `job_created` | Anunț | ✅ | ✅ | ❌ |
| `job_published` | Anunț | ✅ | ✅ | ❌ |
| `job_edited` | Anunț | ✅ | ❌ | ❌ |
| `job_expires_tomorrow` | Anunț | ✅ | ✅ | ❌ |
| `job_unpublished` | Anunț | ✅ | ✅ | ❌ |
| `job_archived` | Anunț | ✅ | ✅ | ❌ |
| `job_deleted` | Anunț | ✅ | ❌ | ❌ |
| `form_created` | Formular | ✅ | ❌ | ❌ |
| `form_archived` | Formular | ✅ | ❌ | ❌ |
| `form_deleted` | Formular | ✅ | ❌ | ❌ |
| `application_new` | Candidatură | ✅ | ✅ | ❌ |
| `application_withdrawn` | Candidatură | ✅ | ✅ | ❌ |
| `application_rejected` | Candidatură | ✅ | ✅ | ❌ |
| `alert_job_match` | Alerte | ✅ | ✅ | ❌ |
| `release_announcement` | Noutăți | ✅ | ✅ | ❌ |
| `matchmaking` | Potriviri | ✅ | ✅ | ❌ |

Users can override per type per channel via `profiles.notification_preferences`. The email channel can only be disabled if `features.allowEmailNotificationOptOut = true` in `app.settings.json`.

### Environment variables

Local development uses **layered env files** (all gitignored except `*.example` templates). **`npm run env:sync`** composes **`.env`** for Next.js and scripts from **`.env.local`** + **`.env.test`** or **`.env.prod`** (by git branch). Run **`npm run vercel:env`** when linked to Vercel to merge Development `FLAGS` / `FLAGS_SECRET` into **`.env.local`**. See **`docs/ENVIRONMENTS.md`** and README “Getting started”.

| Variable | Where set | Purpose |
|----------|-----------|---------|
| `FLAGS` | Vercel **Development** → merged into **`.env.local`** via `npm run vercel:env` | Vercel Flags SDK — local dev always uses Development scope |
| `FLAGS_SECRET` | Vercel **Development** → **`.env.local`** (same) | Flags SDK signing / Toolbar — separate values per Vercel scope (see `docs/ENVIRONMENTS.md`) |
| `.env.test` / `.env.prod` | **Local only** (gitignored) | Per-environment Supabase URL, anon key, DB password; composed into `.env` by `env:sync` |
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel Preview/Production + composed **`.env`** | `uccivcdtfpevtykirkuw` (test + prod) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Vercel Preview/Production + composed **`.env`** | Browser + server anon client (public) |
| `NEXT_PUBLIC_TITLE_PREFIX` | Vercel **Preview** + **`.env.test`** | Optional prefix for `<title>` / OG / Twitter (e.g. `[TEST]`) — omit on Production |
| `NEXT_PUBLIC_SITE_URL` | **`.env.local`** (localhost) / Vercel scopes / Edge secrets | Canonical origin for metadata, sitemap, auth redirects, and email links |
| `SUPABASE_PROJECT_ID` | Composed **`.env`** (via `env:sync`) | Cloud project ref for `npm run codegen:types` |
| `SUPABASE_ACCESS_TOKEN` | **`.env.local`** | Supabase CLI — deploy edge functions & db push |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Vercel / `.env` | VAPID public key sent to browser for Web Push subscription |
| `RESEND_API_KEY` | **Supabase Edge secrets only** | Transactional email via Resend (`send-email` function) |
| `RESEND_FROM` | **Supabase Edge secrets only** | Verified sender address, e.g. `"JurisJobs <noreply@yourdomain.com>"` |
| `VAPID_PRIVATE_KEY` | **Supabase Edge secrets only** | VAPID private key used by `send-browser` to sign push payloads |
| `VAPID_SUBJECT` | **Supabase Edge secrets only** | VAPID contact URI, e.g. `"mailto:noreply@legaljobs.ro"` |
| `SUPABASE_SECRET_KEYS` / `SUPABASE_SERVICE_ROLE_KEY` | **Injected by Supabase into Edge Functions** (reserved `SUPABASE_` prefix — **cannot** be set as a custom secret) | Secret key (JSON dict, `sb_secret_…`) and legacy `service_role` key, read via `_shared/keys.ts` for internal calls between `notifications` / `send-browser` / `send-sms` and cron fns; **never** add any of them to Next.js / Vercel env (being removed from Vercel; see `docs/ENVIRONMENTS.md`) |
| `EDGE_USE_NEW_KEYS` | **Supabase Edge secrets** (optional) | Opt-in: `1`, `true`, `yes` or `on` (case-insensitive) makes outgoing calls prefer new API keys; unset for legacy-by-default (safe for rolling deploys). No effect once legacy keys are revoked |
| `CRON_SECRET` | **Supabase Edge secrets only** | Bearer token required by cron edge functions to reject unauthorised calls |
| `MATCHMAKING_MIN_OVERLAP` | **Supabase Edge secrets only** | Minimum number of shared approved competencies to trigger a match (integer, default `2`; overridable per-run via cron body `min_overlap`) |

Never commit secrets. Add new server-only variables to `.env.example` with a placeholder value and document them in this table.

---

## Code style and architecture expectations

- **TypeScript:** Strict mode; avoid `any`; narrow with `unknown` + type guards when needed.
- **Components:** Functional components; use the mandatory `JJ` prefix (e.g. `export function JJNavbar`) and named exports for shared components. Next.js **pages, layouts, and special files** keep `default` exports as required by the framework.
- **Data layer:** Add or extend **`src/services/*.service.ts`** and pass the appropriate Supabase client from the caller (page, route handler, or server action).
- **Database types:** Use `Database`, `Tables<"…">` from `@/types` / `@/types/database` for all query results, inserts, and updates.
- **MUI:** Use theme tokens and `sx` consistently; respect the brand palette in `src/theme/palette.ts` and `app.settings.json`.
- **Feature flags:** Check `src/config/app.settings.json` `features` before exposing UI for areas that are intentionally disabled (e.g. `alerts`, `messages`).
- **SEO:** `src/lib/seo.ts`, `sitemap.ts`, `robots.ts` — keep URLs aligned with `NEXT_PUBLIC_SITE_URL`.

### Custom React component naming (mandatory)

- Every app-defined React component must use the **`JJ`** prefix in its exported component name and matching component filename: `JJBanner` in `JJBanner.tsx`, `JJJobCard` in `JJJobCard.tsx`.
- Apply this to shared, feature-specific, route-local, and private helper components. Prefix component prop types when they are part of the component's exported API (for example, `JJBannerProps`).
- Keep framework-required Next.js special files and their required default exports unchanged (`page.tsx`, `layout.tsx`, `loading.tsx`, `error.tsx`, and similar). Prefix the React components defined within those files.
- Do not add new unprefixed components. Existing components are legacy migration targets: when changing one for a feature, rename it and update all references in the same change; avoid unrelated repository-wide rename-only churn.
- Use named exports for shared components. Keep component docs, pattern indexes, and examples aligned when introducing or renaming reusable components.

### Reusable buttons (mandatory)

- Use `JJButton` from `src/components/common/JJButton.tsx` for every text/action button. Both `appearance="primary"` and `appearance="secondary"` use the same full-pill shape; choose appearance for the visual treatment. It preserves MUI `ButtonProps`, link composition, submit behavior, and `sx` customization.
- Use `JJIconButton` from `src/components/common/JJIconButton.tsx` for icon-only controls. Give every control a meaningful `aria-label`; preserve tooltips, pressed state, disabled state, and a minimum 44 × 44 px touch target.
- Keep labels, loading/disabled states, `href`/`component`, form `type`, `startIcon` / `endIcon`, and event handlers unchanged when migrating. Do not convert an icon-only action into a text button or strip responsive labels.
- App-defined wrappers must follow the `JJ` component naming rule. Keep MUI as the implementation primitive; do not mix the separate Tailwind/Radix button unless a feature explicitly requires its `asChild` behavior.
- Update the examples and Pattern Index in `src/PATTERNS.md` when these APIs change. New and touched button instances should use these shared components; migrate the remaining legacy MUI instances incrementally without unrelated churn.

### Reusable links (mandatory for textual links)

- Use `JJLink` from `src/components/common/JJLink.tsx` for every **textual** navigation link (footer items, auth cross-links, company names, job titles in tables, `mailto:` / external URLs in copy). It applies the app-wide underline draw via the `jj-link` class (`src/styles/jj-link.css`).
- **Do not** wrap `JJButton`, MUI `Button`/`MenuItem`/`Chip` link actions, logo/home image links, or full-row/card hit targets (`Box component={Link}`) — those keep their existing hover treatments.
- Raw HTML prose (job descriptions, admin HTML preview) cannot use the component: add `className="jj-prose"` on the container and keep `& a { color: "primary.main" }` in `sx` where needed.
- External `http(s)` links open in a new tab with `rel="noopener noreferrer nofollow"` and append a visually hidden ` (se deschide în tab nou)` unless `aria-label` is already set.
- Update `src/PATTERNS.md` when the `JJLink` API changes.

### Form validation (mandatory for all forms)

Every form — new **and** existing — must follow this pattern without exception:

1. **Schema file first.** Define a Zod schema in `src/components/forms/validations/<domain>.schema.ts`. Export the schema constant and the inferred `type …FormData`. Never define a schema inline inside a component.
2. **`react-hook-form` + `zodResolver`.** Wire the schema with `useForm<FormData>({ resolver: zodResolver(schema) })`. Never use uncontrolled validation or manual `useState` error tracking for form fields.
3. **Cross-field rules via `.superRefine()`.** Conditional requirements (e.g. *end date required when not current*) and inter-field comparisons (e.g. *end ≥ start*) must be expressed as `superRefine` rules in the schema — not as ad-hoc checks in submit handlers.
4. **Surface errors on every field.** Pass `error={!!errors.field}`, `helperText={errors.field?.message}`, and `aria-describedby` pointing to the helper text id on every `TextField`. Use `<FormHelperText>` for contextual hints alongside field-level errors.
5. **`noValidate` on `<form>`.** Add `noValidate` to every `<Box component="form">` so browser built-in validation doesn't conflict with Zod messages.
6. **Disable submit during flight.** Use `isSubmitting` from `formState` to `disabled` the submit button; show a Romanian "Se salvează…" label while pending.

**Naming conventions:**

| Artifact | Location | Export name pattern |
|---|---|---|
| Zod schema | `src/components/forms/validations/<domain>.schema.ts` | `<domain>Schema` |
| Inferred type | same file | `<Domain>FormData` |
| Form component | `src/components/forms/AddEdit<Domain>.tsx` | `AddEdit<Domain>` |

---

## UI notification patterns (mandatory)

There are **two distinct notification mechanisms** in this codebase. Using the wrong one — or inventing a third — is a bug. The now-deleted `useNotification` (singular, local-state hook) was the transitional pattern; it has been removed.

### `useToast` — ephemeral feedback (always use this for transient UI messages)

`ToastProvider` is mounted once in `src/app/layout.tsx`. It owns the single global `<Snackbar>`. Any Client Component **or** custom hook can call `showToast` without rendering its own `<Snackbar>`.

```tsx
import { useToast } from "@/contexts/ToastContext";

const { showToast } = useToast();

showToast("Salvat cu succes.");                  // severity="success", duration=3500 ms
showToast("Anunț arhivat.", "info");             // info toast
showToast("A apărut o eroare.", "error", 5000); // error, longer duration
```

**When to use:**
- Entity created, updated, archived, deleted
- Favourite added / removed
- Application submitted
- Filter applied (with result count)
- Any one-shot "action confirmed" message

**Severity guide:**

| Severity | When |
|----------|------|
| `"success"` | Default — positive action completed |
| `"info"` | Neutral state change (archive, filter, favourite toggle) |
| `"warning"` | Recoverable problem the user should know about |
| `"error"` | Action failed; use `duration: 5000` so the message is readable |

**Do NOT:**
- Create component-local `useState<{ type; text } | null>` + `<Snackbar>` for transient feedback.
- Pass `message` prop to `EditSideDrawer` for transient success messages — that prop is reserved for **persistent in-drawer errors** (e.g. validation failure that must stay visible while the form is open).

### `useNotifications` — persisted DB notification feed

`useNotifications` (`src/hooks/useNotifications.ts`) reads and subscribes in real time to the `notifications` **database table**. It is the data source for `JJNotificationBell` in the dashboard navbar. It is **not** for transient UI feedback.

```tsx
import { useNotifications } from "@/hooks/useNotifications";
const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();
```

Only use inside `JJNotificationBell` or a dedicated notification-feed component.

### Decision table

| Situation | Use |
|-----------|-----|
| User saves / creates / deletes something | `useToast` |
| User toggles a favourite | `useToast` (already wired in `useFavourites`) |
| Action fails inside a still-open drawer/form | `EditSideDrawer` `message` prop |
| Displaying persisted in-app notifications | `useNotifications` |
| Sending a transactional email | Supabase Edge Function (`send-email` / `notifications`) |

### Reusable banners

- Use **`src/components/common/JJBanner.tsx`** for section-level CTA banners and compact contextual notices; see **`src/PATTERNS.md`** for the API and examples.
- Keep feature-specific state and behavior in the caller, passing CTA links through `actions` or notice controls through `action`.
- Do not replace form errors, transient feedback, or persisted notifications with a banner. Use the notice variant only for contextual page/dashboard notices; use `useToast` for ephemeral confirmations.

---

## Accessibility — WCAG 2.2 Level AAA

**Every new page and component must meet WCAG 2.2 Level AAA.** The checklist below is non-negotiable; do not merge code that violates it.

### Mandatory checks for every PR

| Category | Requirement |
|----------|-------------|
| **Colour contrast** | Text ≥ 7 : 1 against its background (AAA). UI components and graphical objects ≥ 4.5 : 1. Never use colour as the sole means to convey information. |
| **Focus management** | All interactive elements reachable and operable by keyboard alone. Focus order matches visual reading order. Visible focus indicator with ≥ 3 px offset or equivalent. |
| **ARIA semantics** | Use native HTML elements (`<button>`, `<nav>`, `<main>`, `<h1>`…`<h6>`) before reaching for ARIA. When ARIA is required, follow the [ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/). Every icon-only button must have `aria-label`. |
| **Images** | Decorative images: `alt=""`. Informative images: concise, meaningful `alt`. Complex images (charts): full text alternative in the page or via `aria-describedby`. |
| **Form labels** | Every `<input>`, `<select>`, `<textarea>` has a visible `<label>` or `aria-label`. Error messages are associated with their field via `aria-describedby`. Required fields marked with `aria-required="true"` and a visible indicator. |
| **Motion** | Respect `prefers-reduced-motion`. Wrap Framer Motion animations with `useReducedMotion()`; set `duration: 0` when the preference is active. |
| **Reading level** | Body copy: target Grade 9 or simpler (Flesch-Kincaid). Avoid jargon in UI labels. |
| **Link purpose** | Every `<a>` must be understandable out of context. Avoid "click here", "read more". If the link opens a new tab, add `aria-label="… (se deschide în tab nou)"`. |
| **Timeouts** | Any session or action timeout must warn the user at least 20 seconds before expiry with an option to extend. |
| **Headings** | One `<h1>` per page. Do not skip heading levels. |
| **Live regions** | Use `role="status"` / `role="alert"` (or MUI `<Alert>`) for dynamic feedback so screen readers announce changes without moving focus. |

### MUI-specific accessibility patterns

```tsx
// Icon-only button
<IconButton aria-label="Șterge beneficiul">
  <DeleteIcon />
</IconButton>

// Error linked to its field
<TextField
  id="email"
  inputProps={{ "aria-describedby": "email-error" }}
  error={!!errors.email}
/>
<Typography id="email-error" role="alert" variant="caption" color="error">
  {errors.email?.message}
</Typography>

// Skip-navigation link (add once per layout, before <Navbar>)
<Box
  component="a"
  href="#main-content"
  sx={{
    position: "absolute",
    left: "-9999px",
    "&:focus": { left: 8, top: 8, zIndex: 9999 },
  }}
>
  Sari la conținut
</Box>

// Reduced-motion wrapper
import { useReducedMotion } from "framer-motion";
const reduced = useReducedMotion();
<motion.div animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : 0.3 }} />
```

---

## Responsive design — four breakpoint system

**All new pages and components must be tested and designed for all four layouts.** MUI's default breakpoints align with these tiers; use the `sx` responsive object syntax.

| Tier | Breakpoint | Target devices |
|------|-----------|----------------|
| **Mobile** | `xs` — `0 px → 599 px` | Phones (portrait) |
| **Tablet** | `sm` — `600 px → 899 px` | Phones (landscape), small tablets |
| **Desktop** | `md` — `900 px → 1199 px` | Laptops, tablets (landscape) |
| **Large desktop** | `lg` — `1200 px +` | Wide monitors, external displays |

### Layout conventions

```tsx
// Container widths per route group
<Container maxWidth="lg">   {/* Dashboard pages */}
<Container maxWidth="md">   {/* Forms, settings, auth, wizard */}
<Container maxWidth="xl">   {/* Full-width listing pages */}

// Responsive grid example
<Box
  sx={{
    display: "grid",
    gridTemplateColumns: {
      xs: "1fr",           // mobile: single column
      sm: "1fr 1fr",       // tablet: two columns
      md: "240px 1fr",     // desktop: sidebar + content
      lg: "280px 1fr",     // large-desktop: wider sidebar
    },
    gap: { xs: 2, md: 3 },
  }}
/>

// Typography scaling
<Typography
  variant="h2"
  sx={{ fontSize: { xs: "1.75rem", sm: "2rem", md: "2.5rem", lg: "3rem" } }}
/>

// Spacing that adapts
sx={{ px: { xs: 2, sm: 3, md: 4 }, py: { xs: 3, md: 6 } }}
```

### Touch targets

Interactive elements must be at least **44 × 44 CSS px** on mobile (`xs`/`sm`). Use `size="large"` for primary action buttons on mobile, or add `sx={{ minHeight: 44, minWidth: 44 }}`.

### Component-level checklist

Before marking a component done, verify:
- [ ] Renders correctly at `xs` (360 px viewport, no horizontal scroll)
- [ ] Renders correctly at `sm` (600 px)
- [ ] Renders correctly at `md` (960 px)
- [ ] Renders correctly at `lg` (1280 px)
- [ ] No fixed pixel widths that break at smaller viewports (use `%`, `fr`, `maxWidth`, or breakpoint-aware `sx`)
- [ ] Images use `next/image` with `sizes` prop matching the breakpoint layout
- [ ] Tables scroll horizontally on mobile (`overflow-x: auto` wrapper) rather than breaking layout

---

## Testing and quality gates

- **Unit/component tests:** `npm test` / `vitest run`; setup in `src/__tests__/setup.ts`.
- **Lint:** `npm run lint`.
- **Build:** `npm run build` before large releases.

Add tests for non-trivial logic (utils, services where mockable, critical UI behaviour). New interactive components should have at minimum a render smoke test and a keyboard-navigation test.

---

## Supabase Edge Functions (ops)

- `npm run supabase:deploy:all` — deploy all functions (see `package.json` for project ref).
- Shared code: `supabase/functions/_shared/` — add reusable Deno helpers here (CORS, email templates, etc.).
- All transactional email goes through the `send-email` Edge Function. Do **not** add new email-sending code to Next.js API routes.

---

## Images and Next.js

`next.config.ts` allows Supabase Storage URLs for `uccivcdtfpevtykirkuw.supabase.co` under `/storage/v1/object/public/**`. If using another bucket/host, update `remotePatterns`. Always use `next/image` for user-visible images; set `alt`, `width`, `height` (or `fill` + `sizes`).

---

## Agent workflow (best practices)

1. **Scope:** Change only what the task requires; match surrounding patterns (imports, error handling, MUI usage).
2. **Auth:** Any new `/dashboard` route is already protected by middleware; still validate permissions in RLS and/or server code where data is sensitive.
3. **Secrets:** The Supabase secret / service-role keys are **injected by Supabase into Edge Functions** (the `SUPABASE_` prefix is reserved, so they can't be set as custom secrets); read them only via `supabase/functions/_shared/keys.ts`. Resend keys go in Supabase Edge secrets (used by `send-email` and `notifications`). **Never** add `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET` or `RESEND_*` to the Next.js / Vercel environment — they are being removed from Vercel.
4. **Migrations:** Prefer SQL migrations under `supabase/migrations/` for schema changes; keep RLS policies in mind. Use `SECURITY DEFINER` RPCs for privileged reads that must remain under user-session auth.
5. **Accessibility:** Run through the WCAG AAA checklist in this document before considering any UI task complete.
6. **Responsiveness:** Verify all four breakpoints (`xs` / `sm` / `md` / `lg`) before considering any UI task complete.
7. **Copy:** Preserve Romanian UI tone where the rest of the screen is Romanian unless the task is explicitly to translate.
8. **Git workflow:** Commit and push changes to the branch that is checked out when the task begins, unless the user explicitly instructs otherwise. Do not create or switch branches on your own. Keep required validation and pre-commit hooks enabled; if the build fails, do not commit or push the changes.

---

## Quick commands

```bash
npm run dev          # Next.js dev server
npm run build        # Production build
npm run lint         # ESLint
npm test             # Vitest (once)
npm run test:watch   # Vitest watch mode
npm run test:smoke -- --url=<URL>   # Public pages: HTTP 200 + content
npm run test:e2e -- --url=<URL>     # Full Puppeteer suites (register first)
npm run supabase:deploy:all   # Deploy all Edge Functions
```

E2E details: [`e2e/README.md`](e2e/README.md). Agent skill for new cases: `.agents/skills/e2e/` (`/e2e`).
