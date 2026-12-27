import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanText, deviceInfo, parseUtm, sanitizeHref } from './collector.js';
import { aggregateEvents } from './analyticsAggregate.mjs';
import { sanitizeEvents } from '../../netlify/functions/track.mjs';

test('collector strips personal data from text and hrefs', () => {
  assert.equal(cleanText('  View   project '), 'View project');
  assert.equal(cleanText('mail me at a@b.com'), 'mail me at'); // email stripped, label kept
  assert.equal(cleanText('+20 100 123 4567'), '');
  assert.equal(sanitizeHref('mailto:someone@example.com'), 'mailto:');
  assert.equal(sanitizeHref('tel:+201001234567'), 'tel:');
  assert.equal(sanitizeHref('https://moatazz.site/cv?utm_source=x'), '/cv');
  assert.equal(sanitizeHref('https://github.com/JinxX404?tab=repos'), 'https://github.com', 'external href is origin-only');
});

test('collector parses utm and device info', () => {
  assert.deepEqual(parseUtm('?utm_source=linkedin&utm_campaign=launch&x=1'), {
    utm_source: 'linkedin',
    utm_campaign: 'launch',
  });
  assert.deepEqual(deviceInfo('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile', 412), {
    type: 'mobile', browser: 'Chrome', os: 'Android', screen: 412,
  });
  assert.equal(deviceInfo('Mozilla/5.0 (Windows NT 10.0) Firefox/121', 1920).browser, 'Firefox');
});

test('track endpoint sanitizes batches and drops admin paths', () => {
  const rows = sanitizeEvents([
    { event_type: 'page_view', event_name: 'page_view', path: '/', lang: 'en', visitor_id: 'v1', session_id: 's1', referrer: 'https://google.com/', device: { type: 'mobile', browser: 'Chrome', os: 'Android', screen: 412, evil: 'x' } },
    { event_type: 'click', path: '/ar/projects', lang: 'ar', element: { tag: 'a', text: 'WhatsApp', href: 'https://wa.me/201001234567', section: 'footer' } },
    { event_type: 'click', path: '/admin/analytics', element: { text: 'secret' } },
    { event_type: 'nope', path: '/' },
    { event_type: 'click', path: '/', element: { text: 'a@b.com', href: 'mailto:a@b.com' } },
    'garbage',
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].device.evil, undefined);
  assert.equal(rows[1].element.href, 'https://wa.me'); // phone number never stored
  assert.equal(rows[2].element.text, undefined);
  assert.equal(rows[2].element.href, 'mailto:');
  assert.deepEqual(sanitizeEvents('nope'), []);
  assert.equal(sanitizeEvents(Array.from({ length: 30 }, () => ({ event_type: 'click', path: '/' }))).length, 20);
});

const ROWS = [
  { created_at: '2026-12-12T10:00:00Z', event_type: 'page_view', event_name: 'page_view', path: '/', lang: 'en', visitor_id: 'v1', session_id: 's1', referrer: 'https://www.google.com/', utm: { utm_source: 'linkedin' }, device: { type: 'mobile', browser: 'Chrome', os: 'Android' }, element: {}, meta: { title: 'Home' } },
  { created_at: '2026-12-12T10:01:00Z', event_type: 'click', event_name: 'click', path: '/', lang: 'en', visitor_id: 'v1', session_id: 's1', element: { text: 'Download CV', href: '/cv' }, device: { type: 'mobile', browser: 'Chrome', os: 'Android' } },
  // The /cv function records the download server-side; click + server
  // row are one download, not two (round 3).
  { created_at: '2026-12-12T10:01:01Z', event_type: 'custom', event_name: 'cv_download', path: '/cv', lang: 'en', visitor_id: 'cvhash', session_id: 'cvhash', element: {}, meta: { method: 'cv_link' }, device: { type: 'mobile', browser: 'Chrome', os: 'Android' } },
  { created_at: '2026-12-12T11:00:00Z', event_type: 'page_view', event_name: 'page_view', path: '/ar/projects', lang: 'ar', visitor_id: 'v2', session_id: 's2', referrer: '', device: { type: 'desktop', browser: 'Firefox', os: 'Windows' }, element: {}, meta: {} },
  { created_at: '2026-12-11T09:00:00Z', event_type: 'click', event_name: 'click', path: '/ar/projects', lang: 'ar', visitor_id: 'v2', session_id: 's3', element: { text: 'WhatsApp', href: 'https://wa.me/20100' }, device: { type: 'desktop', browser: 'Firefox', os: 'Windows' } },
];

test('aggregation counts visitors, views, clicks, cv and contact', () => {
  const stats = aggregateEvents(ROWS, { days: 2, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(stats.visitors, 3);
  assert.equal(stats.sessions, 4);
  assert.equal(stats.pageViews, 2);
  assert.equal(stats.clicks, 2);
  assert.equal(stats.cvDownloads, 1); // click + server row = one
  assert.equal(stats.contactClicks, 1);
  assert.deepEqual(stats.langSplit, { en: 1, ar: 1, other: 0 });
  assert.deepEqual(stats.perDay, [
    { day: '2026-12-11', views: 0, clicks: 1, visitors: 1 },
    { day: '2026-12-12', views: 2, clicks: 1, visitors: 3 },
  ]);
  assert.equal(stats.topPages[0].count, 1);
  assert.equal(stats.topReferrers.find((r) => r.label === '(direct)').count, 3);
  assert.equal(stats.utmSources[0].label, 'linkedin');
  assert.equal(stats.recent[0].created_at, '2026-12-12T11:00:00Z');
});

test('dashboard route, nav and collector gates are wired', async () => {
  const routes = await readFile(new URL('../Routes.jsx', import.meta.url), 'utf8');
  const sidebar = await readFile(new URL('../pages/admin-dashboard/components/Sidebar.jsx', import.meta.url), 'utf8');
  const layout = await readFile(new URL('../components/Layout.jsx', import.meta.url), 'utf8');
  const migration = await readFile(new URL('../../supabase/migrations/015_analytics_events.sql', import.meta.url), 'utf8');
  assert.ok(routes.includes('path="analytics"'), 'admin analytics route exists');
  assert.ok(sidebar.includes("path: '/admin/analytics'"), 'sidebar links to analytics');
  assert.ok(layout.includes('startCollector(isAnalyticsExcludedPath)'), 'collector respects excluded paths');
  assert.ok(layout.includes('const analyticsAllowed = settingsKnown'), 'analytics always on, no consent gate'); assert.ok(!layout.includes('ConsentBanner'), 'no consent banner');
  assert.ok(migration.includes('public.is_admin()'), 'admin-only read policy');
  assert.ok(migration.includes('GRANT INSERT ON TABLE public.analytics_events TO anon'), 'anon insert only');
  assert.ok(!migration.includes('GRANT SELECT ON TABLE public.analytics_events TO anon'), 'anon cannot read');
});

test('review hardening: dangerous hrefs, query strings, wa.me numbers dropped', () => {
  assert.equal(sanitizeHref('javascript:alert(1)'), '');
  assert.equal(sanitizeHref('data:text/html;base64,x'), '');
  assert.equal(sanitizeHref('https://wa.me/201001234567?text=hi'), 'https://wa.me');
  assert.equal(sanitizeHref('https://example.com/p?token=secret#x'), 'https://example.com');
  const rows = sanitizeEvents([
    { event_type: 'page_view', path: '/projects?token=abc#frag', referrer: 'https://google.com/search?q=a@b.com', element: { href: 'javascript:alert(1)' } },
    { event_type: 'custom', event_name: 'generate_lead', path: '/' },
  ]);
  assert.equal(rows[0].path, '/projects');
  assert.equal(rows[0].referrer, 'https://google.com', 'referrer origin only (#147)');
  assert.equal(rows[0].element.href, undefined);
  assert.equal(rows.length, 1, 'client-asserted generate_lead dropped by allowlist');
  const stats = aggregateEvents([
    { created_at: '2026-12-12T10:00:00Z', event_type: 'custom', event_name: 'generate_lead', path: '/', visitor_id: 'v1', session_id: 's1' },
    { created_at: '2026-12-12T10:01:00Z', event_type: 'custom', event_name: 'cv_download', path: '/', visitor_id: 'v1', session_id: 's1' },
  ], { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(stats.leads, 0, 'unverified client lead is not a KPI');
  assert.equal(stats.cvDownloads, 0, 'client cv_download is not a KPI');
  const verified = aggregateEvents([
    { created_at: '2026-12-12T10:00:00Z', event_type: 'custom', event_name: 'generate_lead', path: '/', visitor_id: 'v1', session_id: 's1', meta: { verified: true } },
    { created_at: '2026-12-12T10:01:00Z', event_type: 'custom', event_name: 'cv_download', path: '/cv', visitor_id: 'v1', session_id: 's1', meta: { method: 'cv_link' } },
  ], { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(verified.leads, 1);
  assert.equal(verified.cvDownloads, 1);
});

test('cycle 2: uuid-shaped ids survive track sanitizing', () => {
  const rows = sanitizeEvents([{
    event_type: 'page_view', path: '/',
    visitor_id: '12345678-1234-5678-1234-567812345678',
    session_id: '87654321-4321-8765-4321-876543218765',
    device: { type: 'mobile', screen: 1e9 },
  }]);
  assert.equal(rows[0].visitor_id, '12345678-1234-5678-1234-567812345678');
  assert.equal(rows[0].session_id, '87654321-4321-8765-4321-876543218765');
  assert.equal(rows[0].device.screen, 10000);
});

test('cycle 2: referrer/utm/device count distinct sessions/visitors', () => {
  const rows = Array.from({ length: 20 }, () => ({
    created_at: '2026-12-12T10:00:00Z', event_type: 'click', path: '/',
    session_id: 's1', visitor_id: 'v1', referrer: 'https://www.google.com/',
    utm: { utm_source: 'linkedin' }, device: { type: 'mobile', browser: 'Chrome', os: 'Android' },
  }));
  rows.push({ created_at: '2026-12-12T10:05:00Z', event_type: 'page_view', path: '/', session_id: 's1', visitor_id: 'v1', referrer: 'https://www.google.com/', utm: { utm_source: 'linkedin' }, device: { type: 'mobile' } });
  const stats = aggregateEvents(rows, { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.deepEqual(stats.utmSources, [{ label: 'linkedin', count: 1 }]);
  assert.deepEqual(stats.topReferrers, [{ label: 'www.google.com', count: 1 }]);
  assert.deepEqual(stats.devices, [{ label: 'mobile', count: 1 }]);
  // /articles is English, not Arabic.
  const lang = aggregateEvents([
    { created_at: '2026-12-12T10:00:00Z', event_type: 'page_view', path: '/articles/x', lang: '' },
    { created_at: '2026-12-12T10:00:00Z', event_type: 'page_view', path: '/ar', lang: '' },
  ], { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.deepEqual(lang.langSplit, { en: 1, ar: 1, other: 0 });
});

test('cycle 2: collector robustness wiring', async () => {
  const collector = await readFile(new URL('./collector.js', import.meta.url), 'utf8');
  const layout = await readFile(new URL('../components/Layout.jsx', import.meta.url), 'utf8');
  assert.ok(collector.includes("storedId('localStorage'"), 'storage access is throw-safe');
  assert.ok(collector.includes("'auxclick'"), 'middle-click recorded');
  assert.ok(collector.includes('scheduleFlush'), 'clicks flush on a timer, not only on hide');
  assert.ok(layout.includes('collectPageView(route, siteTitle)'), 'route title, not stale document.title');
  assert.ok(!layout.includes('<LoadError'), 'visitors never see a settings error banner');
});

test('audit: embedded phone/email stripped from click text', async () => {
  const { cleanText } = await import('./collector.js');
  assert.equal(cleanText('WhatsApp +20 11 3378 9572'), 'WhatsApp');
  assert.equal(cleanText('Mail me at a@b.com please'), 'Mail me at please');
  const { sanitizeEvents } = await import('../../netlify/functions/track.mjs');
  const rows = sanitizeEvents([{
    event_type: 'custom', event_name: 'contact_click', path: '/',
    meta: { method: 'whatsapp', title: 'call +20 11 3378 9572' },
    element: { text: 'WhatsApp +20 11 3378 9572', href: 'https://wa.me/2011' },
  }]);
  assert.equal(rows[0].meta.method, 'whatsapp');
  assert.ok(!JSON.stringify(rows).includes('3378'));
});

test('audit: internal referrer, session quality, new visitors, journeys', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  const rows = [
    { created_at: '2026-12-12T10:00:00Z', event_type: 'page_view', event_name: 'page_view', path: '/', lang: 'en', session_id: 's1', visitor_id: 'v1', referrer: '/projects', meta: { is_new_visitor: 1 }, utm: {}, device: { screen: 390 }, element: {} },
    { created_at: '2026-12-12T10:01:00Z', event_type: 'click', event_name: 'click', path: '/', lang: 'en', session_id: 's1', visitor_id: 'v1', referrer: '', meta: {}, utm: {}, device: {}, element: { section: 'hero', href: '/projects' } },
    { created_at: '2026-12-12T10:02:00Z', event_type: 'page_view', event_name: 'page_view', path: '/projects', lang: 'en', session_id: 's1', visitor_id: 'v1', referrer: '', meta: {}, utm: {}, device: {}, element: {} },
    { created_at: '2026-12-12T11:00:00Z', event_type: 'page_view', event_name: 'page_view', path: '/', lang: 'en', session_id: 's2', visitor_id: 'v2', referrer: '', meta: {}, utm: {}, device: {}, element: {} },
  ];
  const stats = aggregateEvents(rows, { days: 1, now });
  assert.deepEqual(stats.topReferrers.find((r) => r.label === '(internal)'), { label: '(internal)', count: 1 });
  assert.equal(stats.viewsPerSession, 1.5);
  assert.equal(stats.bounceRate, 50);
  assert.equal(stats.engagedSessions, 1);
  assert.equal(stats.newVisitors, 1);
  assert.equal(stats.returningVisitors, 1);
  assert.deepEqual(stats.topExitPages[0], { label: '/', count: 1 });
  assert.equal(stats.recentSessions[0].pages.join(','), '/');
  assert.equal(stats.screenSizes[0].label, '390px');
});

test('audit: /cv records own-collector row; GA ranges are true 7/28 days', async () => {
  const cv = await readFile(new URL('../../netlify/functions/cv.mjs', import.meta.url), 'utf8');
  assert.ok(cv.includes('recordCvDownload'), 'cv function records own analytics');
  assert.ok(cv.includes("method: 'cv_link'"));
  const ga = await readFile(new URL('../../netlify/functions/ga-history.mjs', import.meta.url), 'utf8');
  assert.ok(ga.includes("summary('6daysAgo')") && ga.includes("summary('27daysAgo')"));
  // Previous-period summaries (#102) end at 28/7 days ago; the current
  // windows must never start there (that would span 29/8 days).
  assert.ok(ga.includes("summary('55daysAgo', '28daysAgo')"));
  assert.ok(!ga.includes("summary('28daysAgo')") && !ga.includes("summary('7daysAgo')"));
});
