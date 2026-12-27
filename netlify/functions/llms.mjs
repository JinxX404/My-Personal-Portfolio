// Serves /llms.txt with public profile, skill, service, and project content
// read through the same anon access as the portfolio site.
// public/llms.txt stays as the offline fallback and must equal
// buildLlms([]) -- a test enforces the sync.

import { DEFAULT_SITE_ORIGIN, resolveSiteOrigin } from '../lib/siteOrigin.mjs';
import { projectPath } from '../../src/lib/projectSlug.mjs';

const siteOrigin = () => resolveSiteOrigin(readEnv);
const BASE_SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};
const LLMS_HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'cache-control': 'public, max-age=0, must-revalidate',
  'netlify-cdn-cache-control': 'public, s-maxage=3600, stale-while-revalidate=86400',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; sandbox",
  ...BASE_SECURITY_HEADERS,
};
const PROJECTS_PATH =
  '/rest/v1/projects?select=id,title,title_ar,created_at' +
  '&publishing_status=in.(published,in_progress)&visibility=eq.public&order=created_at.desc,id.asc';
const SETTINGS_PATH =
  '/rest/v1/portfolio_settings?select=profile,social_links,career_data&order=updated_at.desc&limit=1';
const SKILLS_PATH = '/rest/v1/skills?select=name,order_index&order=order_index.asc';
const SERVICES_PATH =
  '/rest/v1/services?select=title,title_ar,description,description_ar,deliverables,order_index&published=eq.true&order=order_index.asc';
const PAGE_SIZE = 1000;
const MAX_PROJECT_PAGES = 25;

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') return '';
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

// Titles are owner content; keep them from breaking the markdown list.
const cleanTitle = (value) => String(value ?? '').replace(/[\[\]\n\r]+/g, ' ').replace(/\s+/g, ' ').trim();

const cleanText = (value) => cleanTitle(value);
const pickText = (row, field, lang) => {
  const arabic = row?.[field + '_ar'];
  const value = lang === 'ar' && typeof arabic === 'string' && arabic.trim()
    ? arabic
    : row?.[field];
  return cleanText(value);
};

function formatSocialLabel(key) {
  return String(key || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function projectLines(rows, lang, origin) {
  const list = (Array.isArray(rows) ? rows : [])
    .filter((project) => project && typeof project.id === 'string' && /^[A-Za-z0-9-]+$/.test(project.id));
  if (!list.length) return '- Sitemap (all project pages): ' + origin + '/sitemap.xml';
  return list.map((project) => {
    const title = pickText(project, 'title', lang) || project.id;
    const slugPath = projectPath(project, list);
    const path = lang === 'ar' ? '/ar' + slugPath : slugPath;
    return '- [' + title + '](' + origin + path + ')';
  }).join('\n');
}

function serviceLines(rows, lang) {
  return (Array.isArray(rows) ? rows : [])
    .filter((service) => service && service.published !== false)
    .sort((a, b) => (a.order_index || 0) - (b.order_index || 0))
    .map((service) => {
      const title = pickText(service, 'title', lang);
      if (!title) return '';
      const description = pickText(service, 'description', lang);
      const deliverables = (Array.isArray(service.deliverables) ? service.deliverables : [])
        .map((item) => pickText(item, 'text', lang))
        .filter(Boolean);
      return [
        '- ' + title + (description ? ': ' + description : ''),
        ...deliverables.map((item) => '  - ' + item),
      ].join('\n');
    })
    .filter(Boolean);
}

function timelineLines(rows, lang) {
  return (Array.isArray(rows) ? rows : [])
    .map((item) => {
      const title = pickText(item, 'title', lang);
      const company = pickText(item, 'company', lang);
      const year = pickText(item, 'year', lang);
      const role = [title, company].filter(Boolean).join(lang === 'ar' ? ' \u0641\u064a ' : ' at ');
      return role ? '- ' + role + (year ? ' (' + year + ')' : '') : '';
    })
    .filter(Boolean);
}

function publicProfileLinks(socialLinks) {
  return Object.entries(socialLinks || {})
    .filter(([key, value]) => String(key).toLowerCase() !== 'email'
      && String(key).toLowerCase() !== 'leetcode'
      && typeof value === 'string'
      && /^https?:\/\//i.test(value.trim())
      && !/(^|[/.])leetcode\.com([/:?#]|$)/i.test(value.trim()))
    .map(([key, value]) => '- ' + formatSocialLabel(key) + ': ' + value.trim());
}

export function buildLlms(projects = [], {
  origin = DEFAULT_SITE_ORIGIN,
  settings = {},
  skills = [],
  services = [],
} = {}) {
  const profile = settings?.profile || {};
  const socialLinks = settings?.social_links || {};
  const careerData = settings?.career_data || {};
  const timeline = Array.isArray(careerData.timeline) ? careerData.timeline : [];
  const expandName = (value, short, full) => (value === short ? full : value);
  const name = expandName(
    pickText(profile, 'full_name', 'en'),
    'Moataz Mohammed', 'Moataz Mohammed Mohammed',
  ) || 'Moataz Mohammed Mohammed';
  const nameAr = expandName(
    cleanText(profile?.full_name_ar),
    'معتز محمد', 'معتز محمد محمد',
  ) || 'معتز محمد محمد';
  const role = pickText(profile, 'title', 'en');
  const roleAr = pickText(profile, 'title', 'ar') || role;
  const location = pickText(profile, 'location', 'en');
  const locationAr = pickText(profile, 'location', 'ar') || location;
  const bio = pickText(profile, 'bio', 'en') || pickText(profile, 'intro', 'en') || pickText(profile, 'hero_bio', 'en');
  const bioAr = pickText(profile, 'bio', 'ar') || pickText(profile, 'intro', 'ar') || pickText(profile, 'hero_bio', 'ar');
  const skillNames = [...new Set((Array.isArray(skills) ? skills : [])
    .map((item) => cleanText(typeof item === 'string' ? item : item?.name))
    .filter(Boolean))];
  const socialLines = publicProfileLinks(socialLinks);
  const englishAbout = [
    name ? '- Name: ' + name : '',
    role ? '- Role: ' + role : '',
    location ? '- Location: ' + location : '',
    bio ? '- About: ' + bio : '',
    skillNames.length ? '- Skills: ' + skillNames.join(', ') : '',
  ].filter(Boolean);
  const arabicAbout = [
    nameAr ? '- الاسم: ' + nameAr : '',
    roleAr ? '- المسمى المهني: ' + roleAr : '',
    locationAr ? '- الموقع: ' + locationAr : '',
    bioAr ? '- نبذة: ' + bioAr : '',
    skillNames.length ? '- التقنيات: ' + skillNames.join(', ') : '',
  ].filter(Boolean);
  const englishCareer = timelineLines(timeline, 'en');
  const arabicCareer = timelineLines(timeline, 'ar');
  const englishServices = serviceLines(services, 'en');
  const arabicServices = serviceLines(services, 'ar');
  const heading = [name || 'Portfolio', role].filter(Boolean).join(' | ');

  return [
    '# ' + heading,
    '',
    '## Pages (English)',
    '',
    '- Home: ' + origin + '/',
    '- Projects: ' + origin + '/projects',
    '- About: ' + origin + '/about-story',
    '- Privacy: ' + origin + '/privacy',
    '- Sitemap: ' + origin + '/sitemap.xml',
    '',
    '## About',
    '',
    ...(englishAbout.length ? englishAbout : ['- Portfolio details are available on the site.']),
    '',
    ...(englishCareer.length ? ['## Career and education', '', ...englishCareer, ''] : []),
    ...(englishServices.length ? ['## Services', '', ...englishServices, ''] : []),
    ...(socialLines.length ? ['## Profiles', '', ...socialLines, ''] : []),
    '## Projects (English)',
    '',
    projectLines(projects, 'en', origin),
    '',
    '## الصفحات (العربية)',
    '',
    '- الرئيسية: ' + origin + '/ar',
    '- المشاريع: ' + origin + '/ar/projects',
    '- عني: ' + origin + '/ar/about-story',
    '- الخصوصية: ' + origin + '/ar/privacy',
    '',
    '## نبذة',
    '',
    ...(arabicAbout.length ? arabicAbout : ['- تفاصيل المعرض متاحة على الموقع.']),
    '',
    ...(arabicCareer.length ? ['## الخبرات والتعليم', '', ...arabicCareer, ''] : []),
    ...(arabicServices.length ? ['## الخدمات', '', ...arabicServices, ''] : []),
    '## المشاريع (العربية)',
    '',
    projectLines(projects, 'ar', origin),
    '',
  ].join('\n');
}

async function loadRows(path, { fetchImpl = fetch, supabaseUrl: urlOverride, anonKey: keyOverride, signal, onFailure = () => {} } = {}) {
  const supabaseUrl = (urlOverride ?? (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL'))).replace(/\/+$/, '');
  const anonKey = keyOverride ?? (readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('SUPABASE_ANON_KEY'));
  if (!supabaseUrl || !anonKey) { onFailure(); return []; }
  try {
    const response = await fetchImpl(`${supabaseUrl}${path}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
      signal: signal || AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      onFailure();
      console.error(`llms: Supabase HTTP ${response.status}`);
      return [];
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('Unexpected response');
    return rows;
  } catch (error) {
    onFailure();
    console.error('llms: request failed', error?.name);
    return [];
  }
}

export async function loadProjectRows(options = {}) {
  const projects = [];
  for (let page = 0; page < MAX_PROJECT_PAGES; page += 1) {
    const rows = await loadRows(`${PROJECTS_PATH}&limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`, options);
    projects.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    if (page === MAX_PROJECT_PAGES - 1) options.onFailure?.();
  }
  return projects;
}

export async function loadPortfolioSettings(options = {}) {
  const rows = await loadRows(SETTINGS_PATH, options);
  return rows[0] || null;
}

export async function loadSkillRows(options = {}) {
  return loadRows(SKILLS_PATH, options);
}

export async function loadServiceRows(options = {}) {
  return loadRows(SERVICES_PATH, options);
}

let llmsCache = null;
const utf8Encoder = new TextEncoder();

function buildLlmsResponse(entry, method) {
  return new Response(method === 'HEAD' ? null : entry.text, {
    status: 200,
    headers: {
      ...entry.headers,
      'content-length': String(utf8Encoder.encode(entry.text).length),
    },
  });
}

export default async (request) => {
  const method = request?.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', ...BASE_SECURITY_HEADERS } });
  }
  if (llmsCache && Date.now() - llmsCache.at < 5 * 60 * 1000) {
    return buildLlmsResponse(llmsCache, method);
  }
  let complete = true;
  const options = { signal: AbortSignal.timeout(3500), onFailure: () => { complete = false; } };
  const [projects, settings, skills, services] = await Promise.all([
    loadProjectRows(options),
    loadPortfolioSettings(options),
    loadSkillRows(options),
    loadServiceRows(options),
  ]);
  const cacheable = complete && settings && projects.length;
  const entry = {
    text: buildLlms(projects, { origin: siteOrigin(), settings, skills, services }),
    headers: cacheable ? LLMS_HEADERS : {
      ...LLMS_HEADERS, 'cache-control': 'no-store', 'netlify-cdn-cache-control': 'no-store',
    },
    at: Date.now(),
  };
  if (cacheable) llmsCache = entry;
  return buildLlmsResponse(entry, method);
};

// Takes precedence over public/llms.txt, which stays as the offline fallback.
export const config = {
  path: '/llms.txt',
};
