-- 019_db_drift_capture.sql
-- Captures live-database drift found by the verification loop so a fresh
-- database built from migrations 001-021 can run the app, and so the live
-- project matches the repo. Idempotent: safe to run twice, and safe on the
-- live project (every statement is IF EXISTS / IF NOT EXISTS / OR REPLACE).
--
-- What drifted:
--   * public.update_updated_at_column() was used by 009's triggers but
--     defined in no migration (only supabase/schema.md) — 009 failed on a
--     fresh database. 009 now defines it too; this repeats the definition
--     for databases that applied a hand-fixed 009.
--   * projects.project_type / start_date / end_date exist live and are
--     written by the project editor, but no migration created them.
--   * projects / portfolio_settings had updated_at columns with no trigger,
--     so updated_at froze at insert time unless the app set it by hand.
--   * public.is_admin() EXECUTE was granted to anon in 006; live is
--     stricter (anon RPC answers 401). No anon policy calls is_admin()
--     (admin policies are TO authenticated), so revoking is safe.
--   * faqs / tech_stack were dropped live; 012/013 already capture that,
--     repeated here so the end state is stated in one place.
--
-- NOT captured: image/svg+xml stays allowed in the public project-images
-- bucket (admin-only uploads; removing it could break an owner SVG upload).
-- If another migration numbered 017 lands first, renumber this file.

begin;

create or replace function public.update_updated_at_column()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

alter table public.projects
  add column if not exists project_type text,
  add column if not exists start_date date,
  add column if not exists end_date date;

drop trigger if exists update_projects_updated_at on public.projects;
create trigger update_projects_updated_at
  before update on public.projects
  for each row execute function public.update_updated_at_column();

drop trigger if exists update_portfolio_settings_updated_at on public.portfolio_settings;
create trigger update_portfolio_settings_updated_at
  before update on public.portfolio_settings
  for each row execute function public.update_updated_at_column();

drop trigger if exists update_services_updated_at on public.services;
create trigger update_services_updated_at
  before update on public.services
  for each row execute function public.update_updated_at_column();

revoke execute on function public.is_admin() from anon;

drop table if exists public.faqs cascade;
drop table if exists public.tech_stack cascade;

commit;

-- Check after applying:
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'projects'
--    and column_name in ('project_type', 'start_date', 'end_date');  -- 3 rows
-- select tgname from pg_trigger where not tgisinternal
--    and tgname like 'update_%_updated_at';  -- projects, portfolio_settings, services
-- select has_function_privilege('anon', 'public.is_admin()', 'execute');  -- false
