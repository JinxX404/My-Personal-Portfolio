-- 014_supabase_hygiene.sql
-- Supabase advisor warnings and storage listing (issue #44).
-- Run it in the Supabase SQL editor after this change is merged.
-- Safe to run twice (IF EXISTS / IF NOT EXISTS).
--
-- What it does:
--   1. Index on skills.category_id (advisor: unindexed foreign key).
--   2. auth_rls_initplan on admin_users: the policy and public.is_admin()
--      call auth.uid() once per row; wrapping it in (select auth.uid())
--      evaluates it once. Behaviour is unchanged.
--   3. Storage listing: drops the public SELECT policies on storage.objects
--      for project-images and portfolio-assets. Both buckets are public, so
--      files still load from their public URLs (public buckets bypass RLS
--      for reads), and the app never calls the storage list API — it only
--      uploads and builds public URLs (src/services/storageService.js).
--      Dropping these policies stops the anon key enumerating bucket
--      contents, including draft uploads that were never attached to a
--      project.
--
-- Deliberately NOT changed here:
--   * "Duplicate permissive SELECT policies" on projects and services.
--     Migrations 006 and 009 already replaced the old any-authenticated
--     policies with one public policy (published rows) plus one admin
--     policy (is_admin()). The remaining overlap — the public policy has
--     no TO clause, so it also applies to authenticated users — is
--     intentional: a signed-in admin browsing the public site must still
--     see published rows. Recorded as accepted.
--   * Leaked password protection and admin MFA are Auth dashboard
--     settings, not SQL: turn on leaked password protection in
--     Authentication > Policies, and enrol TOTP MFA for the admin account
--     in Authentication > Users. See README "Supabase hygiene".
--   * Deleting unreferenced storage files needs the owner's approval and
--     the live file list. Run scripts/storage-audit.mjs (dry run by
--     default) and delete only what it lists as unreferenced.

begin;

-- 1. Unindexed foreign key.
create index if not exists idx_skills_category_id on public.skills (category_id);

-- 2. auth_rls_initplan: evaluate auth.uid() once, not once per row.
drop policy if exists "Users can read own admin membership" on public.admin_users;
create policy "Users can read own admin membership"
  on public.admin_users
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (select auth.uid()) is not null
    and (
      exists (
        select 1
        from public.admin_users
        where user_id = (select auth.uid())
      )
      or coalesce(auth.jwt() -> 'app_metadata' ->> 'is_admin', '') = 'true'
    );
$$;

-- 3. Stop anonymous listing of the public buckets. Direct file URLs keep
-- working: public buckets do not check RLS for reads.
drop policy if exists "Public can view project images" on storage.objects;
drop policy if exists "Public can view portfolio assets" on storage.objects;

commit;
