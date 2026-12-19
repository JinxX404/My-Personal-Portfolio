// Lightweight Sentry error capture — no SDK. Sends the same sanitised
// js_error reports the own collector records to Sentry's envelope API
// via CORS-safelisted fetch keepalive, falling back to sendBeacon only
// when fetch is unavailable or throws synchronously. DSN is a public client key.
export const DEFAULT_SENTRY_DSN = 'https://5d5b8429023d3c919fa8053f0e95057e@o4512622264778752.ingest.us.sentry.io/4512622267727872';

function parseHttpUrl(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'null') return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return { origin: u.origin, hostname: u.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

function extractOriginAndHost(explicitOrigin) {
  const fromExplicit = parseHttpUrl(explicitOrigin);
  if (fromExplicit) return fromExplicit;
  if (typeof window !== 'undefined' && window.location) {
    const fromOrigin = parseHttpUrl(window.location.origin);
    if (fromOrigin) return fromOrigin;
    const fromHref = parseHttpUrl(window.location.href);
    if (fromHref) return fromHref;
    if (typeof window.location.hostname === 'string' && window.location.hostname.trim()) {
      return { origin: '', hostname: window.location.hostname.trim().toLowerCase() };
    }
  }
  return { origin: '', hostname: '' };
}

function environmentForHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (!h) return 'production';
  if (h === 'moatazz.site' || h === 'www.moatazz.site') return 'production';
  if (h === 'moatazportfolio.netlify.app' || /^[a-z0-9][a-z0-9-]*--moatazportfolio\.netlify\.app$/.test(h)) {
    return 'preview';
  }
  return 'development';
}

export function parseDsn(dsn) {
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/\//g, '');
    if (!u.username || !projectId) return null;
    return { publicKey: u.username, host: u.host, projectId, envelopeUrl: `https://${u.host}/api/${projectId}/envelope/` };
  } catch { return null; }
}

export function buildEnvelope({ dsn, message, stack = '', source = '', line = 0, col = 0, kind = 'error', path = '/', now = new Date(), environment, origin }) {
  const parsed = parseDsn(dsn);
  if (!parsed) return null;
  const runtime = extractOriginAndHost(origin);
  const derivedEnv = environmentForHost(runtime.hostname);
  const resolvedEnv = typeof environment === 'string' && environment.trim() ? environment.trim() : derivedEnv;
  const rawPath = String(path || '/');
  const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const requestUrl = runtime.origin
    ? `${runtime.origin}${normalizedPath}`
    : (resolvedEnv === 'production' ? `https://moatazz.site${normalizedPath}` : normalizedPath);
  const eventId = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const event = {
    event_id: eventId, timestamp: now.toISOString(), platform: 'javascript', level: 'error',
    logger: 'portfolio-collector', environment: resolvedEnv,
    exception: { values: [{ type: kind === 'unhandledrejection' ? 'UnhandledRejection' : 'Error', value: String(message || 'Unknown error').slice(0, 500) }] },
    extra: { stack: String(stack).slice(0, 4000), source, line, col },
    request: { url: requestUrl },
    tags: { kind },
  };
  const header = JSON.stringify({ event_id: eventId, dsn, sent_at: now.toISOString() });
  const itemHeader = JSON.stringify({ type: 'event', content_type: 'application/json' });
  return { url: parsed.envelopeUrl, body: `${header}\n${itemHeader}\n${JSON.stringify(event)}\n`, publicKey: parsed.publicKey };
}

export function sendToSentry(input, { dsn, env, beacon, fetchImpl, environment, origin, allowLocal = false } = {}) {
  try {
    const payload = input && typeof input === 'object' ? input : {};
    const effectiveOrigin = origin !== undefined ? origin : payload.origin;
    const effectiveEnvironment = environment !== undefined ? environment : payload.environment;
    const runtime = extractOriginAndHost(effectiveOrigin);
    const derivedEnv = environmentForHost(runtime.hostname);
    const hasExplicitEnv = typeof effectiveEnvironment === 'string' && effectiveEnvironment.trim().length > 0;
    if (derivedEnv === 'development' && !hasExplicitEnv && !allowLocal) return false;
    const envDsn = env !== undefined
      ? (env && typeof env === 'object' && 'VITE_SENTRY_DSN' in env ? env.VITE_SENTRY_DSN : undefined)
      : (typeof import.meta !== 'undefined' && import.meta.env && 'VITE_SENTRY_DSN' in import.meta.env
        ? import.meta.env.VITE_SENTRY_DSN
        : undefined);
    const rawDsn = dsn !== undefined ? dsn : (envDsn !== undefined ? envDsn : DEFAULT_SENTRY_DSN);
    const resolved = typeof rawDsn === 'string' ? rawDsn.trim() : '';
    if (!resolved) return false;
    const envelope = buildEnvelope({ ...payload, dsn: resolved, origin: effectiveOrigin, environment: effectiveEnvironment });
    if (!envelope) return false;
    const url = `${envelope.url}?sentry_key=${envelope.publicKey}&sentry_version=7`;
    const f = fetchImpl !== undefined ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
    if (typeof f === 'function') {
      try {
        const req = f(url, {
          method: 'POST',
          body: envelope.body,
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          keepalive: true,
          mode: 'cors',
          credentials: 'omit',
        });
        if (req && typeof req.catch === 'function') req.catch(() => {});
        return true;
      } catch {
        // Synchronous throw from fetch: fall through to sendBeacon fallback.
      }
    }
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const sendBeacon = beacon !== undefined ? beacon : (typeof nav?.sendBeacon === 'function' ? nav.sendBeacon.bind(nav) : null);
    if (typeof sendBeacon === 'function') {
      return Boolean(sendBeacon(url, new Blob([envelope.body], { type: 'text/plain;charset=UTF-8' })));
    }
    return false;
  } catch { return false; }
}
