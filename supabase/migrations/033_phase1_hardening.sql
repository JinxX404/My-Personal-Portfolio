-- 033: Phase-1 hardening (analytics KPI forgery/global cap, RAG hard
-- cap, contact contract, admin DB checks).
--
-- Renumbered from the Phase-1 working copy's 026: main already has
-- 026-032. Checked against 032 (contact validation alignment): the
-- contact lengths below are identical to 032 (name 2-100, email
-- <=254, phone <=30, subject 1-200, message 10-5000); only the email
-- shape is stricter here, mirroring netlify/lib/contactValidation.mjs
-- (no consecutive dots, label rules, final label >= 2 letters), so
-- re-adding those constraints supersedes 032's looser email check
-- without changing any length PR #231 aligned.
--
-- DEPLOY ORDER (important): apply this migration BEFORE or WITH the
-- matching code deploy. rag-chat fails closed without
-- reserve_rag_question (uncached questions answer "busy"), and the
-- contact checks below match the form/server limits exactly.
-- Safe to run twice.

begin;

-- ------------------------------------------------------------------
-- Contact contract: name 2-100, email <=254 + strict shape,
-- subject <=200, message 10-5000, phone <=30 (code points =
-- char_length). Mirrors netlify/lib/contactValidation.mjs.
-- NOT VALID so pre-existing rows cannot block the migration; every
-- new insert/update is still checked.
alter table public.contact_submissions
  drop constraint if exists contact_submissions_name_len,
  drop constraint if exists contact_submissions_email_len,
  drop constraint if exists contact_submissions_phone_len,
  drop constraint if exists contact_submissions_subject_len,
  drop constraint if exists contact_submissions_message_len;
alter table public.contact_submissions
  add constraint contact_submissions_name_len
    check (char_length(btrim(name)) between 2 and 100) not valid,
  add constraint contact_submissions_email_len
    check (
      char_length(email) <= 254
      and email ~ '^[A-Za-z0-9.!#$%&''*+\-/=?^_`{|}~]+@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$'
      and email not like '%..%'
    ) not valid,
  add constraint contact_submissions_phone_len
    check (phone is null or char_length(phone) <= 30) not valid,
  add constraint contact_submissions_subject_len
    check (char_length(btrim(subject)) between 1 and 200) not valid,
  add constraint contact_submissions_message_len
    check (char_length(btrim(message)) between 10 and 5000) not valid;

-- ------------------------------------------------------------------
-- Analytics: event-name allowlist at the DB too. Client events come
-- through track.mjs (same list); generate_lead/cv_download are
-- server-written only (contact-submit / cv function).
alter table public.analytics_events
  drop constraint if exists analytics_events_event_name_allowlist;
alter table public.analytics_events
  add constraint analytics_events_event_name_allowlist
    check (event_name in (
      'page_view', 'click', 'form_start', 'form_field_interaction',
      'form_submit_attempt', 'form_validation_failed',
      'form_submit_failed', 'rag_question', 'contact_click',
      'social_click', 'project_link_click', 'scroll_depth',
      'page_engagement', 'js_error', 'generate_lead', 'cv_download'
    )) not valid;

-- Global daily ceiling, atomic across function instances: count
-- today's rows and insert under an advisory lock so concurrent
-- batches cannot overshoot the cap. Returns rows inserted.
create or replace function public.insert_analytics_events_capped(
  rows jsonb, daily_cap int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  used int;
  allowed int;
  inserted int;
begin
  perform pg_advisory_xact_lock(hashtext('analytics_daily_cap'));
  select count(*) into used
    from public.analytics_events
   where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  allowed := greatest(coalesce(daily_cap, 0) - used, 0);
  if allowed = 0 then
    return 0;
  end if;
  insert into public.analytics_events
    (event_type, event_name, path, lang, session_id, visitor_id,
     referrer, utm, device, element, meta)
  select event_type, event_name, path, lang, session_id, visitor_id,
         referrer, utm, device, element, meta
    from jsonb_to_recordset(rows) as r(
      event_type text, event_name text, path text, lang text,
      session_id text, visitor_id text, referrer text,
      utm jsonb, device jsonb, element jsonb, meta jsonb)
   limit allowed;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
revoke all on function public.insert_analytics_events_capped(jsonb, int)
  from public, anon, authenticated;
grant execute on function public.insert_analytics_events_capped(jsonb, int)
  to service_role;

-- ------------------------------------------------------------------
-- RAG hard cap: reserve a slot (insert the question log row) under
-- an advisory lock before any Gemini call. Returns the row id, or
-- null when today's cap is reached. daily_cap 0 = unlimited.
create or replace function public.reserve_rag_question(
  question_text text, question_lang text, daily_cap int)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  used int;
  new_id bigint;
begin
  perform pg_advisory_xact_lock(hashtext('rag_daily_cap'));
  if coalesce(daily_cap, 0) > 0 then
    select count(*) into used
      from public.rag_questions
     where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
    if used >= daily_cap then
      return null;
    end if;
  end if;
  insert into public.rag_questions (question, lang, answered)
  values (left(coalesce(question_text, ''), 500),
          case when question_lang = 'ar' then 'ar' else 'en' end,
          false)
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.reserve_rag_question(text, text, int)
  from public, anon, authenticated;
grant execute on function public.reserve_rag_question(text, text, int)
  to service_role;

alter table public.rag_questions
  drop constraint if exists rag_questions_lang_check,
  drop constraint if exists rag_questions_question_len;
alter table public.rag_questions
  add constraint rag_questions_lang_check
    check (lang in ('en', 'ar')) not valid,
  add constraint rag_questions_question_len
    check (char_length(question) <= 500) not valid;

-- ------------------------------------------------------------------
-- Admin DB checks: the CMS validation (src/lib/validation.js) was
-- client-only, so a direct authenticated PostgREST write could store
-- shapes the public site never expects. NOT VALID: new/updated rows
-- are checked, existing rows cannot block the migration.
alter table public.projects
  drop constraint if exists projects_title_len,
  drop constraint if exists projects_description_len,
  drop constraint if exists projects_category_len,
  drop constraint if exists projects_client_len,
  drop constraint if exists projects_role_len,
  drop constraint if exists projects_meta_len,
  drop constraint if exists projects_visibility_check,
  drop constraint if exists projects_home_placement_check,
  drop constraint if exists projects_urls_check;
alter table public.projects
  add constraint projects_title_len
    check (char_length(btrim(title)) between 3 and 200) not valid,
  add constraint projects_description_len
    check (description is null or char_length(description) <= 2000) not valid,
  add constraint projects_category_len
    check (category is null or char_length(category) <= 50) not valid,
  add constraint projects_client_len
    check (client is null or char_length(client) <= 100) not valid,
  add constraint projects_role_len
    check ((role is null or char_length(role) <= 120)
       and (role_ar is null or char_length(role_ar) <= 120)) not valid,
  add constraint projects_meta_len
    check ((meta_title is null or char_length(meta_title) <= 70)
       and (meta_title_ar is null or char_length(meta_title_ar) <= 70)
       and (meta_description is null or char_length(meta_description) <= 160)
       and (meta_description_ar is null or char_length(meta_description_ar) <= 160)) not valid,
  add constraint projects_visibility_check
    check (visibility in ('public', 'private', 'password')) not valid,
  add constraint projects_home_placement_check
    check (home_placement is null or home_placement in ('', 'list', 'strip')) not valid,
  add constraint projects_urls_check
    check ((demo_url is null or demo_url = '' or demo_url ~ '^https?://')
       and (repository_url is null or repository_url = '' or repository_url ~ '^https?://')) not valid;

alter table public.skills
  drop constraint if exists skills_name_len,
  drop constraint if exists skills_level_range;
alter table public.skills
  add constraint skills_name_len
    check (char_length(btrim(name)) between 1 and 80) not valid,
  add constraint skills_level_range
    check (level is null or level between 0 and 100) not valid;

alter table public.skill_categories
  drop constraint if exists skill_categories_title_len;
alter table public.skill_categories
  add constraint skill_categories_title_len
    check (char_length(btrim(title)) between 1 and 80) not valid;

alter table public.portfolio_settings
  drop constraint if exists portfolio_settings_jsonb_size;
alter table public.portfolio_settings
  add constraint portfolio_settings_jsonb_size
    check (
      pg_column_size(profile) <= 262144
      and pg_column_size(social_links) <= 262144
      and pg_column_size(site_settings) <= 262144
      and pg_column_size(seo_settings) <= 262144
      and pg_column_size(career_data) <= 262144
    ) not valid;

commit;
