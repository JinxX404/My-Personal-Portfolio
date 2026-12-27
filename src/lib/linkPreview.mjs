// Server-side link preview meta (used by netlify/edge-functions/link-preview.mjs).
// Pure functions only: the edge function fetches the data, this decides what
// goes in <head>. Mirrors what Layout.jsx renders in the browser, and marks
// every tag data-rh="true" so react-helmet-async replaces them on load instead
// of adding duplicates.
import { messages } from '../i18n/messages.mjs';
import { directionFor, languageFromPath, stripLanguage } from '../i18n/paths.mjs';
import { localize, localizeProject, PROFILE_SPEC, SEO_SPEC, SITE_SPEC } from '../i18n/content.mjs';
import {
  absoluteHttpsUrl,
  alternateUrls,
  canonicalUrl,
  clipMetaDescription,
  clipMetaTitle,
  defaultShareImage,
  expandShortName,
  formatPageTitle,
  personJsonLd,
  projectJsonLd,
  publicKeywords,
  resolveRouteMeta,
} from './pageMeta.js';
import { projectCover, projectShareImage } from './projectMedia.js';
import { projectPath } from './projectSlug.mjs';

export { projectShareImage };

export const HEAD_START = '<!--head-meta-->';
export const HEAD_END = '<!--/head-meta-->';
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

const MAX_DESCRIPTION = 160; // snippet length (#148)

const text = (lang, key) => messages[lang]?.[key] ?? messages.en[key] ?? '';

export const escapeAttr = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** `/projects/<id>` (or /ar/..., /case-study-detail/<id>) -> id, else null. */
export function projectIdFromPath(pathname = '/') {
  const base = stripLanguage(pathname.split(/[?#]/)[0]).replace(/\/+$/, '');
  const match = /^\/(?:projects|case-study-detail)\/([^/]+)$/.exec(base);
  if (!match) return null;
  try {
    const id = decodeURIComponent(match[1]);
    return /^[A-Za-z0-9-]{1,100}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Same rule as the public site: published or in progress, and not private. */
export const isPublicProject = (project) =>
  Boolean(project) &&
  project.visibility !== 'private' &&
  (project.publishing_status === 'published' || project.publishing_status === 'in_progress');

/**
 * Everything the <head> needs for one URL.
 * `project`: the row for /projects/<id>; null = looked up and not public;
 * undefined = not looked up / lookup failed (generic project meta, still indexable).
 * `projects`: public project rows for the crawler summary on the home page.
 */
export function buildPreview({ pathname = '/', settings = null, project, projects = [], skills = [] } = {}) {
  const lang = languageFromPath(pathname);
  const route = resolveRouteMeta(pathname);
  const profile = localize(settings?.profile || {}, PROFILE_SPEC, lang);
  const site = localize(settings?.site_settings || {}, SITE_SPEC, lang);
  const seo = localize(settings?.seo_settings || {}, SEO_SPEC, lang);
  const defaults = { name: text(lang, 'site.defaultName'), role: text(lang, 'site.defaultRole') };

  let page = route.isHome ? null : text(lang, route.page);
  let description = text(lang, route.description);
  let image = seo.og_image;
  let imageIsShare = false;
  let noindex = Boolean(route.noindex);
  let type = 'website';
  let jsonLd = null;

  const projectId = projectIdFromPath(pathname);
  if (projectId && !noindex) {
    if (project && isPublicProject(project)) {
      const local = localizeProject(project, lang);
      page = local.meta_title || local.title || text(lang, 'project.untitled') || page;
      description = local.meta_description || local.description || description;
      const share = projectShareImage(project, lang);
      image = share || projectCover(project) || image;
      imageIsShare = Boolean(share);
      type = 'article';
    } else if (project !== undefined) {
      // Not found, private or draft: the page shows "not found" to visitors.
      noindex = true;
    }
  }

  const siteName = profile.full_name || site.site_title;
  const titledProfile = siteName ? { ...profile, full_name: siteName } : profile;
  if (!noindex && stripLanguage(pathname) === '/') {
    jsonLd = personJsonLd(profile, settings?.social_links, {
      lang,
      careerData: settings?.career_data,
      skills: Array.isArray(skills) ? skills : [],
    });
    if (seo.meta_description || site.site_description) {
      description = seo.meta_description || site.site_description;
    }
  }
  // Public projects for the crawler summary, titled in the page language.
  const publicRows = (Array.isArray(projects) ? projects : [])
    .filter(isPublicProject)
    .filter((p) => typeof p?.id === 'string' && p.id);
  const publicProjects = publicRows.map((p) => {
    const local = localizeProject(p, lang);
    return {
      id: p.id,
      title: local.title || p.id,
      slugPath: projectPath(p, publicRows),
      description: clipMetaDescription(local.description || '', 240),
    };
  });
  // Canonical project URL is the slug, even when the request used the
  // legacy UUID (the edge also 301s; canonical is the belt to that).
  const projectSlugPath = project && isPublicProject(project)
    ? projectPath(project, publicRows.length ? publicRows : [project])
    : null;
  const canonicalPathname = projectSlugPath
    ? (lang === 'ar' ? `/ar${projectSlugPath}` : projectSlugPath)
    : pathname;

  if (projectId && project && isPublicProject(project)) {
    const local = localizeProject(project, lang);
    const keywords = [...(project.technologies || []), ...(project.tags || [])]
      .filter((value) => typeof value === 'string' && value.trim())
      .join(', ');
    jsonLd = projectJsonLd({
      name: local.meta_title || local.title || page,
      description: description || '',
      url: canonicalUrl(canonicalPathname),
      image: absoluteHttpsUrl(image, defaultShareImage(lang)),
      datePublished: project.published_at || '',
      dateCreated: project.created_at || '',
      dateModified: project.updated_at || '',
      keywords,
      authorName: expandShortName(profile.full_name || ''),
      repositoryUrl: project.repository_url || '',
      inLanguage: lang,
      homeLabel: text(lang, 'd.home'),
      workLabel: text(lang, 'd.work'),
      homeUrl: lang === 'ar' ? 'https://moatazz.site/ar' : 'https://moatazz.site/',
      workUrl: lang === 'ar' ? 'https://moatazz.site/ar/projects' : 'https://moatazz.site/projects',
    });
  }

  const title = (!projectId && route.isHome && seo.meta_title)
    ? clipMetaTitle(expandShortName(seo.meta_title))
    : formatPageTitle(page, titledProfile, defaults);

  return {
    lang,
    dir: directionFor(lang),
    title,
    h1: page || title,
    description: clipMetaDescription(expandShortName(description || seo.meta_description || site.site_description || text(lang, 'meta.fallbackDescription')), MAX_DESCRIPTION),
    keywords: publicKeywords(site.site_keywords),
    url: canonicalUrl(canonicalPathname),
    image: absoluteHttpsUrl(image, defaultShareImage(lang)),
    imageIsShare,
    imageAlt: page || formatPageTitle(null, profile, defaults),
    type,
    locale: lang === 'ar' ? 'ar_EG' : 'en_US',
    alternates: noindex ? [] : alternateUrls(canonicalPathname),
    noindex,
    publishedTime: projectId && project ? (project.published_at || project.created_at || '') : '',
    authorName: expandShortName(profile.full_name || ''),
    twitterHandle: typeof seo.twitter_handle === 'string' ? seo.twitter_handle.trim() : '',
    googleVerification: typeof seo.google_site_verification === 'string' ? seo.google_site_verification.trim() : '',
    jsonLd,
    projects: publicProjects,
    // Richer no-JS/prerender body: real intro + project summaries from
    // the CMS, not just title+sentence. Visible without JS; hidden
    // before first paint when JS runs (html.js in index.html).
    intro: clipMetaDescription(profile.hero_bio || profile.intro || '', 600),
    projectDescription: project && isPublicProject(project)
      ? clipMetaDescription(localizeProject(project, lang).description || '', 600) : '',
  };
}

/** The <head> tags for a preview, one per line, all owned by react-helmet-async. */
export function renderHeadTags(p) {
  const rh = 'data-rh="true"';
  const meta = (attr, key, value) => `<meta ${attr}="${key}" content="${escapeAttr(value)}" ${rh} />`;
  const tags = [
    `<title>${escapeAttr(p.title)}</title>`,
    meta('name', 'description', p.description),
  ];
  if (p.keywords) tags.push(meta('name', 'keywords', p.keywords));
  tags.push(
    meta('property', 'og:title', p.title),
    meta('property', 'og:description', p.description),
    meta('property', 'og:type', p.type),
    meta('property', 'og:url', p.url),
    meta('property', 'og:locale', p.locale),
  );
  if (p.alternates.length) tags.push(meta('property', 'og:locale:alternate', p.lang === 'ar' ? 'en_US' : 'ar_EG'));
  tags.push(meta('property', 'og:image', p.image));
  if (p.imageIsShare) {
    tags.push(
      meta('property', 'og:image:width', String(SHARE_IMAGE_SIZE.width)),
      meta('property', 'og:image:height', String(SHARE_IMAGE_SIZE.height)),
    );
  }
  tags.push(
    meta('property', 'og:image:alt', p.imageAlt),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', p.title),
    meta('name', 'twitter:description', p.description),
    meta('name', 'twitter:image', p.image),
    meta('name', 'twitter:image:alt', p.imageAlt),
  );
  if (p.type === 'article' && p.publishedTime) tags.push(meta('property', 'article:published_time', p.publishedTime));
  if (p.type === 'article' && p.authorName) tags.push(meta('property', 'article:author', p.authorName));
  if (p.twitterHandle) tags.push(meta('name', 'twitter:creator', p.twitterHandle));
  if (p.googleVerification) tags.push(meta('name', 'google-site-verification', p.googleVerification));
  if (p.noindex) tags.push(meta('name', 'robots', 'noindex, nofollow'));
  else tags.push(`<link rel="canonical" href="${escapeAttr(p.url)}" ${rh} />`);
  for (const alt of p.alternates) {
    tags.push(`<link rel="alternate" hreflang="${alt.hrefLang}" href="${escapeAttr(alt.href)}" ${rh} />`);
  }
  if (p.jsonLd) {
    // Escape "<" so the JSON cannot close the script element.
    tags.push(`<script type="application/ld+json" ${rh}>${JSON.stringify(p.jsonLd).replace(/</g, '\\u003c')}</script>`);
  }
  return tags.join('\n    ');
}

/**
 * Puts the tags between the head-meta markers of index.html and sets
 * <html lang dir>. Returns null when the markers are missing, so the caller
 * can serve the page unchanged.
 */
export function injectHead(html, preview) {
  const start = html.indexOf(HEAD_START);
  const end = html.indexOf(HEAD_END);
  if (start === -1 || end === -1 || end < start) return null;
  const head = `${HEAD_START}\n    ${renderHeadTags(preview)}\n    `;
  let out = html.slice(0, start) + head + html.slice(end);
  out = out.replace(/<html\b[^>]*>/i, `<html lang="${preview.lang}" dir="${preview.dir}">`);
  // Arabic pages install from /ar with Arabic name/dir (#139); the static
  // index.html link stays the English manifest.
  if (preview.lang === 'ar') {
    out = out.replace(/href="\/manifest\.json(\?v=[^"]*)?"/, 'href="/manifest-ar.json?v=dark-m-20261214"');
  }
  // Inside #root so React replaces it on mount. Crawlers that skip JS still see the heading.
  if (out.includes('<div id="root">') && !out.includes('id="crawler-summary"')) {
    out = out.replace('<div id="root">', `<div id="root"><div id="crawler-summary">${crawlerMarkup(preview)}</div>`);
  }
  const noscript = preview.lang === 'ar'
    ? '<noscript><p lang="ar" dir="rtl">يحتاج هذا الموقع إلى تفعيل JavaScript لعرض المشاريع. فعّله ثم أعد تحميل الصفحة.</p></noscript>'
    : '<noscript><p>This site needs JavaScript to show the projects. Turn it on and reload the page.</p></noscript>';
  out = out.replace(/<noscript><p>[\s\S]*?<\/p><\/noscript>/, noscript);
  return out;
}

/** Public links a crawler can follow without running JavaScript. */
export function crawlerLinks(lang, projects = []) {
  const items = [
    ['d.home', '/'],
    ['d.work', '/projects'],
    ['meta.about.page', '/about-story'],
    ['nav.privacy', '/privacy'],
  ];
  const links = items.map(([key, path]) => ({
    href: lang === 'ar' ? (path === '/' ? '/ar' : `/ar${path}`) : path,
    label: text(lang, key),
  }));
  for (const project of Array.isArray(projects) ? projects : []) {
    if (!project?.id) continue;
    const path = project.slugPath || `/projects/${project.id}`;
    links.push({
      href: lang === 'ar' ? `/ar${path}` : path,
      label: project.title || project.id,
    });
  }
  return links;
}

function crawlerMarkup(preview) {
  const links = crawlerLinks(preview.lang, preview.projects)
    .map((item) => `<a href="${escapeAttr(item.href)}">${escapeAttr(item.label)}</a>`)
    .join(' ');
  const title = escapeAttr(preview.h1 || preview.title);
  const intro = preview.intro && preview.intro !== preview.description
    ? `<p>${escapeAttr(preview.intro)}</p>` : '';
  const projectBody = preview.projectDescription
    ? `<p>${escapeAttr(preview.projectDescription)}</p>` : '';
  const projectList = (preview.projects || []).length
    ? `<ul>${preview.projects.map((project) => {
      const slugPath = project.slugPath || `/projects/${project.id}`;
      const href = preview.lang === 'ar' ? `/ar${slugPath}` : slugPath;
      const desc = project.description ? ` — ${escapeAttr(project.description)}` : '';
      return `<li><a href="${escapeAttr(href)}">${escapeAttr(project.title)}</a>${desc}</li>`;
    }).join('')}</ul>`
    : '';
  return `<h1>${title}</h1><p>${escapeAttr(preview.description || '')}</p>${intro}${projectBody}<nav>${links}</nav>${projectList}`;
}
