-- 013_lightweight_cleanup.sql
-- Drops the FAQ table, service prices, and the old contact-form columns.
-- The app no longer reads or writes any of these.
--
-- Proof, after the matching code removal on this branch:
--   public.faqs
--     Created in 009_services_faq.sql. No remaining reference in src/ or
--     netlify/ (no fetch, no admin tab, no public render, no Arabic checklist).
--   public.services.price_from, currency, price_note, price_note_ar
--     Created in 009. SERVICE_SPEC no longer lists price_note. The service
--     form and public cards do not select or display a price.
--   public.contact_submissions.company, budget, timeline, inquiry_type
--     Created in 001. The contact dialog, contact-submit, the direct insert,
--     the alert email, and the inbox no longer send or show them.
--     phone, name, email, subject, message, and status stay.
--
-- Not dropped, because the app still uses them:
--   public.services (title, description, deliverables, icon, published)
--   contact_submissions.phone
--   career_data.timeline and timeline.company (experience and education)
--   projects.client (English client names; hidden from the Arabic checklist)
--
-- social_links extra keys are left in the stored JSON. Clear those yourself.
--
-- Also adds optional per-project role text. Empty role means the project
-- page omits the Role row. role_ar is the Arabic wording; NULL falls back
-- to role. There is no fallback to the profile job title.
--
-- Safe to run twice (IF EXISTS). Do not apply from the app; run it in the
-- Supabase SQL editor after this change is merged.

begin;

drop table if exists public.faqs cascade;

alter table if exists public.services
  drop column if exists price_from,
  drop column if exists currency,
  drop column if exists price_note,
  drop column if exists price_note_ar;

alter table if exists public.contact_submissions
  drop column if exists company,
  drop column if exists budget,
  drop column if exists timeline,
  drop column if exists inquiry_type;

alter table if exists public.projects
  add column if not exists role text,
  add column if not exists role_ar text;

comment on column public.projects.role is
  'Optional role for this project. NULL or blank hides the Role row on the project page.';
comment on column public.projects.role_ar is
  'Arabic role. NULL falls back to role. The row stays hidden when role is blank.';

commit;
