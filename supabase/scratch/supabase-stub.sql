-- supabase-stub.sql
-- Minimal, faithful stand-in for the parts of a Supabase project that
-- migrations 001-021 assume already exist, so they can be replayed on a
-- plain scratch Postgres (#142/#146 fresh-database proof).
--
-- What Supabase provides before any user migration runs, replicated here:
--   * roles anon / authenticated / service_role (service_role bypasses RLS)
--   * auth schema: auth.users, auth.mfa_factors, auth.uid()/jwt()/role()
--     reading the request.jwt.* settings PostgREST sets per request
--   * storage schema: storage.buckets / storage.objects with RLS enabled
--   * default privileges in public: new tables/functions/sequences are
--     granted to anon/authenticated/service_role (migrations 001-005 rely
--     on this -- they create tables with RLS policies but no GRANTs, so
--     without default privileges anon could not read published rows at all)
--
-- NOT replicated (not needed by 001-021): realtime, vault, graphql,
-- extensions schema contents, storage API triggers, auth triggers.

-- Roles -----------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;

-- Schemas ---------------------------------------------------------------
create schema if not exists auth;
create schema if not exists storage;
create schema if not exists extensions;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema storage to anon, authenticated, service_role;
grant usage on schema extensions to anon, authenticated, service_role;

-- Default privileges (the Supabase public-schema defaults) ---------------
alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on functions to anon, authenticated, service_role;

-- auth ------------------------------------------------------------------
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_app_meta_data jsonb not null default '{}'::jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  friendly_name text,
  factor_type text not null default 'totp',
  status text not null default 'unverified',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Same definitions Supabase ships (settings-based, stable).
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb,
    '{}'::jsonb
  );
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.role', true), '')::text;
$$;

grant execute on function auth.uid(), auth.jwt(), auth.role()
  to anon, authenticated, service_role;
-- Callers must NOT read auth.mfa_factors directly (017 relies on the
-- security-definer owner being able to); no grants on auth tables.

-- storage ---------------------------------------------------------------
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  owner uuid,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_accessed_at timestamptz not null default now()
);

alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;

-- Supabase grants table privileges on storage.* to the API roles;
-- RLS policies (created by the migrations) do the restricting.
grant all on table storage.buckets, storage.objects
  to anon, authenticated, service_role;
