// Unlimited validation loop (rounds 1-5) regressions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { aggregateEvents, cairoDayStartMs, classifySource, scrubProjectIds } from './analyticsAggregate.mjs';
import { cleanText, sanitizeHref, stripPhones } from './collector.js';
import { cleanGaParams, cleanUtmQuery, createGaViewQueue } from './analytics.js';
import { createRateLimiter, sanitizeEvents } from '../../netlify/functions/track.mjs';
import { summarizeGaReports } from '../../netlify/functions/ga-history.mjs';

test('unlimited R1: Cairo DST spring-forward day starts at 01:00 local', () => {
  assert.equal(new Date(cairoDayStartMs(new Date('2026-04-24T12:00:00Z'), 0)).toISOString(),
    '2026-04-23T22:00:00.000Z');
  assert.equal(new Date(cairoDayStartMs(new Date('2026-04-24T12:00:00Z'), 1)).toISOString(),
    '2026-04-22T22:00:00.000Z');
  assert.ok(Number.isFinite(cairoDayStartMs(new Date('junk'), NaN)));
});

test('unlimited R1: search hosts cannot be spoofed; google subdomains split', () => {
  for (const ref of ['https://google.com.evil.com/', 'https://google.evil.com/',
    'https://search.yahoo.com.evil.com/', 'https://yandex.ru.evil.com/']) {
    assert.equal(classifySource(ref, {}).channel, 'Referral', ref);
  }
  assert.equal(classifySource('https://www.google.co.uk/', {}).channel, 'Search');
  assert.equal(classifySource('https://mail.google.com/', {}).channel, 'Referral');
  assert.equal(classifySource('https://notebooklm.google.com/', {}).channel, 'AI assistant');
  assert.equal(classifySource('https://www.google.com./', {}).channel, 'Search');
  assert.equal(classifySource('', { utm_source: 'chatgpt.com' }).channel, 'AI assistant');
  assert.equal(classifySource('', { utm_source: 'google', utm_medium: 'cpc' }).channel, 'Paid search');
});

test('unlimited R1: out-of-order batches order by client_ts; panels first-touch', () => {
  const base = { event_type: 'page_view', visitor_id: 'v1', session_id: 's1', lang: 'en' };
  const stats = aggregateEvents([
    { ...base, path: '/projects', created_at: '2026-12-12T10:01:00Z', meta: { client_ts: 1797069700000 },
      referrer: 'https://www.linkedin.com/', device: { type: 'desktop', country: 'SA' } },
    { ...base, path: '/', created_at: '2026-12-12T10:05:00Z', meta: { client_ts: 1797069600000 },
      referrer: 'https://www.google.com/', device: { type: 'mobile', country: 'EG' } },
  ], { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.deepEqual(stats.recentSessions[0].pages, ['/', '/projects']);
  assert.equal(stats.topExitPages[0].label, '/projects');
  assert.equal(stats.devices.reduce((a, i) => a + i.count, 0), 1, 'one visitor once');
  assert.equal(stats.topCountries[0].label, 'Egypt');
  assert.equal(stats.topReferrers.reduce((a, i) => a + i.count, 0), 1);
});

test('unlimited R1: null rows, event_id dedupe, scrub subpath/32hex', () => {
  const row = { event_type: 'page_view', path: '/', visitor_id: 'v', session_id: 's',
    created_at: '2026-12-12T10:00:00Z', meta: { event_id: 'e1' } };
  const stats = aggregateEvents([null, row, { ...row }], { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(stats.pageViews, 1);
  assert.equal(scrubProjectIds('/projects/11111111-1111-4111-8111-111111111111/extra', {}), 'Project');
  assert.equal(scrubProjectIds('a'.repeat(32), {}), 'Project');
  assert.equal(scrubProjectIds('tel:+201001234567', {}), 'tel:');
});

test('unlimited R2: local-format phones stripped everywhere, uuids survive', () => {
  assert.equal(cleanText('WhatsApp 0100 123 4567'), 'WhatsApp');
  assert.equal(cleanText('call (010) 123-4567 now'), 'call now');
  assert.equal(stripPhones('/projects/11111111-1111-4111-8111-111111111111'),
    '/projects/11111111-1111-4111-8111-111111111111');
  assert.equal(sanitizeHref('https://www.wa.me/201001234567'), 'https://www.wa.me');
  assert.equal(sanitizeHref('#01001234567'), '#');
  assert.deepEqual(cleanGaParams({ note: 'call 0100 123 4567 now' }), { note: 'call now' });
  const rows = sanitizeEvents([{
    event_type: 'click', path: '/', visitor_id: '010-1234-5678',
    element: { text: 'call 010 1234 5678', href: 'https://example.com/john%40example.com' },
    utm: { utm_campaign: 'a@b 010 1234 5678' },
    device: { type: 'banana', browser: 'Fake9000', country: 'XX', city: 'Atlantis' },
  }]);
  assert.equal(rows[0].visitor_id, '');
  assert.ok(!JSON.stringify(rows[0]).includes('010'));
  assert.ok(!JSON.stringify(rows[0]).includes('example.com/john'));
  assert.deepEqual(rows[0].device, {});
});

test('unlimited R2: GA view queue sends earlier occurrences only', () => {
  const queue = createGaViewQueue();
  queue.note('/');
  queue.note('/projects');
  assert.deepEqual(queue.markLoaded(), ['/'], 'enhanced covers /projects at load');
  const single = createGaViewQueue();
  single.note('/');
  assert.deepEqual(single.markLoaded(), []);
});

test('unlimited R3: rate limiter still limits after key cap', () => {
  const limiter = createRateLimiter({ maxKeys: 2, maxRequests: 2, maxEvents: 3, windowMs: 60000 });
  const at = 1000000;
  assert.equal(limiter.check('a', 1, at), true);
  assert.equal(limiter.check('b', 1, at), true);
  assert.equal(limiter.check('c', 3, at), true);
  assert.equal(limiter.check('c', 3, at), false, 'new key is limited, not detached');
  assert.equal(limiter.check('c', 1, at), false);
});

test('unlimited R3: sanitized jsonb fits DB byte cap with Arabic text', () => {
  const rows = sanitizeEvents([{
    event_type: 'click', path: '/',
    element: { text: 'ع'.repeat(120), section: 'ع'.repeat(80), href: `https://example.com/${'ع'.repeat(80)}` },
    meta: { title: 'ع'.repeat(120), method: 'ع'.repeat(60), location: 'ع'.repeat(60) },
    utm: { utm_source: 'ع'.repeat(100), utm_campaign: 'ع'.repeat(100), utm_term: 'ع'.repeat(100) },
  }]);
  for (const field of ['element', 'meta', 'utm', 'device']) {
    assert.ok(new TextEncoder().encode(JSON.stringify(rows[0][field])).length <= 1024, field);
  }
});

test('unlimited R5: GA summarize merges duplicates, clamps negatives', () => {
  const report = (rows) => ({ rows: rows.map(([dims, metrics]) => ({
    dimensionValues: dims.map((value) => ({ value })),
    metricValues: metrics.map((value) => ({ value: String(value) })),
  })) });
  const summary = summarizeGaReports({
    today: report([[[], [-5, 2, 3, 4]]]),
    daily: report([[['20261212'], [1, 1, 2, 3]], [['20261212'], [2, 1, 2, 3]]]),
    sources: report([[['google'], [2, 1]], [['google'], [3, 1]]]),
  }, new Date('2026-12-13T12:00:00Z'));
  assert.equal(summary.summaries.today.users, 0);
  assert.equal(summary.daily.find((d) => d.date === '2026-12-12').views, 4);
  assert.deepEqual(summary.topSources, [{ label: 'google', count: 5, users: 1 }]);
});

test('unlimited R2/R4: layout stub/queue/page_location and dashboard guards wired', async () => {
  const layout = await readFile(new URL('../components/Layout.jsx', import.meta.url), 'utf8');
  assert.ok(layout.includes('case-study-detail'), 'legacy stubs excluded');
  assert.ok(layout.includes('__portfolioGaLoadDeferred'), 'idle load rechecked');
  assert.ok(!layout.includes('page_location: window.location.href'), 'no full href to GA');
  const dash = await readFile(
    new URL('../pages/admin-dashboard/components/AnalyticsManager.jsx', import.meta.url), 'utf8');
  assert.ok(dash.includes('data?.stale'), 'stale GA banner');
  assert.ok(dash.includes('prevTruncated'), 'previous truncation labelled separately');
  assert.ok(dash.includes('labelClicks(stats.utmSources)'), 'UTM labels scrubbed');
});

test('unlimited R7: Layout gateRef assigned after siteTitle (TDZ regression)', async () => {
  const layout = await readFile(new URL('../components/Layout.jsx', import.meta.url), 'utf8');
  assert.ok(layout.indexOf('const siteTitle') < layout.indexOf('gateRef.current ='),
    'gateRef assignment must follow siteTitle declaration');
});

test('unlimited R7: prototype utm, slash phones, engagement cap', () => {
  assert.equal(classifySource('', { utm_source: 'constructor' }).channel, 'Referral');
  assert.equal(classifySource('', { utm_source: '__proto__' }).channel, 'Referral');
  assert.equal(cleanText('call 0100/123/4567'), 'call');
  assert.equal(cleanText('call ０１００１２３４５６７'), 'call');
  const rows = Array.from({ length: 100 }, () => ({
    event_type: 'custom', event_name: 'page_engagement', path: '/',
    visitor_id: 'v', session_id: 's', created_at: '2026-12-12T10:00:00Z',
    meta: { view_id: 'x', engagement_ms: 3600000 },
  }));
  const stats = aggregateEvents(rows, { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.ok(stats.avgEngagementMs <= 4 * 3600000);
});

test('unlimited R11: ShareList destructures totalProp; label maps keep totals', async () => {
  const dash = await readFile(
    new URL('../pages/admin-dashboard/components/AnalyticsManager.jsx', import.meta.url), 'utf8');
  const shareSig = dash.match(/const ShareList = \(\{[^}]*\}\)/)[0];
  assert.ok(shareSig.includes('total: totalProp'), 'ShareList must destructure totalProp');
  assert.ok(dash.includes('withListTotal(items,'), 'label maps preserve panel totals');
});

test('issue #123: cleanUtmQuery keeps only cleaned UTM tags for GA page_location', async () => {
  assert.equal(cleanUtmQuery('/'), '');
  assert.equal(cleanUtmQuery('/projects'), '');
  assert.equal(cleanUtmQuery('/projects?x=1&token=secret'), '');
  assert.equal(
    cleanUtmQuery('/?utm_source=linkedin&utm_medium=social&email=a%40b.com&x=1'),
    '?utm_source=linkedin&utm_medium=social',
  );
  assert.equal(cleanUtmQuery('/?utm_campaign=a%40b.com'), '', 'email-shaped tag dropped');
  assert.equal(cleanUtmQuery('/?utm_source=%2B201012345678'), '', 'phone-shaped tag dropped');
  assert.equal(
    cleanUtmQuery('/ar/?utm_source=live-verify-20261212#section'),
    '?utm_source=live-verify-20261212',
    'dated tags survive, fragment dropped',
  );
  assert.equal(cleanUtmQuery(null), '');
  assert.equal(cleanUtmQuery(undefined), '');
  // The P0 was a call with no definition/import; pin the wiring.
  const layout = await readFile(new URL('../components/Layout.jsx', import.meta.url), 'utf8');
  assert.match(layout, /import \{[^}]*cleanUtmQuery[^}]*\} from 'lib\/analytics\.js'/s,
    'Layout must import cleanUtmQuery');
  assert.equal((layout.match(/cleanUtmQuery\(/g) || []).length, 3, 'three page_view call sites');
});
