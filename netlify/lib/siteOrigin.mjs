// Canonical site origin for server-side output (#149): SITE_ORIGIN env
// wins, the production domain is the fallback. One resolver so robots,
// sitemap, /cv, contact alerts and Search Console cannot drift apart
// when the domain changes.
export const DEFAULT_SITE_ORIGIN = 'https://moatazz.site';

/** Validated origin (no trailing slash) from a readEnv(name) function. */
export function resolveSiteOrigin(readEnv) {
  const raw = typeof readEnv === 'function' ? readEnv('SITE_ORIGIN') : '';
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const url = new URL(raw.trim());
      const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
      if (url.protocol === 'https:' || (local && url.protocol === 'http:')) {
        return url.origin;
      }
    } catch { /* fall through to the default */ }
  }
  return DEFAULT_SITE_ORIGIN;
}

/** Hostname of the resolved origin, e.g. for sc-domain: properties. */
export function resolveSiteHost(readEnv) {
  return new URL(resolveSiteOrigin(readEnv)).hostname;
}
