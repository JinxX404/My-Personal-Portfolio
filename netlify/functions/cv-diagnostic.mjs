// Public diagnostic for issue #24: aggregate GA4 cv_download counts
// by method, nothing else.
//
// Why public: the /cv server event (method=cv_link) could not be
// verified in GA because the available browser session has no access
// to the property, and the admin dashboard endpoint needs the owner's
// password+TOTP session. This endpoint lets anyone confirm whether
// cv_link events surface in GA standard reports.
//
// Tradeoff (deliberate, owner-approved): CV download counts by method
// for the last 7/28 days are world-readable. No other GA data, no
// dimensions beyond method, no PII, no user/session identifiers.
// Responses are cached for 1 hour (in-memory + CDN) and concurrent
// loads are de-duplicated, which bounds GA Data API quota use
// regardless of request volume.
import {
  googleAccessToken,
  parseServiceAccount,
  readEnv,
  reportRows,
  resolvePropertyId,
  runReport,
} from './ga-history.mjs';

const CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;

/** runReport body for one range. Pure, for tests. */
export function cvDiagnosticQuery(startDate) {
  return {
    dateRanges: [{ startDate, endDate: 'today' }],
    dimensions: [{ name: 'customEvent:method' }],
    metrics: [{ name: 'eventCount' }],
    dimensionFilter: {
      filter: {
        fieldName: 'eventName',
        stringFilter: { matchType: 'EXACT', value: 'cv_download' },
      },
    },
    limit: 50,
  };
}

/**
 * Bucket one report into cv_link / button / other. Pure.
 * The on-site CV button sends cv_download with no method parameter,
 * so an empty/(not set) method is the button; only the /cv redirect
 * ping sends method=cv_link.
 */
export function summarizeCvReport(report) {
  const summary = { total: 0, cv_link: 0, button: 0, other: 0 };
  for (const row of reportRows(report)) {
    const method = String(row.dims[0] || '').trim();
    const count = row.metrics[0] || 0;
    summary.total += count;
    if (method === 'cv_link') summary.cv_link += count;
    else if (!method || method === '(not set)') summary.button += count;
    else summary.other += count;
  }
  return summary;
}

const jsonResponse = (status, body, cacheable = false) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json',
    'cache-control': cacheable ? 'public, max-age=3600' : 'no-store',
  },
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

    const serviceAccount = parseServiceAccount(env('GA_SERVICE_ACCOUNT_JSON'));
    if (!serviceAccount) return jsonResponse(200, { configured: false });
    const propertyId = resolvePropertyId(env('GA_PROPERTY_ID'));

    const cached = cache.get(propertyId);
    if (cached && now() - cached.at < CACHE_TTL_MS) {
      return jsonResponse(200, cached.body, true);
    }
    if (cache.inFlight?.has(propertyId)) {
      const result = await cache.inFlight.get(propertyId);
      return jsonResponse(result.status, result.payload, result.status === 200);
    }

    const load = async () => {
      try {
        const accessToken = await googleAccessToken({
          fetchImpl,
          serviceAccount,
          nowSeconds: Math.floor(now() / 1000),
        });
        const run = (startDate) => runReport({
          fetchImpl, propertyId, accessToken, body: cvDiagnosticQuery(startDate),
        });
        // GA ranges are inclusive: true 7/28-day windows start
        // 6/27 days ago.
        const [last7Days, last28Days] = await Promise.all([run('6daysAgo'), run('27daysAgo')]);
        const body = {
          configured: true,
          event: 'cv_download',
          generatedAt: new Date(now()).toISOString(),
          ranges: {
            last7Days: summarizeCvReport(last7Days),
            last28Days: summarizeCvReport(last28Days),
          },
        };
        cache.set(propertyId, { at: now(), body });
        return { status: 200, payload: body };
      } catch {
        if (cached && now() - cached.at < MAX_STALE_MS) {
          return { status: 200, payload: { ...cached.body, stale: true } };
        }
        return { status: 502, payload: { configured: true, error: 'GA diagnostic could not be loaded.' } };
      }
    };
    if (!cache.inFlight) cache.inFlight = new Map();
    const promise = load();
    cache.inFlight.set(propertyId, promise);
    try {
      const result = await promise;
      return jsonResponse(result.status, result.payload, result.status === 200);
    } finally {
      cache.inFlight.delete(propertyId);
    }
  };
}

export default createHandler();
