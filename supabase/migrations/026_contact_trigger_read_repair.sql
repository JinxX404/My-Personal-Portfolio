-- 026_contact_trigger_read_repair.sql
-- Root cause: live contact insert fails 400 / 42703
--   record "new" has no field "read"
-- contact_submissions has no `read`/`is_read` column (live columns:
-- id,name,email,phone,subject,message,status,created_at,internal_note);
-- read state is status in ('new','read','replied','archived').
-- No repo migration references new.read, so a dashboard-created trigger
-- function (live drift) still references the retired boolean column.
-- This migration repairs ANY trigger function on contact_submissions
-- whose body references new.read, mapping it to status, then re-asserts
-- the 021 force-server-fields trigger. Idempotent. Apply in SQL Editor.
begin;

do $$
declare
  fn record;
  def text;
begin
  for fn in
    select distinct p.oid, p.proname
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public'
      and c.relname = 'contact_submissions'
      and not t.tgisinternal
      and p.prosrc ~* '\mnew\.read\M'
  loop
    def := pg_get_functiondef(fn.oid);
    -- Assignments first: new.read := false -> status 'new', true -> 'read'
    def := regexp_replace(def, '\mnew\.read\s*:=\s*false', 'new.status := ''new''', 'gi');
    def := regexp_replace(def, '\mnew\.read\s*:=\s*true', 'new.status := ''read''', 'gi');
    def := regexp_replace(def, '\mnew\.read\s*=\s*false', 'new.status = ''new''', 'gi');
    def := regexp_replace(def, '\mnew\.read\s*=\s*true', 'new.status = ''read''', 'gi');
    -- Any remaining reads of the boolean become a status comparison.
    def := regexp_replace(def, '\mnew\.read\M', '(new.status = ''read'')', 'gi');
    execute def;
    raise notice 'repaired trigger function %', fn.proname;
  end loop;
end $$;

-- Re-assert canonical insert guard (021): status forced to 'new'.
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
drop trigger if exists contact_submissions_force_server_fields on public.contact_submissions;
create trigger contact_force_server_fields
  before insert on public.contact_submissions
  for each row execute function public.contact_submissions_force_server_fields();

commit;
