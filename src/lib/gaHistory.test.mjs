import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  assertionClaims,
  createHandler,
  gaQueries,
  jwtPayload,
  diagnoseServiceAccount,
  parseServiceAccount,
  reportRows,
  signAssertion,
  summarizeGaReports,
  verifyAdmin,
} from '../../netlify/functions/ga-history.mjs';
import { createHandler as createSearchConsoleHandler } from '../../netlify/functions/search-console.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PRIVATE_PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const SERVICE_ACCOUNT = { client_email: 'ga-reader@example.iam.gserviceaccount.com', private_key: PRIVATE_PEM };

const decodePart = (part) => JSON.parse(
  Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
);

test('service account assertion claims and RS256 signature', () => {
  const claims = assertionClaims(SERVICE_ACCOUNT, 1700000000);
  assert.equal(claims.iss, SERVICE_ACCOUNT.client_email);
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/analytics.readonly');
  assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
  assert.equal(claims.exp - claims.iat, 3600);

  const assertion = signAssertion(SERVICE_ACCOUNT, 1700000000);
  const [header, payload, signature] = assertion.split('.');
  assert.deepEqual(decodePart(header), { alg: 'RS256', typ: 'JWT' });
  assert.deepEqual(decodePart(payload), claims);
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${header}.${payload}`);
  verifier.end();
  assert.equal(
    verifier.verify(publicKey, Buffer.from(signature.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
    true,
  );
});

test('parseServiceAccount rejects missing or malformed env', () => {
  assert.equal(parseServiceAccount(''), null);
  assert.equal(parseServiceAccount('not json'), null);
  assert.equal(parseServiceAccount('{"client_email":"a@b"}'), null);
  assert.deepEqual(
    parseServiceAccount(JSON.stringify({ ...SERVICE_ACCOUNT, extra: 'ignored' })),
    SERVICE_ACCOUNT,
  );
});

test('parseServiceAccount accepts env-escaped and wrapped forms', () => {
  const json = JSON.stringify(SERVICE_ACCOUNT);
  // Netlify .env import: outer quotes stripped, inner quotes left
  // backslash-escaped and PEM newlines double-escaped (\\n).
  const escaped = JSON.stringify(json).slice(1, -1);
  assert.ok(escaped.includes('\\"'));
  assert.deepEqual(parseServiceAccount(escaped), SERVICE_ACCOUNT);
  // Quotes escaped but PEM newlines single-escaped.
  const quoteEscapedOnly = json.replace(/"/g, '\\"');
  assert.deepEqual(parseServiceAccount(quoteEscapedOnly), SERVICE_ACCOUNT);
  // Double-stringified, single-quoted, and base64 forms.
  assert.deepEqual(parseServiceAccount(JSON.stringify(json)), SERVICE_ACCOUNT);
  assert.deepEqual(parseServiceAccount(`'${json}'`), SERVICE_ACCOUNT);
  assert.deepEqual(
    parseServiceAccount(Buffer.from(json, 'utf8').toString('base64')),
    SERVICE_ACCOUNT,
  );
  // Escaped form of an invalid account still rejects.
  assert.equal(parseServiceAccount(JSON.stringify('{"client_email":"a@b"}').slice(1, -1)), null);
});

test('report parsing and summary shaping', () => {
  const report = (rows) => ({
    rows: rows.map(([dims, metrics]) => ({
      dimensionValues: dims.map((value) => ({ value })),
      metricValues: metrics.map((value) => ({ value: String(value) })),
    })),
  });
  assert.deepEqual(reportRows(report([[['/'], [3]]])), [{ dims: ['/'], metrics: [3] }]);
  assert.deepEqual(reportRows(null), []);
  assert.deepEqual(reportRows({ rows: [{ metricValues: [{ value: 'x' }] }] }), [{ dims: [], metrics: [0] }]);

  const summary = summarizeGaReports({
    today: report([[[] , [1, 1, 2, 5]]]),
    last7Days: report([[[] , [4, 5, 9, 20]]]),
    last28Days: report([[[] , [8, 10, 61, 132]]]),
    daily: report([[['20261212'], [3, 3, 6, 12]]]),
    pages: report([[['/'], [40, 6]], [['/ar'], [0, 0]]]),
    sources: report([[['google / organic'], [5, 4]]]),
    countries: report([[['Egypt'], [6, 7]]]),
    devices: report([[['mobile'], [5, 6]]]),
    events: report([[['cv_download', 'cv_link'], [2]], [['page_view', ''], [61]]]),
  });
  assert.deepEqual(summary.summaries.last28Days, { users: 8, sessions: 10, views: 61, events: 132 });
  assert.equal(summary.daily.length, 28, 'daily zero-filled to the full window');
  assert.deepEqual(summary.daily.find((d) => d.date === '2026-12-12'), { date: '2026-12-12', users: 3, sessions: 3, views: 6, events: 12 });
  assert.deepEqual(summary.topPages, [{ label: '/', count: 40, users: 6 }]);
  assert.deepEqual(summary.events, [
    { label: 'page_view', method: '', count: 61 },
    { label: 'cv_download', method: 'cv_link', count: 2 },
  ]);
});

test('ga queries cover summaries, daily, breakdowns and method events', () => {
  const queries = gaQueries();
  assert.equal(queries.today.dateRanges[0].startDate, 'today');
  assert.equal(queries.last28Days.dateRanges[0].startDate, '27daysAgo');
  assert.deepEqual(queries.daily.dimensions, [{ name: 'date' }]);
  assert.deepEqual(queries.pages.dimensions, [{ name: 'pagePath' }]);
  assert.deepEqual(queries.sources.dimensions, [{ name: 'sessionSourceMedium' }]);
  assert.deepEqual(queries.events.dimensions, [{ name: 'eventName' }, { name: 'customEvent:method' }]);
  assert.deepEqual(queries.eventsFallback.dimensions, [{ name: 'eventName' }]);
});

const fakeJwt = (payload) => {
  const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode(payload)}.sig`;
};
assert.equal(jwtPayload(fakeJwt({ aal: 'aal2' })).aal, 'aal2');
assert.equal(jwtPayload('garbage'), null);

const ENV = {
  VITE_SUPABASE_URL: 'https://proj.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'anon-key',
  GA_SERVICE_ACCOUNT_JSON: JSON.stringify(SERVICE_ACCOUNT),
};
const envOf = (overrides = {}) => (name) => ({ ...ENV, ...overrides })[name] || '';

const jsonRes = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

function makeFetch({ user = { id: 'u1', factors: [] }, isAdmin = true, eventsFails = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/auth/v1/user')) return user ? jsonRes(200, user) : jsonRes(401, {});
    if (url.endsWith('/rest/v1/rpc/is_admin')) return jsonRes(200, isAdmin);
    if (url === 'https://oauth2.googleapis.com/token') return jsonRes(200, { access_token: 'ga-token' });
    if (url.includes('analyticsdata.googleapis.com')) {
      const body = JSON.parse(options.body);
      const dims = (body.dimensions || []).map((d) => d.name);
      if (eventsFails && dims.includes('customEvent:method')) return jsonRes(400, { error: 'no dimension' });
      return jsonRes(200, {
        rows: [{
          dimensionValues: dims.map(() => ({ value: dims[0] === 'date' ? '20261212' : 'x' })),
          metricValues: (body.metrics || []).map(() => ({ value: '7' })),
        }],
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, calls };
}

const request = (token) => new Request('https://moatazz.site/.netlify/functions/ga-history', {
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});

test('handler rejects missing, invalid, non-admin and AAL1-with-TOTP callers', async () => {
  const noToken = createHandler({ fetchImpl: makeFetch().fetchImpl, env: envOf(), cache: new Map() });
  assert.equal((await noToken(request(null))).status, 401);

  const invalid = createHandler({
    fetchImpl: makeFetch({ user: null }).fetchImpl, env: envOf(), cache: new Map(),
  });
  assert.equal((await invalid(request(fakeJwt({ aal: 'aal2' })))).status, 401);

  const nonAdmin = createHandler({
    fetchImpl: makeFetch({ isAdmin: false }).fetchImpl, env: envOf(), cache: new Map(),
  });
  assert.equal((await nonAdmin(request(fakeJwt({ aal: 'aal2' })))).status, 403);

  const aal1 = createHandler({
    fetchImpl: makeFetch({
      user: { id: 'u1', factors: [{ factor_type: 'totp', status: 'verified' }] },
    }).fetchImpl,
    env: envOf(),
    cache: new Map(),
  });
  const res = await aal1(request(fakeJwt({ aal: 'aal1' })));
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /Two-factor/);
});

test('handler returns configured:false without service account env', async () => {
  const { fetchImpl, calls } = makeFetch();
  const handler = createHandler({
    fetchImpl,
    env: envOf({ GA_SERVICE_ACCOUNT_JSON: '' }),
    cache: new Map(),
  });
  const res = await handler(request(fakeJwt({ aal: 'aal2' })));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { configured: false, diagnostics: { reason: 'missing', lengthBucket: '0', firstChar: 'other', lastChar: 'other' } });
  assert.equal(calls.some((c) => c.url.includes('googleapis')), false);
});

test('handler fetches GA reports, falls back on method dimension, caches 1h', async () => {
  const { fetchImpl, calls } = makeFetch({ eventsFails: true });
  let clock = Date.parse('2026-12-15T12:00:00Z');
  const handler = createHandler({
    fetchImpl, env: envOf(), now: () => clock, cache: new Map(), authHits: new Map(),
  });
  const token = fakeJwt({ aal: 'aal2' });
  const first = await handler(request(token));
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.configured, true);
  assert.equal(body.propertyId, '569084014');
  assert.equal(body.summaries.last28Days.users, 7);
  assert.equal(body.daily.length, 28, 'daily zero-filled');
  assert.ok(body.daily.some((d) => d.date === '2026-12-12'));
  assert.equal(body.events[0].label, 'x');
  const gaCalls = calls.filter((c) => c.url.includes('analyticsdata')).length;
  assert.equal(gaCalls, 12); // 10 reports (incl. previous periods) + events + events fallback

  clock += 30 * 60 * 1000;
  const second = await handler(request(token));
  assert.equal(second.status, 200);
  assert.equal(calls.filter((c) => c.url.includes('analyticsdata')).length, gaCalls);
});

test('dashboard GA history section is wired', async () => {
  const manager = await readFile(
    new URL('../pages/admin-dashboard/components/AnalyticsManager.jsx', import.meta.url),
    'utf8',
  );
  assert.ok(manager.includes('Google Analytics history'));
  assert.ok(manager.includes('/.netlify/functions/ga-history'));
  assert.ok(manager.includes('GA_SERVICE_ACCOUNT_JSON'));
  assert.ok(manager.includes('<GaHistorySection titlesById={titlesById} />'),
    'GA section receives project titles so GA top pages show names, not UUIDs');
  assert.ok(manager.includes('projectPathLabel(item.label, titlesById)'),
    'GA top page paths are labelled through projectPathLabel');
});

test('parseServiceAccount extracts email+key from mangled text', () => {
  const pemOneLine = PRIVATE_PEM.replace(/\n/g, ' ');
  const mangled = `garbage client_email = ${SERVICE_ACCOUNT.client_email} private_key: ${pemOneLine} trailing`;
  assert.deepEqual(parseServiceAccount(mangled), SERVICE_ACCOUNT);
  const escapedPem = PRIVATE_PEM.replace(/\n/g, '\\\\n');
  assert.deepEqual(
    parseServiceAccount(`{\\"client_email\\":\\"${SERVICE_ACCOUNT.client_email}\\",\\"private_key\\":\\"${escapedPem}\\"}`),
    SERVICE_ACCOUNT,
  );
});

test('diagnoseServiceAccount returns reason enum only, no content', () => {
  assert.equal(diagnoseServiceAccount('').reason, 'missing');
  assert.equal(diagnoseServiceAccount('short').reason, 'too_short');
  assert.equal(diagnoseServiceAccount('x'.repeat(200)).reason, 'missing_email');
  assert.equal(
    diagnoseServiceAccount(`client_email a@b.iam.gserviceaccount.com ${'x'.repeat(150)}`).reason,
    'missing_key',
  );
  const bad = diagnoseServiceAccount(`{"client_email":"a@b.iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY----- notbase64!! -----END PRIVATE KEY-----","pad":"${'x'.repeat(120)}"}`);
  assert.equal(bad.reason, 'parse_failed');
  assert.equal(bad.lengthBucket, '100-1000');
  assert.equal(bad.firstChar, 'brace');
  assert.equal(bad.lastChar, 'brace');
  assert.deepEqual(Object.keys(bad).sort(), ['firstChar', 'lastChar', 'lengthBucket', 'reason']);
});

test('AUD-026: verifyAdmin rate limits rotating invalid Bearer tokens per IP before hitting auth/v1/user', async () => {
  let authCalls = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes('/auth/v1/user')) {
      authCalls += 1;
      return jsonRes(401, {});
    }
    throw new Error(`unexpected ${url}`);
  };
  const authHits = new Map();
  for (let i = 0; i < 20; i += 1) {
    const r = await verifyAdmin({
      fetchImpl,
      supabaseUrl: 'https://proj.supabase.co',
      anonKey: 'anon',
      token: `invalid-token-${i}`,
      ip: '198.51.100.42',
      now: () => 1_700_000_000_000,
      authHits,
    });
    assert.equal(r.status, 401);
  }
  assert.equal(authCalls, 20);
  const blocked = await verifyAdmin({
    fetchImpl,
    supabaseUrl: 'https://proj.supabase.co',
    anonKey: 'anon',
    token: 'invalid-token-999',
    ip: '198.51.100.42',
    now: () => 1_700_000_000_000,
    authHits,
  });
  assert.equal(blocked.status, 429);
  assert.ok(blocked.retryAfterSeconds >= 1);
  assert.equal(authCalls, 20, 'no extra Supabase Auth call once IP is rate-limited');
});

test('AUD-026: search-console enforces 60s refresh cooldown, inFlight dedupe, and MAX_STALE_MS cap', async () => {
  let clock = Date.parse('2026-12-15T12:00:00Z');
  let gscCalls = 0;
  let shouldFail = false;
  let releasePending;
  const gate = new Promise((resolve) => { releasePending = resolve; });
  const fetchImpl = async (url) => {
    const href = String(url);
    if (href.includes('/auth/v1/user')) return jsonRes(200, { id: 'u1', factors: [] });
    if (href.includes('/rpc/is_admin')) return jsonRes(200, true);
    if (href.includes('oauth2.googleapis.com')) return jsonRes(200, { access_token: 'tok' });
    if (href.includes('searchAnalytics/query')) {
      gscCalls += 1;
      if (gscCalls === 1) await gate;
      if (shouldFail) throw new Error('network down');
      return jsonRes(200, { rows: [{ keys: ['moataz'], clicks: 1, impressions: 10, ctr: 0.1, position: 2 }] });
    }
    throw new Error(`unexpected ${href}`);
  };
  const handler = createSearchConsoleHandler({
    fetchImpl,
    env: envOf({
      GSC_OAUTH_CLIENT_ID: 'cid',
      GSC_OAUTH_CLIENT_SECRET: 'sec',
      GSC_OAUTH_REFRESH_TOKEN: 'ref',
    }),
    now: () => clock,
    cache: new Map(),
    authHits: new Map(),
  });
  const makeReq = (suffix = '') => new Request(`https://moatazz.site/.netlify/functions/search-console${suffix}`, {
    headers: { Authorization: `Bearer ${fakeJwt({ aal: 'aal2' })}` },
  });
  const p1 = handler(makeReq(), { ip: '198.51.100.1' });
  const p2 = handler(makeReq(), { ip: '198.51.100.2' });
  releasePending();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(gscCalls, 1, 'concurrent callers deduplicated via inFlight');
  assert.equal(r1.headers.get('x-content-type-options'), 'nosniff');

  // Inside 60s cooldown: ?refresh=1 still serves cache.
  clock += 30_000;
  await handler(makeReq('?refresh=1'), { ip: '198.51.100.3' });
  assert.equal(gscCalls, 1);

  // Past 60s cooldown: ?refresh=1 refetches.
  clock += 31_000;
  await handler(makeReq('?refresh=1'), { ip: '198.51.100.3' });
  assert.equal(gscCalls, 2);

  // Within MAX_STALE_MS: upstream failure returns stale cache.
  shouldFail = true;
  clock += 7 * 60 * 60 * 1000;
  const staleRes = await (await handler(makeReq(), { ip: '198.51.100.3' })).json();
  assert.equal(staleRes.connected, true);
  assert.equal(staleRes.stale, true);

  // Past MAX_STALE_MS (24h): do not return stale cache.
  clock += 20 * 60 * 60 * 1000;
  const expiredRes = await (await handler(makeReq(), { ip: '198.51.100.3' })).json();
  assert.equal(expiredRes.connected, false);
  assert.equal(expiredRes.reason, 'api_error');
});

test('AUD-056/AUD-030: ga-history passes injected now() to summarizeGaReports and returns security headers', async () => {
  const clock = Date.parse('2026-06-15T12:00:00Z');
  const handler = createHandler({
    fetchImpl: makeFetch().fetchImpl,
    env: envOf(),
    now: () => clock,
    cache: new Map(),
    authHits: new Map(),
  });
  const res = await handler(request(fakeJwt({ aal: 'aal2' })), { ip: '198.51.100.9' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(res.headers.get('strict-transport-security'), /includeSubDomains/);
  const body = await res.json();
  assert.equal(body.daily.at(-1).date, '2026-06-15');
});
