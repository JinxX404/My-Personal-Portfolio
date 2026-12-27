// Serves /sitemap.xml with every public project page, read from Supabase with
// the anon key (the same rows the public site can already read). If Supabase is
// unreachable it still answers with the fixed pages, so crawlers never get a 5xx.

import { DEFAULT_SITE_ORIGIN, resolveSiteOrigin } from '../lib/siteOrigin.mjs';
import { projectPath } from '../../src/lib/projectSlug.mjs';

const siteOrigin = () => resolveSiteOrigin(readEnv);
const STATIC_PATHS = [
  '/',
  '/projects',
  '/about-story',
  '/privacy',
];
const PROJECTS_PATH =
  '/rest/v1/projects?select=id,title,updated_at,created_at' +
  '&publishing_status=in.(published,in_progress)&visibility=eq.public&order=created_at.desc';
// Was missing the /rest/v1/ prefix, so the settings fetch always failed
// (host-mangled URL) and static lastmod always fell back to the newest
// project date. Newest row first, matching the /cv function.
const SETTINGS_PATH =
  '/rest/v1/portfolio_settings?select=updated_at&order=updated_at.desc&limit=1';
const PAGE_SIZE = 1000;
// A sitemap file may hold 50,000 URLs; EN+AR pairs cap projects at 25k.
const MAX_PROJECT_PAGES = 25;

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') {
    return '';
  }
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

const escapeXml = (value) =>
  String(value).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);

const isoDate = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : '';
};

const arabicPath = (path) => (path === '/' ? '/ar' : `/ar${path}`);

/**
 * Date the static pages' own content/schema last changed in code
 * (2026-12-16: full-name Person schema + llms.txt; home also gained the
 * RAG teaser 2026-12-15/16). Bump this when static-page content changes
 * in code, so lastmod does not stay pinned to an older settings-row date
 * while the served pages have actually changed.
 */
export const STATIC_CONTENT_UPDATED = '2026-12-27';

/**
 * Stable lastmod for the static pages: the newest of the settings row's
 * updated_at, the static-content code date above, and (only when neither
 * is known) the newest project date. Never today's date: a lastmod that
 * changes every day teaches crawlers to ignore it.
 */
export function staticLastmodFor({ settingsUpdatedAt, projects = [], contentUpdatedAt = STATIC_CONTENT_UPDATED } = {}) {
  const candidates = [isoDate(settingsUpdatedAt), isoDate(contentUpdatedAt)].filter(Boolean);
  if (candidates.length) return candidates.sort().at(-1);
  let newest = '';
  for (const p of projects) {
    const date = isoDate(p?.updated_at || p?.created_at);
    if (date && date > newest) newest = date;
  }
  return newest;
}

// Every page is listed in English and Arabic (/ar), each with hreflang links to
// both versions plus x-default (English), as Google asks for bilingual sites.
export function buildSitemap(projects = [], { staticLastmod = '', origin = DEFAULT_SITE_ORIGIN } = {}) {
  const rows = (Array.isArray(projects) ? projects : [])
    .filter((p) => p && typeof p.id === 'string' && /^[A-Za-z0-9-]+$/.test(p.id));
  // Home/projects list change whenever a project changes, so their
  // lastmod tracks the newest project row automatically instead of
  // going stale until someone bumps a code date.
  const newestProject = rows.map((p) => isoDate(p.updated_at || p.created_at)).filter(Boolean).sort().at(-1) || '';
  const listLastmod = [staticLastmod, newestProject].filter(Boolean).sort().at(-1) || '';
  const pages = [
    ...STATIC_PATHS.map((path) => ({
      path,
      lastmod: path === '/' || path === '/projects' ? listLastmod : staticLastmod,
    })),
    ...rows.map((p) => ({
      path: projectPath(p, rows),
      lastmod: isoDate(p.updated_at || p.created_at),
    })),
  ];
  const body = pages
    .flatMap(({ path, lastmod }) => {
      const en = `${origin}${path}`;
      const ar = `${origin}${arabicPath(path)}`;
      const links = [
        `    <xhtml:link rel="alternate" hreflang="en" href="${escapeXml(en)}"/>`,
        `    <xhtml:link rel="alternate" hreflang="ar" href="${escapeXml(ar)}"/>`,
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(en)}"/>`,
      ].join('\n');
      return [en, ar].map(
        (loc) =>
          `  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n${links}\n  </url>`
      );
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${body}\n</urlset>\n`;
}

async function loadRows(path, { fetchImpl = fetch, supabaseUrl: urlOverride, anonKey: keyOverride } = {}) {
  const supabaseUrl = (urlOverride ?? (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL'))).replace(/\/+$/, '');
  const anonKey = keyOverride ?? (readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('SUPABASE_ANON_KEY'));
  if (!supabaseUrl || !anonKey) return [];
  try {
    const response = await fetchImpl(`${supabaseUrl}${path}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
      // Bounded: a hung Supabase must not hang the sitemap for crawlers;
      // the static-pages fallback answers instead.
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined,
    });
    if (!response.ok) {
      console.error(`sitemap: Supabase HTTP ${response.status}`);
      return [];
    }
    const rows = await response.json();
    return Array.isArray(rows) ? rows : [];
  } catch (error) {
    console.error(`sitemap: ${error instanceof Error ? error.message : 'request failed'}`);
    return [];
  }
}

/**
 * Every public project row, paginated: PostgREST caps a response at
 * 1000 rows by default, so an unpaginated query would silently drop
 * project pages from the sitemap once the portfolio grew past that.
 */
export async function loadProjectRows(options = {}) {
  const projects = [];
  for (let page = 0; page < MAX_PROJECT_PAGES; page += 1) {
    const rows = await loadRows(
      `${PROJECTS_PATH}&limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`,
      options,
    );
    projects.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return projects;
}

const BASE_SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};
const SITEMAP_HEADERS = {
  'content-type': 'application/xml; charset=utf-8',
  // Crawlers re-read often enough; the CDN keeps Supabase load low.
  'cache-control': 'public, max-age=0, must-revalidate',
  'netlify-cdn-cache-control': 'public, s-maxage=3600, stale-while-revalidate=86400',
  // Function responses bypass netlify.toml [[headers]], so the
  // security headers are repeated here.
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; sandbox",
  ...BASE_SECURITY_HEADERS,
};
const utf8Encoder = new TextEncoder();

function buildSitemapResponse(entry, method) {
  return new Response(method === 'HEAD' ? null : entry.xml, {
    status: 200,
    headers: {
      ...entry.headers,
      'content-length': String(utf8Encoder.encode(entry.xml).length),
    },
  });
}

let sitemapCache = null;
export default async (request) => {
  const method = request?.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', ...BASE_SECURITY_HEADERS } });
  }
  if (sitemapCache && Date.now() - sitemapCache.at < 5 * 60 * 1000) {
    return buildSitemapResponse(sitemapCache, method);
  }
  const [projects, settingsRows] = await Promise.all([
    loadProjectRows(),
    loadRows(SETTINGS_PATH),
  ]);
  const entry = {
    xml: buildSitemap(projects, {
      origin: siteOrigin(),
      staticLastmod: staticLastmodFor({
        settingsUpdatedAt: settingsRows[0]?.updated_at,
        projects,
      }),
    }),
    headers: SITEMAP_HEADERS,
    at: Date.now(),
  };
  // Never cache a degraded answer (Supabase down => static pages only)
  // in memory; the next crawler hit should retry the real query.
  if (projects.length > 0 || settingsRows.length > 0) {
    sitemapCache = entry;
  }
  return buildSitemapResponse(entry, method);
};

// Takes precedence over public/sitemap.xml, which stays as the offline fallback.
export const config = {
  path: '/sitemap.xml',
};
