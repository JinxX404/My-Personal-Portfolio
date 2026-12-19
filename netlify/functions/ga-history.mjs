// GA history for the admin analytics dashboard (issue #91, phase 2).
// Server-side only: the browser sends its Supabase admin session token,
// this function verifies the caller is an admin (auth/v1/user +
// public.is_admin() RPC, AAL2 when a TOTP factor is enrolled — same
// gate as the admin UI), then queries the GA4 Data API with a Google
// service account from GA_SERVICE_ACCOUNT_JSON. No new dependencies:
// the OAuth2 JWT assertion is signed with node:crypto (RS256).
//
// When GA_SERVICE_ACCOUNT_JSON is not set the function answers
// { configured: false } so the dashboard shows setup instructions
// instead of an error. Responses are cached in memory for 1 hour;
// GA data is delayed anyway and the Data API has quotas.
import { createPrivateKey, createSign } from 'node:crypto';
import { checkRateLimit } from '../lib/rateLimit.mjs';

const DEFAULT_PROPERTY_ID = '569084014';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GA_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const CACHE_TTL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const REQUEST_BUDGET_MS = 9000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;
const REFRESH_COOLDOWN_MS = 60 * 1000;
const AUTH_IP_LIMIT = 20;
const AUTH_IP_WINDOW_MS = 60 * 1000;
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

export function clientIpFrom(req, context) {
  return context?.ip || req?.headers?.get?.('x-nf-client-connection-ip') || 'unknown';
}

export function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') {
    return '';
  }
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

export const base64url = (input) => Buffer.from(input)
  .toString('base64')
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/, '');

/** JWT claim set for the service-account OAuth2 assertion. Pure. */
export function assertionClaims(serviceAccount, nowSeconds, scope = GA_SCOPE) {
  return {
    iss: serviceAccount.client_email,
    scope,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
}

/** Signed RS256 assertion for the token exchange. */
export function signAssertion(serviceAccount, nowSeconds, signImpl = createSign, scope = GA_SCOPE) {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify(assertionClaims(serviceAccount, nowSeconds, scope)));
  const unsigned = `${header}.${claims}`;
  const signer = signImpl('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${base64url(signer.sign(serviceAccount.private_key))}`;
}

/**
 * Parse GA_SERVICE_ACCOUNT_JSON; null when missing/invalid. Never throws
 * and never logs the value.
 *
 * Robust to how the value survived env-var entry: plain JSON,
 * backslash-escaped JSON (Netlify .env import), double-stringified,
 * single-quoted, base64 — and, as a last resort, regex extraction of
 * client_email + private_key from any mangled text, reconstructing the
 * PEM (literal \n, \\n, or spaces all accepted).
 */
function normalizePem(label, body) {
  const base64 = String(body).replace(/[^A-Za-z0-9+/=]/g, '');
  if (base64.length < 100) return null;
  const lines = base64.match(/.{1,64}/g) || [];
  const pem = `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
  try { const key = createPrivateKey(pem); if (key.asymmetricKeyType !== 'rsa') return null; } catch { return null; }
  return pem;
}

function extractServiceAccount(text) {
  if (!text) return null;
  const emailMatch = text.match(/client_email\\?["']?\s*[:=]\s*\\?["']?([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/)
    || text.match(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]*iam\.gserviceaccount\.com)/);
  // PEM with real newlines, literal \n / \\n, or spaces between chunks.
  const unescaped = text.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n');
  const keyMatch = unescaped.match(/-----BEGIN ([A-Z ]*PRIVATE KEY)-----([\s\S]*?)-----END \1-----/);
  if (!emailMatch || !keyMatch) return null;
  const pem = normalizePem(keyMatch[1].trim(), keyMatch[2]);
  if (!pem) return null;
  return { client_email: emailMatch[1], private_key: pem };
}

function candidateTexts(raw) {
  const seen = new Set(); const queue = [raw.trim()]; const out = [];
  for (let depth = 0; queue.length && depth < 40; depth += 1) {
    const candidate = queue.shift();
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate); out.push(candidate);
    try {
      const parsed = JSON.parse(candidate);
      if (typeof parsed === 'string') queue.push(parsed.trim());
      else if (parsed && typeof parsed === 'object') {
        // Re-serialize so regex extraction sees clean fields.
        if (typeof parsed.client_email === 'string' || typeof parsed.private_key === 'string') {
          queue.push(JSON.stringify(parsed));
        }
      }
    } catch { /* transforms below */ }
    if (candidate.length > 1 && candidate.startsWith("'") && candidate.endsWith("'")) {
      queue.push(candidate.slice(1, -1));
    }
    try {
      const unescaped = JSON.parse(`"${candidate}"`);
      if (typeof unescaped === 'string' && unescaped !== candidate) queue.push(unescaped);
    } catch { /* raw quotes/newlines */ }
    if (candidate.includes('\\"')) queue.push(candidate.replace(/\\"/g, '"'));
    if (/^[A-Za-z0-9+/=_-]+$/.test(candidate) && candidate.length >= 40) {
      try {
        const decoded = Buffer.from(candidate, 'base64').toString('utf8').trim();
        if (decoded) queue.push(decoded);
      } catch { /* not base64 */ }
    }
  }
  return out;
}

export function parseServiceAccount(raw) {
  if (!raw || typeof raw !== 'string') return null;
  for (const text of candidateTexts(raw)) {
    const account = extractServiceAccount(text);
    if (account) return account;
  }
  return null;
}

const charClass = (ch) => (!ch ? 'other'
  : ch === '{' || ch === '}' ? 'brace'
    : ch === '"' || ch === "'" ? 'quote'
      : ch === '\\' ? 'backslash' : 'other');

/**
 * Safe diagnostics for a configured:false response: reason enum, length
 * bucket, first/last character class only — never value content.
 */
export function diagnoseServiceAccount(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  const lengthBucket = value.length === 0 ? '0'
    : value.length < 100 ? '<100'
      : value.length <= 1000 ? '100-1000' : '>1000';
  const base = {
    lengthBucket,
    firstChar: charClass(value[0]),
    lastChar: charClass(value[value.length - 1]),
  };
  if (!value) return { reason: 'missing', ...base };
  if (value.length < 100) return { reason: 'too_short', ...base };
  const texts = candidateTexts(value);
  const hasEmail = texts.some((t) => /client_email/.test(t) || /iam\.gserviceaccount\.com/.test(t));
  const hasKey = texts.some((t) => /PRIVATE KEY/.test(t));
  if (!hasEmail) return { reason: 'missing_email', ...base };
  if (!hasKey) return { reason: 'missing_key', ...base };
  return { reason: 'parse_failed', ...base };
}

const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** runReport response -> [{ dims: [...], metrics: [numbers] }]. Pure. */
export function reportRows(report) {
  const rows = Array.isArray(report?.rows) ? report.rows : [];
  return rows.filter((row) => row && typeof row === 'object').map((row) => ({
    dims: (Array.isArray(row.dimensionValues) ? row.dimensionValues : [])
      .map((d) => (d?.value == null ? '' : String(d.value))),
    metrics: (Array.isArray(row.metricValues) ? row.metricValues : [])
      .map((m) => Math.max(0, num(m?.value))),
  }));
}

const gaDate = (value) => (/^\d{8}$/.test(value || '')
  ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
  : value || '');

const barItems = (report) => {
  const merged = new Map();
  for (const row of reportRows(report)) {
    const label = row.dims[0] || '(not set)';
    const existing = merged.get(label);
    if (existing) {
      existing.count += row.metrics[0] || 0;
      existing.users = Math.max(existing.users || 0, row.metrics[1] || 0);
    } else {
      merged.set(label, { label, count: row.metrics[0] || 0, users: row.metrics[1] || 0 });
    }
  }
  const items = [...merged.values()].filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const shown = items.reduce((sum, i) => sum + i.count, 0);
  Object.defineProperty(items, 'total', { value: shown, enumerable: false });
  Object.defineProperty(items, 'rowCount', {
    value: Number.isFinite(report?.rowCount) ? report.rowCount : items.length, enumerable: false,
  });
  return items;
};

const summaryOf = (report) => {
  const row = reportRows(report)[0];
  return {
    users: row?.metrics[0] || 0,
    sessions: row?.metrics[1] || 0,
    views: row?.metrics[2] || 0,
    events: row?.metrics[3] || 0,
  };
};

/**
 * GA pagePath -> storable pathname. GA records whatever page_location
 * carried, including enhanced-measurement loads this app did not
 * clean: full URLs, query strings with tokens/emails, encoded or
 * PII-shaped segments, duplicate slashes, /index.html and other
 * aliases of one page. Reduce to the canonical pathname only;
 * email/phone-shaped segments are dropped. Pure.
 */
export function cleanGaPathname(value) {
  let raw = String(value || '').trim();
  if (!raw || raw === '(not set)') return '/';
  try {
    if (/^https?:\/\//i.test(raw)) raw = new URL(raw).pathname;
  } catch { /* fall through to path cleaning */ }
  raw = raw.split(/[?#]/)[0];
  for (let i = 0; i < 3; i += 1) {
    try { const next = decodeURIComponent(raw); if (next === raw) break; raw = next; } catch { break; }
  }
  const segments = raw.replace(/\\/g, '/').split('/')
    .filter((segment) => segment && segment !== '.' && segment !== '..')
    .filter((segment) => /^[0-9a-fA-F-]{36}$/.test(segment)
      || (!/@/.test(segment)
        && !/^\+?[\d\s().-]{10,}$/.test(segment)
        && !/\d{10,}/.test(segment.replace(/[\s().-]/g, ''))));
  let path = `/${segments.join('/')}`.toLowerCase().replace(/(.)\/+$/, '$1') || '/';
  if (path === '/index.html' || path === '/homepage') path = '/';
  if (path === '/ar/index.html' || path === '/ar/homepage') path = '/ar';
  path = path.replace(/^\/case-study-detail\//, '/projects/');
  return path.slice(0, 300);
}

/**
 * GA sessionSourceMedium / referrer label -> display label. A source
 * can arrive as a full referring URL (profile path included) or carry
 * an email/phone from a tagged link; keep the host or the plain
 * source name, never the identifying path/value. Pure.
 */
export function cleanGaSource(value) {
  const raw = String(value || '').trim();
  if (!raw) return '(not set)';
  // A URL source must be parsed before splitting on '/', or the
  // scheme slashes shred it ("https:" as the source).
  const urlMatch = raw.match(/^(https?:\/\/[^\s]+?)(?:\s+\/\s+(.+))?$/i);
  let source;
  let medium = '';
  if (urlMatch) {
    try { source = new URL(urlMatch[1]).hostname; } catch { source = ''; }
    medium = urlMatch[2] || '';
  } else {
    const [sourcePart, ...mediumParts] = raw.split('/');
    source = sourcePart.trim();
    medium = mediumParts.join('/').trim();
  }
  source = source.replace(/[\w.+-]+@[^\s/]*/g, '').replace(/[<>"'`\\]/g, '')
    .replace(/\+?\d[\d\s().-]{8,}\d/g, '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!source) source = '(other)';
  const cleanMedium = medium.replace(/[\w.+-]+@[^\s/]*/g, '')
    .replace(/[<>"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return cleanMedium ? `${source} / ${cleanMedium}` : source;
}

/** Shape the raw runReport responses into the dashboard payload. Pure. */
const mergePageItems = (items) => {
  // Query/hash/trailing-slash variants of one page are one row; views
  // sum, users take the max (distinct users cannot be summed).
  const merged = new Map();
  for (const item of items) {
    const label = cleanGaPathname(item.label);
    const existing = merged.get(label);
    if (existing) {
      existing.count += item.count;
      existing.users = Math.max(existing.users || 0, item.users || 0);
    } else merged.set(label, { ...item, label });
  }
  return [...merged.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

const mergeSourceItems = (items) => {
  const merged = new Map();
  for (const item of items) {
    const label = cleanGaSource(item.label);
    const existing = merged.get(label);
    if (existing) {
      existing.count += item.count;
      existing.users = Math.max(existing.users || 0, item.users || 0);
    } else merged.set(label, { ...item, label });
  }
  return [...merged.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

export function summarizeGaReports(reports = {}, now = new Date()) {
  reports = reports && typeof reports === 'object' ? reports : {};
  return {
    summaries: {
      today: summaryOf(reports.today),
      last7Days: summaryOf(reports.last7Days),
      last28Days: summaryOf(reports.last28Days),
      // Previous equal periods, for KPI deltas (#102). Null when the
      // report was not fetched (older cached payloads).
      prev7Days: reports.prev7Days ? summaryOf(reports.prev7Days) : null,
      prev28Days: reports.prev28Days ? summaryOf(reports.prev28Days) : null,
    },
    // GA omits days with no data; zero-fill the full 28-day window
    // (Africa/Cairo, the property timezone) or the chart compresses
    // gaps and the daily average divides by active days only.
    daily: (() => {
      const byDate = new Map();
      for (const row of reportRows(reports.daily)) {
        const date = gaDate(row.dims[0]);
        const existing = byDate.get(date) || { users: 0, sessions: 0, views: 0, events: 0 };
        existing.users = Math.max(existing.users, row.metrics[0] || 0);
        existing.sessions += row.metrics[1] || 0;
        existing.views += row.metrics[2] || 0;
        existing.events += row.metrics[3] || 0;
        byDate.set(date, existing);
      }
      const todayKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(now);
      const end = Date.parse(`${todayKey}T12:00:00Z`);
      return Array.from({ length: 28 }, (_, i) => {
        const date = new Date(end - (27 - i) * 86400000).toISOString().slice(0, 10);
        return { date, users: 0, sessions: 0, views: 0, events: 0, ...byDate.get(date) };
      });
    })(),
    topPages: mergePageItems(barItems(reports.pages)),
    topSources: mergeSourceItems(barItems(reports.sources)),
    topCountries: barItems(reports.countries),
    devices: barItems(reports.devices),
    totals: {
      topPages: barItems(reports.pages).total || 0,
      topSources: barItems(reports.sources).total || 0,
      // Users, not summed per-country/device users (overlap double-counts, #147).
      topCountries: summaryOf(reports.last28Days).users || barItems(reports.countries).total || 0,
      devices: summaryOf(reports.last28Days).users || barItems(reports.devices).total || 0,
      truncated: ['pages','sources','countries','devices'].some((k) => (reports[k]?.rowCount || 0) > 250)
        || (reports.events?.rowCount || 0) > 100,
      // Per-list row counts so the dashboard can name which panels
      // were capped and by how much (array props do not survive JSON).
      rowCounts: {
        topPages: reports.pages?.rowCount ?? null,
        topSources: reports.sources?.rowCount ?? null,
        topCountries: reports.countries?.rowCount ?? null,
        devices: reports.devices?.rowCount ?? null,
        events: reports.events?.rowCount ?? null,
      },
    },
    events: (() => {
      const merged = new Map();
      for (const row of reportRows(reports.events)) {
        const label = row.dims[0] || '(not set)';
        const rawMethod = row.dims[1] && row.dims[1] !== '(not set)' ? row.dims[1] : '';
        const method = /@|\d{10,}/.test(rawMethod.replace(/[\s().-]/g, ''))
          ? '' : rawMethod.replace(/[<>"'`\\]/g, '').slice(0, 60);
        const key = `${label}\u0000${method}`;
        const existing = merged.get(key);
        if (existing) existing.count += row.metrics[0] || 0;
        else merged.set(key, { label, method, count: row.metrics[0] || 0 });
      }
      return [...merged.values()].filter((item) => item.count > 0)
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    })(),
  };
}

const SUMMARY_METRICS = ['activeUsers', 'sessions', 'screenPageViews', 'eventCount'];
const reportRequest = (body) => body;

/** The runReport bodies this function sends. Pure, for tests. */
export function gaQueries() {
  const summary = (startDate, endDate = 'today') => reportRequest({
    dateRanges: [{ startDate, endDate }],
    metrics: SUMMARY_METRICS.map((name) => ({ name })),
  });
  const breakdown = (dimension, metrics) => reportRequest({
    dateRanges: [{ startDate: '27daysAgo', endDate: 'today' }],
    dimensions: [{ name: dimension }],
    metrics: metrics.map((name) => ({ name })),
    orderBys: [{ metric: { metricName: metrics[0] }, desc: true }],
    limit: 250,
  });
  return {
    today: summary('today'),
    // GA date ranges are inclusive both ends: 7daysAgo..today spans
    // 8 calendar days, so a true 7-day window starts 6daysAgo.
    last7Days: summary('6daysAgo'),
    last28Days: summary('27daysAgo'),
    prev7Days: summary('13daysAgo', '7daysAgo'),
    prev28Days: summary('55daysAgo', '28daysAgo'),
    daily: reportRequest({
      dateRanges: [{ startDate: '27daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'date' }],
      metrics: SUMMARY_METRICS.map((name) => ({ name })),
      orderBys: [{ dimension: { dimensionName: 'date' } }],
      limit: 100,
    }),
    pages: breakdown('pagePath', ['screenPageViews', 'activeUsers']),
    sources: breakdown('sessionSourceMedium', ['sessions', 'activeUsers']),
    countries: breakdown('country', ['activeUsers', 'sessions']),
    devices: breakdown('deviceCategory', ['activeUsers', 'sessions']),
    events: reportRequest({
      dateRanges: [{ startDate: '27daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'eventName' }, { name: 'customEvent:method' }],
      metrics: [{ name: 'eventCount' }],
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 100,
    }),
    eventsFallback: reportRequest({
      dateRanges: [{ startDate: '27daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'eventName' }],
      metrics: [{ name: 'eventCount' }],
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 100,
    }),
  };
}

const jsonResponse = (status, body, extraHeaders = {}) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    ...SECURITY_HEADERS,
    ...(status === 405 ? { Allow: 'GET' } : {}),
    ...extraHeaders,
  },
});

const fetchWithTimeout = (fetchImpl, url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) => fetchImpl(url, {
  ...options,
  signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(Math.max(1, timeoutMs))
    : undefined,
});

/** Decode (not verify) a JWT payload — only for the aal claim, after
 * Supabase auth has already verified the token itself. */
export function jwtPayload(token) {
  try {
    const part = String(token || '').split('.')[1];
    if (!part) return null;
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

const failedTokens = new Map(); // sha256(token) -> {count, until}; throttles invalid-token floods (#149)
const authIpHits = new Map(); // per-IP pre-auth limiter to stop rotating-token auth amplification (AUD-026)
async function tokenKey(token) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { return ''; }
}

/** Shared admin gate (also used by search-console, contact-reply, rag-reindex). */
export async function verifyAdmin({
  fetchImpl,
  supabaseUrl,
  anonKey,
  token,
  ip = 'unknown',
  now = () => Date.now(),
  deadlineMs,
  authHits = authIpHits,
  ipLimit = AUTH_IP_LIMIT,
}) {
  if (!token) return { ok: false, status: 401, error: 'Sign in required.' };
  if (!supabaseUrl || !anonKey) return { ok: false, status: 500, error: 'Supabase is not configured.' };
  const currentMs = now();
  const ipRate = checkRateLimit(authHits, ip || 'unknown', {
    limit: ipLimit,
    windowMs: AUTH_IP_WINDOW_MS,
    nowMs: currentMs,
  });
  if (!ipRate.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'Too many requests. Please try again shortly.',
      retryAfterSeconds: ipRate.retryAfterSeconds,
    };
  }
  const key = await tokenKey(token);
  const prior = key ? failedTokens.get(key) : null;
  if (prior && prior.count >= 5 && prior.until > currentMs) return { ok: false, status: 401, error: 'Session is not valid.' };
  const fail = (result) => {
    if (key) {
      const ts = now();
      const cur = failedTokens.get(key);
      failedTokens.set(key, { count: (cur && cur.until > ts ? cur.count : 0) + 1, until: ts + 60000 });
      if (failedTokens.size > 1000) failedTokens.delete(failedTokens.keys().next().value);
    }
    return result;
  };
  const stepTimeout = (capMs) => {
    if (deadlineMs == null) return capMs;
    return Math.min(capMs, deadlineMs - now());
  };
  const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };
  let user;
  const userTimeoutMs = stepTimeout(2500);
  if (userTimeoutMs < 250) return { ok: false, status: 502, error: 'Could not verify the session.' };
  try {
    const response = await fetchWithTimeout(fetchImpl, `${supabaseUrl}/auth/v1/user`, { headers }, userTimeoutMs);
    if (!response.ok) return fail({ ok: false, status: 401, error: 'Session is not valid.' });
    user = await response.json();
  } catch {
    return { ok: false, status: 502, error: 'Could not verify the session.' };
  }
  if (!user?.id) return fail({ ok: false, status: 401, error: 'Session is not valid.' });
  // Same gate as the admin UI: an enrolled TOTP factor means the
  // session must be AAL2 before admin data is served.
  const hasVerifiedTotp = (Array.isArray(user.factors) ? user.factors : [])
    .some((factor) => factor?.status === 'verified');
  if (hasVerifiedTotp && jwtPayload(token)?.aal !== 'aal2') {
    return { ok: false, status: 403, error: 'Two-factor verification required.' };
  }
  const rpcTimeoutMs = stepTimeout(2500);
  if (rpcTimeoutMs < 250) return { ok: false, status: 502, error: 'Could not verify admin access.' };
  try {
    const response = await fetchWithTimeout(fetchImpl, `${supabaseUrl}/rest/v1/rpc/is_admin`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: '{}',
    }, rpcTimeoutMs);
    if (!response.ok) return { ok: false, status: 502, error: 'Could not verify admin access.' };
    const isAdmin = await response.json();
    if (isAdmin !== true) return { ok: false, status: 403, error: 'Admin access required.' };
  } catch {
    return { ok: false, status: 502, error: 'Could not verify admin access.' };
  }
  return { ok: true };
}

export async function googleAccessToken({ fetchImpl, serviceAccount, nowSeconds, timeoutMs = FETCH_TIMEOUT_MS }) {
  const assertion = signAssertion(serviceAccount, nowSeconds);
  const response = await fetchWithTimeout(fetchImpl, TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  }, timeoutMs);
  if (!response.ok) throw new Error('token exchange failed');
  const data = await response.json();
  if (!data?.access_token) throw new Error('token exchange failed');
  return data.access_token;
}

export async function runReport({ fetchImpl, propertyId, accessToken, body, timeoutMs = FETCH_TIMEOUT_MS }) {
  const response = await fetchWithTimeout(
    fetchImpl,
    `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    timeoutMs,
  );
  if (!response.ok) {
    const error = new Error('GA report failed');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export function resolvePropertyId(raw) {
  const value = String(raw || '').trim();
  return /^\d{6,}$/.test(value) ? value
    : /^properties\/(\d{6,})$/.test(value) ? value.split('/')[1]
      : DEFAULT_PROPERTY_ID;
}

const defaultCache = new Map();

export function createHandler({
  fetchImpl = fetch,
  env = readEnv,
  now = () => Date.now(),
  cache = defaultCache,
  authHits = authIpHits,
} = {}) {
  return async (req, context) => {
    if (req.method !== 'GET') return jsonResponse(405, { error: 'Method not allowed.' });

    const deadlineMs = now() + REQUEST_BUDGET_MS;
    const remainingMs = () => deadlineMs - now();
    const auth = req.headers.get('authorization') || '';
    const token = /^Bearer\s+/i.test(auth) ? auth.replace(/^Bearer\s+/i, '').trim() : '';
    const supabaseUrl = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL')).replace(/\/+$/, '');
    const anonKey = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');
    const verified = await verifyAdmin({
      fetchImpl,
      supabaseUrl,
      anonKey,
      token,
      ip: clientIpFrom(req, context),
      now,
      deadlineMs,
      authHits,
    });
    if (!verified.ok) {
      return jsonResponse(
        verified.status,
        { error: verified.error },
        verified.retryAfterSeconds ? { 'Retry-After': String(verified.retryAfterSeconds) } : {},
      );
    }

    const rawServiceAccount = env('GA_SERVICE_ACCOUNT_JSON');
    const serviceAccount = parseServiceAccount(rawServiceAccount);
    if (!serviceAccount) {
      return jsonResponse(200, {
        configured: false,
        diagnostics: diagnoseServiceAccount(rawServiceAccount),
      });
    }

    const propertyId = resolvePropertyId(env('GA_PROPERTY_ID'));
    // The dashboard's Refresh button passes ?refresh=1: without a
    // bypass it re-served the hour-old cache and looked broken.
    let refresh = false;
    try { refresh = new URL(req.url).searchParams.get('refresh') === '1'; } catch { /* no url */ }
    const cached = cache.get(propertyId);
    if (cached && now() - cached.at < CACHE_TTL_MS
      && (!refresh || now() - cached.at < REFRESH_COOLDOWN_MS)) {
      return jsonResponse(200, cached.body);
    }
    if (cache.inFlight?.has(propertyId)) {
      const body = await cache.inFlight.get(propertyId);
      return jsonResponse(body.status, body.payload);
    }

    const load = async () => {
      try {
        if (remainingMs() < 300) throw new Error('GA request budget exhausted');
        const accessToken = await googleAccessToken({
          fetchImpl,
          serviceAccount,
          nowSeconds: Math.floor(now() / 1000),
          timeoutMs: Math.min(2500, remainingMs()),
        });
        if (remainingMs() < 300) throw new Error('GA request budget exhausted');
        const queries = gaQueries();
        const batchTimeoutMs = Math.min(4000, remainingMs());
        const run = (body, timeoutMs = batchTimeoutMs) => runReport({
          fetchImpl, propertyId, accessToken, body, timeoutMs,
        });
        const names = ['today', 'last7Days', 'last28Days', 'prev7Days', 'prev28Days', 'daily', 'pages', 'sources', 'countries', 'devices'];
        const settled = await Promise.allSettled(names.map((name) => run(queries[name], batchTimeoutMs)));
        const reports = {};
        const warnings = [];
        settled.forEach((result, i) => {
          if (result.status === 'fulfilled') reports[names[i]] = result.value;
          else { if (!names[i].startsWith('prev')) reports[names[i]] = {}; warnings.push(names[i]); } // failed prev = null, not zero (#149)
        });
        if (warnings.filter((name) => !name.startsWith('prev')).length === names.length - 2) throw new Error('GA reports failed');
        const { today, last7Days, last28Days, prev7Days, prev28Days, daily, pages, sources, countries, devices } = reports;
        // customEvent:method only exists once the custom dimension has
        // data; fall back to plain eventName instead of failing the section.
        let events;
        if (remainingMs() >= 400) {
          try {
            events = await run(queries.events, Math.min(2500, remainingMs()));
          } catch {
            if (remainingMs() >= 400) {
              try {
                events = await run(queries.eventsFallback, Math.min(2000, remainingMs()));
              } catch {
                events = {};
                warnings.push('events');
              }
            } else {
              events = {};
              warnings.push('events');
            }
          }
        } else {
          events = {};
          warnings.push('events');
        }
        const currentNow = now();
        const body = {
          configured: true,
          propertyId,
          warnings,
          fetchedAt: new Date(currentNow).toISOString(),
          ...summarizeGaReports({
            today, last7Days, last28Days, prev7Days, prev28Days, daily, pages, sources, countries, devices, events,
          }, new Date(currentNow)),
        };
        cache.set(propertyId, { at: warnings.length ? currentNow - CACHE_TTL_MS + 60000 : currentNow, body });
        return { status: 200, payload: body };
      } catch {
        if (cached && now() - cached.at < MAX_STALE_MS) {
          return { status: 200, payload: { ...cached.body, stale: true } };
        }
        return { status: 502, payload: {
          configured: true,
          error: 'Google Analytics history could not be loaded. Check the service account access and try again.',
        } };
      }
    };
    if (!cache.inFlight) cache.inFlight = new Map();
    const promise = load();
    cache.inFlight.set(propertyId, promise);
    try {
      const result = await promise;
      return jsonResponse(result.status, result.payload);
    } finally {
      cache.inFlight.delete(propertyId);
    }
  };
}

export default createHandler();
