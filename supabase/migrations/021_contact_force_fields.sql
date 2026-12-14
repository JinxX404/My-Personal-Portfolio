-- 021_contact_force_fields.sql (#150)
-- Supersedes the trigger from 018_contact_insert_hardening.sql (same
-- function, now admin-aware so admins can still edit status/created_at).
-- Direct anon contact inserts could spoof status/created_at/id (archived =
-- hidden from inbox). Force server fields for non-admin inserts, like
-- analytics 015/016. Idempotent. Apply in SQL Editor/CLI, not from app.
begin;
alter table public.contact_submissions
  drop constraint if exists contact_submissions_status_check;
alter table public.contact_submissions
  add constraint contact_submissions_status_check
  check (status is not null and status in ('new','read','archived')) not valid;
create or replace function public.contact_submissions_force_server_fields()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' or not public.is_admin() then
    new.id := gen_random_uuid();
    new.created_at := now();
    new.status := 'new';
  end if;
  return new;
end; $$;
drop trigger if exists contact_force_server_fields on public.contact_submissions;
-- Dedupe with 018: one trigger only (this admin-aware version wins).
drop trigger if exists contact_submissions_force_server_fields on public.contact_submissions;
create trigger contact_force_server_fields
  before insert on public.contact_submissions
  for each row execute function public.contact_submissions_force_server_fields();
commit;
