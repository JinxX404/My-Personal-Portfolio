// Serves /llms.txt with every public project URL enumerated, read from
// Supabase with the anon key (the same rows the public site can already
// read), so the list cannot go stale when a project is published (#139).
// If Supabase is unreachable it still answers with the fixed pages.
// public/llms.txt stays as the offline fallback and must equal
// buildLlms([]) -- a test enforces the sync.

import { DEFAULT_SITE_ORIGIN, resolveSiteOrigin } from '../lib/siteOrigin.mjs';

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
  '&publishing_status=in.(published,in_progress)&visibility=eq.public&order=created_at.desc';
const PAGE_SIZE = 1000;
const MAX_PROJECT_PAGES = 25;

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') return '';
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

// Titles are owner content; keep them from breaking the markdown list.
const cleanTitle = (value) => String(value ?? '').replace(/[\[\]\n\r]+/g, ' ').replace(/\s+/g, ' ').trim();

export function buildLlms(projects = [], { origin = DEFAULT_SITE_ORIGIN } = {}) {
  const rows = (Array.isArray(projects) ? projects : [])
    .filter((p) => p && typeof p.id === 'string' && /^[A-Za-z0-9-]+$/.test(p.id));
  const projectLines = (lang) => rows.length
    ? rows.map((p) => {
      const title = cleanTitle(lang === 'ar' ? p.title_ar || p.title : p.title) || p.id;
      const path = lang === 'ar' ? `/ar/projects/${p.id}` : `/projects/${p.id}`;
      return `- [${title}](${origin}${path})`;
    }).join('\n')
    : `- Sitemap (all project pages): ${origin}/sitemap.xml`;
  return `# Moataz Mohammed Mohammed — Full-Stack .NET Developer

> Personal portfolio of Moataz Mohammed Mohammed (معتز محمد محمد), also written Moataz Mohammed (معتز محمد), a Full-Stack .NET Developer based in Assiut, Egypt.

## About

- Name: Moataz Mohammed Mohammed (معتز محمد محمد), also written Moataz Mohammed (معتز محمد)
- Role: Full-Stack .NET Developer
- Location: Assiut, Egypt
- Stack: ASP.NET Core, Entity Framework Core, SQL Server, Angular, C#, JavaScript, React
- Education: IT graduate, Egyptian E-Learning University (EELU); Information Technology Institute (ITI), 9-month Professional Web Development Track; GPA 3.74

## Pages (English)

- Home: ${origin}/
- Projects: ${origin}/projects
- About: ${origin}/about-story
- Privacy: ${origin}/privacy
- Sitemap (all project pages): ${origin}/sitemap.xml

## Projects (English)

${projectLines('en')}

## Pages (Arabic)

- Home: ${origin}/ar
- Projects: ${origin}/ar/projects
- About: ${origin}/ar/about-story
- Privacy: ${origin}/ar/privacy

## Projects (Arabic)

${projectLines('ar')}

## Profiles

- GitHub: https://github.com/JinxX404
- LinkedIn: https://www.linkedin.com/in/moatazxi/

## نبذة (Arabic)

معتز محمد محمد (معتز محمد)، مطور Full-Stack متخصص في .NET، يعمل في أسيوط، مصر، ويبني تطبيقات ويب باستخدام ASP.NET Core وEntity Framework Core وSQL Server وAngular. خريج تكنولوجيا المعلومات من الجامعة المصرية للتعلم الإلكتروني (EELU)، وأكمل المسار الاحترافي لتطوير الويب لمدة 9 أشهر في معهد تكنولوجيا المعلومات (ITI).
`;
}

async function loadRows(path, { fetchImpl = fetch, supabaseUrl: urlOverride, anonKey: keyOverride } = {}) {
  const supabaseUrl = (urlOverride ?? (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL'))).replace(/\/+$/, '');
  const anonKey = keyOverride ?? (readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('SUPABASE_ANON_KEY'));
  if (!supabaseUrl || !anonKey) return [];
  try {
    const response = await fetchImpl(`${supabaseUrl}${path}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined,
    });
    if (!response.ok) {
      console.error(`llms: Supabase HTTP ${response.status}`);
      return [];
    }
    const rows = await response.json();
    return Array.isArray(rows) ? rows : [];
  } catch (error) {
    console.error(`llms: ${error instanceof Error ? error.message : 'request failed'}`);
    return [];
  }
}

export async function loadProjectRows(options = {}) {
  const projects = [];
  for (let page = 0; page < MAX_PROJECT_PAGES; page += 1) {
    const rows = await loadRows(`${PROJECTS_PATH}&limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`, options);
    projects.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return projects;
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
  const projects = await loadProjectRows();
  const entry = {
    text: buildLlms(projects, { origin: siteOrigin() }),
    headers: LLMS_HEADERS,
    at: Date.now(),
  };
  // Never cache a degraded answer (Supabase down => no project list).
  if (projects.length > 0) llmsCache = entry;
  return buildLlmsResponse(entry, method);
};

// Takes precedence over public/llms.txt, which stays as the offline fallback.
export const config = {
  path: '/llms.txt',
};
