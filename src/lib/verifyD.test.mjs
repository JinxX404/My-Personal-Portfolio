// Verification round D: CV dedupe denominators/pairing, stable /cv
// identity, bot filter, dashboard truncation, funnel rate, GA
// pathname/referrer cleaning, cleanId/href PII, median/bounce guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { aggregateEvents } from './analyticsAggregate.mjs';
import { buildAnalyticsCsv } from './analyticsCsv.mjs';
import { sanitizeHref } from './collector.js';
import {
  cleanHref, cleanId, isBotUserAgent, sanitizeEvents, stableIdentityHash,
} from '../../netlify/functions/track.mjs';
import cvHandler, {
  cvDownloadPayload, cvIdentitySecret, recordCvDownload,
} from '../../netlify/functions/cv.mjs';
import {
  cleanGaPathname, cleanGaSource, summarizeGaReports,
} from '../../netlify/functions/ga-history.mjs';

const row = (overrides = {}) => ({
  created_at: '2026-12-12T10:00:00Z',
  event_type: 'custom',
  event_name: 'cv_download',
  path: '/',
  lang: 'en',
  session_id: 's1',
  visitor_id: 'v1',
  device: { type: 'desktop', browser: 'Chrome', os: 'Windows' },
  meta: { file_name: 'cv', location: 'hero' },
  ...overrides,
});
const serverRow = (overrides = {}) => row({
  path: '/cv',
  session_id: 'cv-hash-1',
  visitor_id: '111.222',
  meta: { method: 'cv_link' },
  created_at: '2026-12-12T10:00:05Z',
  ...overrides,
});

test('B1: paired /cv server row inherits client identity, client row dropped', () => {
  const stats = aggregateEvents([
    row({ event_type: 'page_view', event_name: 'page_view', meta: {} }),
    row(),
    serverRow(),
  ], { days: 0 });
  assert.equal(stats.cvDownloads, 1);
  assert.equal(stats.cvDuplicateDownloads, 1);
  assert.equal(stats.visitors, 1, 'no phantom hash visitor');
  assert.equal(stats.sessions, 1, 'no phantom session in bounce/views-per-session');
  assert.equal(stats.totalEvents, 2);
  assert.equal(stats.viewsPerSession, 1);
  assert.equal(stats.bounceRate, 0, 'the one real session engaged via CV');
  assert.deepEqual(stats.devices, [{ label: 'desktop', count: 1 }]);
  assert.equal(stats.eventNames.find((e) => e.label === 'cv_download').count, 1);
  assert.equal(stats.trafficChannels[0].sessions, 1);
  assert.equal(stats.perDay[0].visitors, 1);
});

test('B1: pairing requires lang/device agreement, closest match wins', () => {
  // Arabic mobile client + English desktop server row 5s later: no
  // pair, and the client row is not a KPI — only the server counts.
  const mismatch = aggregateEvents([
    row({ lang: 'ar', device: { type: 'mobile', browser: 'Safari', os: 'iOS' } }),
    serverRow(),
  ], { days: 0 });
  assert.equal(mismatch.cvDownloads, 1);
  assert.equal(mismatch.visitors, 1);

  // Brave client reads as Chrome server-side: still one download.
  const brave = aggregateEvents([
    row({ device: { type: 'desktop', browser: 'Brave', os: 'Windows' } }),
    serverRow(),
  ], { days: 0 });
  assert.equal(brave.cvDownloads, 1);

  // Two clients, one server row nearer the second: pair with the
  // closest for identity; only the server row counts.
  const closest = aggregateEvents([
    row({ session_id: 's-early', visitor_id: 'v-early', created_at: '2026-12-12T10:00:00Z' }),
    row({ session_id: 's-late', visitor_id: 'v-late', created_at: '2026-12-12T10:01:50Z' }),
    serverRow({ created_at: '2026-12-12T10:01:55Z' }),
  ], { days: 0 });
  assert.equal(closest.cvDownloads, 1);
  assert.equal(closest.cvDuplicateDownloads, 1);
});

test('B2: /cv identity stable across days/instances with a secret', () => {
  const request = new Request('https://moatazz.site/cv', {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/120',
      'accept-language': 'en-US',
      'x-nf-client-connection-ip': '203.0.113.7',
    },
  });
  const day1 = cvDownloadPayload(request, new Date('2026-12-12T10:00:00Z'), undefined, 'test-secret');
  const day2 = cvDownloadPayload(request, new Date('2026-12-20T10:00:00Z'), undefined, 'test-secret');
  assert.equal(day1.client_id, day2.client_id, 'no daily rotation');
  const otherSecret = cvDownloadPayload(request, new Date('2026-12-12T10:00:00Z'), undefined, 'other');
  assert.notEqual(otherSecret.client_id, day1.client_id, 'secret rotation re-identifies (documented)');
  assert.ok(!JSON.stringify(day1).includes('203.0.113.7'), 'IP never in payload');

  // Session id is a real epoch bucket, shared inside 30 minutes.
  assert.equal(day1.events[0].params.session_id, String(Date.parse('2026-12-12T10:00:00Z') / 1000));
  const sameBucket = cvDownloadPayload(request, new Date('2026-12-12T10:29:00Z'), undefined, 'test-secret');
  assert.equal(sameBucket.events[0].params.session_id, day1.events[0].params.session_id);

  // Secret fallback chain is explicit and ordered.
  const env = (values) => (name) => values[name] || '';
  assert.equal(cvIdentitySecret(env({ CV_IDENTITY_SECRET: 'a', SUPABASE_SERVICE_ROLE_KEY: 'b' })).source, 'CV_IDENTITY_SECRET');
  assert.equal(cvIdentitySecret(env({ SUPABASE_SERVICE_ROLE_KEY: 'b', GA_API_SECRET: 'c' })).source, 'SUPABASE_SERVICE_ROLE_KEY');
  assert.equal(cvIdentitySecret(env({ GA_API_SECRET: 'c' })).source, 'GA_API_SECRET');
  assert.equal(cvIdentitySecret(env({})).source, 'per-instance-random');

  // HMAC identity itself: stable, IP-sensitive, secret-sensitive.
  const headers = new Headers({ 'x-nf-client-connection-ip': '203.0.113.7' });
  assert.equal(
    stableIdentityHash(headers, undefined, 's'),
    stableIdentityHash(new Headers(), { ip: '203.0.113.7' }, 's'),
  );
  assert.notEqual(
    stableIdentityHash(headers, undefined, 's'),
    stableIdentityHash(new Headers({ 'x-nf-client-connection-ip': '203.0.113.8' }), undefined, 's'),
  );
});

test('B2: own-collector /cv session id is per-visitor, not bare bucket', async () => {
  const previousNetlify = globalThis.Netlify;
  globalThis.Netlify = {
    env: {
      get: (name) => ({
        VITE_SUPABASE_URL: 'https://proj.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
        CV_IDENTITY_SECRET: 'test-secret',
      })[name] || '',
    },
  };
  try {
    const inserted = [];
    const fetchImpl = async (url, options) => {
      inserted.push(JSON.parse(options.body)[0]);
      return { ok: true };
    };
    const make = (ip) => new Request('https://moatazz.site/cv', {
      headers: { 'user-agent': 'Chrome/120', 'x-nf-client-connection-ip': ip },
    });
    const now = new Date('2026-12-12T10:00:00Z');
    await recordCvDownload(make('203.0.113.7'), fetchImpl, now);
    await recordCvDownload(make('203.0.113.8'), fetchImpl, now);
    assert.notEqual(inserted[0].visitor_id, inserted[1].visitor_id);
    assert.notEqual(inserted[0].session_id, inserted[1].session_id, 'same bucket, different sessions');
    assert.ok(inserted[0].session_id.endsWith(`-${Date.parse('2026-12-12T10:00:00Z') / 1000}`));
  } finally {
    if (previousNetlify === undefined) delete globalThis.Netlify;
    else globalThis.Netlify = previousNetlify;
  }
});

test('B3: CUBOT phones are not bots; real bots still match', () => {
  assert.equal(isBotUserAgent('Mozilla/5.0 (Linux; Android 13; CUBOT P80) Chrome/120 Mobile'), false);
  assert.equal(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)'), true);
  assert.equal(isBotUserAgent('HeadlessChrome/120'), true);
  assert.equal(isBotUserAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/120'), false);
  assert.equal(isBotUserAgent(''), false);
});

test('B3: /cv redirects bots without counting; CUBOT counts', async () => {
  const previousFetch = globalThis.fetch;
  const previousNetlify = globalThis.Netlify;
  globalThis.Netlify = {
    env: {
      get: (name) => ({
        VITE_SUPABASE_URL: 'https://proj.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
        GA_MEASUREMENT_ID: 'G-TEST',
        GA_API_SECRET: 'secret',
        CV_IDENTITY_SECRET: 'test-secret',
      })[name] || '',
    },
  };
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('portfolio_settings')) {
      return { ok: true, json: async () => [{ profile: { cv_url: 'https://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv.pdf' } }] };
    }
    return { ok: true, status: 204 };
  };
  try {
    const bot = await cvHandler(new Request('https://moatazz.site/cv', {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' },
    }));
    assert.equal(bot.status, 302, 'bot still gets the redirect');
    assert.ok(!calls.some((url) => url.includes('mp/collect')), 'bot not counted in GA');
    assert.ok(!calls.some((url) => url.includes('analytics_events')), 'bot not counted in collector');

    calls.length = 0;
    const cubot = await cvHandler(new Request('https://moatazz.site/cv', {
      headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 13; CUBOT P80) Chrome/120 Mobile' },
    }));
    assert.equal(cubot.status, 302);
    assert.ok(calls.some((url) => url.includes('mp/collect')), 'CUBOT visitor counted');
  } finally {
    globalThis.fetch = previousFetch;
    if (previousNetlify === undefined) delete globalThis.Netlify;
    else globalThis.Netlify = previousNetlify;
  }
});

test('B3: collector sends fetch+keepalive first, beacon only as fallback', async () => {
  const source = await readFile(new URL('./collector.js', import.meta.url), 'utf8');
  const flush = source.slice(source.indexOf('function flushBatch'));
  // The beacon helper is defined first but only invoked on fetch
  // failure/unavailability, never before the fetch attempt.
  assert.ok(flush.indexOf('fetch(ENDPOINT') < flush.indexOf('if (beacon()) { flushFailures = 0; return; }'),
    'fetch is attempted before any beacon send');
  assert.match(flush, /Last resort only/);
  assert.match(flush, /keepalive: body\.length <= 60000/);
});

test('B4: dashboard surfaces capped lists, GA row counts, journey cap', async () => {
  const manager = await readFile(
    new URL('../pages/admin-dashboard/components/AnalyticsManager.jsx', import.meta.url), 'utf8');
  assert.match(manager, /TruncationNote/);
  assert.match(manager, /Showing top \{num\(items\.length\)\} of \{num\(items\.labelTotal\)\} labels/);
  assert.match(manager, /\['total', 'labelTotal', 'truncated'\]/, 'cap metadata survives label mapping');
  assert.match(manager, /rowCounts/, 'GA per-list caps named');
  assert.match(manager, /Showing the latest \{num\(sessions\.length\)\} of \{num\(totalSessions\)\} sessions/);

  const stats = aggregateEvents(
    Array.from({ length: 150 }, (_, i) => row({
      event_type: 'page_view', event_name: 'page_view', meta: {},
      session_id: `s${i}`, visitor_id: `v${i}`,
    })),
    { days: 0 },
  );
  assert.equal(stats.recentSessions.length, 100);
  assert.equal(stats.recentSessionsTotal, 150);
});

test('B5: funnel rate is a cohort rate, never invented from nesting', () => {
  // Lead-only session: no started/attempted recorded, no rate.
  const leadOnly = aggregateEvents([
    row({ event_name: 'generate_lead', meta: { verified: true } }),
  ], { days: 0 });
  assert.equal(leadOnly.contactFunnel.steps[1].rateFromPrevious, null);
  assert.equal(leadOnly.contactFunnel.steps[2].rateFromPrevious, null);

  // A started and abandoned; B attempted and sent without a recorded
  // start. Attempted rate counts only the started cohort (0/1), sent
  // rate counts the attempted cohort (1/1) — not nested 1/2 and 1/1
  // diluted/inflated by disjoint sessions.
  const disjoint = aggregateEvents([
    row({ event_name: 'form_start', session_id: 'a', meta: {} }),
    row({ event_name: 'form_submit_attempt', session_id: 'b', meta: {} }),
    row({ event_name: 'generate_lead', session_id: 'b', meta: { verified: true } }),
  ], { days: 0 });
  assert.equal(disjoint.contactFunnel.steps[1].rateFromPrevious, 0);
  assert.equal(disjoint.contactFunnel.steps[2].rateFromPrevious, 100);

  // Normal nested journey still rates exactly.
  const normal = aggregateEvents([
    row({ event_name: 'form_start', session_id: 'a', meta: {} }),
    row({ event_name: 'form_start', session_id: 'b', meta: {} }),
    row({ event_name: 'form_submit_attempt', session_id: 'a', meta: {} }),
    row({ event_name: 'generate_lead', session_id: 'a', meta: { verified: true } }),
  ], { days: 0 });
  assert.equal(normal.contactFunnel.steps[1].rateFromPrevious, 50);
  assert.equal(normal.contactFunnel.steps[2].rateFromPrevious, 100);
});

test('B6: GA pathname and referrer/source cleaning', () => {
  assert.equal(cleanGaPathname('https://moatazz.site/Projects/?utm_source=x#top'), '/projects');
  assert.equal(cleanGaPathname('/index.html'), '/');
  assert.equal(cleanGaPathname('/ar/homepage/'), '/ar');
  assert.equal(cleanGaPathname('/case-study-detail/ABC'), '/projects/abc');
  assert.equal(cleanGaPathname('/user/john@example.com'), '/user');
  assert.equal(cleanGaPathname('/call/201133789572'), '/call');
  assert.equal(cleanGaPathname('//projects//x'), '/projects/x');
  assert.equal(cleanGaPathname('(not set)'), '/');
  const uuid = 'b15d7e3b-a77b-4e2b-9a1b-1234567890ab';
  assert.equal(cleanGaPathname(`/projects/${uuid.toUpperCase()}`), `/projects/${uuid}`);

  assert.equal(cleanGaSource('https://www.linkedin.com/in/someone / referral'), 'www.linkedin.com / referral');
  assert.equal(cleanGaSource('google / organic'), 'google / organic');
  assert.equal(cleanGaSource('john@example.com / email'), '(other) / email');
  assert.equal(cleanGaSource('(direct) / (none)'), '(direct) / (none)');

  const report = (rows, rowCount) => ({
    rowCount,
    rows: rows.map(([label, count]) => ({
      dimensionValues: [{ value: label }],
      metricValues: [{ value: String(count) }, { value: '1' }],
    })),
  });
  const summary = summarizeGaReports({
    pages: report([['/Projects/?utm=x', 3], ['/projects', 2], ['/index.html', 1]], 300),
    sources: report([['https://www.linkedin.com/in/someone / referral', 4]], 1),
    events: {
      rowCount: 1,
      rows: [{
        dimensionValues: [{ value: 'contact_click' }, { value: 'john@example.com' }],
        metricValues: [{ value: '2' }],
      }],
    },
  });
  assert.deepEqual(summary.topPages.map((p) => [p.label, p.count]), [['/projects', 5], ['/', 1]]);
  assert.equal(summary.topSources[0].label, 'www.linkedin.com / referral');
  assert.equal(summary.events[0].method, '', 'PII-shaped method dropped');
  assert.equal(summary.totals.truncated, true);
  assert.equal(summary.totals.rowCounts.topPages, 300);
});

test('B7: cleanId rejects phone-shaped ids however glued', () => {
  for (const phone of [
    '201133789572', 'a201133789572', '2011-3378-9572-x',
    'tel201133789572', '20.11.3378.9572', '+201133789572',
  ]) {
    assert.equal(cleanId(phone), '', phone);
  }
  const uuid = '12345678-1234-5678-1234-567812345678';
  assert.equal(cleanId(uuid), uuid, 'uuid ids survive');
  assert.equal(cleanId('m3k9x2-abc123def4'), 'm3k9x2-abc123def4', 'base36 fallback survives');

  const [stored] = sanitizeEvents([{
    event_type: 'page_view', path: '/', visitor_id: 'a201133789572', session_id: uuid,
  }]);
  assert.equal(stored.visitor_id, '');
  assert.equal(stored.session_id, uuid);
});

test('B7: external hrefs are origin-only on client and server', () => {
  for (const href of [
    'https://www.linkedin.com/in/someone',
    'https://t.me/someuser',
    'https://github.com/JinxX404/repo',
  ]) {
    assert.equal(sanitizeHref(href), new URL(href).origin, href);
    assert.equal(cleanHref(href), new URL(href).origin, href);
  }
  assert.equal(sanitizeHref('https://moatazz.site/projects'), '/projects', 'same-site path kept');
  assert.equal(cleanHref('https://moatazz.site/projects'), '/projects');
  assert.ok(!sanitizeHref('https://moatazz.site/user/john@example.com').includes('@'));
});

test('B8: median is null without samples; bounce delta guarded', async () => {
  const empty = aggregateEvents([], { days: 0 });
  assert.equal(empty.medianEngagementMs, null);
  assert.equal(empty.avgEngagementMs, null);
  assert.equal(empty.bounceRate, null);
  const csv = buildAnalyticsCsv(empty);
  assert.match(csv, /Median engagement ms,\r?\n|Median engagement ms,""/);
  assert.doesNotMatch(csv, /Median engagement ms,0/);

  const manager = await readFile(
    new URL('../pages/admin-dashboard/components/AnalyticsManager.jsx', import.meta.url), 'utf8');
  assert.match(manager, /stats\.bounceRate != null && prev\.bounceRate != null/);
  assert.match(manager, /!Number\.isFinite\(current\) \|\| !Number\.isFinite\(previous\)/);
});

test('storage-audit pages rows with a stable order=id', async () => {
  const source = await readFile(new URL('../../scripts/storage-audit.mjs', import.meta.url), 'utf8');
  assert.match(source, /\/rest\/v1\/\$\{table\}\?select=\*&order=id/);
});
