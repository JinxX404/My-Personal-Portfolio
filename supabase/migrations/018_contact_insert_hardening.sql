-- 018: contact_submissions inserts become service-role only (#126).
--
-- Before this, the INSERT policy was WITH CHECK (true) for anon and
-- authenticated, the text columns were unbounded, and a direct PostgREST
-- insert with the public anon key could bypass the contact-submit
-- function's origin check, rate limit, Turnstile check and email alert,
-- and could spoof status / created_at / id (e.g. status='archived' hides
-- a message from the inbox).
--
-- DEPLOY ORDER (important): set SUPABASE_SERVICE_ROLE_KEY in the Netlify
-- environment (Functions scope) and deploy the matching code first --
-- contact-submit now refuses to insert without the service key and the
-- browser no longer falls back to a direct insert. Applying this
-- migration before that would take the contact form offline.
-- Safe to run twice.

begin;

-- Caps mirror contact-submit.mjs (name 200, email 320, phone 50,
-- subject 200, message 5000). NOT VALID so pre-existing rows (including
-- any past spam) cannot block the migration; the checks still apply to
-- every new insert/update. Validate later once old rows are cleaned:
--   alter table public.contact_submissions
--     validate constraint contact_submissions_name_len; (etc.)
do $$
declare
  spec record;
begin
  for spec in
    select * from (values
      ('contact_submissions_name_len',
       'char_length(btrim(name)) between 1 and 200'),
      ('contact_submissions_email_len',
       'char_length(email) between 3 and 320 and email ~ ''^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'''),
      ('contact_submissions_phone_len',
       'phone is null or char_length(phone) <= 50'),
      ('contact_submissions_subject_len',
       'char_length(btrim(subject)) between 1 and 200'),
      ('contact_submissions_message_len',
       'char_length(btrim(message)) between 1 and 5000'),
      ('contact_submissions_status_check',
       'status is not null and status in (''new'', ''read'', ''archived'')')
    ) as t(conname, expr)
  loop
    if not exists (select 1 from pg_constraint where conname = spec.conname) then
      execute format(
        'alter table public.contact_submissions add constraint %I check (%s) not valid',
        spec.conname, spec.expr);
    end if;
  end loop;
end $$;

-- Server-forced fields, same pattern as analytics_events (015): no
-- chosen id, no backdated/future created_at, no pre-archived status.
create or replace function public.contact_submissions_force_server_fields()
returns trigger
language plpgsql
as $$
begin
  new.id := gen_random_uuid();
  new.created_at := now();
  new.status := 'new';
  return new;
end;
$$;

drop trigger if exists contact_submissions_force_server_fields
  on public.contact_submissions;
create trigger contact_submissions_force_server_fields
  before insert on public.contact_submissions
  for each row execute function public.contact_submissions_force_server_fields();

-- Service-role only inserts: the service role bypasses RLS, so dropping
-- the visitor INSERT policy leaves contact-submit as the only writer.
-- Admin select/update/delete policies from 006 stay as they are.
drop policy if exists "Anyone can submit contact form"
  on public.contact_submissions;
drop policy if exists "Allow all insert" on public.contact_submissions;

revoke insert on table public.contact_submissions from anon, authenticated;
revoke select, update, delete on table public.contact_submissions from anon;
-- Admins read/update/delete through their authenticated session.
grant select, update, delete on table public.contact_submissions to authenticated;

commit;
