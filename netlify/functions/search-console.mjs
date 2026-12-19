// Search Console queries for the admin analytics dashboard (#108).
// Same gate as ga-history (Supabase admin session, AAL2 when TOTP is
// enrolled). Auth: owner Google OAuth refresh token preferred
// (GSC_OAUTH_CLIENT_ID / GSC_OAUTH_CLIENT_SECRET /
// GSC_OAUTH_REFRESH_TOKEN, scope webmasters.readonly) because Search
// Console rejects the service-account email as "not found" (#108);
// GA_SERVICE_ACCOUNT_JSON remains a fallback.
//
// One-time owner setup (cannot be done from here):
//   1. Google Cloud console (project moatazz-analytics): enable the
//      "Google Search Console API", create an OAuth client, mint a
//      refresh token (OAuth Playground, webmasters.readonly scope,
//      signed in as the property owner).
//   2. Store the three GSC_OAUTH_* values in Netlify env (secret,
//      Functions scope) — never in chat or the repo.
//   3. Optional: set SEARCH_CONSOLE_SITE_URL in Netlify if the property
//      is a URL-prefix property instead of the default domain property
//      sc-domain:moatazz.site.
// Until then this answers { configured, connected: false, reason } and
// the dashboard shows those steps instead of an error. Search Console
// data lags ~2-3 days, so the window ends 3 days ago.
import { clientIpFrom, parseServiceAccount, signAssertion, verifyAdmin } from './ga-history.mjs';
import { resolveSiteHost } from '../lib/siteOrigin.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
/** Property id: explicit SEARCH_CONSOLE_SITE_URL, else the domain
 * property for SITE_ORIGIN's host (#149). Pure given env. */
export function defaultSiteUrl(env) {
  return env('SEARCH_CONSOLE_SITE_URL') || `sc-domain:${resolveSiteHost(env)}`;
}
/** Owner OAuth credentials from env, or null unless all three set. Pure. */
export function oauthCredentials(env) {
  const clientId = env('GSC_OAUTH_CLIENT_ID');
  const clientSecret = env('GSC_OAUTH_CLIENT_SECRET');
  const refreshToken = env('GSC_OAUTH_REFRESH_TOKEN');
  if (!clientId || !clientSecret || !refreshToken) return null;
  return { clientId, clientSecret, refreshToken };
}
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;
const REFRESH_COOLDOWN_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const REQUEST_BUDGET_MS = 9000;
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') return '';
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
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

const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/** searchAnalytics/query body for the last 28 available days. Pure. */
export function searchConsoleQuery(now = new Date()) {
  const day = (offset) => new Date(now.getTime() - offset * 86400000).toISOString().slice(0, 10);
  return {
    startDate: day(30),
    endDate: day(3),
    dimensions: ['query'],
    rowLimit: 100,
    dataState: 'final',
  };
}

/** Shape a searchAnalytics response into dashboard rows. Pure. */
export function summarizeSearchConsole(payload = {}) {
  const rows = (Array.isArray(payload?.rows) ? payload.rows : [])
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      query: String(row.keys?.[0] ?? '').slice(0, 200),
      clicks: num(row.clicks),
      impressions: num(row.impressions),
      ctr: Math.round(num(row.ctr) * 1000) / 10,
      position: Math.round(num(row.position) * 10) / 10,
    }))
    .filter((row) => row.query)
    .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks);
  return {
    queries: rows,
    totals: {
      clicks: rows.reduce((sum, r) => sum + r.clicks, 0),
      impressions: rows.reduce((sum, r) => sum + r.impressions, 0),
    },
  };
}

const fetchWithTimeout = (fetchImpl, url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) => fetchImpl(url, {
  ...options,
  signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(Math.max(1, timeoutMs))
    : undefined,
});

const defaultCache = new Map();

export function createHandler({
  fetchImpl = fetch,
  env = readEnv,
  now = () => Date.now(),
  cache = defaultCache,
  authHits,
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
      ...(authHits ? { authHits } : {}),
    });
    if (!verified.ok) {
      return jsonResponse(
        verified.status,
        { error: verified.error },
        verified.retryAfterSeconds ? { 'Retry-After': String(verified.retryAfterSeconds) } : {},
      );
    }

    const oauth = oauthCredentials(env);
    const serviceAccount = oauth ? null : parseServiceAccount(env('GA_SERVICE_ACCOUNT_JSON'));
    if (!oauth && !serviceAccount) {
      return jsonResponse(200, { configured: false, connected: false, reason: 'no_credentials' });
    }
    const siteUrl = defaultSiteUrl(env);

    let refresh = false;
    try { refresh = new URL(req.url).searchParams.get('refresh') === '1'; } catch { /* no url */ }
    const cached = cache.get(siteUrl);
    if (cached && now() - cached.at < CACHE_TTL_MS
      && (!refresh || now() - cached.at < REFRESH_COOLDOWN_MS)) {
      return jsonResponse(200, cached.body);
    }
    if (cache.inFlight?.has(siteUrl)) {
      const result = await cache.inFlight.get(siteUrl);
      return jsonResponse(result.status, result.payload);
    }

    const load = async () => {
      try {
        if (remainingMs() < 300) throw new Error('GSC request budget exhausted');
        const tokenParams = oauth
          ? {
            grant_type: 'refresh_token',
            client_id: oauth.clientId,
            client_secret: oauth.clientSecret,
            refresh_token: oauth.refreshToken,
          }
          : {
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: signAssertion(
              serviceAccount, Math.floor(now() / 1000), undefined, GSC_SCOPE,
            ),
          };
        const tokenResponse = await fetchWithTimeout(fetchImpl, TOKEN_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(tokenParams).toString(),
        }, Math.min(3000, remainingMs()));
        if (!tokenResponse.ok) throw new Error('token exchange failed');
        const tokenBody = await tokenResponse.json();
        if (!tokenBody?.access_token) throw new Error('token exchange failed');

        if (remainingMs() < 300) throw new Error('GSC request budget exhausted');
        const currentNow = now();
        const query = searchConsoleQuery(new Date(currentNow));
        const response = await fetchWithTimeout(
          fetchImpl,
          `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${tokenBody.access_token}`,
              'content-type': 'application/json',
            },
            body: JSON.stringify(query),
          },
          Math.min(4000, remainingMs()),
        );
        if (!response.ok) {
          // 403: API not enabled or the authorized account has no access to the
          // property. 404: wrong property id. Both are setup states,
          // not dashboard errors — say so honestly.
          const reason = response.status === 403 ? 'forbidden'
            : response.status === 404 ? 'property_not_found' : 'api_error';
          return {
            status: 200,
            payload: { configured: true, connected: false, reason, status: response.status, siteUrl },
          };
        }
        const body = {
          configured: true,
          connected: true,
          siteUrl,
          startDate: query.startDate,
          endDate: query.endDate,
          fetchedAt: new Date(currentNow).toISOString(),
          ...summarizeSearchConsole(await response.json()),
        };
        cache.set(siteUrl, { at: currentNow, body });
        return { status: 200, payload: body };
      } catch {
        if (cached && now() - cached.at < MAX_STALE_MS) {
          return { status: 200, payload: { ...cached.body, stale: true } };
        }
        return {
          status: 200,
          payload: { configured: true, connected: false, reason: 'api_error', siteUrl },
        };
      }
    };
    if (!cache.inFlight) cache.inFlight = new Map();
    const promise = load();
    cache.inFlight.set(siteUrl, promise);
    try {
      const result = await promise;
      return jsonResponse(result.status, result.payload);
    } finally {
      cache.inFlight.delete(siteUrl);
    }
  };
}

export default createHandler();
