-- 029: restore admin session verification grant (issues #221/#222)
-- Live Postgres logs on 2026-12-19: permission denied for table admin_users
-- for the authenticated role, so AuthContext could not verify admin access
-- and a pending-TOTP (AAL1) session never reached AAL2. Migration 028
-- re-granted this in-repo, but the live grant was missing after its apply.
-- RLS still restricts rows: admin_users SELECT policy is own-row only
-- (auth.uid() = user_id); this grant alone exposes no other admin rows.
begin;
revoke all on table public.admin_users from public, anon;
grant select on table public.admin_users to authenticated;
-- Idempotently restore the other authenticated grants 028 intended, in
-- case the same partial apply dropped any of them.
grant select, insert, update, delete on table
  public.projects, public.services, public.skills,
  public.skill_categories, public.portfolio_settings
  to authenticated;
grant select, update, delete on table public.contact_submissions to authenticated;
grant select, delete on table public.analytics_events to authenticated;
do $$
begin
  if not has_table_privilege('authenticated', 'public.admin_users', 'SELECT') then
    raise exception 'authenticated SELECT on admin_users still missing';
  end if;
  if has_table_privilege('anon', 'public.admin_users', 'SELECT') then
    raise exception 'anon must not SELECT admin_users';
  end if;
end $$;
commit;
