# Moataz Mohammed — Portfolio & CMS

Personal portfolio website and content management system for **Moataz Mohammed** (Full-Stack .NET Developer), built with React, Vite, Supabase, and Netlify Functions/Edge Functions.

---

## Design & Architecture

- **Style D design system**: High-contrast light/dark theme (`#EDEBE5` warm stone / `#0F0F0E` charcoal, vermilion `#E4471B` / `#FF6A3D` accents, `1px` hairline borders, `Archivo` display typography, `JetBrains Mono`, and `Alexandria` for Arabic).
- **Bilingual EN / AR (RTL)**: Every public page is served at both its default English path and `/ar/...` with full RTL layout and `.ltr-isolate` handling for code, URLs, emails, and phone numbers.
- **Public Routes** (each also under `/ar`):
  - `/` — Hero, availability, about excerpt, featured work in list/strip modes, skills, and contact dialog. Sending a message requires Cloudflare Turnstile.
  - `/projects` — Filterable project gallery, in the same order as the home page Work list
  - `/projects/:id` — Project detail with multi-screenshot showcase, per-screenshot captions and alt text
  - `/about-story` — Bio, career timeline, skills, and interactive stack map
  - `/privacy` — Privacy policy (analytics/consent disclosure)
- **Auth & Admin CMS**:
  - `/login`, `/forgot-password`, `/reset-password` — Supabase Auth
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

## Dependency checks

Run `npm audit` against the lockfile and `npm audit --omit=dev` to isolate runtime packages. Record the date and affected versions in the dependency PR. Use `npm ls vite react-router-dom --depth=0` to catch a stale local install before comparing local and CI results.

## Local Setup

1. **Install dependencies**

   ```bash
   npm ci
   ```

2. **Configure environment variables**

   Copy `.env.example` to `.env` (or `.env.local`) and fill in your Supabase credentials:

   ```env
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key

   # Cloudflare Turnstile for the contact form (required pair with
   # TURNSTILE_SECRET_KEY in Functions scope; contact fails closed without it)
   VITE_TURNSTILE_SITE_KEY=

   # Optional public Sentry DSN. Omit to use the default, leave blank to disable.
   VITE_SENTRY_DSN=

   # Required in Netlify Functions. Keep these out of the browser.
   TURNSTILE_SECRET_KEY=
   SUPABASE_SERVICE_ROLE_KEY=

   # Resend is required for dashboard replies and email alerts.
   # Incoming messages can still be saved without these three settings.
   RESEND_API_KEY=
   ALERT_EMAIL_TO=
   ALERT_EMAIL_FROM=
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
   See [.env.example](.env.example) for all settings and the [runbook](docs/RUNBOOK.md)
   for backup, uptime, key rotation, reindexing and password recovery.
   Vite exposes `VITE_*` values to client code. Keep API secrets in server
   settings. Plain Node scripts read the shell environment.

3. **Run database migrations**

   For a new database, apply every file in `supabase/migrations/` in numeric order, starting with `001_initial_schema.sql`. For an upgrade, apply only pending files. Netlify builds do not run SQL migrations. Deploy the server key before enabling service-only inserts.

   Key changes include 017 MFA enforcement, 018 contact inserts, `020_fresh_db_capture.sql`, 021 contact fields, 022 error metadata, 023 contact replies, 024 RAG chat, 025 analytics inserts service-role only, 026 contact trigger repair and `027_js_error_events_lockdown.sql`. Check the directory for later migrations.

   Apply `033_phase1_hardening.sql` before or with the matching deploy (server-verified KPI events, capped analytics insert + RAG reservation RPCs, contact limits, admin DB checks); RAG fails closed without it.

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
- For a static check run `node scripts/migration-replay-audit.mjs`. It generates the inventory in `supabase/schema.md` with `--schema-md`. To check SQL, run `node scripts/scratch-db-replay.mjs` in a disposable environment with PostgreSQL, pgvector and the `pg` client. See the script for setup. The scratch test uses stub Auth and Storage schemas, so check actual sign-in and file operations on a staging project separately.
- SVG uploads (#142): `image/svg+xml` stays an allowed MIME type in the public `project-images` bucket (migration 002), and uploads are admin-only — but an SVG served from the bucket origin can carry script if navigated to directly, so the admin upload path never uploads one raw. `src/lib/svgSanitize.mjs` rebuilds it from an element/attribute allowlist (script, event handlers, foreignObject, external references and DOCTYPE/entities stripped; unsanitizable files refused) and `services/storageService.js` applies it to every SVG upload. That guards against untrusted file content the owner picks up; it is not a boundary against the admin, who could still upload raw SVG via the Storage API directly. Removing the MIME type instead remains one `update storage.buckets` statement if the owner prefers no SVG at all.
- Owner-paced upgrades, deliberately not done (#142): React 18 → 19 and Tailwind CSS 3 → 4 are major upgrades with breaking changes (React 19 ref/prop and hydration changes across the admin; Tailwind 4 replaces `tailwind.config.js`/PostCSS setup with CSS-first config and affects `@tailwindcss/forms`, `typography` and `aspect-ratio`). They are scheduled by the owner, one at a time with visual checks in EN/AR, not folded into a fix batch.

## Scripts

| Command | Description |
| --- | --- |
| `npm start` | Start the Vite development server |
| `npm run build` | Build production bundle into `dist/` |
| `npm run serve` | Preview the production build locally |
| `npm test` | Run unit tests (`node --test` across `src/i18n/` and `src/lib/`) |
| `npm run icons:build` | Generate site icons from the favicon source |
| `npm run assets:build` | Generate icons and project images before the Netlify Vite build |
| `npm run slices:build` | Generate pre-sliced project screenshot assets via `scripts/build-screenshot-slices.mjs` |
| `npm run rag:ingest` | Rebuild the RAG index from public content (needs `GEMINI_API_KEY` + service role; or use admin Settings → AI Chat) |
| `npm run backup:export` | Export Supabase tables to a timestamped JSON backup (see `docs/RUNBOOK.md`) |
| `npm run uptime:check` | Check HTTP status and content types for both home pages, the sitemap and the text profile. Also check sitemap and profile bodies. |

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
└── supabase/migrations/     # SQL schema, RLS policies, and cleanup migrations (001–033)
├── docs/RUNBOOK.md          # Operations: backup, uptime, rotation, recovery
```
