import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import {
  createHandler,
  cvDiagnosticQuery,
  summarizeCvReport,
} from '../../netlify/functions/cv-diagnostic.mjs';

const report = (rows) => ({
  rows: rows.map(([method, count]) => ({
    dimensionValues: [{ value: method }],
    metricValues: [{ value: String(count) }],
  })),
});

test('query is cv_download only, method dimension, exact filter', () => {
  const query = cvDiagnosticQuery('6daysAgo');
  assert.deepEqual(query.dateRanges, [{ startDate: '6daysAgo', endDate: 'today' }]);
  assert.deepEqual(query.dimensions, [{ name: 'customEvent:method' }]);
  assert.deepEqual(query.metrics, [{ name: 'eventCount' }]);
  assert.equal(query.dimensionFilter.filter.fieldName, 'eventName');
  assert.equal(query.dimensionFilter.filter.stringFilter.value, 'cv_download');
});

test('summarize buckets cv_link, button (no method), other', () => {
  assert.deepEqual(
    summarizeCvReport(report([['cv_link', 3], ['(not set)', 5], ['', 2], ['weird', 1]])),
    { total: 11, cv_link: 3, button: 7, other: 1 },
  );
  assert.deepEqual(summarizeCvReport({}), { total: 0, cv_link: 0, button: 0, other: 0 });
  assert.deepEqual(summarizeCvReport(null), { total: 0, cv_link: 0, button: 0, other: 0 });
  assert.deepEqual(
    summarizeCvReport(report([['cv_link', -4], ['cv_link', 'x']])),
    { total: 0, cv_link: 0, button: 0, other: 0 },
  );
});

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const serviceAccountJson = JSON.stringify({
  client_email: 'reader@example.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const env = (name) => ({
  GA_SERVICE_ACCOUNT_JSON: serviceAccountJson,
  GA_PROPERTY_ID: '569084014',
}[name] || '');

function fakeFetch({ failReports = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body });
    if (String(url).includes('oauth2.googleapis.com')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'token' }) };
    }
    if (failReports) return { ok: false, status: 500, json: async () => ({}) };
    const body = JSON.parse(options.body);
    const is7 = body.dateRanges[0].startDate === '6daysAgo';
    return {
      ok: true,
      status: 200,
      json: async () => report(is7 ? [['cv_link', 2], ['(not set)', 4]] : [['cv_link', 9], ['(not set)', 20], ['x', 1]]),
    };
  };
  return { fetchImpl, calls };
}

test('handler returns aggregate counts only and caches', async () => {
  const { fetchImpl, calls } = fakeFetch();
  const handler = createHandler({ fetchImpl, env, now: () => 1700000000000, cache: new Map() });
  const response = await handler(new Request('https://moatazz.site/.netlify/functions/cv-diagnostic'));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /public/);
  const body = await response.json();
  assert.equal(body.configured, true);
  assert.equal(body.event, 'cv_download');
  assert.deepEqual(body.ranges.last7Days, { total: 6, cv_link: 2, button: 4, other: 0 });
  assert.deepEqual(body.ranges.last28Days, { total: 30, cv_link: 9, button: 20, other: 1 });
  assert.equal('propertyId' in body, false);
  const callsAfterFirst = calls.length;
  const again = await handler(new Request('https://moatazz.site/.netlify/functions/cv-diagnostic'));
  assert.equal(again.status, 200);
  assert.equal(calls.length, callsAfterFirst, 'second request served from cache');
});

test('handler rejects non-GET and unconfigured env', async () => {
  const { fetchImpl } = fakeFetch();
  const handler = createHandler({ fetchImpl, env, cache: new Map() });
  const post = await handler(new Request('https://x.test/', { method: 'POST' }));
  assert.equal(post.status, 405);
  const unconfigured = createHandler({ fetchImpl, env: () => '', cache: new Map() });
  const response = await unconfigured(new Request('https://x.test/'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: false });
});

test('handler 502 on GA failure without leaking details', async () => {
  const { fetchImpl } = fakeFetch({ failReports: true });
  const handler = createHandler({ fetchImpl, env, cache: new Map() });
  const response = await handler(new Request('https://x.test/'));
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.configured, true);
  assert.doesNotMatch(JSON.stringify(body), /reader@|PRIVATE|token/);
});
