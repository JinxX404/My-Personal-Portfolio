-- 025: analytics_events inserts become service-role only.
--
-- Before this, migrations 015/016/022 kept a permissive INSERT policy
-- + GRANT INSERT for anon/authenticated. Anyone could extract the
-- public anon key from the bundle and POST batches directly to
-- PostgREST /rest/v1/analytics_events, bypassing the track function's
-- rate limits, bot checks and PII sanitisation: dashboard numbers
-- poisoned at will (fake leads/CV downloads/clicks) and unbounded row
-- growth against the free-tier DB quota.
--
-- Writers after this migration: netlify/functions/track.mjs and
-- netlify/functions/cv.mjs, both inserting with
-- SUPABASE_SERVICE_ROLE_KEY only (anon fallback removed in the same
-- PR). The service role bypasses RLS, so dropping the visitor INSERT
-- policy leaves those functions as the only writers. Admin
-- select/delete policies (015, is_admin AAL2) stay as they are.
--
-- DEPLOY ORDER (important): deploy the matching code first (track/cv
-- refuse to insert without the service key; SUPABASE_SERVICE_ROLE_KEY
-- is confirmed set in Netlify Production), then apply this migration.
-- Applying it before that deploy would silently drop analytics.
-- Safe to run twice.

begin;

drop policy if exists "Analytics events are insertable by visitors"
  on public.analytics_events;
drop policy if exists "Anyone can insert analytics events"
  on public.analytics_events;

revoke insert on table public.analytics_events from anon, authenticated;
revoke select, update, delete on table public.analytics_events from anon;
-- Admins read/delete through their authenticated session (RLS
-- is_admin policies still gate every row).
grant select, delete on table public.analytics_events to authenticated;

commit;
