// Final validation (owner mandate, 4 sequential full rounds):
// wiring mismatches found in round 1, hand-counted ground truth in
// round 2, adversarial edges in round 3. Round 4 is live recomputation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateEvents, cairoDayStartMs, projectPathLabel } from './analyticsAggregate.mjs';
import { cleanText, parseUtm } from './collector.js';
import { sanitizeEvents } from '../../netlify/functions/track.mjs';
import { summarizeGaReports, gaQueries } from '../../netlify/functions/ga-history.mjs';

test('dated UTM tags survive client and server cleaning intact', () => {
  assert.deepEqual(parseUtm('?utm_source=live-verify-20261212&utm_campaign=launch-2026'),
    { utm_source: 'live-verify-20261212', utm_campaign: 'launch-2026' });
  const rows = sanitizeEvents([{
    event_type: 'page_view', path: '/', session_id: 's', visitor_id: 'v',
    utm: { utm_source: 'live-verify-20261212' },
    element: { text: 'WhatsApp +20 11 3378 9572' }, meta: { title: 'Work 2020-2024' },
  }]);
  assert.equal(rows[0].utm.utm_source, 'live-verify-20261212');
  assert.equal(rows[0].element.text, 'WhatsApp', 'real phone still stripped');
  assert.equal(rows[0].meta.title, 'Work 2020-2024', 'year range is not a phone');
  assert.equal(cleanText('WhatsApp +20 11 3378 9572'), 'WhatsApp');
  assert.equal(cleanText('Experience 2020-2024'), 'Experience 2020-2024');
});

test('ground truth: every KPI/channel/breakdown matches hand counts', () => {
  const R = (o) => ({
    created_at: '2026-12-12T10:00:00+02:00', lang: 'en', path: '/', referrer: '', utm: {},
    device: { type: 'mobile', browser: 'Chrome', os: 'Android', screen: 390, country: 'EG', country_name: 'Egypt' },
    element: {}, meta: {}, ...o,
  });
  const rows = [
    R({ event_type: 'page_view', event_name: 'page_view', visitor_id: 'v1', session_id: 's1', utm: { utm_source: 'google' }, meta: { is_new_visitor: 1, view_id: 'a1', client_ts: 1 } }),
    R({ event_type: 'custom', event_name: 'page_engagement', visitor_id: 'v1', session_id: 's1', meta: { engagement_ms: 12000, scroll_pct: 50, view_id: 'a1', client_ts: 2 } }),
    R({ event_type: 'click', event_name: 'click', visitor_id: 'v1', session_id: 's1', element: { text: 'WhatsApp', href: 'https://wa.me', section: 'contact' }, meta: { client_ts: 3 } }),
    R({ event_type: 'custom', event_name: 'contact_click', visitor_id: 'v1', session_id: 's1', meta: { method: 'whatsapp', location: 'contact', client_ts: 4 } }),
    R({ event_type: 'page_view', event_name: 'page_view', path: '/ar', lang: 'ar', visitor_id: 'v2', session_id: 's2', referrer: 'https://www.linkedin.com/', meta: { view_id: 'b1', client_ts: 5 } }),
    R({ event_type: 'custom', event_name: 'page_engagement', path: '/ar', lang: 'ar', visitor_id: 'v2', session_id: 's2', meta: { engagement_ms: 5000, scroll_pct: 25, view_id: 'b1', client_ts: 6 } }),
    R({ event_type: 'page_view', event_name: 'page_view', visitor_id: 'v3', session_id: 's3', meta: { view_id: 'c1', client_ts: 7 } }),
    R({ event_type: 'click', event_name: 'click', visitor_id: 'v3', session_id: 's3', element: { text: 'Phone', href: 'tel:', section: 'contact' }, meta: { client_ts: 8 } }),
    R({ event_type: 'custom', event_name: 'contact_click', visitor_id: 'v3', session_id: 's3', meta: { method: 'phone', location: 'contact', client_ts: 9 } }),
    R({ event_type: 'custom', event_name: 'cv_download', path: '/cv', visitor_id: 'hash', session_id: 'hs', utm: { utm_source: 'linkedin' }, meta: { method: 'cv_link', client_ts: 10 } }),
  ];
  const a = aggregateEvents(rows, { days: 1, now: new Date('2026-12-12T12:00:00+02:00') });
  assert.equal(a.visitors, 4); assert.equal(a.sessions, 4);
  assert.equal(a.pageViews, 3); assert.equal(a.clicks, 2);
  assert.equal(a.contactClicks, 2); assert.equal(a.cvDownloads, 1); assert.equal(a.leads, 0);
  assert.equal(a.engagedSessions, 2); assert.equal(a.bounceRate, 50); // CV-only hash session not engaged
  assert.equal(a.newVisitors, 1); assert.equal(a.returningVisitors, 2, '/cv hash identity is not a returning visitor');
  assert.deepEqual(a.langSplit, { en: 2, ar: 1, other: 0 });
  assert.deepEqual(a.contactMethods, [{ label: 'phone', count: 1 }, { label: 'whatsapp', count: 1 }]);
  const byChannel = Object.fromEntries(a.trafficChannels.map((c) => [c.channel, c]));
  assert.equal(byChannel.Search.sessions, 1); assert.equal(byChannel.Search.contactClicks, 1);
  assert.equal(byChannel.Social.sessions, 2); assert.equal(byChannel.Social.cvDownloads, 1);
  assert.equal(byChannel['Direct/unknown'].sessions, 1);
  // Referrers agree with channels: UTM arrival is not "(direct)".
  assert.ok(a.topReferrers.some((r) => r.label === 'utm: google' && r.count === 1));
  assert.ok(a.topReferrers.some((r) => r.label === '(direct)' && r.count === 1));
  assert.equal(a.avgEngagementMs, 8500); assert.equal(a.medianEngagementMs, 8500);
  assert.deepEqual(a.scrollDepth.map((s) => s.pct), [100, 50, 0, 0]);
  assert.deepEqual(a.perDay, [{ day: '2026-12-12', views: 3, clicks: 2, visitors: 4 }]);
  assert.equal(a.hourlyViews[10].count, 3, 'Cairo hour bucket');
});

test('Cairo boundaries: late UTC evening is next Cairo day', () => {
  const rows = [{ event_type: 'page_view', event_name: 'page_view', path: '/', lang: 'en', visitor_id: 'v', session_id: 's', created_at: '2026-12-12T22:30:00Z', meta: {}, utm: {}, device: {}, element: {} }];
  const a = aggregateEvents(rows, { days: 1, now: new Date('2026-12-12T23:00:00Z') });
  assert.deepEqual(a.perDay, [{ day: '2026-12-13', views: 1, clicks: 0, visitors: 1 }]);
  assert.equal(a.hourlyViews[0].count, 1, '00:30 Cairo');
  const start = cairoDayStartMs(new Date('2026-12-12T23:00:00Z'), 0);
  assert.equal(new Date(start).toISOString(), '2026-12-12T22:00:00.000Z');
  // All-time chart zero-fills gaps.
  const sparse = aggregateEvents([
    { ...rows[0], created_at: '2026-12-10T10:00:00Z' },
    { ...rows[0], created_at: '2026-12-12T10:00:00Z' },
  ], { days: 0 });
  assert.equal(sparse.perDay.length, 3);
  assert.equal(sparse.perDay[1].views, 0);
});

test('adversarial: fake whatsapp host, title case, caps', () => {
  const a = aggregateEvents([{
    event_type: 'click', event_name: 'click', path: '/', visitor_id: 'v', session_id: 's',
    created_at: '2026-12-12T10:00:00Z', element: { href: 'https://notwhatsapp.com/x', text: 'x' }, meta: {}, utm: {}, device: {},
  }], { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(a.contactClicks, 0, 'notwhatsapp.com is not a contact click');
  assert.equal(projectPathLabel('/projects/abc-123', new Map([['ABC-123', 'Mostashar']])).label, 'Project: Mostashar');
  const many = Array.from({ length: 300 }, (_, i) => ({
    event_type: 'page_view', event_name: 'page_view', path: `/p${i}`, visitor_id: `v${i}`, session_id: `s${i}`,
    created_at: '2026-12-12T10:00:00Z', meta: {}, utm: {}, device: {}, element: {},
  }));
  assert.equal(aggregateEvents(many, { days: 1, now: new Date('2026-12-12T12:00:00Z') }).topPages.length, 250);
});

test('GA daily zero-filled, duplicate page variants merged, limits raised', () => {
  const report = (rows) => ({ rows: rows.map(([dims, metrics]) => ({
    dimensionValues: dims.map((value) => ({ value })),
    metricValues: metrics.map((value) => ({ value: String(value) })),
  })) });
  const summary = summarizeGaReports({
    today: report([]), last7Days: report([]), last28Days: report([]),
    daily: report([[['20261201'], [1, 1, 10, 12]], [['20261212'], [1, 1, 5, 6]]]),
    pages: report([[['/projects/abc?utm=x'], [3, 2]], [['/projects/abc/'], [4, 3]]]),
    sources: report([]), countries: report([]), devices: report([]), events: report([]),
  }, new Date('2026-12-12T12:00:00Z'));
  assert.equal(summary.daily.length, 28);
  assert.equal(summary.daily.reduce((sum, d) => sum + d.views, 0), 15);
  assert.equal(summary.daily.filter((d) => d.views === 0).length, 26);
  assert.deepEqual(summary.topPages, [{ label: '/projects/abc', count: 7, users: 3 }]);
  assert.equal(gaQueries().pages.limit, 250);
  assert.equal(gaQueries().events.limit, 100);
});
