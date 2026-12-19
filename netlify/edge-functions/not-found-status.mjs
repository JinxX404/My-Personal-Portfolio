// Unknown addresses should answer 404. The SPA shell still renders the
// not-found page. Real files and known routes stay 200.
// A /projects/<uuid> that the database does not have is also 404. A failed
// lookup stays 200 so a Supabase blip does not hide a real project.
//
// Missing assets (#128): /assets/*, /fonts/*, /screenshot-slices/* and any
// other dotted path used to fall through to the SPA shell -- 200 text/html
// with the path's 1-year immutable Cache-Control, so a stale tab asking
// for a retired hashed chunk got HTML-as-JS cached for a year. Those now
// answer a plain-text 404 with no-store. Only HTML answers are rewritten:
// a real file answers with its own content type and passes through.
import { canonicalPath, htmlStatus, isAppRoute, isStaticAssetPath, isUuid } from '../../src/lib/styleD.mjs';

const EXTRA_STATIC_ASSETS = new Set(['/error-init.js']);
const PROJECT_CACHE_TTL_MS = 30 * 1000;
const PROJECT_UNKNOWN_TTL_MS = 5 * 1000;
const PROJECT_CACHE_MAX = 500;
const projectCache = new Map();

export function clearProjectExistsCache() {
  projectCache.clear();
}

function isKnownStaticAsset(pathname) {
  const clean = String(pathname || '').split('?')[0].toLowerCase();
  return EXTRA_STATIC_ASSETS.has(clean) || isStaticAssetPath(pathname);
}

function projectUuid(pathname) {
  const match = pathname.match(/^\/(?:(?:ar\/)?projects|case-study-detail)\/([^/]+)\/?$/);
  if (!match) return null;
  let slug = match[1];
  try { slug = decodeURIComponent(slug); } catch { /* keep raw */ }
  return isUuid(slug) ? slug : null;
}

function env(name) {
  try {
    const value = globalThis.Netlify?.env?.get(name);
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

/** true = public row exists, false = confirmed missing, null = unknown. */
async function projectExists(id) {
  const keyName = id.toLowerCase();
  const cached = projectCache.get(keyName);
  if (cached && cached.expires > Date.now()) return cached.value;

  const base = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL')).replace(/\/+$/, '');
  const key = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');
  if (!base || !key) return null;
  let result = null;
  try {
    const response = await fetch(
      `${base}/rest/v1/projects?id=eq.${id}&select=id&visibility=eq.public&publishing_status=in.(published,in_progress)`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(1500),
      },
    );
    if (response.ok) {
      const rows = await response.json();
      result = Array.isArray(rows) && rows.length > 0;
    }
  } catch {
    result = null;
  }
  const ttl = result === null ? PROJECT_UNKNOWN_TTL_MS : PROJECT_CACHE_TTL_MS;
  projectCache.set(keyName, { value: result, expires: Date.now() + ttl });
  if (projectCache.size > PROJECT_CACHE_MAX) {
    projectCache.delete(projectCache.keys().next().value);
  }
  return result;
}

export default async (request, context) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return context.next();
  const url = new URL(request.url);
  const { pathname } = url;
  const canonical = canonicalPath(pathname);
  if (canonical && canonical.startsWith('/') && !canonical.startsWith('//') && !canonical.startsWith('/\\')) {
    const target = new URL(url.origin);
    target.pathname = canonical;
    target.search = url.search;
    if (target.origin === url.origin) return Response.redirect(target.toString(), 301);
  }
  const id = projectUuid(pathname);
  const exists = id ? await projectExists(id) : null;
  // App routes are never assets: /index.html is dotted but is the home
  // page, and must stay 200 (it was rewritten to a 404 shell).
  const assetShaped = !isAppRoute(pathname)
    && (isKnownStaticAsset(pathname) || /\.[a-z0-9]{1,12}$/i.test(pathname));
  if (htmlStatus({ pathname, projectExists: exists }) !== 404 && !assetShaped) return context.next();

  const response = await context.next();
  if (!response) return response;
  const type = response.headers.get('content-type') || '';
  if (!type.includes('text/html')) return response;

  // Asset-shaped path answered with the HTML shell = the file is missing.
  // The netlify.toml 404 rules may already have set the status;
  // either way the body and the immutable cache header must go.
  if (assetShaped && !/\.html$/i.test(pathname)) {
    if (response.status !== 200 && response.status !== 404) return response;
    return new Response(request.method === 'HEAD' ? null : 'Not found\n', {
      status: 404,
      statusText: 'Not Found',
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  if (response.status !== 200 && response.status !== 404) return response;
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.set('cache-control', 'no-store');
  headers.set('x-robots-tag', 'noindex');
  return new Response(request.method === 'HEAD' ? null : response.body, {
    status: 404,
    statusText: 'Not Found',
    headers,
  });
};

export const config = {
  path: '/*',
  excludedPath: [
    '/cv',
    '/robots.txt',
    '/sitemap.xml',
    '/llms.txt',
    '/favicon.svg',
    '/favicon.ico',
    '/favicon-32.png',
    '/apple-touch-icon.png',
    '/icon-192.png',
    '/icon-512.png',
    '/icon-maskable-512.png',
    '/manifest.json',
    '/manifest-ar.json',
    '/image-variants.json',
    '/screenshot-slices.json',
    '/theme-init.js',
    '/error-init.js',
    '/fonts-deferred.css',
    '/og-image.jpg',
    '/og-image-ar.jpg',
    '/.well-known/*',
    '/.netlify/functions/cv',
    '/.netlify/functions/track',
    '/.netlify/functions/contact-submit',
    '/.netlify/functions/contact-reply',
    '/.netlify/functions/ga-history',
    '/.netlify/functions/search-console',
    '/.netlify/functions/rag-chat',
    '/.netlify/functions/rag-reindex',
    '/.netlify/functions/sitemap',
    '/.netlify/functions/robots',
    '/.netlify/functions/llms',
  ],
  onError: 'bypass',
};
