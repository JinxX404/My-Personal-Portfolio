-- 012_site_copy.sql
-- Editable public headings and page descriptions.
-- Stored in portfolio_settings.site_settings.copy (jsonb). No new table:
-- the existing portfolio_settings policies still apply (public read, admin write).
-- Existing copy keys win, so running this twice does not overwrite edits.
-- Empty keys on the site fall back to these same strings in src/lib/siteCopy.mjs.

update public.portfolio_settings
set site_settings = jsonb_set(
  coalesce(site_settings, '{}'::jsonb),
  '{copy}',
  $copy${
  "work": "Work",
  "work_ar": "الأعمال",
  "services": "Services",
  "services_ar": "الخدمات",
  "experience": "Experience",
  "experience_ar": "الخبرة",
  "education": "Education",
  "education_ar": "التعليم",
  "skills": "Skills",
  "skills_ar": "المهارات",
  "contact": "Contact",
  "contact_ar": "تواصل",
  "about": "About",
  "about_ar": "نبذة عني",
  "role": "Role",
  "role_ar": "الدور",
  "basedIn": "Based in",
  "basedIn_ar": "المكان",
  "notFoundTitle": "Page Not Found",
  "notFoundTitle_ar": "الصفحة غير موجودة",
  "notFound": "This page is not on the site.",
  "notFound_ar": "هذه الصفحة غير موجودة على الموقع.",
  "faq": "Frequently asked questions",
  "faq_ar": "أسئلة شائعة",
  "projectsPage": "Portfolio",
  "projectsPage_ar": "الأعمال",
  "projectPage": "Project Details",
  "projectPage_ar": "تفاصيل المشروع",
  "homeMeta": "Portfolio of Moataz Mohammed, a Full-Stack .NET Developer. Selected projects, skills, and ways to get in touch.",
  "homeMeta_ar": "معرض أعمال معتز محمد، مطوّر Full-Stack متخصص في ‎.NET: مشاريع مختارة، والمهارات، وطرق التواصل.",
  "projectsMeta": "Projects by Moataz Mohammed, a Full-Stack .NET Developer.",
  "projectsMeta_ar": "مشاريع من تنفيذ معتز محمد، مطوّر Full-Stack متخصص في ‎.NET.",
  "aboutMeta": "Background, skills, and experience of Moataz Mohammed, a Full-Stack .NET Developer.",
  "aboutMeta_ar": "الخلفية والمهارات والخبرات المهنية لمعتز محمد، مطوّر Full-Stack متخصص في ‎.NET.",
  "contactMeta": "Contact Moataz Mohammed about software projects and collaborations.",
  "contactMeta_ar": "تواصل مع معتز محمد بخصوص المشاريع البرمجية وفرص التعاون.",
  "servicesMeta": "Services offered by Moataz Mohammed, with what each one includes and how to start.",
  "servicesMeta_ar": "الخدمات التي يقدمها معتز محمد، وما تشمله كل خدمة وكيف نبدأ.",
  "projectMeta": "Project details by Moataz Mohammed, a Full-Stack .NET Developer.",
  "projectMeta_ar": "تفاصيل مشروع من تنفيذ معتز محمد، مطوّر Full-Stack متخصص في ‎.NET."
}$copy$::jsonb || coalesce(site_settings->'copy', '{}'::jsonb),
  true
);
