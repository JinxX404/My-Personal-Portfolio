-- 016: tighten direct anon inserts into analytics_events and make
-- migration 015's constraints re-runnable.
--
-- The track function sanitizes everything, but the anon INSERT policy
-- is reachable directly with the public anon key. This policy mirrors
-- the function's invariants so a direct insert cannot store admin
-- paths, arbitrary jsonb keys, PII-shaped ids, or non-http referrers.
-- Volume is still bounded only by RLS + caps until inserts move to the
-- service role (revoke anon INSERT once SUPABASE_SERVICE_ROLE_KEY is
-- confirmed set in Netlify).

drop policy if exists "Anyone can insert analytics events" on public.analytics_events;
drop policy if exists "Analytics events are insertable by visitors" on public.analytics_events;

create policy "Analytics events are insertable by visitors"
  on public.analytics_events
  for insert
  to anon, authenticated
  with check (
    event_type in ('page_view', 'click', 'custom')
    and char_length(path) between 1 and 300
    and path like '/%'
    and path !~* '^/(ar/)?(admin|login|forgot-password|admin-dashboard|projects-manager|project-manager|messages-manager|skills-manager|services-manager|settings-manager)(/|$)'
    and path !~* '%(61|6c|66)'
    and path !~ '[@[:space:]]'
    and char_length(coalesce(event_name, '')) <= 64
    and coalesce(event_name, '') ~ '^[A-Za-z0-9_]*$'
    and coalesce(lang, 'en') in ('en', 'ar')
    and char_length(coalesce(visitor_id, '')) <= 64
    and coalesce(visitor_id, '') !~ '[@+[:space:]]'
    and char_length(coalesce(session_id, '')) <= 64
    and coalesce(session_id, '') !~ '[@+[:space:]]'
    and char_length(coalesce(referrer, '')) <= 300
    and (coalesce(referrer, '') = '' or referrer ~* '^https?://' or referrer like '/%')
    and coalesce(referrer, '') !~ '[0-9]{10,}'
    and coalesce(visitor_id, '') !~ '^[0-9-]{9,}$'
    and coalesce(session_id, '') !~ '^[0-9-]{9,}$'
    and jsonb_typeof(coalesce(utm, '{}'::jsonb)) = 'object'
    and jsonb_typeof(coalesce(device, '{}'::jsonb)) = 'object'
    and jsonb_typeof(coalesce(element, '{}'::jsonb)) = 'object'
    and jsonb_typeof(coalesce(meta, '{}'::jsonb)) = 'object'
    and not exists (
      select 1 from jsonb_object_keys(coalesce(utm, '{}'::jsonb)) as k
      where k not in ('utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content')
    )
    and not exists (
      select 1 from jsonb_object_keys(coalesce(device, '{}'::jsonb)) as k
      where k not in ('type', 'browser', 'os', 'screen', 'country', 'country_name', 'region', 'city')
    )
    and not exists (
      select 1 from jsonb_object_keys(coalesce(element, '{}'::jsonb)) as k
      where k not in ('tag', 'text', 'href', 'section')
    )
    and not exists (
      select 1 from jsonb_object_keys(coalesce(meta, '{}'::jsonb)) as k
      where k not in ('title', 'method', 'language', 'network', 'location',
        'link_type', 'file_name', 'view_id', 'project_id', 'event_id',
        'is_new_visitor', 'scroll_pct', 'engagement_ms', 'client_ts')
    )
  );

-- Re-runnable versions of 015's constraints (ADD CONSTRAINT has no
-- IF NOT EXISTS; guard with a catalog check).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'analytics_events_jsonb_size') then
    alter table public.analytics_events
      add constraint analytics_events_jsonb_size check (
        pg_column_size(utm) <= 1024 and pg_column_size(device) <= 1024
        and pg_column_size(element) <= 1024 and pg_column_size(meta) <= 1024);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'analytics_events_referrer_len') then
    alter table public.analytics_events
      add constraint analytics_events_referrer_len check (char_length(referrer) <= 300);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'analytics_events_lang_len') then
    alter table public.analytics_events
      add constraint analytics_events_lang_len check (char_length(lang) <= 10);
  end if;
end $$;
