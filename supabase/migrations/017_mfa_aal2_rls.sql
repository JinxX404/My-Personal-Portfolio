-- 017_mfa_aal2_rls.sql
-- Enforce MFA (AAL2) in RLS, not just in the UI (issue #124).
--
-- Before this migration public.is_admin() (006, redefined 014) checked
-- only admin membership (admin_users row or app_metadata.is_admin).
-- Every admin policy gates on is_admin() alone, so a password-only
-- (AAL1) session token used directly against PostgREST/Storage had
-- full admin access -- read/write/delete including contact_submissions
-- PII and analytics_events -- and the TOTP step only guarded the React
-- UI and the Netlify admin functions (verifyAdmin in ga-history.mjs).
-- Anyone who obtained the admin password, the exact threat MFA was
-- added for (#80), could skip the code entirely.
--
-- Fix: redefine is_admin() so membership is necessary but not
-- sufficient. When the user has a verified MFA factor, the session
-- must also be AAL2 (auth.jwt()->>'aal' = 'aal2'). This mirrors the
-- existing gates exactly:
--   * admin UI: AuthContext + needsMfaChallenge (src/lib/mfa.mjs)
--   * Netlify: verifyAdmin requires aal2 when a verified factor exists
-- An admin with no verified factor is unaffected (same as both gates
-- above), so this cannot lock out a factor-less admin or a fresh
-- setup before enrolment. Once a factor is verified, password-only
-- tokens stop passing every is_admin() policy at once -- projects,
-- skills, settings, services, contact_submissions, analytics_events
-- and storage.objects for both buckets -- because they all call this
-- one function. No policy is recreated.
--
-- Notes:
--   * SECURITY DEFINER (unchanged from 006/014): the function owner
--     (postgres, when run in the SQL editor or via the Supabase CLI)
--     can read auth.mfa_factors; callers cannot. Only existence of a
--     verified factor for the caller's own uid is consulted, and the
--     boolean result reveals nothing about other users.
--   * Any verified factor type counts, matching verifyAdmin, which
--     checks factor status only. Completing any factor challenge is
--     what raises the session to AAL2.
--   * service_role bypasses RLS and is unaffected, as before.
--   * Safe to run twice (CREATE OR REPLACE). To roll back, re-run the
--     is_admin() definition from 014_supabase_hygiene.sql.
--
-- Apply in the Supabase SQL editor (or CLI) after merge, then verify:
--   1. Password-only token: POST /auth/v1/token?grant_type=password,
--      then GET /rest/v1/contact_submissions?select=id&limit=1 with
--      that token -> expect [] (or 401/403), never rows.
--   2. Same token: POST /rest/v1/rpc/is_admin -> expect false.
--   3. Sign in through /login with password + TOTP code -> /admin
--      loads, messages/analytics/settings all read and save normally.
--   4. Public site still reads published projects/settings as anon.

begin;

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
    )
    and (
      -- AAL2 session (password + verified factor challenge), or
      coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      -- no verified factor enrolled yet: AAL1 is the highest level
      -- this account can reach, and the UI/Netlify gates allow it.
      or not exists (
        select 1
        from auth.mfa_factors
        where user_id = (select auth.uid())
          and status = 'verified'
      )
    );
$$;

commit;
