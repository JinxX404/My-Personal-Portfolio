-- 030: repair the live contact_submissions force-fields trigger.
--
-- Root cause (2026-12-19, issue #223 follow-up): the Netlify contact-submit
-- function passed Turnstile verification and then failed at the Supabase
-- insert with SQLSTATE 42703. Postgres logs showed:
--   record "new" has no field "is_read"
-- The live public.contact_submissions_force_server_fields() still assigned
-- new.is_read := false, but contact_submissions has no is_read column
-- (legacy read-tracking fields were dropped in 012; status replaced them).
-- Migration 026 targeted new.read instead of new.is_read and had not been
-- applied to the live database, so merging/deploying it did not fix inserts.
-- Resend was never reached: the alert is sent only after a successful insert.
--
-- This migration was applied to the live Supabase project on 2026-12-20.
-- It preserves the 028 backup/restore guard, forces the server-owned
-- fields (including internal_note := null from 021), and collapses the two
-- duplicate live triggers into one. Idempotent: safe to re-run.

begin;

create or replace function public.contact_submissions_force_server_fields()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
begin
  if public.is_backup_restore() then
    return new;
  end if;
  new.id := gen_random_uuid();
  new.status := 'new';
  new.internal_note := null;
  new.created_at := statement_timestamp();
  return new;
end;
$function$;

drop trigger if exists contact_force_server_fields
  on public.contact_submissions;
drop trigger if exists contact_submissions_force_server_fields
  on public.contact_submissions;
create trigger contact_submissions_force_server_fields
  before insert on public.contact_submissions
  for each row
  execute function public.contact_submissions_force_server_fields();

revoke execute on function public.contact_submissions_force_server_fields()
  from public, anon, authenticated;

commit;
