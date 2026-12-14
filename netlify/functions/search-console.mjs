// Search Console queries for the admin analytics dashboard (#108).
// Same gate as ga-history (Supabase admin session, AAL2 when TOTP is
// enrolled) and the same Google service account
// (GA_SERVICE_ACCOUNT_JSON), with the webmasters.readonly scope.
//
// One-time owner setup (cannot be done from here):
//   1. Google Cloud console (project moatazz-analytics): enable the
//      "Google Search Console API".
//   2. Search Console > Settings > Users and permissions: add the
//      service account email (ga-dashboard-reader@...) as a user
//      (Restricted is enough) on the moatazz.site property.
//   3. Optional: set SEARCH_CONSOLE_SITE_URL in Netlify if the property
//      is a URL-prefix property instead of the default domain property
//      sc-domain:moatazz.site.
// Until then this answers { configured, connected: false, reason } and
// the dashboard shows those steps instead of an error. Search Console
// data lags ~2-3 days, so the window ends 3 days ago.
import { parseServiceAccount, signAssertion, verifyAdmin } from './ga-history.mjs';
import { resolveSiteHost } from '../lib/siteOrigin.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
/** Property id: explicit SEARCH_CONSOLE_SITE_URL, else the domain
 * property for SITE_ORIGIN's host (#149). Pure given env. */
export function defaultSiteUrl(env) {
  return env('SEARCH_CONSOLE_SITE_URL') || `sc-domain:${resolveSiteHost(env)}`;
}
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') return '';
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

const jsonResponse = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(status === 405 ? { Allow: 'GET' } : {}) },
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

const fetchWithTimeout = (fetchImpl, url, options = {}) => fetchImpl(url, {
  ...options,
  signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(FETCH_TIMEOUT_MS)
    : undefined,
});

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
    const token = /^Bearer\s+/i.test(auth) ? auth.replace(/^Bearer\s+/i, '').trim() : '';
    const supabaseUrl = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL')).replace(/\/+$/, '');
    const anonKey = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');
    const verified = await verifyAdmin({ fetchImpl, supabaseUrl, anonKey, token });
    if (!verified.ok) return jsonResponse(verified.status, { error: verified.error });

    const serviceAccount = parseServiceAccount(env('GA_SERVICE_ACCOUNT_JSON'));
    if (!serviceAccount) {
      return jsonResponse(200, { configured: false, connected: false, reason: 'no_service_account' });
    }
    const siteUrl = defaultSiteUrl(env);

    let refresh = false;
    try { refresh = new URL(req.url).searchParams.get('refresh') === '1'; } catch { /* no url */ }
    const cached = cache.get(siteUrl);
    if (cached && !refresh && now() - cached.at < CACHE_TTL_MS) {
      return jsonResponse(200, cached.body);
    }

    try {
      const assertion = signAssertion(
        serviceAccount, Math.floor(now() / 1000), undefined, GSC_SCOPE,
      );
      const tokenResponse = await fetchWithTimeout(fetchImpl, TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
      });
      if (!tokenResponse.ok) throw new Error('token exchange failed');
      const tokenBody = await tokenResponse.json();
      if (!tokenBody?.access_token) throw new Error('token exchange failed');

      const query = searchConsoleQuery(new Date(now()));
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
      );
      if (!response.ok) {
        // 403: API not enabled or service account not added to the
        // property. 404: wrong property id. Both are setup states,
        // not dashboard errors — say so honestly.
        const reason = response.status === 403 ? 'forbidden'
          : response.status === 404 ? 'property_not_found' : 'api_error';
        return jsonResponse(200, {
          configured: true, connected: false, reason, status: response.status, siteUrl,
        });
      }
      const body = {
        configured: true,
        connected: true,
        siteUrl,
        startDate: query.startDate,
        endDate: query.endDate,
        fetchedAt: new Date(now()).toISOString(),
        ...summarizeSearchConsole(await response.json()),
      };
      cache.set(siteUrl, { at: now(), body });
      return jsonResponse(200, body);
    } catch {
      if (cached) return jsonResponse(200, { ...cached.body, stale: true });
      return jsonResponse(200, {
        configured: true, connected: false, reason: 'api_error', siteUrl,
      });
    }
  };
}

export default createHandler();
