// Lightweight Sentry error capture — no SDK. Sends the same sanitised
// js_error reports the own collector records to Sentry's envelope API
// via sendBeacon/fetch keepalive. DSN is a public client key.
export const DEFAULT_SENTRY_DSN = 'https://5d5b8429023d3c919fa8053f0e95057e@o4512622264778752.ingest.us.sentry.io/4512622267727872';

export function parseDsn(dsn) {
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/\//g, '');
    if (!u.username || !projectId) return null;
    return { publicKey: u.username, host: u.host, projectId, envelopeUrl: `https://${u.host}/api/${projectId}/envelope/` };
  } catch { return null; }
}

export function buildEnvelope({ dsn, message, stack = '', source = '', line = 0, col = 0, kind = 'error', path = '/', now = new Date() }) {
  const parsed = parseDsn(dsn);
  if (!parsed) return null;
  const eventId = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const event = {
    event_id: eventId, timestamp: now.toISOString(), platform: 'javascript', level: 'error',
    logger: 'portfolio-collector', environment: 'production',
    exception: { values: [{ type: kind === 'unhandledrejection' ? 'UnhandledRejection' : 'Error', value: String(message || 'Unknown error').slice(0, 500) }] },
    extra: { stack: String(stack).slice(0, 4000), source, line, col },
    request: { url: `https://moatazz.site${path}` },
    tags: { kind },
  };
  const header = JSON.stringify({ event_id: eventId, dsn, sent_at: now.toISOString() });
  const itemHeader = JSON.stringify({ type: 'event', content_type: 'application/json' });
  return { url: parsed.envelopeUrl, body: `${header}\n${itemHeader}\n${JSON.stringify(event)}\n`, publicKey: parsed.publicKey };
}

export function sendToSentry(input, { dsn, beacon, fetchImpl } = {}) {
  try {
    const resolved = dsn || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SENTRY_DSN) || DEFAULT_SENTRY_DSN;
    if (!resolved) return false;
    const env = buildEnvelope({ ...input, dsn: resolved });
    if (!env) return false;
    const url = `${env.url}?sentry_key=${env.publicKey}&sentry_version=7`;
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const sendBeacon = beacon || nav?.sendBeacon?.bind(nav);
    if (sendBeacon && sendBeacon(url, new Blob([env.body], { type: 'application/x-sentry-envelope' }))) return true;
    const f = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!f) return false;
    f(url, { method: 'POST', body: env.body, headers: { 'Content-Type': 'application/x-sentry-envelope' }, keepalive: true }).catch(() => {});
    return true;
  } catch { return false; }
}
