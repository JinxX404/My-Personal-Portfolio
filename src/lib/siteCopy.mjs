// Public headings and page descriptions. Stored on portfolio_settings.site_settings.copy
// as key / key_ar. Empty values fall back to these defaults, which match the
// wording already on the site.

export const SITE_COPY_FIELDS = [
  { key: 'work', group: 'Sections', label: 'Work', en: 'Work', ar: 'الأعمال' },
  { key: 'services', group: 'Sections', label: 'Services', en: 'Services', ar: 'الخدمات' },
  { key: 'experience', group: 'Sections', label: 'Experience', en: 'Experience', ar: 'الخبرة' },
  { key: 'education', group: 'Sections', label: 'Education', en: 'Education', ar: 'التعليم' },
  { key: 'skills', group: 'Sections', label: 'Skills', en: 'Skills', ar: 'المهارات' },
  { key: 'contact', group: 'Sections', label: 'Contact', en: 'Contact', ar: 'تواصل' },
  { key: 'about', group: 'Sections', label: 'About', en: 'About', ar: 'نبذة عني' },
  { key: 'role', group: 'Hero facts', label: 'Role', en: 'Role', ar: 'الدور' },
  { key: 'basedIn', group: 'Hero facts', label: 'Based in', en: 'Based in', ar: 'المكان' },
  { key: 'notFoundTitle', group: 'Pages', label: '404 title', en: 'Page Not Found', ar: 'الصفحة غير موجودة' },
  { key: 'notFound', group: 'Pages', label: '404 message', en: 'This page is not on the site.', ar: 'هذه الصفحة غير موجودة على الموقع.' },
  { key: 'faq', group: 'Pages', label: 'FAQ heading', en: 'Frequently asked questions', ar: 'أسئلة شائعة' },
  { key: 'projectsPage', group: 'Search results', label: 'Projects page title', en: 'Portfolio', ar: 'الأعمال' },
  { key: 'projectPage', group: 'Search results', label: 'Project page title', en: 'Project Details', ar: 'تفاصيل المشروع' },
  { key: 'homeMeta', group: 'Search results', label: 'Home description', en: 'Portfolio of Moataz Mohammed, a Full-Stack .NET Developer. Selected projects, skills, and ways to get in touch.', ar: 'معرض أعمال معتز محمد، مطوّر Full-Stack متخصص في \u200e.NET: مشاريع مختارة، والمهارات، وطرق التواصل.' },
  { key: 'projectsMeta', group: 'Search results', label: 'Projects description', en: 'Projects by Moataz Mohammed, a Full-Stack .NET Developer.', ar: 'مشاريع من تنفيذ معتز محمد، مطوّر Full-Stack متخصص في \u200e.NET.' },
  { key: 'aboutMeta', group: 'Search results', label: 'About description', en: 'Background, skills, and experience of Moataz Mohammed, a Full-Stack .NET Developer.', ar: 'الخلفية والمهارات والخبرات المهنية لمعتز محمد، مطوّر Full-Stack متخصص في \u200e.NET.' },
  { key: 'contactMeta', group: 'Search results', label: 'Contact description', en: 'Contact Moataz Mohammed about software projects and collaborations.', ar: 'تواصل مع معتز محمد بخصوص المشاريع البرمجية وفرص التعاون.' },
  { key: 'servicesMeta', group: 'Search results', label: 'Services description', en: 'Services offered by Moataz Mohammed, with what each one includes and how to start.', ar: 'الخدمات التي يقدمها معتز محمد، وما تشمله كل خدمة وكيف نبدأ.' },
  { key: 'projectMeta', group: 'Search results', label: 'Project description', en: 'Project details by Moataz Mohammed, a Full-Stack .NET Developer.', ar: 'تفاصيل مشروع من تنفيذ معتز محمد، مطوّر Full-Stack متخصص في \u200e.NET.' },
];

const BY_KEY = Object.fromEntries(SITE_COPY_FIELDS.map((field) => [field.key, field]));

export const META_TO_COPY = {
  'meta.home.description': 'homeMeta',
  'meta.projects.page': 'projectsPage',
  'meta.projects.description': 'projectsMeta',
  'meta.about.page': 'about',
  'meta.about.description': 'aboutMeta',
  'meta.contact.page': 'contact',
  'meta.contact.description': 'contactMeta',
  'meta.services.page': 'services',
  'meta.services.description': 'servicesMeta',
  'meta.project.page': 'projectPage',
  'meta.project.description': 'projectMeta',
};

export function siteCopyDefaults() {
  const copy = {};
  SITE_COPY_FIELDS.forEach((field) => {
    copy[field.key] = field.en;
    copy[`${field.key}_ar`] = field.ar;
  });
  return copy;
}

/** Shown text for one copy key. Arabic falls back to English, then to the built-in default. */
export function siteCopy(siteSettings, key, lang = 'en') {
  const field = BY_KEY[key];
  const stored = siteSettings?.copy && typeof siteSettings.copy === 'object' ? siteSettings.copy : {};
  const english = typeof stored[key] === 'string' ? stored[key].trim() : '';
  const arabic = typeof stored[`${key}_ar`] === 'string' ? stored[`${key}_ar`].trim() : '';
  if (lang === 'ar') return arabic || english || field?.ar || field?.en || '';
  return english || field?.en || '';
}

export function textForMetaKey(siteSettings, i18nKey, lang, fallback = '') {
  const key = META_TO_COPY[i18nKey];
  if (!key) return fallback;
  return siteCopy(siteSettings, key, lang) || fallback;
}
