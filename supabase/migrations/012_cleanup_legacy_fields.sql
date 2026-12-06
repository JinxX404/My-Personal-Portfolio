-- 012_cleanup_legacy_fields.sql
-- Post-redesign cleanup of dead legacy tables, columns, and JSONB keys
-- retired during the Style D portfolio + Admin CMS cleanup (Waves 1–3).
--
-- Review carefully before applying in the Supabase SQL editor for project
-- islvhbgogwxgconhldsi. Export public.blogs first if you want a backup of
-- its legacy posts. Safe to run twice (`if exists`).

begin;

-- 1. Drop dead tables with zero references in src/ or netlify/
drop table if exists public.blogs cascade;
drop table if exists public.tech_stack cascade;

-- 2. Drop dead/unwired columns on projects
alter table public.projects
  drop column if exists status,
  drop column if exists mockups,
  drop column if exists before_after,
  drop column if exists complexity,
  drop column if exists metrics,
  drop column if exists prototype_url,
  drop column if exists password;

-- Optional: uncomment only if you are ready to permanently drop the retired
-- structured case-study fields (problem/solution/results/testimonials) too:
-- alter table public.projects
--   drop column if exists enable_case_study,
--   drop column if exists problem,
--   drop column if exists problem_ar,
--   drop column if exists solution,
--   drop column if exists solution_ar,
--   drop column if exists results,
--   drop column if exists results_ar,
--   drop column if exists testimonials;

-- 3. Drop retired column on portfolio_settings & dead event columns on contact_submissions
alter table public.portfolio_settings
  drop column if exists freelance_projects;

alter table public.contact_submissions
  drop column if exists event_date,
  drop column if exists event_location,
  drop column if exists audience_size;

-- 4. Strip retired JSONB keys from portfolio_settings
update public.portfolio_settings
set
  profile = coalesce(profile, '{}'::jsonb)
    - 'resume_url'
    - 'freelance_projects'
    - 'training'
    - 'training_ar',
  site_settings = coalesce(site_settings, '{}'::jsonb)
    - 'logo_url'
    - 'favicon_url'
    - 'primary_color'
    - 'accent_color'
    - 'show_theme_toggle'
    - 'enable_blog_comments'
    - 'enable_animations'
    - 'enable_contact_form',
  career_data = coalesce(career_data, '{}'::jsonb)
    - 'mission'
    - 'mission_ar'
    - 'values'
    - 'interests',
  updated_at = now();

comment on column public.portfolio_settings.profile is
  'Profile JSON (Style D): full_name, title, tagline, bio, intro, hero_bio, experience_label, experience_detail, contact_headline (+ _ar), avatar, cv_url, email, phone, whatsapp, location (+ _ar), availability.';
comment on column public.portfolio_settings.site_settings is
  'Site JSON (Style D): site_title (+ _ar), site_description (+ _ar), site_keywords, work_layout {list, strip}, stack_map {nodes, edges, caption, caption_ar}.';

commit;
