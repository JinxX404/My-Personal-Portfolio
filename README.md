# Moataz Mohammed — Portfolio & CMS

Personal portfolio website and content management system for **Moataz Mohammed** (Full-Stack .NET Developer), built with React, Vite, Supabase, and Netlify Functions/Edge Functions.

---

## Design & Architecture

- **Style D Editorial System**: High-contrast light/dark theme (`#EDEBE5` warm stone / `#0F0F0E` charcoal, vermilion `#E4471B` / `#FF6A3D` accents, `1px` hairline borders, `Archivo` display typography, `JetBrains Mono`, and `IBM Plex Sans Arabic`). Defined in `src/styles/style-d.css` and `src/styles/admin-d.css`.
- **Bilingual EN / AR (RTL)**: Every public page is served at both its default English path and `/ar/...` with full RTL layout and `.ltr-isolate` handling for code, URLs, emails, and phone numbers.
- **Public Routes**:
  - `/` & `/ar` — Editorial overview (hero, availability, featured work in list/strip modes, testimonials, and contact summary)
  - `/projects` & `/projects/:id` — Filterable project gallery and project detail with multi-screenshot showcase
  - `/about-story` — Bio, career timeline, skills, and interactive stack map
  - `/services` — Service offerings, pricing/scope, and FAQ
  - `/contact-hub` — Multi-currency project inquiry form (EGP / USD / EUR), optional Cloudflare Turnstile, direct links, and WhatsApp
- **Admin CMS (`/admin`)**:
  - Protected via Supabase Auth (`/login`, `/forgot-password`)
  - Manage **Projects** (with gallery screenshots & bilingual fields), **Messages**, **Skills & Stack Map**, **Services & FAQ**, and **Settings** (profile, social links, availability, SEO, CV PDF upload)

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React `18.2`, React Router `6`, Vite `5.4`, Tailwind CSS `3.4`, Lucide React, Zod, React Helmet Async |
| **Backend & DB** | Supabase (`@supabase/supabase-js` `2.75` — PostgreSQL, Auth, Storage, Row Level Security) |
| **Serverless & Edge** | Netlify Functions (`contact-submit`, `sitemap`, `supabase-keepalive`) & Edge Functions (`link-preview`, `not-found-status`) |
| **Email Alerts** | Resend (via `netlify/functions/contact-submit.mjs`) |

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

   # Optional: Cloudflare Turnstile for /contact-hub
   VITE_TURNSTILE_SITE_KEY=

   # Optional: Netlify Functions scope (server-only)
   RESEND_API_KEY=
   ALERT_EMAIL_TO=
   ALERT_EMAIL_FROM=
   SUPABASE_SERVICE_ROLE_KEY=
   ```

3. **Run database migrations**

   Apply the SQL migrations in `supabase/migrations/` in numeric order (`001_initial_schema.sql` through `012_cleanup_legacy_fields.sql`) in the Supabase SQL Editor.

4. **Start the dev server**

   ```bash
   npm start
   ```

---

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
│   ├── components/          # Shared Style D public, admin, and feedback UI
│   ├── contexts/            # Auth, PortfolioData, and Theme contexts
│   ├── i18n/                # EN/AR dictionaries, routing helpers, and tests
│   ├── lib/                 # Validation, Style D helpers, and unit tests
│   ├── pages/               # Public routes, auth pages, and /admin CMS pages
│   ├── services/            # Supabase data access layer
│   └── styles/              # style-d.css, admin-d.css, tailwind.css, index.css
└── supabase/migrations/     # SQL schema, RLS policies, and cleanup migrations (001–012)
```
