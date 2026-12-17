# Moataz Mohammed — Portfolio & CMS

Personal portfolio website and content management system for **Moataz Mohammed** (Full-Stack .NET Developer), built with React, Vite, Supabase, and Netlify Functions/Edge Functions.

---

## Design & Architecture

- **Style D design system**: High-contrast light/dark theme (`#EDEBE5` warm stone / `#0F0F0E` charcoal, vermilion `#E4471B` / `#FF6A3D` accents, `1px` hairline borders, `Archivo` display typography, `JetBrains Mono`, and `Alexandria` for Arabic).
- **Bilingual EN / AR (RTL)**: Every public page is served at both its default English path and `/ar/...` with full RTL layout and `.ltr-isolate` handling for code, URLs, emails, and phone numbers.
- **Public Routes** (each also under `/ar`):
  - `/` — Hero, availability, about excerpt, featured work in list/strip modes, skills, and contact section (the contact form opens as a dialog, with optional Cloudflare Turnstile)
  - `/projects` — Filterable project gallery, in the same order as the home page Work list
  - `/projects/:id` — Project detail with multi-screenshot showcase, per-screenshot captions and alt text
  - `/about-story` — Bio, career timeline, skills, and interactive stack map
  - `/privacy` — Privacy policy (analytics/consent disclosure)
- **Auth & Admin CMS**:
  - `/login`, `/forgot-password` — Supabase Auth
  - `/admin` — Projects (with gallery screenshots, bilingual fields, and per-screenshot captions/alt text), Messages, Skills & Stack Map, Services, and Settings (profile, social links, availability, SEO, CV PDF upload)
  - Legacy manager paths (`/admin-dashboard`, `/messages-manager`, …) redirect to their `/admin/*` equivalents; `/services` and `/contact-hub` no longer exist and return 404.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React `18.2`, React Router `7`, Vite `6.4`, Tailwind CSS `3.4`, Lucide React, Zod, React Helmet Async |
| **Backend & DB** | Supabase (`@supabase/supabase-js` `2.75` — PostgreSQL, Auth, Storage, Row Level Security) |
| **Serverless & Edge** | Netlify Functions (`contact-submit`, `contact-reply`, `sitemap`, `robots`, `llms`, `supabase-keepalive`, `cv`, `track`, `ga-history`, `search-console`, `rag-chat`, `rag-reindex`) & Edge Functions (`link-preview`, `not-found-status`) |
| **Email Alerts** | Resend (via `netlify/functions/contact-submit.mjs`) |
| **AI chat (RAG)** | Gemini embeddings + generation, Supabase pgvector (`rag_chunks`), grounded EN/AR answers with citations; floating pill only, bottom-sheet on mobile / corner card on desktop |

---

## Dependency advisories

- Production dependencies are kept free of known advisories: `react-router-dom` is on 7.x (the 6.30.6 open-redirect and ReDoS advisories GHSA-wrjc-x8rr-h8h6, GHSA-7m2v-44vx-v55w and GHSA-x8j4-g9rr-8j87 are fixed there). All app `Navigate` targets are fixed internal paths, so the open-redirect risk was low even before the upgrade.
- Dev-only advisories remain in `postcss-selector-parser` (via `@tailwindcss/typography`). They do not ship to production. Run `npm audit` / `npm audit --omit=dev` to re-check.

---

## Local Setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   Copy `.env.example` to `.env` (or `.env.local`) and fill in your Supabase credentials:

   ```env
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key

   # Cloudflare Turnstile for the contact form (required pair with
   # TURNSTILE_SECRET_KEY in Functions scope; contact fails closed without it)
   VITE_TURNSTILE_SITE_KEY=

   # Optional: Netlify Functions scope (server-only)
   RESEND_API_KEY=
   ALERT_EMAIL_TO=
   ALERT_EMAIL_FROM=
   SUPABASE_SERVICE_ROLE_KEY=
   # Optional but recommended: stable /cv visitor identity HMAC secret.
   # Without it the identity falls back to SUPABASE_SERVICE_ROLE_KEY, then
   # GA_API_SECRET (rotating either re-identifies /cv visitors once);
   # with none set it is only stable per function instance.
   CV_IDENTITY_SECRET=
   # RAG chat (server-only): required for rag-chat / rag-reindex
   GEMINI_API_KEY=
   # Optional model overrides (defaults in netlify/functions/rag-chat.mjs)
   GEMINI_MODEL=
   GEMINI_EMBED_MODEL=
   # Optional extra allowed hosts for origin checks (comma-separated)
   ALLOWED_ORIGINS=
   # Optional: ALLOW_PREVIEW_ORIGINS=1 (preview origins), RAG_DAILY_QUESTION_CAP
   # (default 500, 0 disables), ALERT_TO_EMAIL/ALERT_FROM_EMAIL (alert aliases)
   ALLOW_PREVIEW_ORIGINS=
   RAG_DAILY_QUESTION_CAP=
   ```
   The full inventory with scopes is `.env.example`; `docs/RUNBOOK.md` covers
   operations (backup, uptime, key rotation, reindex, recovery).

3. **Run database migrations**

   Apply the SQL migrations in `supabase/migrations/` in numeric order (`001_initial_schema.sql` through `027_js_error_events_lockdown.sql`, skipping none — 015/016 are the analytics table/hardening, 017 MFA-in-RLS, 018 contact service-role inserts, 019 DB-drift capture, 020_fresh_db_capture.sql fresh-DB columns/triggers, 021 contact force-fields, 022 JS-error meta keys, 023 contact replies, 024 RAG chat (pgvector `rag_chunks`/`rag_questions` + `match_rag_chunks`), 025 analytics inserts service-role only (anon INSERT revoked; writes go through the `track` function), 026 contact trigger `new.read` drift repair, 027 lockdown of the live-drift `js_error_events` table (no-op on a fresh DB) in the Supabase SQL Editor. Before 018, set SUPABASE_SERVICE_ROLE_KEY in Netlify Functions scope and deploy the matching code, or the contact form goes offline.

4. **Create the admin user** (without this, `/admin` can never be entered)

   In Supabase Authentication → Users, add your user (email + password), then
   disable new signups (Authentication → Providers → Email). Allow that user
   in the SQL Editor:

   ```sql
   insert into public.admin_users (user_id)
   select id from auth.users where email = 'you@example.com'
   on conflict do nothing;
   ```

   (Setting the user's Auth `app_metadata` to `{"is_admin": true}` also works;
   `public.is_admin()` honors both.) Then enrol TOTP MFA from the admin
   Settings → Security tab after first sign-in.

5. **Start the dev server**

   ```bash
   npm start
   ```

   Open http://localhost:4028 (fixed port; if it is taken, stop the other
   process or change `server.port` in `vite.config.mjs`). Plain Vite does
   not run Netlify Functions/Edge Functions, so `/cv`, `/sitemap.xml`, link
   previews and 404 statuses will not behave like production locally — use
   `npx --yes netlify-cli dev` for the full stack (netlify-cli is
   intentionally not a devDependency; npx fetches it on demand).

## AI chat (RAG)

- Floating “Ask about Moataz / اسأل عن معتز” pill on public pages (no home
  section); bottom-sheet on mobile, Messenger-style corner card on desktop.
- `netlify/functions/rag-chat.mjs`: Gemini embedding → pgvector
  `match_rag_chunks` (hybrid lexical fallback) → grounded Gemini generation
  with citations, EN/AR, refusal for unknowns, per-IP + global daily caps,
  Origin/content-type checks, PII-redacted question logging.
- Model chain defaults live in `rag-chat.mjs` (`GEMINI_MODEL` overrides the
  primary; embedding via `GEMINI_EMBED_MODEL`). Free-tier models retire —
  see the runbook before changing them.
- Rebuild the index after content changes: admin Settings → AI Chat →
  “Rebuild AI index”, or `npm run rag:ingest` locally.
- Eval: `node scripts/rag-eval.mjs` (pace it; it spends Gemini quota).

## Mobile performance

Measured Dec 12, 2026 after the self-hosted-fonts work (#85): mobile PageSpeed median-of-3 Performance 92 EN / 90 AR, LCP 3.2s / 3.5s. The work behind that:

- Routes are code-split with `React.lazy` (admin, login and case-study code never ships on the home page); `zod` stays in the lazy chunks that use it.
- `AuthProvider` mounts only on `/login` and `/admin/*`, so public pages never run the auth session check or its listener.
- Turnstile loads only when the contact dialog opens, and the gtag script is `async`.
- The case-study hero image (the LCP element) has `fetchpriority="high"`; gallery and strip images are `loading="lazy"` with `decoding="async"` and stored width/height, so they reserve their aspect ratio.
- Hashed assets get `Cache-Control: public, max-age=31536000, immutable` (see `netlify.toml`).

`supabase-js` is lazy-loaded and is not part of first load on public pages. After a performance-affecting deploy, re-run mobile PageSpeed (median of 3 runs) on `/`, `/ar`, `/projects` and a project page and record the numbers here.

## Meta descriptions

Home, `/projects` and `/about-story` each have a specific description of 120–160 characters in English and Arabic (`meta.home/projects/about.description` in `src/i18n/messages.mjs`), naming the stack (ASP.NET Core, Entity Framework Core, SQL Server, Angular) and Assiut, Egypt. The home page on the live site takes its description from the `seo_settings.meta_description` / `meta_description_ar` row in Supabase (editable in the dashboard under Settings → SEO & Analytics), so after deploying, set those two fields to the new home text there; the code defaults in `src/context/PortfolioSettingsContext.jsx` only apply when the row is empty.

---

## Supabase hygiene

- Migration `014_supabase_hygiene.sql` adds the missing index on `skills.category_id`, fixes the `auth_rls_initplan` warning on `admin_users` (and inside `is_admin()`), and drops the public SELECT policies on `storage.objects` so the anon key can no longer list the public buckets. Files still load from their public URLs, and the app never calls the storage list API.
- Migration `017_mfa_aal2_rls.sql` enforces MFA in RLS: `is_admin()` now also requires an AAL2 session when the admin has a verified MFA factor, so a password-only token used directly against the REST/Storage APIs no longer passes admin policies. Admins with no verified factor are unaffected. Apply it in the SQL editor after merging, then check a password-only token reads no `contact_submissions` rows while password + TOTP sign-in still works.
- Unreferenced storage files are not deleted by any migration. Audit them first (dry run):
  ```bash
  SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<service role key> node scripts/storage-audit.mjs
  ```
  It lists files no project or settings row references, including content-section text. Delete only after checking the list, with `--delete --yes`.
- TOTP MFA is enrolled for the admin account (#80) and enforced in the admin UI and Netlify functions. Leaked-password protection is a Supabase Pro feature; on the Free plan it is an accepted risk (#44), mitigated by a long unique admin password.
- The "duplicate permissive SELECT policies" warning on `projects` and `services` is recorded as accepted: migrations 006 and 009 already replaced the old any-authenticated policies with one public policy (published rows) plus one admin policy (`is_admin()`). The remaining overlap is intentional, so a signed-in admin browsing the public site still sees published rows.
- Fresh-database proof (#142/#146): two layers. `node scripts/migration-replay-audit.mjs` statically replays the migrations in order and fails on ordering/existence mistakes; `supabase/schema.md` is its generated end-state inventory (`--schema-md`), not runnable SQL. `node scripts/scratch-db-replay.mjs` (dev-only: `npm install --no-save embedded-postgres pg` first) executes the migrations for real on a throwaway Postgres, stubbing only what Supabase provides beforehand (auth/storage schemas, anon/authenticated/service_role, public default privileges — see `supabase/scratch/supabase-stub.sql`), then runs RLS/trigger smoke tests (`supabase/scratch/smoke-tests.sql`). First run found a real fresh-DB bug: 005 failed with "query string argument of EXECUTE is null" because 001 creates no publishing_status constraint for its string_agg to drop; 005 now guards that. After the fix, 001–021 replay 21/21 (re-run the replay after adding 022–027 before relying on it for a fresh DB) and smoke tests pass (anon reads published only, AAL1 admin blocked by 017, AAL2 admin allowed, contact fields server-forced). Re-running the whole sequence a second time is not clean (001/006/015 are not re-runnable; 008/009 fail after later migrations dropped what they comment on) — migrations are run-once. Still not done: booting the app against a scratch Supabase project (the stub does not replicate the Storage/Auth APIs).
- SVG uploads (#142): `image/svg+xml` stays an allowed MIME type in the public `project-images` bucket (migration 002), and uploads are admin-only — but an SVG served from the bucket origin can carry script if navigated to directly, so the admin upload path never uploads one raw. `src/lib/svgSanitize.mjs` rebuilds it from an element/attribute allowlist (script, event handlers, foreignObject, external references and DOCTYPE/entities stripped; unsanitizable files refused) and `services/storageService.js` applies it to every SVG upload. That guards against untrusted file content the owner picks up; it is not a boundary against the admin, who could still upload raw SVG via the Storage API directly. Removing the MIME type instead remains one `update storage.buckets` statement if the owner prefers no SVG at all.
- Owner-paced upgrades, deliberately not done (#142): React 18 → 19 and Tailwind CSS 3 → 4 are major upgrades with breaking changes (React 19 ref/prop and hydration changes across the admin; Tailwind 4 replaces `tailwind.config.js`/PostCSS setup with CSS-first config and affects `@tailwindcss/forms`, `typography` and `aspect-ratio`). They are scheduled by the owner, one at a time with visual checks in EN/AR, not folded into a fix batch.

## Scripts

| Command | Description |
| --- | --- |
| `npm start` | Start the Vite development server |
| `npm run build` | Build production bundle into `dist/` |
| `npm run serve` | Preview the production build locally |
| `npm test` | Run unit tests (`node --test` across `src/i18n/` and `src/lib/`) |
| `npm run slices:build` | Generate pre-sliced project screenshot assets via `scripts/build-screenshot-slices.mjs` |
| `npm run rag:ingest` | Rebuild the RAG index from public content (needs `GEMINI_API_KEY` + service role; or use admin Settings → AI Chat) |
| `npm run backup:export` | Export Supabase tables to a timestamped JSON backup (see `docs/RUNBOOK.md`) |
| `npm run uptime:check` | Check `/`, `/ar`, `/sitemap.xml`, `/llms.txt` return 200 (exit 1 on failure) |

---

## Project Structure

```text
├── netlify/
│   ├── edge-functions/      # OpenGraph link previews & HTTP 404 status handling
│   ├── functions/           # Contact, sitemap/robots/llms, keepalive, CV, analytics track/GA/GSC, RAG chat/reindex
│   └── lib/                 # Email alert, RAG retrieval/ingestion, site-origin helpers
├── public/                  # Static assets, fonts, and pre-rendered screenshot slices
├── scripts/                 # Asset build helpers
├── src/
│   ├── components/          # Shared public, admin, and feedback UI
│   ├── context/             # Auth, settings, projects, skills, theme contexts
│   ├── i18n/                # EN/AR dictionaries, routing helpers, and tests
│   ├── lib/                 # Validation, layout helpers, and unit tests
│   ├── pages/               # Public routes, auth pages, and /admin CMS pages
│   ├── services/            # Supabase data access layer
│   └── styles/              # Editorial theme, admin UI, and Tailwind stylesheets
└── supabase/migrations/     # SQL schema, RLS policies, and cleanup migrations (001–027)
├── docs/RUNBOOK.md          # Operations: backup, uptime, rotation, recovery
```
