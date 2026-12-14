-- smoke-tests.sql -- RLS / trigger behaviour checks after replaying
-- 001-021 on the stubbed scratch DB. Run as superuser; each check raises
-- on failure, so ON_ERROR_STOP=1 makes the whole file pass/fail.
-- Identity is simulated the way PostgREST does it: SET ROLE + the
-- request.jwt.* settings auth.uid()/jwt()/role() read.


-- Seed (as superuser, bypassing RLS): admin with verified MFA factor,
-- plain authenticated user, one published + one draft project.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'admin@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'user@example.test')
on conflict (id) do nothing;
insert into public.admin_users (user_id)
  values ('11111111-1111-1111-1111-111111111111')
  on conflict (user_id) do nothing;
insert into auth.mfa_factors (user_id, status)
  select '11111111-1111-1111-1111-111111111111', 'verified'
  where not exists (select 1 from auth.mfa_factors
                    where user_id = '11111111-1111-1111-1111-111111111111');
insert into public.projects (title, description, category, publishing_status, visibility)
  values ('Published', 'd', 'c', 'published', 'public'),
         ('Draft', 'd', 'c', 'draft', 'public');

-- 1. anon sees only the published project.
begin;
set local role anon;
select set_config('request.jwt.claim.role', 'anon', true);
do $$
declare n int;
begin
  select count(*) into n from public.projects;
  if n <> 1 then raise exception 'anon project count %, want 1', n; end if;
end $$;
commit;

-- 2. anon cannot insert a project (RLS), cannot insert contact rows
--    (018 revoked), can insert analytics, cannot read analytics.
begin;
set local role anon;
select set_config('request.jwt.claim.role', 'anon', true);
do $$
begin
  begin
    insert into public.projects (title, description, category)
      values ('x', 'd', 'c');
    raise exception 'anon project insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.contact_submissions (name, email, subject, message)
      values ('n', 'a@b.co', 's', 'm');
    raise exception 'anon contact insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  -- lang must be en/ar per 016 (the track function always sets it;
  -- the column default '' is rejected for direct anon inserts).
  insert into public.analytics_events (event_type, path, lang, visitor_id, session_id)
    values ('page_view', '/', 'en', 'visitor-1', 'session-1');
  begin
    perform 1 from public.analytics_events;
    raise exception 'anon analytics select unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  -- No public SELECT policy on storage.objects after 014: listing is empty.
  if (select count(*) from storage.objects) <> 0 then
    raise exception 'anon can list storage.objects';
  end if;
end $$;
commit;

-- 3. Admin at AAL1 with a verified factor: is_admin() false (017),
--    cannot read contact submissions, cannot upload to storage.
begin;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub',
                  '11111111-1111-1111-1111-111111111111', true);
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1"}',
  true);
do $$
begin
  if public.is_admin() then
    raise exception 'AAL1 admin with verified factor passed is_admin()';
  end if;
  if (select count(*) from public.contact_submissions) <> 0 then
    raise exception 'AAL1 admin read contact submissions';
  end if;
  begin
    insert into storage.objects (bucket_id, name)
      values ('project-images', 'x/aal1.png');
    raise exception 'AAL1 storage insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 4. Same admin at AAL2: is_admin() true, storage upload allowed,
--    sees both projects.
begin;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub',
                  '11111111-1111-1111-1111-111111111111', true);
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}',
  true);
do $$
declare n int;
begin
  if not public.is_admin() then
    raise exception 'AAL2 admin failed is_admin()';
  end if;
  select count(*) into n from public.projects;
  if n <> 2 then raise exception 'admin project count %, want 2', n; end if;
  insert into storage.objects (bucket_id, name)
    values ('project-images', 'x/aal2.png');
end $$;
commit;

-- 5. Authenticated non-admin: not admin, project insert denied.
begin;
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub',
                  '22222222-2222-2222-2222-222222222222', true);
select set_config('request.jwt.claims',
  '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal2"}',
  true);
do $$
begin
  if public.is_admin() then raise exception 'non-admin passed is_admin()'; end if;
  begin
    insert into public.projects (title, description, category)
      values ('x', 'd', 'c');
    raise exception 'non-admin project insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 6. service_role contact insert: 021 trigger forces status/id/date.
begin;
set local role service_role;
select set_config('request.jwt.claim.role', 'service_role', true);
do $$
declare r record;
begin
  insert into public.contact_submissions
    (id, name, email, subject, message, status, created_at)
  values ('33333333-3333-3333-3333-333333333333', 'n', 'a@b.co', 's', 'm',
          'archived', '2000-01-01')
  returning * into r;
  if r.status <> 'new' then
    raise exception 'contact status %, want new', r.status;
  end if;
  if r.id = '33333333-3333-3333-3333-333333333333' then
    raise exception 'contact id was not server-forced';
  end if;
  if r.created_at < now() - interval '1 minute' then
    raise exception 'contact created_at was not server-forced';
  end if;
end $$;
commit;

-- 7. End-state inventory.
select 'tables: ' || string_agg(tablename, ', ' order by tablename)
  from pg_tables where schemaname = 'public';
select 'buckets: ' || string_agg(
         id || ' public=' || public || ' mime=' ||
         array_to_string(allowed_mime_types, '|'), '; ' order by id)
  from storage.buckets;
select 'policies: ' || count(*) from pg_policies
  where schemaname in ('public', 'storage');
select 'anon is_admin execute: ' ||
       has_function_privilege('anon', 'public.is_admin()', 'execute');
select 'publishing_status constraint: ' || count(*) from pg_constraint
  where conname = 'projects_publishing_status_valid';
select 'triggers: ' || string_agg(tgname, ', ' order by tgname)
  from pg_trigger where not tgisinternal;
select 'anon grants on projects: ' || string_agg(privilege_type, ',' order by privilege_type)
  from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'projects' and grantee = 'anon';
select 'SMOKE TESTS PASSED';
