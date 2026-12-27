// Exhaustive rounds 1-6 (issue #91): property/fuzz, timing races,
// UA matrix, dashboard UI guards, security/abuse, GA parity.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { aggregateEvents, projectPathLabel } from './analyticsAggregate.mjs';
import { sanitizeHref, deviceInfo, parseUtm } from './collector.js';
import { createGaViewQueue } from './analytics.js';
import { sanitizeEvents, cleanHref, deviceFromUserAgent } from '../../netlify/functions/track.mjs';
import { summarizeGaReports } from '../../netlify/functions/ga-history.mjs';
import { cvUtm } from '../../netlify/functions/cv.mjs';

test('R1 fuzz: randomized rows match independent recomputation', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  for (let iter = 0; iter < 500; iter += 1) {
    const rows = Array.from({ length: Math.floor(rnd() * 50) }, () => {
      const type = pick(['page_view', 'click', 'custom']);
      return {
        created_at: new Date(Date.UTC(2026, 11, 1) + Math.floor(rnd() * 11) * 86400000).toISOString(),
        event_type: type,
        event_name: type === 'custom' ? pick(['cv_download', 'generate_lead', 'scroll_depth', 'page_engagement']) : type,
        path: pick(['/', '/ar', '/projects']), lang: pick(['en', 'ar']),
        visitor_id: pick(['v1', 'v2', null]), session_id: pick(['s1', 's2', 's3', null]),
        referrer: '', utm: {}, device: {}, element: {},
        meta: pick([{}, { is_new_visitor: 1 }, { scroll_pct: 80, view_id: 'a' }, { engagement_ms: 5000, view_id: 'a' }]),
      };
    });
    const a = aggregateEvents(rows, { days: 7, now: new Date('2026-12-12T12:00:00Z') });
    // Client-asserted KPI rows are excluded from every aggregate.
    const counted = rows.filter((r) => !(r.event_type === 'custom'
      && ['cv_download', 'generate_lead'].includes(r.event_name)));
    assert.equal(a.visitors, new Set(counted.map((r) => r.visitor_id).filter(Boolean)).size);
    assert.equal(a.pageViews, rows.filter((r) => r.event_type === 'page_view').length);
    assert.equal(a.langSplit.en + a.langSplit.ar + a.langSplit.other, a.pageViews);
    assert.equal(a.newVisitors + a.returningVisitors,
      new Set(rows.filter((r) => r.event_type === 'page_view').map((r) => r.visitor_id).filter(Boolean)).size);
    assert.equal(a.hourlyViews.reduce((s, h) => s + h.count, 0), a.pageViews);
    assert.equal(a.eventNames.reduce((s, c) => s + c.count, 0), counted.length);
    assert.ok(a.scrollDepth.every((s, i) => i === 0 || s.count <= a.scrollDepth[i - 1].count));
  }
});

test('R1 malformed anon rows cannot crash aggregation or miscount', () => {
  const a = aggregateEvents([
    { event_type: 'click', element: { text: 1, href: 2 }, created_at: 'x' },
    { event_type: 'page_view', path: '/AR', referrer: 3, utm: { utm_source: 4 }, created_at: '2026-12-12' },
    { event_type: 'page_view', path: '/', lang: 'fr', created_at: '2026-12-12' },
    { visitor_id: 'v', meta: { is_new_visitor: '0' }, created_at: '2026-12-12' },
    { event_type: 'click', element: { href: 'HTTPS://WWW.WHATSAPP.COM/send' }, created_at: '2026-12-12' },
    { event_type: 'page_view', path: '/', referrer: 'https://www.moatazz.site/x', session_id: 's', created_at: '2026-12-12' },
  ], { days: 0 });
  assert.equal(a.langSplit.ar, 1);
  assert.equal(a.langSplit.other, 1);
  assert.equal(a.newVisitors, 0);
  assert.equal(a.contactClicks, 1);
  assert.equal(a.topReferrers[0].label, '(internal)');
  assert.equal(
    projectPathLabel('/Projects/ABC', new Map([['abc', 'Mostashar']])).label,
    'Project: Mostashar',
  );
  const huge = aggregateEvents([
    { created_at: '1970-01-01T00:00:00Z', event_type: 'page_view', path: '/' },
    { created_at: '2100-01-01T00:00:00Z', event_type: 'page_view', path: '/' },
  ], { days: 0 });
  assert.ok(huge.perDay.length <= 400);
});

test('R2 href schemes, whatsapp host, GA tracker return-before-init', () => {
  assert.equal(sanitizeHref('MAILTO:a@example.com'), 'mailto:');
  assert.equal(sanitizeHref('TEL:+2010'), 'tel:');
  assert.equal(sanitizeHref('https://notwhatsapp.com/send?phone=1'), 'https://notwhatsapp.com');
  assert.equal(sanitizeHref('https://chat.whatsapp.com/abc'), 'https://chat.whatsapp.com');
  const queue = createGaViewQueue();
  queue.note('/');
  queue.note('/projects');
  queue.note('/');
  assert.deepEqual(queue.markLoaded(), ['/', '/projects']);
  queue.reset();
  for (let i = 0; i <= 50; i++) queue.note(i);
  assert.equal(queue.pending, 50);
  assert.deepEqual(queue.markLoaded(), Array.from({ length: 49 }, (_, i) => i + 1));
});

test('R3 UA matrix additions agree client and server', () => {
  const cases = [
    ['Mozilla/5.0 (X11; CrOS x86_64) Chrome/120 Safari/537', 'Chrome', 'ChromeOS', 'desktop'],
    ['Mozilla/5.0 (Mobile; LYF; rv:48) Firefox/48 KAIOS/2.5', 'Firefox', 'KaiOS', 'mobile'],
    ['Mozilla/5.0 (Linux; Android 14; SM-X710) Chrome/120 Safari/537', 'Chrome', 'Android', 'tablet'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile Snapchat/12', 'Snapchat (in-app)', 'iOS', 'mobile'],
    ['Mozilla/5.0 (SMART-TV; Linux; Tizen 6.5) SamsungBrowser/4 TV Safari/537', 'Samsung Internet', 'Tizen', 'tv'],
    ['Mozilla/5.0 (Windows Phone 10; Microsoft; Lumia) Chrome/46 Mobile Edge/13', 'Edge', 'Windows', 'mobile'],
    ['Mozilla/5.0 (Linux; Android 14; HarmonyOS) Chrome/114 Mobile HuaweiBrowser/14', 'Huawei Browser', 'HarmonyOS', 'mobile'],
  ];
  for (const [ua, browser, os, type] of cases) {
    assert.deepEqual(
      (({ browser: b, os: o, type: t }) => [b, o, t])(deviceInfo(ua, 390)),
      [browser, os, type], ua,
    );
    const server = deviceFromUserAgent(ua);
    assert.deepEqual([server.browser, server.os, server.type], [browser, os, type], ua);
  }
});

test('R4 dashboard guards: Cairo times, safe items, clamp, keep-data refresh', async () => {
  const src = await readFile(new URL('../pages/admin-dashboard/components/AnalyticsManager.jsx', import.meta.url), 'utf8');
  assert.ok(src.includes("timeZone: 'Africa/Cairo'"));
  assert.ok(src.includes('safeItems(rawItems)'));
  assert.ok(src.includes('if (page > totalPages) setPage(totalPages)'));
  assert.ok(src.includes('loading && !loadedAt'));
  const css = await readFile(new URL('../styles/admin-d.css', import.meta.url), 'utf8');
  assert.ok(css.includes('minmax(min(280px, 100%), 1fr)'));
});

test('R5 PII cannot smuggle through any field; uuid paths survive', () => {
  const rows = sanitizeEvents([{
    event_type: 'click', path: '/x/+201012345678', session_id: 'victim@example.com',
    visitor_id: '201012345678', utm: { utm_medium: '+201012345678' },
    element: { text: 'call +201012345678', href: 'javascript:alert(1)' },
    meta: { file_name: 'victim@example.com.pdf', view_id: 'victim@example.com' },
  }]);
  const blob = JSON.stringify(rows);
  assert.ok(!blob.includes('201012345678') && !blob.includes('victim'));
  const uuid = sanitizeEvents([{
    event_type: 'page_view',
    path: '/projects/11111111-1111-4111-8111-111111111111',
  }]);
  assert.equal(uuid[0].path, '/projects/11111111-1111-4111-8111-111111111111');
  for (const p of ['/%2e%2e/admin', '/admin\\settings', '/AR//login']) {
    assert.equal(sanitizeEvents([{ event_type: 'page_view', path: p }]).length, 0, p);
  }
  assert.equal(cleanHref('MAILTO:victim@example.com'), 'mailto:');
  assert.deepEqual(parseUtm('?utm_source=%2B201012345678'), {});
  assert.deepEqual(cvUtm({ url: 'https://moatazz.site/cv?utm_source=%2B201012345678' }), {});
});

test('R6 GA events merge, drop (not set) method, merge page case variants', () => {
  const row = (dims, metrics) => ({
    dimensionValues: dims.map((value) => ({ value })),
    metricValues: metrics.map((value) => ({ value: String(value) })),
  });
  const summary = summarizeGaReports({
    today: {}, last7Days: {}, last28Days: {}, daily: {},
    pages: { rows: [row(['/Projects/ABC'], [3, 2]), row(['/projects/abc/'], [4, 5])] },
    sources: {}, countries: {}, devices: {},
    events: {
      rows: [
        row(['page_view', '(not set)'], [10]),
        row(['page_view', '(not set)'], [5]),
        row(['cv_download', 'cv_link'], [2]),
      ],
    },
  }, new Date('2026-12-12T12:00:00Z'));
  assert.deepEqual(summary.topPages, [{ label: '/projects/abc', count: 7, users: 5 }]);
  assert.deepEqual(summary.events, [
    { label: 'page_view', method: '', count: 15 },
    { label: 'cv_download', method: 'cv_link', count: 2 },
  ]);
});
