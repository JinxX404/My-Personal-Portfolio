# Operations runbook — moatazz.site

Owner: Moataz Mohammed Mohammed. Stack: Netlify (site `moatazportfolio`) +
Supabase (Postgres/Auth/Storage, Free plan) + Cloudflare DNS + Namecheap
registrar. Domain `moatazz.site` expires **2027-06-09**; decision point
March 2027 (monthly watch on moataz.page / moatazm.dev).

## Routine checks

| When | Check |
| --- | --- |
| Weekly | `npm run uptime:check`; Search Console impressions/indexed; admin analytics sanity (test/bot traffic inflates totals) |
| Monthly | `npm run backup:export` (below) and keep the file outside Supabase; domain-watch result |
| After content edits | Admin Settings → AI Chat → Rebuild AI index; spot-check one EN + one AR question |
| After every merge | Netlify deploy **Published** for that commit, then live EN + AR check. Merged ≠ live. |

## Backup (no PITR on Supabase Free)

```bash
SUPABASE_URL=https://<ref>.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=<service role key> \
npm run backup:export            # writes backups/backup-<timestamp>.json + uploads to private Supabase Storage bucket `backups` (weekly cron; --no-upload for local only)
npm run backup:export -- --list  # list tables that would be exported
```

Exports every app table (projects, settings, skills, services, messages,
replies, analytics events, RAG chunks/questions, admin list) via PostgREST
with range pagination. It does **not** export Auth users/passwords, Storage
files, or secrets. Also keep: a copy of the CV PDF and project images
(Storage), and this repo (migrations 001–027 rebuild the schema; 026/027 are live-drift repairs).
`backups/` is gitignored — exports contain contact/analytics PII, never
commit one. A table missing from the live schema is skipped with a loud
warning and recorded under `skipped` in the JSON; any other error aborts
the export. Smoke-run `--list` plus one real export after schema changes.
Restore = fresh Supabase project → run migrations in order → insert rows
from the JSON (service role) → recreate admin Auth user + `admin_users`
row → re-upload Storage files → set Netlify env → rebuild RAG index.

## Uptime

`npm run uptime:check` GETs `/`, `/ar`, `/sitemap.xml`, `/llms.txt` and
exits 1 if any is not 200. No external monitor is signed up yet; proposal:
point a free monitor (e.g. UptimeRobot/Better Stack free tier) at
`https://moatazz.site/` every 5–15 min with email alert, or run the script
from any cron. Owner decision — nothing was signed up automatically.

## Key rotation

Rotate in this order, redeploy, verify live, then revoke the old key:
1. `SUPABASE_SERVICE_ROLE_KEY` — Supabase dashboard → API. Also re-identifies
   /cv + analytics visitors if `CV_IDENTITY_SECRET` is unset.
2. `GEMINI_API_KEY` — Google AI Studio; test one EN + one AR chat question.
3. `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY` (+ site key pair together).
4. `GSC_OAUTH_*` — re-mint refresh token (OAuth Playground, scope
   `webmasters.readonly`); tokens die if unused ~6 months or revoked.
5. GA service account JSON — Google Cloud → IAM.

Env inventory: `.env.example` (names only). Production secrets are
Production-scope in Netlify, so deploy previews cannot run RAG/GSC —
preview failures there are expected, not bugs.

Alert names: code reads `ALERT_EMAIL_TO` / `ALERT_EMAIL_FROM` and accepts
the `ALERT_TO_EMAIL` / `ALERT_FROM_EMAIL` aliases. Turnstile is fail-closed:
without `TURNSTILE_SECRET_KEY` (Production, Functions scope) the contact
form answers 503 `captcha_not_configured` — check the pair after any env
scope tidy-up, and watch function logs for `captcha_not_configured` /
`captcha_hostname_mismatch`. Full env inventory incl. `ALLOW_PREVIEW_ORIGINS`
and `RAG_DAILY_QUESTION_CAP`: `.env.example`.

Email authentication (SPF/DMARC for the sending domain) is parked on
Cloudflare account access; until then DMARC stays `p=none`. Monthly CVE
check: `npm audit` on the owner's machine (or an OSV batch query over
`package-lock.json`); last verified 2026-12-18, OSV 0/247.

## RAG operations

- Reindex: admin Settings → AI Chat → Rebuild, or `npm run rag:ingest`.
  Needed after project/profile/timeline edits; there is no auto-reindex.
- Model retirement: if answers turn "busy", check the chain in
  `netlify/functions/rag-chat.mjs` against AI Studio for this project
  (embedding and generation separately), update defaults, eval with
  `node scripts/rag-eval.mjs` paced ≥13s. Never retry on 429.
- Quota: free tier; per-IP limit + global daily cap + answer cache +
  lexical fallback are the guards. A busy answer to a visitor is a failure.

## Admin / MFA recovery

- Lost TOTP: use the backup authenticator factor. Both lost: Supabase
  dashboard (owner GitHub sign-in) → Authentication → user → remove MFA
  factors, sign in with password, re-enrol two factors, confirm
  `is_admin()` AAL2 behaviour (migration 017) still passes.
- Password reset must not weaken MFA; after any reset, sign out everywhere
  and re-check admin + analytics + messages load.

## Incidents

- Site down / error screen: Netlify deploys → last Published; roll back to
  previous deploy; check function logs (track, rag-chat, contact-submit).
- Contact form failing: Turnstile key pair (fail-closed — see above; check logs for `captcha_not_configured`), `SUPABASE_SERVICE_ROLE_KEY`
  present (inserts are service-role only, migration 018), Resend domain.
- Analytics empty: `track` function logs; inserts are service-role only
  (migration 025) — anon inserts are rejected by design.
- Search Console panel empty: `GSC_OAUTH_*` refresh token expiry (above).

## Build minutes (minimize)

- Bulk changes into one PR/merge where possible; every merge and deploy
  preview is a ~2-minute build, mostly image-variant encoding.
- Docs/tests/migrations-only commits skip the build entirely
  (`scripts/netlify-ignore.mjs`, fail-safe: any deployed code builds).
- Generated image variants/slices are cached between builds by the local
  `cache-build-assets` plugin and reused only when the fingerprint of
  project image URLs + encoder settings is unchanged. Changing a project
  image in admin changes the fingerprint, so the next build re-encodes.
- Owner dashboard settings worth checking: disable branch deploys if
  unused, and keep deploy previews only if actually reviewed.

## Sentry
Org moatazzsite, project moatazz-site, uptime monitor on moatazz.site. Client errors mirror sanitised js_error reports via lightweight envelope (src/lib/sentry.mjs, no SDK); VITE_SENTRY_DSN overrides default public DSN.
