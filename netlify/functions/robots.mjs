// Serves /robots.txt with the Sitemap line built from SITE_ORIGIN
// (#149), so a domain change is an env change, not a code edit.
// public/robots.txt stays as the static fallback if this function is
// ever unavailable; keep the disallow list in both in sync.
import { resolveSiteOrigin } from '../lib/siteOrigin.mjs';

const DISALLOW = [
  '/admin',
  '/admin-dashboard',
  '/services-manager',
  '/project-manager',
  '/skills-manager',
  '/projects-manager',
  '/settings-manager',
  '/messages-manager',
  '/login',
  '/forgot-password',
  '/reset-password',
  // Crawlers hitting /cv inflate the download conversion count.
  '/cv',
];

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') return '';
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** robots.txt body for one origin. Pure. */
export function buildRobots(origin) {
  return [
    'User-agent: *',
    'Allow: /',
    '',
    ...DISALLOW.map((path) => `Disallow: ${path}`),
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

export function createRobotsHandler({ env = readEnv } = {}) {
  return async (request) => {
    const method = request?.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', ...SECURITY_HEADERS } });
    }
    const body = buildRobots(resolveSiteOrigin(env));
    return new Response(method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'content-length': String(new TextEncoder().encode(body).length),
        'cache-control': 'public, max-age=3600',
        ...SECURITY_HEADERS,
      },
    });
  };
}

export default createRobotsHandler();

// Takes precedence over public/robots.txt, which stays as the fallback.
export const config = {
  path: '/robots.txt',
};
