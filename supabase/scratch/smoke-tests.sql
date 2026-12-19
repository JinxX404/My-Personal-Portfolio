-- smoke-tests.sql -- RLS / trigger behaviour checks after replaying
-- 001-028 on the stubbed scratch DB. Run as superuser; each check raises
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
insert into storage.objects (bucket_id, name) values
  ('project-images', 'audit/project.png'),
  ('portfolio-assets', 'audit/cv.pdf'),
  ('backups', 'audit/private.json');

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

-- 2. anon cannot write app tables or read analytics/storage rows.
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
  begin
    insert into public.analytics_events (event_type, path, lang, visitor_id, session_id)
      values ('page_view', '/', 'en', 'visitor-1', 'session-1');
    raise exception 'anon analytics insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.analytics_events;
    raise exception 'anon analytics select unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  -- Content files have no anon SELECT policy; backups have no Storage policy.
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
  if (select count(*) from storage.objects where name like 'audit/%') <> 0 then
    raise exception 'AAL1 admin read storage objects';
  end if;
  begin
    insert into storage.objects (bucket_id, name)
      values ('project-images', 'x/aal1.png');
    raise exception 'AAL1 storage insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 4. Same admin at AAL2: is_admin() true, storage select/upload allowed,
--    sees both projects and cannot read the private backups bucket.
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
  if (select count(*) from storage.objects
      where name like 'audit/%' and bucket_id in ('project-images', 'portfolio-assets')) <> 2 then
    raise exception 'AAL2 admin cannot read both content buckets';
  end if;
  if (select count(*) from storage.objects where bucket_id = 'backups') <> 0 then
    raise exception 'AAL2 admin can read private backups objects';
  end if;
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
  if (select count(*) from storage.objects where name like 'audit/%') <> 0 then
    raise exception 'authenticated non-admin read storage objects';
  end if;
  begin
    insert into public.projects (title, description, category)
      values ('x', 'd', 'c');
    raise exception 'non-admin project insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 6. service_role restore preserves IDs, timestamps, statuses and FKs.
begin;
set local role service_role;
select set_config('request.jwt.claim.role', 'service_role', true);
do $$
declare
  r record;
  next_question_id bigint;
begin
  insert into public.contact_submissions (id, name, email, subject, message, status, created_at)
  values ('33333333-3333-3333-3333-333333333333', 'n', 'a@b.co', 's', 'm', 'archived', '2000-01-01T01:02:03Z')
  returning * into r;
  if r.status <> 'new' or r.id = '33333333-3333-3333-3333-333333333333' or r.created_at <> now() then
    raise exception 'ordinary service insert bypassed forced fields';
  end if;
  perform set_config('request.headers', '{"x-portfolio-restore":"1"}', true);
  if not public.is_backup_restore() then raise exception 'restore preflight failed'; end if;
  insert into public.analytics_events
    (id, created_at, event_type, path, lang, visitor_id, session_id)
  values
    ('44444444-4444-4444-4444-444444444444', '2020-01-02T03:04:05Z',
     'page_view', '/', 'en', 'visitor-backup', 'session-backup')
  returning * into r;
  if r.id <> '44444444-4444-4444-4444-444444444444'
      or r.created_at <> '2020-01-02T03:04:05Z'::timestamptz then
    raise exception 'analytics restore changed the id or created_at';
  end if;

  insert into public.contact_submissions
    (id, name, email, subject, message, status, created_at)
  values ('33333333-3333-3333-3333-333333333333', 'n', 'a@b.co', 's', 'm',
          'replied', '2000-01-01T01:02:03Z')
  returning * into r;
  if r.status <> 'replied'
      or r.id <> '33333333-3333-3333-3333-333333333333'
      or r.created_at <> '2000-01-01T01:02:03Z'::timestamptz then
    raise exception 'contact restore changed the id, timestamp, or status';
  end if;

  insert into public.contact_replies (message_id, subject, body, sent_to)
    values (r.id, 'Restored reply', 'Reply body', 'a@b.co');

  insert into public.rag_questions (id, question, created_at)
    values (424242, 'restored question', '2021-02-03T04:05:06Z');
  if not exists (select 1 from public.rag_questions
                 where id = 424242 and created_at = '2021-02-03T04:05:06Z'::timestamptz) then
    raise exception 'rag_questions identity restore changed the id or created_at';
  end if;
  perform public.reset_backup_restore_identity_sequences();
  insert into public.rag_questions (question) values ('generated after restore') returning id into next_question_id;
  if next_question_id <= 424242 then
    raise exception 'rag_questions identity sequence did not advance after restore';
  end if;
end $$;
commit;

-- 7. Private bucket and exact grants: no TRUNCATE/REFERENCES/TRIGGER for
--    untrusted roles, and anon has no table write path.
do $$
declare t text;
begin
  if not exists (select 1 from storage.buckets
                 where id = 'backups' and public = false
                   and allowed_mime_types = array['application/json']) then
    raise exception 'backups bucket must be private and JSON-only';
  end if;
  for t in select unnest(array[
    'projects', 'skill_categories', 'skills', 'portfolio_settings', 'services',
    'admin_users', 'contact_submissions', 'contact_replies', 'analytics_events',
    'rag_chunks', 'rag_questions'
  ]) loop
    if has_table_privilege('anon', 'public.' || t, 'TRUNCATE')
       or has_table_privilege('anon', 'public.' || t, 'REFERENCES')
       or has_table_privilege('anon', 'public.' || t, 'TRIGGER')
       or has_table_privilege('authenticated', 'public.' || t, 'TRUNCATE')
       or has_table_privilege('authenticated', 'public.' || t, 'REFERENCES')
       or has_table_privilege('authenticated', 'public.' || t, 'TRIGGER') then
      raise exception 'excess table grant remains on %', t;
    end if;
    if has_table_privilege('anon', 'public.' || t, 'INSERT')
       or has_table_privilege('anon', 'public.' || t, 'UPDATE')
       or has_table_privilege('anon', 'public.' || t, 'DELETE') then
      raise exception 'anon write grant remains on %', t;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'public.analytics_events', 'INSERT') then
    raise exception 'authenticated analytics insert grant remains';
  end if;
end $$;

-- 8. End-state inventory.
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
select 'validated contact checks: ' || count(*) from pg_constraint
  where conrelid = 'public.contact_submissions'::regclass
    and conname in ('contact_submissions_name_len', 'contact_submissions_email_len',
      'contact_submissions_phone_len', 'contact_submissions_subject_len',
      'contact_submissions_message_len', 'contact_submissions_status_check')
    and convalidated;
select 'triggers: ' || string_agg(tgname, ', ' order by tgname)
  from pg_trigger where not tgisinternal;
select 'anon grants on projects: ' || string_agg(privilege_type, ',' order by privilege_type)
  from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'projects' and grantee = 'anon';
select 'SMOKE TESTS PASSED';
