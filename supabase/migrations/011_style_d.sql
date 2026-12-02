-- 011_style_d.sql
-- Homepage placement for style D. Do not apply until reviewed.
--
-- Additive only: two nullable columns on projects. Nothing is dropped.
-- NULL means "not set". The site then uses portfolio_settings.site_settings
-- -> 'work_layout', and if that is empty it uses featured projects for the
-- numbered list and the other published projects for the filmstrip.
--
-- These JSON keys need no new columns. They live in existing jsonb and the
-- admin can save them before this file is applied:
--   portfolio_settings.profile
--     intro, intro_ar
--     hero_bio, hero_bio_ar
--     experience_label, experience_label_ar          short fact, e.g. "3 years"
--     experience_detail, experience_detail_ar        mobile line, e.g. "3 years of experience"
--     training, training_ar                          shown in English on /ar
--     contact_headline, contact_headline_ar
--     phone                                          tel: link, hidden when empty
--     whatsapp                                       wa.me link, hidden when empty
--   portfolio_settings.site_settings
--     work_layout  { "list": ["project-id"], "strip": ["project-id"] }
--     stack_map    { "nodes": [{ "id", "label", "group" }],
--                    "edges": [["id", "id"]],
--                    "caption", "caption_ar" }
--     group is one of fe, be, db, ops
--   portfolio_settings.career_data.timeline[]
--     kind   "experience" or "education"
--     year_ar  Arabic date line. Education titles and organizations stay English.
--
-- Apply in the Supabase SQL editor for project islvhbgogwxgconhldsi.
-- Safe to run twice.

begin;

alter table public.projects
  add column if not exists home_placement text
    check (home_placement is null or home_placement in ('list', 'strip')),
  add column if not exists home_order integer;

comment on column public.projects.home_placement is
  'Style D homepage group: list = numbered titles, strip = filmstrip. NULL follows site settings, then featured.';
comment on column public.projects.home_order is
  'Order inside home_placement. Lower numbers come first.';

comment on column public.portfolio_settings.profile is
  'Profile JSON. Style D keys: intro, intro_ar, hero_bio, hero_bio_ar, experience_label, experience_label_ar, experience_detail, experience_detail_ar, training, training_ar, contact_headline, contact_headline_ar, phone, whatsapp. Arabic keys fall back to English when empty. training is shown in English on /ar.';
comment on column public.portfolio_settings.site_settings is
  'Site JSON. Style D keys: work_layout {list, strip} of project ids; stack_map {nodes, edges, caption, caption_ar}.';
comment on column public.portfolio_settings.career_data is
  'Career JSON. timeline[] may set kind to experience or education, and year_ar for the Arabic date line.';

commit;

-- Check after applying (expects home_placement and home_order):
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'projects'
--    and column_name in ('home_placement', 'home_order');
--
-- Rollback (only if needed; drops the homepage group stored on each project):
-- alter table public.projects
--   drop column if exists home_placement,
--   drop column if exists home_order;
