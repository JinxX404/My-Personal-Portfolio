import { languageFromPath, localizePath, stripLanguage, isLocalizedPath } from '../i18n/paths.mjs';
import { pick } from '../i18n/content.mjs';
import { CANONICAL_ROLE, displayRole, jobTitle, normalizeTechName, splitTimeline } from './styleD.mjs';

export const SITE_ORIGIN = 'https://moatazz.site';

const TEMPLATE_KEYWORDS = 'Full-Stack .NET Developer, ASP.NET Core, Angular, React, SQL Server, Egypt';

// `page` and `description` are i18n keys (see src/i18n/messages.mjs).
// Exact page, or the page and anything under it. Plain startsWith would
// also match junk prefixes (/portfolio-galleryXYZ, /loginXYZ).
export const matchesRoutePrefix = (pathname, prefix) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);
const atOrUnder = matchesRoutePrefix;

const ROUTES = [
  {
    match: (pathname) => pathname === '/' || pathname === '/homepage' || pathname === '/index.html',
    page: 'meta.home.page',
    description: 'meta.home.description',
    isHome: true,
  },
  {
    match: (pathname) => pathname === '/portfolio-gallery' || pathname === '/projects',
    page: 'meta.projects.page',
    description: 'meta.projects.description',
  },
  {
    match: (pathname) => pathname === '/about-story',
    page: 'meta.about.page',
    description: 'meta.about.description',
  },
  {
    match: (pathname) => pathname === '/privacy',
    page: 'meta.privacy.page',
    description: 'meta.privacy.description',
  },
  {
    match: (pathname) =>
      /^\/projects\/[^/]+$/.test(pathname) || atOrUnder(pathname, '/case-study-detail'),
    page: 'meta.project.page',
    description: 'meta.project.description',
  },
  {
    match: (pathname) =>
      ['/admin', '/admin-dashboard', '/project-manager', '/skills-manager', '/projects-manager', '/settings-manager', '/messages-manager', '/services-manager'].some(
        (path) => atOrUnder(pathname, path)
      ),
    page: 'meta.admin.page',
    description: 'meta.admin.description',
    noindex: true,
  },
  {
    match: (pathname) => atOrUnder(pathname, '/login'),
    page: 'meta.login.page',
    description: 'meta.login.description',
    noindex: true,
  },
  {
    match: (pathname) => atOrUnder(pathname, '/forgot-password'),
    page: 'meta.reset.page',
    description: 'meta.reset.description',
    noindex: true,
  },
  {
    match: (pathname) => atOrUnder(pathname, '/reset-password'),
    page: 'meta.reset.page',
    description: 'meta.reset.description',
    noindex: true,
  },
];

const NOT_FOUND = {
  page: 'meta.notFound.page',
  description: 'meta.notFound.description',
  noindex: true,
};

/**
 * No gtag and no page_view. Each entry matches the path and anything under it.
 * Includes login, password reset, /admin/*, and the legacy dashboard aliases
 * that redirect before the next paint. The same paths under /ar are covered
 * after the language prefix is removed. /projects is not /project-manager.
 */
export const ANALYTICS_EXCLUDED_PREFIXES = [
  '/login',
  '/forgot-password',
  '/reset-password',
  '/admin',
  '/admin-dashboard',
  '/projects-manager',
  '/project-manager',
  '/messages-manager',
  '/skills-manager',
  '/services-manager',
  '/settings-manager',
];

export function isAnalyticsExcludedPath(pathname = '/') {
  let raw = String(pathname || '/').split(/[?#]/)[0] || '/';
  // React Router matches case-insensitively and the browser keeps
  // percent-encoding in pathname, so /ADMIN, /%61dmin and //admin all
  // render the admin UI: normalise before matching or they leak.
  try { raw = decodeURIComponent(raw); } catch { /* keep raw */ }
  raw = raw.replace(/\/{2,}/g, '/').toLowerCase();
  let path = stripLanguage(raw);
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return ANALYTICS_EXCLUDED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** Route meta for a path in either language. Unknown paths are 404s (noindex). */
export function resolveRouteMeta(pathname) {
  const lang = languageFromPath(pathname);
  // Trailing slashes render the same page (React Router, APP_ROUTES and
  // LOCALIZED_PATTERNS all allow them), so they must resolve to the same
  // meta -- not "Page not found" + noindex on a 200 page (#127).
  const base = stripLanguage(pathname).replace(/\/+$/, '') || '/';
  // Under /ar only the localized pages exist; anything else is a 404 there.
  if (lang === 'ar' && !isLocalizedPath(base)) return NOT_FOUND;
  return ROUTES.find((route) => route.match(base)) || NOT_FOUND;
}

export const MAX_META_TITLE = 60; // search-result title length (#148)

/** Clip a title to MAX_META_TITLE at a word boundary, with an ellipsis. */
export function clipMetaTitle(value, max = MAX_META_TITLE) {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, Math.max(1, max - 1));
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trim()}…`;
}

export const MAX_META_DESCRIPTION = 160;

/** Clip a description to MAX_META_DESCRIPTION at a word boundary, with an ellipsis. */
export function clipMetaDescription(value, max = MAX_META_DESCRIPTION) {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, Math.max(1, max - 1));
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trim()}…`;
}

/** `page` is the already-translated page name; null/undefined for home. */
export function formatPageTitle(page, profile, defaults = {}) {
  const name = profile?.full_name?.trim() || defaults.name || 'Moataz Mohammed';
  const role = displayRole(profile?.title, defaults.role || CANONICAL_ROLE);
  if (!page) return clipMetaTitle(`${name} | ${role}`);
  // Long project titles clip, the " | Name" suffix always survives.
  const suffix = ` | ${name}`;
  return `${clipMetaTitle(page, Math.max(10, MAX_META_TITLE - suffix.length))}${suffix}`;
}

// Old addresses that redirect in the router. Canonical links always use the new one.
const CANONICAL_ALIASES = [
  [/^\/index\.html$/, '/'],
  [/^\/homepage\/?$/, '/'],
  [/^\/portfolio-gallery\/?$/, '/projects'],
  [/^\/case-study-detail\/([^/]+)\/?$/, '/projects/$1'],
];

function canonicalBase(pathname) {
  let clean = stripLanguage(pathname.split('?')[0].replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/');
  for (const [pattern, target] of CANONICAL_ALIASES) {
    if (pattern.test(clean)) {
      clean = clean.replace(pattern, target);
      break;
    }
  }
  // Uppercase UUIDs are duplicates of the lowercase canonical (#151).
  // After the aliases, so /case-study-detail/<UPPER> lowercases too.
  clean = clean.replace(/^(\/projects\/)([0-9a-fA-F-]{36})$/, (_, pre, id) => pre + id.toLowerCase());
  return clean;
}

function absolute(path) {
  return path === '/' ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path}`;
}

/** Canonical URL of this page in its own language (/ar pages point to /ar). */
export function canonicalUrl(pathname = '/') {
  const lang = languageFromPath(pathname);
  return absolute(localizePath(canonicalBase(pathname), lang));
}

/**
 * hreflang alternates for pages that exist in both languages, or [] otherwise.
 * x-default is the English page.
 */
export function alternateUrls(pathname = '/') {
  const base = canonicalBase(pathname);
  if (!isLocalizedPath(base)) return [];
  const en = absolute(localizePath(base, 'en'));
  const ar = absolute(localizePath(base, 'ar'));
  return [
    { hrefLang: 'en', href: en },
    { hrefLang: 'ar', href: ar },
    { hrefLang: 'x-default', href: en },
  ];
}

/** schema.org Person + WebSite for the home page. Uses localized CMS fields with fallbacks. */
export function personJsonLd(profile, socialLinks, options = {}) {
  const lang = options?.lang === 'ar' ? 'ar' : 'en';
  const homeUrl = lang === 'ar' ? `${SITE_ORIGIN}/ar` : `${SITE_ORIGIN}/`;
  const name = String(pick(profile, 'full_name', lang) || '').trim();
  if (!name) return null;
  const sameAs = Object.entries(socialLinks || {})
    .filter(([key, url]) => key.toLowerCase() !== 'leetcode'
      && typeof url === 'string' && /^https:\/\//i.test(url.trim())
      && !/(^|[/.])leetcode\.com([/:?#]|$)/i.test(url.trim()))
    .map(([, url]) => url.trim());
  const person = {
    '@type': 'Person',
    '@id': `${SITE_ORIGIN}/#person`,
    name,
    url: homeUrl,
  };
  person.jobTitle = jobTitle({ ...profile, title: profile?.title || profile?.role }, lang);
  // Full-name variants so exact-name searches match: the profile name is
  // the short form, the owner's full name repeats the family name.
  person.alternateName = ['Moataz Mohammed', 'معتز محمد', 'Moataz Mohammed Mohammed', 'معتز محمد محمد']
    .filter((variant) => variant !== name);
  const rawSkills = [];
  if (Array.isArray(options?.skills)) {
    rawSkills.push(...options.skills.map((item) => (typeof item === 'string' ? item : item?.label || item?.name || '')));
  } else if (options?.skills && typeof options.skills === 'object') {
    for (const category of Object.values(options.skills)) {
      for (const skill of Array.isArray(category?.skills) ? category.skills : []) {
        rawSkills.push(typeof skill === 'string' ? skill : skill?.name || skill?.label || '');
      }
    }
  }
  const knowsAbout = [...new Set(rawSkills.map((item) => normalizeTechName(String(item || ''))).filter(Boolean))];
  person.knowsAbout = knowsAbout.length
    ? knowsAbout
    : ['ASP.NET Core', 'Entity Framework Core', 'SQL Server', 'Angular', 'C#', 'JavaScript', 'React'];
  const { education } = splitTimeline(options?.careerData?.timeline, lang);
  const alumniNames = [...new Set(education.map((row) => String(row?.org || '').trim()).filter(Boolean))];
  person.alumniOf = alumniNames.length
    ? alumniNames.map((orgName) => ({ '@type': 'EducationalOrganization', name: orgName }))
    : [
        { '@type': 'EducationalOrganization', name: 'Egyptian E-Learning University (EELU)' },
        { '@type': 'EducationalOrganization', name: 'Information Technology Institute (ITI)' },
      ];
  const location = String(pick(profile, 'location', lang) || '').trim();
  person.homeLocation = { '@type': 'Place', name: location || (lang === 'ar' ? 'أسيوط، مصر' : 'Assiut, Egypt') };
  const short = [pick(profile, 'hero_bio', lang), pick(profile, 'intro', lang)]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .find(Boolean);
  if (short) person.description = short;
  const image = profile?.avatar ? absoluteHttpsUrl(profile.avatar, '') : '';
  if (image && image !== SITE_ORIGIN) person.image = image;
  if (sameAs.length) person.sameAs = sameAs;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      person,
      {
        '@type': 'WebSite',
        '@id': `${SITE_ORIGIN}/#website`,
        url: homeUrl,
        inLanguage: lang,
        name,
        publisher: { '@id': `${SITE_ORIGIN}/#person` },
      },
    ],
  };
}

/**
 * Structured data for a project page. The author is an inline Person (name
 * and url), never a bare @id reference: the Person node with that id only
 * exists on the home page, so parsers could not resolve it here. The work
 * carries the share image, dates and keywords, and a BreadcrumbList
 * (Home, Work, Project) travels in the same @graph.
 */
export function projectJsonLd({
  name,
  description = '',
  url,
  image = '',
  datePublished = '',
  dateCreated = '',
  dateModified = '',
  keywords = '',
  authorName = '',
  repositoryUrl = '',
  inLanguage = 'en',
  homeLabel = 'Home',
  workLabel = 'Work',
  homeUrl = `${SITE_ORIGIN}/`,
  workUrl = `${SITE_ORIGIN}/projects`,
} = {}) {
  const work = {
    '@type': repositoryUrl ? 'SoftwareSourceCode' : 'CreativeWork',
    name,
    ...(description ? { description } : {}),
    url,
    inLanguage,
    author: { '@type': 'Person', ...(authorName ? { name: authorName } : {}), url: `${SITE_ORIGIN}/` },
    ...(image ? { image } : {}),
    ...(datePublished ? { datePublished } : {}),
    ...(dateCreated ? { dateCreated } : {}),
    ...(dateModified ? { dateModified } : {}),
    ...(keywords ? { keywords } : {}),
    ...(repositoryUrl ? { codeRepository: repositoryUrl } : {}),
  };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      work,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: homeLabel, item: homeUrl },
          { '@type': 'ListItem', position: 2, name: workLabel, item: workUrl },
          { '@type': 'ListItem', position: 3, name, item: url },
        ],
      },
    ],
  };
}

export function publicKeywords(keywords) {
  if (typeof keywords !== 'string') return '';
  const trimmed = keywords.trim();
  if (!trimmed || trimmed === TEMPLATE_KEYWORDS) return '';
  return trimmed;
}

/** Default share image for the site itself, in the page language (Style D, JPEG). */
export function defaultShareImage(lang) {
  return lang === 'ar' ? '/og-image-ar.jpg' : '/og-image.jpg';
}

export function absoluteHttpsUrl(value, fallbackPath = '/og-image.jpg') {
  const fallback = `${SITE_ORIGIN}${fallbackPath}`;
  if (typeof value !== 'string' || !value.trim()) return fallback;
  try {
    const url = new URL(value.trim(), SITE_ORIGIN);
    if (url.protocol !== 'https:') return fallback;
    return url.href;
  } catch {
    return fallback;
  }
}
