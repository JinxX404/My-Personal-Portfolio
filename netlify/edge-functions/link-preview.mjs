// Per-page link previews: title, description, canonical, hreflang, Open Graph
// and Twitter tags in the HTML itself, so WhatsApp, LinkedIn, X, Facebook and
// search engines see the right page (they do not run JavaScript).
//
// Safe by design: any error, timeout, missing setting or non-HTML response
// serves the page unchanged (and `onError: 'bypass'` covers crashes).
import { buildPreview, injectHead, projectIdFromPath } from '../../src/lib/linkPreview.mjs';
import { stripLanguage } from '../../src/i18n/paths.mjs';
import { isUuid } from '../../src/lib/styleD.mjs';
import { findProjectBySlugOrId } from '../../src/lib/projectSlug.mjs';

const TTL_MS = 5 * 60 * 1000; // data cache per edge instance
const FETCH_TIMEOUT_MS = 1500;
const PROJECT_COLUMNS = [
  'id', 'title', 'title_ar', 'description', 'description_ar', 'meta_title', 'meta_title_ar',
  'meta_description', 'meta_description_ar', 'hero_images', 'screenshots', 'publishing_status', 'visibility',
  'tags', 'technologies', 'published_at', 'created_at', 'updated_at', 'repository_url',
];
const SHARE_COLUMNS = ['share_image', 'share_image_ar'];

const cache = new Map();

function env(name) {
  try {
    const value = globalThis.Netlify?.env?.get(name);
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

async function rest(path) {
  const base = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL')).replace(/\/+$/, '');
  const key = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');
  if (!base || !key) return { ok: false };
  const response = await fetch(`${base}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) return { ok: false, status: response.status, body: await response.text().catch(() => '') };
  return { ok: true, rows: await response.json() };
}

/** Cached lookup; failures are cached briefly so a Supabase outage costs one timeout per minute. */
async function cached(key, load) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  let value;
  try {
    value = await load();
  } catch {
    value = undefined;
  }
  cache.set(key, { value, expires: Date.now() + (value === undefined || value === null ? 60 * 1000 : TTL_MS) }); // null = not-yet-published: recheck soon
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return value;
}

const loadSettings = () =>
  cached('settings', async () => {
    const result = await rest('portfolio_settings?select=profile,site_settings,seo_settings,social_links,career_data&order=updated_at.desc&limit=1');
    return result.ok ? result.rows[0] || null : undefined;
  });

const loadSkills = () =>
  cached('skills', async () => {
    const result = await rest('skills?select=name,name_ar,order_index&order=order_index.asc');
    return result.ok ? result.rows : undefined;
  });

// Share image columns come with migration 010; before it, ask without them.
let shareColumns = true;
const loadProject = (id) =>
  cached(`project:${id}`, async () => {
    if (!isUuid(id)) return null;
    const select = (shareColumns ? [...PROJECT_COLUMNS, ...SHARE_COLUMNS] : PROJECT_COLUMNS).join(',');
    let result = await rest(`projects?select=${select}&id=eq.${encodeURIComponent(id)}&limit=1`);
    if (!result.ok && shareColumns && /share_image/.test(result.body || '')) {
      shareColumns = false;
      result = await rest(`projects?select=${PROJECT_COLUMNS.join(',')}&id=eq.${encodeURIComponent(id)}&limit=1`);
    }
    if (!result.ok) return undefined; // unknown: keep generic meta, stay indexable
    return result.rows[0] || null; // null: not found / not visible
  });

// Public project list for the crawler summary on the home page, so crawlers
// that skip JavaScript can still reach every project page.
const loadProjects = () =>
  cached('projects', async () => {
    const result = await rest('projects?select=id,title,title_ar,description,description_ar,publishing_status,visibility&publishing_status=in.(published,in_progress)&visibility=eq.public&order=created_at.desc');
    return result.ok ? result.rows : undefined;
  });

export default async (request, context) => {
  // Duplicate Netlify subdomain -> canonical domain (see not-found edge).
  try {
    const requestUrl = new URL(request.url);
    if (requestUrl.hostname === 'moatazportfolio.netlify.app') {
      requestUrl.protocol = 'https:';
      requestUrl.hostname = 'moatazz.site';
      requestUrl.port = '';
      return Response.redirect(requestUrl.toString(), 301);
    }
  } catch { /* fall through to normal serving */ }
  let response;
  if (request.headers.get('range')) {
    // A Range probe gets the raw 206 shell without the injected head
    // (#149); re-fetch the full document instead.
    try {
      const headers = new Headers(request.headers); headers.delete('range');
      response = await context.next(new Request(request, { headers }));
    } catch { response = await context.next(); }
  } else {
    response = await context.next();
  }
  let html = null;
  try {
    // 404s too: an Arabic not-found page must not ship the English home
    // head. buildPreview resolves unknown paths to localized noindex meta,
    // and the status below is preserved.
    if (request.method !== 'GET' || (response.status !== 200 && response.status !== 404)) return response;
    if (!(response.headers.get('content-type') || '').includes('text/html')) return response;

    const url = new URL(request.url);
    const projectSegment = projectIdFromPath(url.pathname);
    const basePath = stripLanguage(url.pathname);
    const isHome = basePath === '/';
    const wantsProjects = isHome || basePath === '/projects' || Boolean(projectSegment);
    const [settings, projects, skills] = await Promise.all([
      loadSettings(),
      wantsProjects ? loadProjects() : Promise.resolve([]),
      isHome ? loadSkills() : Promise.resolve([]),
    ]);
    // Slug segments resolve through the public list; UUIDs directly.
    let project;
    if (projectSegment) {
      const row = isUuid(projectSegment)
        ? null
        : findProjectBySlugOrId(Array.isArray(projects) ? projects : [], projectSegment);
      if (row || isUuid(projectSegment)) {
        project = await loadProject(row ? row.id : projectSegment);
      } else {
        // Unknown slug (list loaded, no match) = not found; list
        // failed = unknown, keep generic indexable meta.
        project = Array.isArray(projects) ? null : undefined;
      }
    }

    html = await response.text();
    const out = injectHead(html, buildPreview({ pathname: url.pathname, settings, project, projects, skills }));
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('etag');
    headers.set('x-link-preview', out ? 'on' : 'skipped');
    return new Response(out ?? html, { status: response.status, headers });
  } catch (error) {
    console.warn('link-preview: serving page unchanged', error?.name || 'error');
    // The body may already be read: rebuild the original page from it.
    return html === null ? response : new Response(html, { status: response.status, headers: response.headers });
  }
};

export const config = {
  path: '/*',
  excludedPath: [
    '/assets/*', '/screenshot-slices/*', '/image-variants/*', '/seed/*', '/.netlify/*', '/cv',
    '/sitemap.xml', '/robots.txt', '/manifest.json', '/theme-init.js', '/error-init.js',
    '/*.png', '/*.jpg', '/*.jpeg', '/*.webp', '/*.svg', '/*.ico', '/*.js', '/*.css', '/*.json', '/*.txt', '/*.xml', '/*.woff2',
  ],
  onError: 'bypass',
};
