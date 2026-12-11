# Moataz Mohammed — Portfolio & CMS

Personal portfolio website and content management system for **Moataz Mohammed** (Full-Stack .NET Developer), built with React, Vite, Supabase, and Netlify Functions/Edge Functions.

---

## Design & Architecture

- **Style D design system**: High-contrast light/dark theme (`#EDEBE5` warm stone / `#0F0F0E` charcoal, vermilion `#E4471B` / `#FF6A3D` accents, `1px` hairline borders, `Archivo` display typography, `JetBrains Mono`, and `IBM Plex Sans Arabic`).
- **Bilingual EN / AR (RTL)**: Every public page is served at both its default English path and `/ar/...` with full RTL layout and `.ltr-isolate` handling for code, URLs, emails, and phone numbers.
- **Public Routes** (each also under `/ar`):
  - `/` — Hero, availability, about excerpt, featured work in list/strip modes, skills, and contact section (the contact form opens as a dialog, with optional Cloudflare Turnstile)
  - `/projects` — Filterable project gallery, in the same order as the home page Work list
  - `/projects/:id` — Project detail with multi-screenshot showcase, per-screenshot captions and alt text
  - `/about-story` — Bio, career timeline, skills, and interactive stack map
- **Auth & Admin CMS**:
  - `/login`, `/forgot-password` — Supabase Auth
  - `/admin` — Projects (with gallery screenshots, bilingual fields, and per-screenshot captions/alt text), Messages, Skills & Stack Map, Services, and Settings (profile, social links, availability, SEO, CV PDF upload)
  - Legacy manager paths (`/admin-dashboard`, `/messages-manager`, …) redirect to their `/admin/*` equivalents; `/services` and `/contact-hub` no longer exist and return 404.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React `18.2`, React Router `6`, Vite `5.4`, Tailwind CSS `3.4`, Lucide React, Zod, React Helmet Async |
| **Backend & DB** | Supabase (`@supabase/supabase-js` `2.75` — PostgreSQL, Auth, Storage, Row Level Security) |
| **Serverless & Edge** | Netlify Functions (`contact-submit`, `sitemap`, `supabase-keepalive`) & Edge Functions (`link-preview`, `not-found-status`) |
| **Email Alerts** | Resend (via `netlify/functions/contact-submit.mjs`) |

---

## Dependency advisories

- Production dependencies are kept free of known advisories: `react-router-dom` is on 7.x (the 6.30.6 open-redirect and ReDoS advisories GHSA-wrjc-x8rr-h8h6, GHSA-7m2v-44vx-v55w and GHSA-x8j4-g9rr-8j87 are fixed there). All app `Navigate` targets are fixed internal paths, so the open-redirect risk was low even before the upgrade.
- Dev-only advisories remain in `vite` 5 / `esbuild` and `postcss-selector-parser` (via `@tailwindcss/typography`). They do not ship to production; upgrading Vite is a separate change. Run `npm audit` / `npm audit --omit=dev` to re-check.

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

   # Optional: Cloudflare Turnstile for the contact form dialog
   VITE_TURNSTILE_SITE_KEY=

   # Optional: Netlify Functions scope (server-only)
   RESEND_API_KEY=
   ALERT_EMAIL_TO=
   ALERT_EMAIL_FROM=
   SUPABASE_SERVICE_ROLE_KEY=
   ```

3. **Run database migrations**

   Apply the SQL migrations in `supabase/migrations/` in numeric order (`001_initial_schema.sql` through `014_supabase_hygiene.sql`) in the Supabase SQL Editor.

4. **Start the dev server**

   ```bash
   npm start
   ```

## Mobile performance

Measured Dec 10, 2026 on the production home page: mobile Lighthouse 76–80 (desktop ~99, CLS 0). The work already done toward 90+:

- Routes are code-split with `React.lazy` (admin, login and case-study code never ships on the home page); `zod` stays in the lazy chunks that use it.
- `AuthProvider` mounts only on `/login` and `/admin/*`, so public pages never run the auth session check or its listener.
- Turnstile loads only when the contact dialog opens, and the gtag script is `async`.
- The case-study hero image (the LCP element) has `fetchpriority="high"`; gallery and strip images are `loading="lazy"` with `decoding="async"` and stored width/height, so they reserve their aspect ratio.
- Hashed assets get `Cache-Control: public, max-age=31536000, immutable` (see `netlify.toml`).

Home-page first-load JavaScript is still about 170 KB gzip (`index` ~45 KB, `react-vendor` ~65 KB, `supabase` ~60 KB) plus ~20 KB gzip of CSS; Supabase data is what renders the content, so that chunk cannot be deferred without a skeleton. **Lighthouse was not re-measured locally** — there is no browser in this environment — so after deploying, re-run mobile Lighthouse (median of 3 runs) on `/`, `/ar`, `/projects` and a project page and record the numbers here.

## Meta descriptions

Home, `/projects` and `/about-story` each have a specific description of 120–160 characters in English and Arabic (`meta.home/projects/about.description` in `src/i18n/messages.mjs`), naming the stack (ASP.NET Core, Entity Framework Core, SQL Server, Angular) and Assiut, Egypt. The home page on the live site takes its description from the `seo_settings.meta_description` / `meta_description_ar` row in Supabase (editable in the dashboard under Settings → SEO & Analytics), so after deploying, set those two fields to the new home text there; the code defaults in `src/context/PortfolioSettingsContext.jsx` only apply when the row is empty.

---

## Supabase hygiene

- Migration `014_supabase_hygiene.sql` adds the missing index on `skills.category_id`, fixes the `auth_rls_initplan` warning on `admin_users` (and inside `is_admin()`), and drops the public SELECT policies on `storage.objects` so the anon key can no longer list the public buckets. Files still load from their public URLs, and the app never calls the storage list API.
- Unreferenced storage files are not deleted by any migration. Audit them first (dry run):
  ```bash
  SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<service role key> node scripts/storage-audit.mjs
  ```
  It lists files no project or settings row references, including content-section text. Delete only after checking the list, with `--delete --yes`.
- Two items are dashboard settings, not code: turn on leaked password protection in Supabase Authentication > Policies, and enrol TOTP MFA for the admin account in Authentication > Users.
- The "duplicate permissive SELECT policies" warning on `projects` and `services` is recorded as accepted: migrations 006 and 009 already replaced the old any-authenticated policies with one public policy (published rows) plus one admin policy (`is_admin()`). The remaining overlap is intentional, so a signed-in admin browsing the public site still sees published rows.

## Scripts

| Command | Description |
| --- | --- |
| `npm start` | Start the Vite development server |
| `npm run build` | Build production bundle into `dist/` |
| `npm run serve` | Preview the production build locally |
| `npm test` | Run unit tests (`node --test` across `src/i18n/` and `src/lib/`) |
| `npm run slices:build` | Generate pre-sliced project screenshot assets via `scripts/build-screenshot-slices.mjs` |

---

## Project Structure

```text
├── netlify/
│   ├── edge-functions/      # OpenGraph link previews & HTTP 404 status handling
│   ├── functions/           # Contact submission, sitemap XML, Supabase keepalive
│   └── lib/                 # Email alert helpers
├── public/                  # Static assets, fonts, and pre-rendered screenshot slices
├── scripts/                 # Asset build helpers
├── src/
│   ├── components/          # Shared public, admin, and feedback UI
│   ├── contexts/            # Auth, PortfolioData, and Theme contexts
│   ├── i18n/                # EN/AR dictionaries, routing helpers, and tests
│   ├── lib/                 # Validation, layout helpers, and unit tests
│   ├── pages/               # Public routes, auth pages, and /admin CMS pages
│   ├── services/            # Supabase data access layer
│   └── styles/              # Editorial theme, admin UI, and Tailwind stylesheets
└── supabase/migrations/     # SQL schema, RLS policies, and cleanup migrations (001–014)
```
