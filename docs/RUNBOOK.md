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

## Backup and restore

See the [restore procedure](RESTORE.md) for migration 028, a read-only preflight and the steps for a disposable recovery target.

Run the export manually each month and before database changes. The scheduled Netlify keepalive does not make backups. There is no backup cron in this repository.

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in a trusted shell for the intended project. Keep secrets out of shell history and logs.

```bash
npm run backup:export -- --list
npm run backup:export -- --no-upload
```

The first command lists the intended tables. The second writes a timestamped JSON file under `backups/`. To also upload a copy, omit `--no-upload` after checking that the `backups` bucket is private. Keep an encrypted copy outside the project. Verify row counts and resolve any missing tables or upload errors before relying on the export.

The export contains personal data. Never commit it. Back up Storage files, secrets and Auth configuration separately; this repo's migrations (001–033) rebuild the schema. Plan for Auth account recovery and map admin IDs before restoring dependent records. Rehearse the restore in an isolated project. Ordinary API inserts can replace IDs and timestamps through triggers, breaking reply links. Verify those links, historical timestamps, admin access, content visibility and file URLs before switching traffic.

## Uptime

Sentry monitors the home page every minute. The weekly `npm run uptime:check` also checks `/ar`, `/sitemap.xml` and `/llms.txt`. It exits 1 for an unexpected status or content type, a sitemap without a location, or a missing profile heading. A 200 HTML app shell at the sitemap URL fails this check. The script skips `/cv` and AI chat to avoid counting downloads or using model quota.

## Key rotation

Rotate in this order, redeploy, verify live, then revoke the old key:
1. `SUPABASE_SERVICE_ROLE_KEY` — Supabase dashboard → API. Also re-identifies
   /cv + analytics visitors if `CV_IDENTITY_SECRET` is unset.
2. `GEMINI_API_KEY` — Google AI Studio; test one EN + one AR chat question.
3. `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY` (+ site key pair together).
4. `GSC_OAUTH_*` — re-mint refresh token (OAuth Playground, scope
   `webmasters.readonly`); tokens die if unused ~6 months or revoked.
5. GA service account JSON — Google Cloud → IAM.

Review Netlify scopes against `.env.example`. Keep the service role, Gemini key and Search Console credentials in Production. Check the context of Resend and GA secrets separately. Use dedicated test credentials for previews that need them. Leave `ALLOW_PREVIEW_ORIGINS` unset in Production.

Alert names: code reads `ALERT_EMAIL_TO` / `ALERT_EMAIL_FROM` and accepts
the `ALERT_TO_EMAIL` / `ALERT_FROM_EMAIL` aliases. Turnstile is fail-closed:
without `TURNSTILE_SECRET_KEY` (Production, Functions scope) the contact
form answers 503 `captcha_not_configured` — check the pair after any env
scope tidy-up, and watch function logs for `captcha_not_configured` /
`captcha_hostname_mismatch`. Full env inventory incl. `ALLOW_PREVIEW_ORIGINS`
and `RAG_DAILY_QUESTION_CAP`: `.env.example`.

For missing alerts, first check whether the message reached the inbox. Confirm the Resend workspace owns the configured sender domain and key, then check its delivery logs and the domain's SPF and DKIM records. A key in Netlify alone cannot establish delivery. Check the Turnstile hostname list in Cloudflare separately. Run `npm audit` monthly and record any remediation in the dependency PR.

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

- In Supabase Auth URL Configuration set Site URL to `https://moatazz.site`. Allow `https://moatazz.site/reset-password` and the corresponding exact callback for any other approved login origin. The forgot-password page builds this URL from the current origin. Test against a staging account and check the final hostname, path and MFA challenge.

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
Check project `moatazz-site` in the `moatazzsite` organization. The browser forwards sanitized `js_error` reports through `src/lib/sentry.mjs`. Omit `VITE_SENTRY_DSN` to use the built-in project. A blank value disables forwarding. After deployment verify a real browser event in the correct environment. A successful uptime check only proves that the page responded.
