-- 022: allow JS error reports (#141) through the analytics insert
-- policy. Error reports ride the own collector as custom js_error
-- events in analytics_events (no new table, no third-party service);
-- their detail lives in meta as error_kind / error_message /
-- error_stack / error_source / error_line / error_col, sanitised and
-- truncated by the collector and again by the track function.
--
-- The track function inserts with the service role key when it is
-- set (bypassing RLS), but its anon-key fallback is bound by this
-- policy: without these keys an anon-fallback batch containing a
-- js_error row would be rejected whole. 'field'/'outcome' are added
-- at the same time — track.mjs has allowed them since the contact
-- funnel work, but the policy list was never updated, so the same
-- whole-batch rejection already applied to those events on the anon
-- path. The excluded-path list also gains reset-password to match
-- the track function. Everything else is migration 016 verbatim.
--
-- Apply before (or with) deploying the #141 code. Re-runnable.

drop policy if exists "Analytics events are insertable by visitors" on public.analytics_events;

create policy "Analytics events are insertable by visitors"
  on public.analytics_events
  for insert
  to anon, authenticated
  with check (
    event_type in ('page_view', 'click', 'custom')
    and char_length(path) between 1 and 300
    and path like '/%'
    and path !~* '^/(ar/)?(admin|login|forgot-password|reset-password|admin-dashboard|projects-manager|project-manager|messages-manager|skills-manager|services-manager|settings-manager)(/|$)'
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
        'link_type', 'field', 'outcome', 'file_name', 'view_id', 'project_id',
        'event_id', 'is_new_visitor', 'scroll_pct', 'engagement_ms',
        'client_ts', 'error_kind', 'error_message', 'error_stack',
        'error_source', 'error_line', 'error_col')
    )
  );
