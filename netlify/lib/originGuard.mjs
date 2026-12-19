// Shared Origin / Sec-Fetch-Site allowlist for public POST endpoints
// (contact-submit, track, rag-chat).
// - Localhost origins are allowed only outside Netlify production context.
// - ALLOW_PREVIEW_ORIGINS=1 scopes previews strictly to this site's Netlify host.
// - Non-local origins must use https:.
// - Sec-Fetch-Site: cross-site is always rejected.

const PRODUCTION_HOSTS = ['moatazz.site', 'www.moatazz.site'];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const PREVIEW_HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?--)?moatazportfolio\.netlify\.app$/;

function readEnvValue(env, name) {
  if (typeof env !== 'function') return '';
  const value = env(name);
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeHost(raw) {
  return String(raw || '').trim().replace(/\.+$/, '').toLowerCase();
}

export function isProductionContext(env) {
  return readEnvValue(env, 'CONTEXT').toLowerCase() === 'production';
}

export function isLocalHost(host) {
  return LOCAL_HOSTS.has(normalizeHost(host));
}

export function isAllowedPreviewHost(host) {
  return PREVIEW_HOST_RE.test(normalizeHost(host));
}

function extraAllowedHosts(env) {
  const raw = readEnvValue(env, 'ALLOWED_ORIGINS') || readEnvValue(env, 'SITE_ORIGIN');
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => {
      const trimmed = entry.trim();
      if (!trimmed) return '';
      try {
        return normalizeHost(new URL(trimmed).hostname);
      } catch {
        return normalizeHost(trimmed);
      }
    })
    .filter(Boolean);
}

export function isAllowedHost(host, env) {
  const normalized = normalizeHost(host);
  if (!normalized) return false;
  if (isLocalHost(normalized)) {
    return !isProductionContext(env);
  }
  const allowed = new Set([...PRODUCTION_HOSTS, ...extraAllowedHosts(env)]);
  if (allowed.has(normalized)) return true;
  if (readEnvValue(env, 'ALLOW_PREVIEW_ORIGINS') === '1' && isAllowedPreviewHost(normalized)) {
    return true;
  }
  return false;
}

export function isAllowedOrigin(origin, env) {
  if (origin == null || origin === '') return true;
  let parsed;
  try {
    parsed = new URL(String(origin));
  } catch {
    return false;
  }
  const host = normalizeHost(parsed.hostname);
  if (!host) return false;
  if (isLocalHost(host)) {
    return !isProductionContext(env) && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
  }
  return parsed.protocol === 'https:' && isAllowedHost(host, env);
}

export function isRequestOriginAllowed(req, env) {
  const fetchSite = (req?.headers?.get?.('sec-fetch-site') || '').trim().toLowerCase();
  if (fetchSite === 'cross-site') return false;
  const origin = req?.headers?.get?.('origin');
  if (origin) return isAllowedOrigin(origin, env);
  return true;
}
