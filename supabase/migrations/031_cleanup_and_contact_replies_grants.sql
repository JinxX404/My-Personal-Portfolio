-- 031: drop orphan legacy contact trigger function, remove duplicate
-- analytics_events created_at index, and enforce contact_replies SELECT-only
-- grants for authenticated users.
--
-- Findings from live Supabase inspection on 2026-12-20 (issue #221):
-- 1. public.contact_force_server_fields() has 0 trigger references and
--    triggered Security Advisor function_search_path_mutable.
-- 2. public.analytics_events has two identical btree (created_at DESC)
--    indexes: analytics_events_created_at_idx (canonical from 015) and
--    analytics_events_created_at_desc_idx (duplicate).
-- 3. Migrations 023 and 028 grant SELECT only on public.contact_replies to
--    authenticated (all writes run via service_role in contact-reply.mjs).
--    The temporary live INSERT grant added during #221 troubleshooting is
--    removed here so live matches least-privilege repo migrations.
-- Idempotent: safe to re-run.

begin;

drop function if exists public.contact_force_server_fields();

drop index if exists public.analytics_events_created_at_desc_idx;

revoke all on table public.contact_replies from public, anon, authenticated;
grant select on table public.contact_replies to authenticated;

do $$
begin
  if not has_table_privilege('authenticated', 'public.contact_replies', 'SELECT') then
    raise exception 'authenticated SELECT on contact_replies missing';
  end if;
  if has_table_privilege('authenticated', 'public.contact_replies', 'INSERT') then
    raise exception 'authenticated must not INSERT contact_replies';
  end if;
  if has_table_privilege('authenticated', 'public.contact_replies', 'UPDATE') then
    raise exception 'authenticated must not UPDATE contact_replies';
  end if;
  if has_table_privilege('authenticated', 'public.contact_replies', 'DELETE') then
    raise exception 'authenticated must not DELETE contact_replies';
  end if;
  if has_table_privilege('authenticated', 'public.contact_replies', 'TRUNCATE') then
    raise exception 'authenticated must not TRUNCATE contact_replies';
  end if;
  if has_table_privilege('anon', 'public.contact_replies', 'SELECT') then
    raise exception 'anon must not SELECT contact_replies';
  end if;
  if has_table_privilege('anon', 'public.contact_replies', 'INSERT') then
    raise exception 'anon must not INSERT contact_replies';
  end if;
end $$;

commit;
