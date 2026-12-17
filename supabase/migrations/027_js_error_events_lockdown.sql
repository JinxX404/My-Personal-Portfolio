-- 027: lock down the live-drift table public.js_error_events.
--
-- The table exists in production but no migration creates it and no code
-- reads/writes it (JS errors ride analytics_events since 022). Live anon
-- probes (2026-12-18 audit) found REST select returning 200 and GraphQL
-- exposing insert/update/delete mutations for it — unknown dashboard-era
-- grants/policies on an unowned table whose message/stack/session_id
-- columns are exactly where PII would land.
--
-- Generic lockdown, safe whether or not the table exists (fresh DBs
-- never create it): drop every policy on it, enable RLS, revoke all
-- privileges from anon/authenticated/public, keep service_role access
-- for a future deliberate adoption or a manual drop. Nothing in the app
-- uses this table, so this cannot break a code path. Idempotent.
-- APPLY NEEDED: run in the Supabase SQL Editor after merge; merging
-- this file alone changes nothing live. Verify afterwards that anon
-- REST select on js_error_events is 401 and GraphQL no longer lists
-- its mutations.

begin;

do $$
declare
  pol record;
begin
  if to_regclass('public.js_error_events') is null then
    raise notice 'js_error_events does not exist; nothing to lock down';
    return;
  end if;

  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'js_error_events'
  loop
    execute format('drop policy if exists %I on public.js_error_events', pol.policyname);
  end loop;

  execute 'alter table public.js_error_events enable row level security';
  execute 'revoke all on table public.js_error_events from anon, authenticated, public';
  execute 'grant all on table public.js_error_events to service_role';
end $$;

commit;
