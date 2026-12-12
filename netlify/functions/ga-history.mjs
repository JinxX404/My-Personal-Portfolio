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
import { createSign } from 'node:crypto';

const DEFAULT_PROPERTY_ID = '569084014';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GA_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const CACHE_TTL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10000;

function readEnv(name) {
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
export function assertionClaims(serviceAccount, nowSeconds) {
  return {
    iss: serviceAccount.client_email,
    scope: GA_SCOPE,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
}

/** Signed RS256 assertion for the token exchange. */
export function signAssertion(serviceAccount, nowSeconds, signImpl = createSign) {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify(assertionClaims(serviceAccount, nowSeconds)));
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
 * Robust to how the value survived env-var entry: Netlify's .env import
 * strips the outer quotes but can leave the JSON backslash-escaped
 * ({\"client_email\":...\"private_key\":\"...\\n...\"}), which plain
 * JSON.parse rejects — that showed as "GA not connected" on the
 * dashboard despite correct scopes/contexts. Also accepts a
 * double-stringified JSON string, single-quoted wrapping, and base64.
 */
export function parseServiceAccount(raw) {
  if (!raw || typeof raw !== 'string') return null;

  const validate = (parsed) => {
    // Types matter: a numeric/object email or key would only explode
    // later inside JWT signing as an opaque 502.
    if (typeof parsed?.client_email !== 'string' || !parsed.client_email.includes('@')
      || typeof parsed?.private_key !== 'string' || !parsed.private_key.includes('PRIVATE KEY')) {
      return null;
    }
    // Some entry paths leave the PEM newlines as literal \n sequences.
    const privateKey = parsed.private_key.includes('\\n')
      ? parsed.private_key.replace(/\\n/g, '\n')
      : parsed.private_key;
    return { client_email: parsed.client_email, private_key: privateKey };
  };

  // Candidate strings to try JSON.parse on, breadth-first so the plain
  // form wins and each unescaping layer is only a fallback.
  const seen = new Set();
  const queue = [raw.trim()];
  for (let depth = 0; queue.length && depth < 40; depth += 1) {
    const candidate = queue.shift();
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);

    try {
      const parsed = JSON.parse(candidate);
      const valid = validate(parsed);
      if (valid) return valid;
      // Double-stringified: the JSON parsed to another JSON string.
      if (typeof parsed === 'string') queue.push(parsed.trim());
    } catch { /* try the transforms below */ }

    // Single-quoted wrapping from .env files.
    if (candidate.length > 1 && candidate.startsWith("'") && candidate.endsWith("'")) {
      queue.push(candidate.slice(1, -1));
    }
    // Escaped JSON: decoding it as a JSON string literal reverses \"
    // and \\n in one correct pass.
    try {
      const unescaped = JSON.parse(`"${candidate}"`);
      if (typeof unescaped === 'string' && unescaped !== candidate) queue.push(unescaped);
    } catch { /* contains raw quotes/newlines; next transform */ }
    // Quotes escaped but PEM newlines left as single \n for JSON.parse.
    if (candidate.includes('\\"')) queue.push(candidate.replace(/\\"/g, '"'));
    // Base64-encoded JSON (some secret managers store it that way).
    if (/^[A-Za-z0-9+/=_-]+$/.test(candidate) && candidate.length >= 40) {
      try {
        const decoded = Buffer.from(candidate, 'base64').toString('utf8').trim();
        if (decoded.startsWith('{')) queue.push(decoded);
      } catch { /* not base64 */ }
    }
  }
  return null;
}

const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** runReport response -> [{ dims: [...], metrics: [numbers] }]. Pure. */
export function reportRows(report) {
  const rows = Array.isArray(report?.rows) ? report.rows : [];
  return rows.map((row) => ({
    dims: (row.dimensionValues || []).map((d) => d?.value ?? ''),
    metrics: (row.metricValues || []).map((m) => num(m?.value)),
  }));
}

const gaDate = (value) => (/^\d{8}$/.test(value || '')
  ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
  : value || '');

const barItems = (report) => reportRows(report)
  .map((row) => ({ label: row.dims[0] || '(not set)', count: row.metrics[0] || 0, users: row.metrics[1] || 0 }))
  .filter((item) => item.count > 0);

const summaryOf = (report) => {
  const row = reportRows(report)[0];
  return {
    users: row?.metrics[0] || 0,
    sessions: row?.metrics[1] || 0,
    views: row?.metrics[2] || 0,
    events: row?.metrics[3] || 0,
  };
};

/** Shape the raw runReport responses into the dashboard payload. Pure. */
export function summarizeGaReports(reports) {
  return {
    summaries: {
      today: summaryOf(reports.today),
      last7Days: summaryOf(reports.last7Days),
      last28Days: summaryOf(reports.last28Days),
    },
    daily: reportRows(reports.daily).map((row) => ({
      date: gaDate(row.dims[0]),
      users: row.metrics[0] || 0,
      sessions: row.metrics[1] || 0,
      views: row.metrics[2] || 0,
      events: row.metrics[3] || 0,
    })),
    topPages: barItems(reports.pages),
    topSources: barItems(reports.sources),
    topCountries: barItems(reports.countries),
    devices: barItems(reports.devices),
    events: reportRows(reports.events)
      .map((row) => ({
        label: row.dims[0] || '(not set)',
        method: row.dims[1] || '',
        count: row.metrics[0] || 0,
      }))
      .filter((item) => item.count > 0),
  };
}

const SUMMARY_METRICS = ['activeUsers', 'sessions', 'screenPageViews', 'eventCount'];
const reportRequest = (body) => body;

/** The runReport bodies this function sends. Pure, for tests. */
export function gaQueries() {
  const summary = (startDate) => reportRequest({
    dateRanges: [{ startDate, endDate: 'today' }],
    metrics: SUMMARY_METRICS.map((name) => ({ name })),
  });
  const breakdown = (dimension, metrics) => reportRequest({
    dateRanges: [{ startDate: '27daysAgo', endDate: 'today' }],
    dimensions: [{ name: dimension }],
    metrics: metrics.map((name) => ({ name })),
    orderBys: [{ metric: { metricName: metrics[0] }, desc: true }],
    limit: 10,
  });
  return {
    today: summary('today'),
    // GA date ranges are inclusive both ends: 7daysAgo..today spans
    // 8 calendar days, so a true 7-day window starts 6daysAgo.
    last7Days: summary('6daysAgo'),
    last28Days: summary('27daysAgo'),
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
      limit: 25,
    }),
    eventsFallback: reportRequest({
      dateRanges: [{ startDate: '27daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'eventName' }],
      metrics: [{ name: 'eventCount' }],
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 25,
    }),
  };
}

const jsonResponse = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

const fetchWithTimeout = (fetchImpl, url, options = {}) => fetchImpl(url, {
  ...options,
  signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(FETCH_TIMEOUT_MS)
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

async function verifyAdmin({ fetchImpl, supabaseUrl, anonKey, token }) {
  if (!token) return { ok: false, status: 401, error: 'Sign in required.' };
  if (!supabaseUrl || !anonKey) return { ok: false, status: 500, error: 'Supabase is not configured.' };
  const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };
  let user;
  try {
    const response = await fetchWithTimeout(fetchImpl, `${supabaseUrl}/auth/v1/user`, { headers });
    if (!response.ok) return { ok: false, status: 401, error: 'Session is not valid.' };
    user = await response.json();
  } catch {
    return { ok: false, status: 502, error: 'Could not verify the session.' };
  }
  if (!user?.id) return { ok: false, status: 401, error: 'Session is not valid.' };
  // Same gate as the admin UI: an enrolled TOTP factor means the
  // session must be AAL2 before admin data is served.
  const hasVerifiedTotp = (user.factors || [])
    .some((factor) => factor?.factor_type === 'totp' && factor?.status === 'verified');
  if (hasVerifiedTotp && jwtPayload(token)?.aal !== 'aal2') {
    return { ok: false, status: 403, error: 'Two-factor verification required.' };
  }
  try {
    const response = await fetchWithTimeout(fetchImpl, `${supabaseUrl}/rest/v1/rpc/is_admin`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: '{}',
    });
    if (!response.ok) return { ok: false, status: 502, error: 'Could not verify admin access.' };
    const isAdmin = await response.json();
    if (isAdmin !== true) return { ok: false, status: 403, error: 'Admin access required.' };
  } catch {
    return { ok: false, status: 502, error: 'Could not verify admin access.' };
  }
  return { ok: true };
}

async function googleAccessToken({ fetchImpl, serviceAccount, nowSeconds }) {
  const assertion = signAssertion(serviceAccount, nowSeconds);
  const response = await fetchWithTimeout(fetchImpl, TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!response.ok) throw new Error('token exchange failed');
  const data = await response.json();
  if (!data?.access_token) throw new Error('token exchange failed');
  return data.access_token;
}

async function runReport({ fetchImpl, propertyId, accessToken, body }) {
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
  );
  if (!response.ok) {
    const error = new Error('GA report failed');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

const defaultCache = new Map();

export function createHandler({
  fetchImpl = fetch,
  env = readEnv,
  now = () => Date.now(),
  cache = defaultCache,
} = {}) {
  return async (req) => {
    if (req.method !== 'GET') return jsonResponse(405, { error: 'Method not allowed.' });

    const auth = req.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const supabaseUrl = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL')).replace(/\/+$/, '');
    const anonKey = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');
    const verified = await verifyAdmin({ fetchImpl, supabaseUrl, anonKey, token });
    if (!verified.ok) return jsonResponse(verified.status, { error: verified.error });

    const serviceAccount = parseServiceAccount(env('GA_SERVICE_ACCOUNT_JSON'));
    if (!serviceAccount) return jsonResponse(200, { configured: false });

    const propertyId = (env('GA_PROPERTY_ID') || DEFAULT_PROPERTY_ID).replace(/[^\d]/g, '')
      || DEFAULT_PROPERTY_ID;
    // The dashboard's Refresh button passes ?refresh=1: without a
    // bypass it re-served the hour-old cache and looked broken.
    let refresh = false;
    try { refresh = new URL(req.url).searchParams.get('refresh') === '1'; } catch { /* no url */ }
    const cached = cache.get(propertyId);
    if (!refresh && cached && now() - cached.at < CACHE_TTL_MS) {
      return jsonResponse(200, cached.body);
    }

    try {
      const accessToken = await googleAccessToken({
        fetchImpl,
        serviceAccount,
        nowSeconds: Math.floor(now() / 1000),
      });
      const queries = gaQueries();
      const run = (body) => runReport({ fetchImpl, propertyId, accessToken, body });
      const [today, last7Days, last28Days, daily, pages, sources, countries, devices] =
        await Promise.all([
          run(queries.today), run(queries.last7Days), run(queries.last28Days),
          run(queries.daily), run(queries.pages), run(queries.sources),
          run(queries.countries), run(queries.devices),
        ]);
      // customEvent:method only exists once the custom dimension has
      // data; fall back to plain eventName instead of failing the section.
      let events;
      try {
        events = await run(queries.events);
      } catch {
        try {
          events = await run(queries.eventsFallback);
        } catch {
          // Events are one panel: their failure must not 502 the whole
          // section and throw away the summaries already fetched.
          events = {};
        }
      }
      const body = {
        configured: true,
        propertyId,
        fetchedAt: new Date(now()).toISOString(),
        ...summarizeGaReports({
          today, last7Days, last28Days, daily, pages, sources, countries, devices, events,
        }),
      };
      cache.set(propertyId, { at: now(), body });
      return jsonResponse(200, body);
    } catch {
      // Sanitized: never echo Google/Supabase error bodies or secrets.
      return jsonResponse(502, {
        configured: true,
        error: 'Google Analytics history could not be loaded. Check the service account access and try again.',
      });
    }
  };
}

export default createHandler();
