-- 020_fresh_db_capture.sql (#146)
-- Capture objects the app requires but no migration created, so a fresh DB
-- built from 001-021 can run the app. Idempotent; safe on the live DB where
-- these already exist. Apply in the Supabase SQL Editor / CLI; do not run
-- from the app.
begin;
create or replace function public.update_updated_at_column()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;


-- Project editor always sends these three columns.
alter table public.projects add column if not exists project_type text;
alter table public.projects add column if not exists start_date date;
alter table public.projects add column if not exists end_date date;

-- updated_at maintenance (sitemap lastmod, JSON-LD dateModified, admin
-- recent activity). Skills/categories gain the column too.
alter table public.skills add column if not exists updated_at timestamptz not null default now();
alter table public.skill_categories add column if not exists updated_at timestamptz not null default now();

do $$
declare t text;
begin
  foreach t in array array['projects','portfolio_settings','skills','skill_categories','services'] loop
    execute format('drop trigger if exists update_%I_updated_at on public.%I', t, t);
    execute format('create trigger update_%I_updated_at before update on public.%I for each row execute function public.update_updated_at_column()', t, t);
  end loop;
  -- faqs was dropped live (drift); only wire it where it still exists.
  if to_regclass('public.faqs') is not null then
    execute 'drop trigger if exists update_faqs_updated_at on public.faqs';
    execute 'create trigger update_faqs_updated_at before update on public.faqs for each row execute function public.update_updated_at_column()';
  end if;
end $$;
commit;
