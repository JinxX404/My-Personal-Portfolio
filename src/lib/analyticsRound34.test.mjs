// Rounds 3-4 (issue #91): fresh-eyes wiring fixes + adversarial/numeric
// proof. The ground-truth dataset below is built by hand with known
// visitors/sessions/views/clicks, pushed through track sanitisation
// (the collector payload shape), then aggregated; every dashboard
// number is asserted against the hand count, not against the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { sanitizeHref } from './collector.js';
import { isAnalyticsExcludedPath } from './pageMeta.js';
import { aggregateEvents } from './analyticsAggregate.mjs';
import trackHandler, { sanitizeEvents } from '../../netlify/functions/track.mjs';
import cvHandler, { cvUtm, recordCvDownload } from '../../netlify/functions/cv.mjs';
import { createHandler, parseServiceAccount } from '../../netlify/functions/ga-history.mjs';

test('round3: hash hrefs, excluded-path variants, trailing slash', () => {
  assert.equal(sanitizeHref('#work'), '#work', 'section jump is not a home click');
  assert.equal(sanitizeHref('#gallery'), '#gallery');
  for (const path of ['/admin', '/ADMIN', '/Admin/Analytics', '/%61dmin', '//admin',
    '/ar/admin', '/admin-dashboard', '/projects-manager', '/login/', '/forgot-password']) {
    assert.equal(isAnalyticsExcludedPath(path), true, `${path} excluded`);
  }
  for (const path of ['/', '/projects', '/project-manager-x', '/administrator', '/ar/projects']) {
    assert.equal(isAnalyticsExcludedPath(path), false, `${path} public`);
  }
  const rows = sanitizeEvents([
    { event_type: 'page_view', path: '/projects/' },
    { event_type: 'page_view', path: '/ADMIN' },
    { event_type: 'page_view', path: '/%61dmin/analytics' },
    { event_type: 'page_view', path: '/admin-dashboard' },
    { event_type: 'click', path: '/', element: { tag: 'a', text: 'Work', href: '#work' } },
  ]);
  assert.deepEqual(rows.map((r) => r.path), ['/projects', '/'], 'admin variants dropped server-side');
  assert.equal(rows[1].element.href, '#work');
  // Round 5 browser profiles caught this: uuid project paths were
  // phone-stripped to /projects/ by the text cleaner.
  const project = sanitizeEvents([
    { event_type: 'page_view', path: '/projects/11111111-1111-4111-8111-111111111111' },
    { event_type: 'click', path: '/', element: { href: 'https://moatazz.site/projects/11111111-1111-4111-8111-111111111111', text: 'Alpha' } },
    { event_type: 'page_view', path: '/someone@example.com/profile' },
  ]);
  assert.equal(project[0].path, '/projects/11111111-1111-4111-8111-111111111111');
  assert.equal(project[1].element.href, '/projects/11111111-1111-4111-8111-111111111111');
  assert.equal(project[2].path, '/profile', 'email-shaped segment still removed');
});

test('round3: spoofed event names and param wiring survive sanitisation correctly', () => {
  const rows = sanitizeEvents([
    // A click spoofing a lead/engagement name must not count as either.
    { event_type: 'click', event_name: 'generate_lead', path: '/' },
    { event_type: 'click', event_name: 'page_engagement', path: '/', meta: { engagement_ms: 99999 } },
    { event_type: 'custom', event_name: 'not a name!', path: '/' },
    { event_type: 'custom', event_name: 'project_link_click', path: '/projects/x',
      meta: { link_type: 'demo', project_id: '12345678-1234-5678-1234-567812345678', client_ts: 1700000000000 } },
    { event_type: 'custom', event_name: 'cv_download', path: '/',
      meta: { file_name: 'Moataz CV 2026.pdf', location: 'sidebar', language: 'ar', view_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' } },
  ]);
  assert.equal(rows.length, 3, 'unknown custom name and client cv_download dropped by allowlist');
  assert.equal(rows[0].event_name, 'click');
  assert.equal(rows[1].event_name, 'click');
  assert.equal(rows[2].meta.project_id, '12345678-1234-5678-1234-567812345678', 'uuid not phone-stripped');
  assert.equal(rows[2].meta.client_ts, 1700000000000);
  const stats = aggregateEvents(rows.map((r) => ({ ...r, created_at: '2026-12-12T12:00:00Z', visitor_id: 'v', session_id: 's' })),
    { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(stats.leads, 0, 'spoofed lead not counted');
  assert.equal(stats.engagementSamples, 0, 'spoofed engagement not sampled');
  assert.equal(stats.cvDownloads, 0, 'client cv_download is not a KPI');
  assert.deepEqual(stats.projectLinks, [{ label: 'demo', count: 1 }]);
});

// --- Ground truth ---------------------------------------------------------
// Hand-counted in the assertions. Days: 10th/11th/12th Dec, midday UTC.
let seq = 0;
const ev = (day, fields) => ({ _day: day, meta: {}, utm: {}, element: {}, referrer: '', lang: 'en', ...fields,
  meta: { client_ts: 1700000000000 + (seq += 1) * 1000, ...(fields.meta || {}) } });
const view = (day, v, s, path, extra = {}) => ev(day, {
  event_type: 'page_view', event_name: 'page_view', path, visitor_id: v, session_id: s, ...extra,
});
const click = (day, v, s, path, element, extra = {}) => ev(day, {
  event_type: 'click', event_name: 'click', path, visitor_id: v, session_id: s, element, ...extra,
});
const custom = (day, v, s, path, name, meta = {}, extra = {}) => ev(day, {
  event_type: 'custom', event_name: name, path, visitor_id: v, session_id: s, meta, ...extra,
});
const engage = (day, v, s, path, viewId, ms, scroll) =>
  custom(day, v, s, path, 'page_engagement', { view_id: viewId, engagement_ms: ms, scroll_pct: scroll });

const DESKTOP = { type: 'desktop', browser: 'Chrome', os: 'Windows', screen: 1920 };
const MOBILE = { type: 'mobile', browser: 'Chrome', os: 'Android', screen: 390 };
const TABLET = { type: 'tablet', browser: 'Safari', os: 'iOS', screen: 820 };
const GOOGLE = 'https://www.google.com/';

function groundTruthPayloads() {
  seq = 0;
  const A = { device: DESKTOP, referrer: GOOGLE };
  const payloads = [
    // A day1 session A1: / -> /projects -> /projects/p1 -> / (revisit)
    view('2026-12-10', 'A', 'A1', '/', { ...A, meta: { is_new_visitor: 1, view_id: 'a-home-1' } }),
    engage('2026-12-10', 'A', 'A1', '/', 'a-home-1', 20000, 90),
    custom('2026-12-10', 'A', 'A1', '/', 'scroll_depth', { view_id: 'a-home-1', scroll_pct: 25 }),
    custom('2026-12-10', 'A', 'A1', '/', 'scroll_depth', { view_id: 'a-home-1', scroll_pct: 50 }),
    click('2026-12-10', 'A', 'A1', '/', { tag: 'a', text: 'WhatsApp', href: 'https://wa.me', section: 'contact' }, A),
    custom('2026-12-10', 'A', 'A1', '/', 'contact_click', { method: 'whatsapp', location: 'contact', language: 'en' }, A),
    view('2026-12-10', 'A', 'A1', '/projects/', { ...A, meta: { view_id: 'a-proj' } }),
    engage('2026-12-10', 'A', 'A1', '/projects', 'a-proj', 5000, 50),
    view('2026-12-10', 'A', 'A1', '/projects/p1', { ...A, meta: { view_id: 'a-p1' } }),
    click('2026-12-10', 'A', 'A1', '/projects/p1', { tag: 'a', text: 'Live demo', href: 'https://demo.example.com/', section: 'main' }, A),
    custom('2026-12-10', 'A', 'A1', '/projects/p1', 'project_link_click', { link_type: 'demo', project_id: 'p1' }, A),
    engage('2026-12-10', 'A', 'A1', '/projects/p1', 'a-p1', 30000, 100),
    view('2026-12-10', 'A', 'A1', '/', { ...A, meta: { view_id: 'a-home-2' } }),
    click('2026-12-10', 'A', 'A1', '/', { tag: 'a', text: 'GitHub', href: 'https://github.com/JinxX404', section: 'main' }, A),
    custom('2026-12-10', 'A', 'A1', '/', 'social_click', { network: 'github', location: 'sidebar', language: 'en' }, A),
    engage('2026-12-10', 'A', 'A1', '/', 'a-home-2', 4000, 25),
    // B day1: Arabic bouncer
    view('2026-12-10', 'B', 'B1', '/ar', { device: MOBILE, lang: 'ar', meta: { is_new_visitor: 1, view_id: 'b-home' } }),
    engage('2026-12-10', 'B', 'B1', '/ar', 'b-home', 3000, 10),
    // F day1: session F1 bounce, F2 after the 30-minute boundary
    view('2026-12-10', 'F', 'F1', '/', { device: TABLET, meta: { is_new_visitor: 1, view_id: 'f-1' } }),
    engage('2026-12-10', 'F', 'F1', '/', 'f-1', 1000, 0),
    view('2026-12-10', 'F', 'F2', '/projects', { device: TABLET, meta: { view_id: 'f-2' } }),
    click('2026-12-10', 'F', 'F2', '/projects', { tag: 'button', text: 'All', href: '', section: 'main' }, { device: TABLET }),
    engage('2026-12-10', 'F', 'F2', '/projects', 'f-2', 6000, 30),
    // C day2: converter (CV + lead)
    view('2026-12-11', 'C', 'C1', '/privacy', { device: MOBILE, referrer: GOOGLE, meta: { is_new_visitor: 1, view_id: 'c-priv' } }),
    engage('2026-12-11', 'C', 'C1', '/privacy', 'c-priv', 15000, 60),
    view('2026-12-11', 'C', 'C1', '/', { device: MOBILE, referrer: GOOGLE, meta: { view_id: 'c-home' } }),
    click('2026-12-11', 'C', 'C1', '/', { tag: 'a', text: 'CV', href: 'https://cdn.example.com/cv.pdf', section: 'contact' }, { device: MOBILE, referrer: GOOGLE }),
    custom('2026-12-11', 'C', 'C1', '/cv', 'cv_download', { method: 'cv_link', location: 'contact', language: 'en' }, { device: MOBILE, referrer: GOOGLE }),
    click('2026-12-11', 'C', 'C1', '/', { tag: 'button', text: 'Send', href: '', section: 'main' }, { device: MOBILE, referrer: GOOGLE }),
    custom('2026-12-11', 'C', 'C1', '/', 'generate_lead', { method: 'contact_form', language: 'en', verified: true }, { device: MOBILE, referrer: GOOGLE }),
    engage('2026-12-11', 'C', 'C1', '/', 'c-home', 8000, 40),
    // D day2: UTM arrival
    view('2026-12-11', 'D', 'D1', '/', {
      device: DESKTOP, referrer: 'https://www.linkedin.com/',
      utm: { utm_source: 'linkedin', utm_medium: 'social', utm_campaign: 'launch', utm_term: 'dev', utm_content: 'banner' },
      meta: { is_new_visitor: 1, view_id: 'd-home' },
    }),
    engage('2026-12-11', 'D', 'D1', '/', 'd-home', 11000, 55),
    view('2026-12-11', 'D', 'D1', '/projects', { device: DESKTOP, referrer: 'https://www.linkedin.com/', meta: { view_id: 'd-proj' } }),
    engage('2026-12-11', 'D', 'D1', '/projects', 'd-proj', 2000, 20),
    // E day2: shared /cv server row (no page view)
    custom('2026-12-11', 'E', 'E1', '/cv', 'cv_download', { method: 'cv_link' },
      { device: DESKTOP, utm: { utm_source: 'linkedin' } }),
    // A day3: returning, Arabic
    view('2026-12-12', 'A', 'A2', '/ar', { device: DESKTOP, lang: 'ar', meta: { view_id: 'a-ar' } }),
    click('2026-12-12', 'A', 'A2', '/ar', { tag: 'a', text: 'Email', href: 'mailto:', section: 'contact' }, { device: DESKTOP, lang: 'ar' }),
    custom('2026-12-12', 'A', 'A2', '/ar', 'contact_click', { method: 'email', location: 'contact', language: 'ar' }, { device: DESKTOP, lang: 'ar' }),
    engage('2026-12-12', 'A', 'A2', '/ar', 'a-ar', 12000, 75),
  ];
  const geoByVisitor = {
    A: { country: 'EG', country_name: 'Egypt', region: 'Cairo Governorate', city: 'Cairo' },
    B: { country: 'SA', country_name: 'Saudi Arabia', region: 'Riyadh Region', city: 'Riyadh' },
    C: { country: 'EG', country_name: 'Egypt', region: 'Giza Governorate', city: 'Giza' },
    D: { country: 'US', country_name: 'United States', region: 'New York', city: 'New York' },
    E: { country: 'EG', country_name: 'Egypt', region: 'Cairo Governorate', city: 'Cairo' },
    F: { country: 'EG', country_name: 'Egypt', region: 'Asyut', city: 'Assiut' },
  };
  const rows = [];
  for (const payload of payloads) {
    const { _day, ...event } = payload;
    // Server-written KPI rows bypass the track endpoint in production
    // (contact-submit / cv function insert directly), so they bypass
    // its allowlist here too.
    const serverRow = event.meta?.verified === true || event.meta?.method === 'cv_link';
    const [row] = serverRow
      ? [{ ...event, device: { ...(event.device || {}), ...geoByVisitor[event.visitor_id] } }]
      : sanitizeEvents([event], geoByVisitor[event.visitor_id]);
    assert.ok(row, `payload survives sanitisation: ${event.event_name} ${event.path}`);
    // One server timestamp per day: ordering inside a day must come
    // from client_ts, exactly like one insert batch in production.
    rows.push({ ...row, created_at: `${_day}T12:00:00Z` });
  }
  return rows;
}

test('round4: ground-truth multi-visitor multi-day dataset aggregates exactly', () => {
  const rows = groundTruthPayloads();
  // Dashboard fetches newest-first; feed reversed to prove order safety.
  const stats = aggregateEvents([...rows].reverse(), { days: 0, now: new Date('2026-12-12T12:00:00Z') });

  assert.equal(stats.totalEvents, 40);
  assert.equal(stats.visitors, 6);
  assert.equal(stats.sessions, 8);
  assert.equal(stats.pageViews, 12);
  assert.equal(stats.clicks, 7);
  assert.equal(stats.cvDownloads, 2, 'CV button + shared /cv');
  assert.equal(stats.contactClicks, 2, 'whatsapp + email anchor clicks');
  assert.equal(stats.leads, 1);
  assert.deepEqual(stats.langSplit, { en: 10, ar: 2, other: 0 });
  assert.equal(stats.viewsPerSession, 1.5);
  // E's shared-/cv session has no page view: a download, not engaged.
  assert.equal(stats.engagedSessions, 4, 'GA-like engaged; CV-only session not engaged');
  assert.equal(stats.bounceRate, 50, '4 of 8 bounce (incl. CV-only session)');
  assert.equal(stats.newVisitors, 5);
  assert.equal(stats.returningVisitors, 0, 'page-view visitors all carry a new flag; /cv-only identity excluded');

  assert.deepEqual(stats.perDay, [
    { day: '2026-12-10', views: 7, clicks: 4, visitors: 3 },
    { day: '2026-12-11', views: 4, clicks: 2, visitors: 3 },
    { day: '2026-12-12', views: 1, clicks: 1, visitors: 1 },
  ]);
  assert.deepEqual(stats.topPages.slice(0, 3), [
    { label: '/', count: 5 }, { label: '/projects', count: 3 }, { label: '/ar', count: 2 },
  ]);
  assert.deepEqual(stats.topExitPages.slice(0, 3), [
    { label: '/', count: 3 }, { label: '/ar', count: 2 }, { label: '/projects', count: 2 },
  ], 'exit = last page chronologically, not first in fetch order');
  const journeyA = stats.recentSessions.find((s) => s.views === 4);
  assert.deepEqual(journeyA.pages, ['/', '/projects', '/projects/p1', '/'], 'journey in visit order');

  assert.deepEqual(stats.topReferrers, [
    { label: '(direct)', count: 4 }, { label: 'www.google.com', count: 2 },
    { label: 'utm: linkedin', count: 1 }, { label: 'www.linkedin.com', count: 1 },
  ]);
  assert.deepEqual(stats.utmSources, [{ label: 'linkedin', count: 2 }], 'D session + E /cv session');
  assert.deepEqual(stats.utmMediums, [{ label: 'social', count: 1 }]);
  assert.deepEqual(stats.utmCampaigns, [{ label: 'launch', count: 1 }]);
  assert.deepEqual(stats.utmTerms, [{ label: 'dev', count: 1 }]);
  assert.deepEqual(stats.utmContents, [{ label: 'banner', count: 1 }]);

  assert.deepEqual(stats.devices, [
    { label: 'desktop', count: 3 }, { label: 'mobile', count: 2 }, { label: 'tablet', count: 1 },
  ]);
  assert.deepEqual(stats.topCountries, [
    { label: 'Egypt', count: 4 }, { label: 'Saudi Arabia', count: 1 }, { label: 'United States', count: 1 },
  ]);
  assert.equal(stats.topCities.find((c) => c.label.startsWith('Cairo')).count, 2, 'A and E distinct visitors');

  assert.equal(stats.engagementSamples, 12, 'one sample per page-view instance, revisit included');
  assert.equal(stats.avgEngagementMs, 9750);
  assert.equal(stats.medianEngagementMs, 7000);
  assert.equal(stats.scrollSamples, 12);
  assert.deepEqual(stats.scrollDepth, [
    { threshold: 25, count: 9, pct: 75 }, { threshold: 50, count: 6, pct: 50 },
    { threshold: 75, count: 3, pct: 25 }, { threshold: 90, count: 2, pct: 17 },
  ]);
  assert.equal(stats.avgScrollPct, 46.3);

  assert.deepEqual(stats.contactMethods, [
    { label: 'email', count: 1 }, { label: 'whatsapp', count: 1 },
  ]);
  assert.deepEqual(stats.contactLocations, [
    { label: 'contact', count: 3 }, { label: 'sidebar', count: 1 },
  ]);
  assert.deepEqual(stats.socialNetworks, [{ label: 'github', count: 1 }]);
  assert.deepEqual(stats.projectLinks, [{ label: 'demo', count: 1 }]);
  assert.equal(stats.eventNames.find((e) => e.label === 'page_engagement').count, 12);
  assert.equal(stats.recent.length, 40);
  assert.equal(stats.recent[0].path, '/ar', 'newest first by client time within the day batch');
});

test('round4: empty, one-row, huge and corrupt aggregation states', () => {
  const empty = aggregateEvents([], { days: 7, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(empty.visitors, 0);
  assert.equal(empty.bounceRate, null);
  assert.equal(empty.perDay.length, 7);
  assert.deepEqual(empty.recent, []);
  assert.equal(aggregateEvents(null).totalEvents, 0);
  assert.equal(aggregateEvents('junk').totalEvents, 0);

  const one = aggregateEvents([{
    created_at: '2026-12-12T12:00:00Z', event_type: 'page_view', event_name: 'page_view',
    path: '/', lang: 'en', visitor_id: 'v', session_id: 's', meta: {}, utm: {}, device: {}, element: {},
  }], { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(one.pageViews, 1);
  assert.equal(one.bounceRate, 100);
  assert.equal(one.engagementSamples, 0);

  const huge = Array.from({ length: 10000 }, (_, i) => ({
    created_at: '2026-12-12T12:00:00Z', event_type: i % 2 ? 'click' : 'page_view',
    event_name: i % 2 ? 'click' : 'page_view', path: `/p${i % 50}`, lang: 'en',
    visitor_id: `v${i % 500}`, session_id: `s${i % 1000}`,
    meta: { client_ts: i }, utm: {}, device: { type: 'mobile' }, element: { text: 'x', href: '/' },
  }));
  const big = aggregateEvents(huge, { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(big.pageViews, 5000);
  assert.equal(big.clicks, 5000);
  assert.equal(big.visitors, 500);
  assert.equal(big.sessions, 1000);
  assert.equal(big.recent.length, 500, 'recent feed capped');

  const corrupt = aggregateEvents([
    { created_at: 'not-a-date', event_type: 'custom', event_name: 'page_engagement', path: '/',
      visitor_id: 'v', session_id: 's', meta: { engagement_ms: -5000, scroll_pct: 9999, view_id: 'x' } },
    { created_at: '2026-12-12T12:00:00Z', event_type: 'custom', event_name: 'page_engagement', path: '/',
      visitor_id: 'v', session_id: 's', meta: { engagement_ms: 'lots', scroll_pct: null, view_id: 'y' } },
    { created_at: null, event_type: 'page_view', path: null, visitor_id: null, session_id: null, meta: null },
  ], { days: 0 });
  assert.equal(corrupt.engagementSamples, 0, 'negative/non-numeric engagement excluded');
  assert.equal(corrupt.scrollDepth[3].count, 1, 'scroll clamped to 100, still one sample');
  assert.equal(corrupt.bounceRate, 100, 'scroll alone no longer engages (#147)');
});

test('round4: hostile payloads to sanitizeEvents', () => {
  const rows = sanitizeEvents([
    JSON.parse('{"event_type":"page_view","path":"/","__proto__":{"polluted":1},"meta":{"__proto__":{"polluted":1},"title":"x"}}'),
    { event_type: 'page_view', path: 42 },
    { event_type: 'page_view', path: ['/'] },
    { event_type: 'page_view', path: null },
    { event_type: 'click', path: '/', element: { href: 'javascript:alert(1)', text: 'call +20 100 123 4567 now' } },
    { event_type: 'click', path: '/', element: { href: 'data:text/html,<script>1</script>', text: 'x'.repeat(5000) } },
    { event_type: 'custom', event_name: 'page_engagement', path: '/',
      meta: { method: 'a@b.com', engagement_ms: 1e15, scroll_pct: -5, client_ts: 1e18, project_id: '../../etc/passwd' },
      utm: { utm_source: 'x'.repeat(500), utm_medium: { nested: 1 } },
      device: { type: 'mobile', screen: '390', country: 'EGY', city: 'Cairo<script>' } },
    { event_type: 'page_view', path: '/\u0000admin' },
    { event_type: 'page_view', path: `/${'a'.repeat(1000)}`, visitor_id: 'v'.repeat(500), session_id: 123 },
  ], { country: 'eg', city: 'Cairo' });
  assert.equal({}.polluted, undefined, 'no prototype pollution');
  assert.equal(rows.length, 5, 'non-string paths and NUL-admin dropped');
  assert.equal(rows[1].element.href, undefined, 'javascript: href dropped');
  assert.ok(!JSON.stringify(rows).includes('123 4567'), 'phone stripped');
  assert.equal(rows[2].element.href, undefined, 'data: href dropped');
  assert.ok(rows[2].element.text.length <= 120);
  assert.equal(rows[3].meta.method, undefined, 'email-shaped method dropped');
  assert.equal(rows[3].meta.engagement_ms, 3600000, 'engagement capped at 1h');
  assert.equal(rows[3].meta.scroll_pct, 0);
  assert.equal(rows[3].meta.client_ts, 4102444800000, 'client_ts capped at 2100');
  assert.equal(rows[3].meta.project_id, 'etcpasswd', 'id chars only');
  assert.ok(rows[3].utm.utm_source.length <= 100);
  assert.equal(rows[3].utm.utm_medium, undefined);
  assert.equal(rows[3].device.screen, undefined, 'string screen dropped');
  assert.equal(rows[3].device.country, 'EG', 'server geo wins');
  assert.ok(rows[4].path.length <= 300);
  assert.ok(rows[4].visitor_id.length <= 64);
  assert.equal(rows[4].session_id, '');
  assert.deepEqual(sanitizeEvents(null), []);
  assert.deepEqual(sanitizeEvents([null, undefined, 42, 'x', []]), []);
});

test('round4: track handler method/origin/body fuzz', async () => {
  const previousNetlify = globalThis.Netlify;
  const previousFetch = globalThis.fetch;
  const inserts = [];
  try {
    globalThis.Netlify = { env: { get: (n) => ({ VITE_SUPABASE_URL: 'https://proj.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' })[n] || '' } };
    globalThis.fetch = async (url, options) => { inserts.push(JSON.parse(options.body)); return { ok: true, status: 201 }; };
    const post = (body, headers = {}) => trackHandler(new Request('https://moatazz.site/.netlify/functions/track', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://moatazz.site', 'x-nf-client-connection-ip': '203.0.113.99', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }), {});

    assert.equal((await trackHandler(new Request('https://moatazz.site/.netlify/functions/track'), {})).status, 405);
    assert.equal((await post([{ event_type: 'page_view', path: '/' }], { origin: 'https://evil.example.com' })).status, 204);
    assert.equal(inserts.length, 0, 'cross-origin browser post dropped');
    assert.equal((await post('not json{')).status, 400);
    assert.equal((await post('x'.repeat(70 * 1024))).status, 413, 'oversize body rejected');
    assert.equal((await post([{ event_type: 'page_view', path: '/' }])).status, 204);
    assert.equal(inserts.length, 1);
    assert.equal(inserts[0].rows[0].path, '/', 'capped-insert RPC body');
    assert.ok(inserts[0].daily_cap > 0, 'global daily cap sent');
    const big = Array.from({ length: 50 }, () => ({ event_type: 'click', path: '/' }));
    await post(big);
    assert.equal(inserts[1].rows.length, 20, 'batch capped at 20');
  } finally {
    if (previousNetlify === undefined) delete globalThis.Netlify; else globalThis.Netlify = previousNetlify;
    globalThis.fetch = previousFetch;
  }
});

test('round4: /cv utm, referrer, device and method fuzz', async () => {
  assert.deepEqual(
    cvUtm(new Request('https://moatazz.site/cv?utm_source=linkedin&utm_medium=social&x=1&utm_campaign=a%40b.com')),
    { utm_source: 'linkedin', utm_medium: 'social' },
    'email-shaped campaign stripped',
  );
  assert.deepEqual(cvUtm(null), {});
  assert.deepEqual(cvUtm({ url: '::bad' }), {});

  const previousNetlify = globalThis.Netlify;
  const previousFetch = globalThis.fetch;
  try {
    globalThis.Netlify = { env: { get: (n) => ({ VITE_SUPABASE_URL: 'https://proj.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' })[n] || '' } };
    const inserts = [];
    const fetchImpl = async (url, options) => { inserts.push(JSON.parse(options.body)); return { ok: true, status: 201 }; };
    const request = new Request('https://moatazz.site/cv?utm_source=linkedin&utm_medium=social', {
      headers: {
        'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile',
        'accept-language': 'en-US', referer: 'https://www.linkedin.com/feed/?secret=1',
      },
    });
    assert.equal(await recordCvDownload(request, fetchImpl, new Date('2026-12-12T10:00:00Z')), true);
    const row = inserts[0][0];
    assert.deepEqual(row.utm, { utm_source: 'linkedin', utm_medium: 'social' });
    assert.equal(row.referrer, 'https://www.linkedin.com', 'referrer origin only (#147)');
    assert.equal(row.device.type, 'mobile');
    assert.equal(row.device.browser, 'Chrome');

    // HEAD and POST never count.
    let fetchCalls = 0;
    globalThis.fetch = async (url) => {
      fetchCalls += 1;
      if (String(url).includes('portfolio_settings')) {
        return { ok: true, json: async () => [{ profile: { cv_url: 'https://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv.pdf' } }] };
      }
      return { ok: true, status: 201 };
    };
    const head = await cvHandler(new Request('https://moatazz.site/cv', { method: 'HEAD' }), {});
    assert.equal(head.status, 302);
    assert.equal(fetchCalls, 2, 'HEAD resolves target + file headers, no insert');
    const post = await cvHandler(new Request('https://moatazz.site/cv', { method: 'POST' }), {});
    assert.equal(post.status, 405);
  } finally {
    if (previousNetlify === undefined) delete globalThis.Netlify; else globalThis.Netlify = previousNetlify;
    globalThis.fetch = previousFetch;
  }
});

test('round4: ga-history service-account fuzz, events failure, refresh bypass', async () => {
  assert.equal(parseServiceAccount(JSON.stringify({ client_email: 42, private_key: 'x' })), null);
  assert.equal(parseServiceAccount(JSON.stringify({ client_email: 'a@b', private_key: {} })), null);
  assert.equal(parseServiceAccount(JSON.stringify({ client_email: 'a@b', private_key: 'not a key' })), null);
  assert.equal(parseServiceAccount('[]'), null);
  assert.equal(parseServiceAccount(null), null);

  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const env = (name) => ({
    VITE_SUPABASE_URL: 'https://proj.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
    GA_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'reader@proj.iam.gserviceaccount.com', private_key: pem }),
  })[name] || '';
  let reportCalls = 0;
  const fetchImpl = async (url, options = {}) => {
    const href = String(url);
    if (href.includes('/auth/v1/user')) return { ok: true, json: async () => ({ id: 'admin-1', factors: [] }) };
    if (href.includes('/rpc/is_admin')) return { ok: true, json: async () => true };
    if (href.includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 'tok' }) };
    if (href.includes('runReport')) {
      reportCalls += 1;
      const body = JSON.parse(options.body);
      const dims = (body.dimensions || []).map((d) => d.name);
      if (dims.includes('eventName')) return { ok: false, status: 400, json: async () => ({}) };
      return { ok: true, json: async () => ({ rows: [{ dimensionValues: [{ value: '20261212' }], metricValues: [{ value: '3' }, { value: '4' }, { value: '5' }, { value: '6' }] }] }) };
    }
    throw new Error(`unexpected fetch ${href}`);
  };
  const handler = createHandler({ fetchImpl, env, cache: new Map() });
  const req = (suffix = '') => new Request(`https://moatazz.site/.netlify/functions/ga-history${suffix}`, {
    headers: { authorization: 'Bearer token' },
  });
  const first = await handler(req());
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.configured, true);
  assert.deepEqual(body.events, [], 'events panel failure does not 502 the section');
  assert.equal(body.summaries.today.users, 3);
  const callsAfterFirst = reportCalls;
  await handler(req());
  assert.equal(reportCalls, callsAfterFirst, 'second load served from 1h cache');
  await handler(req('?refresh=1'));
  assert.ok(reportCalls > callsAfterFirst, 'refresh bypasses cache');
  const noAuth = await handler(new Request('https://moatazz.site/.netlify/functions/ga-history'));
  assert.equal(noAuth.status, 401);
});

test('round4: 30-minute session boundary is exact', async () => {
  const { collectCustomEvent, collectPageView, flushCollector, prepareCollector, startCollector } =
    await import('./collector.js');
  const previous = { window: globalThis.window, document: globalThis.document, navigator: globalThis.navigator, fetch: globalThis.fetch, dateNow: Date.now };
  let now = 1_700_000_000_000;
  Date.now = () => now;
  const store = new Map();
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const beacons = [];
  const setGlobal = (key, value) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  setGlobal('window', {
    location: { pathname: '/', search: '', href: 'https://moatazz.site/' },
    localStorage, screen: { width: 1280 }, innerHeight: 900, scrollY: 0,
    setTimeout, clearTimeout, addEventListener: () => {},
    requestAnimationFrame: (cb) => { cb(); return 1; },
  });
  setGlobal('document', {
    referrer: '', title: 'Home', visibilityState: 'visible',
    documentElement: { scrollHeight: 900, clientHeight: 900 }, body: { scrollHeight: 900 },
    addEventListener: () => {},
  });
  setGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120',
    sendBeacon: (url, blob) => { beacons.push(blob); return true; },
  });
  globalThis.fetch = async (url, options) => {
    beacons.push(new Blob([options.body]));
    return { ok: true, status: 204 };
  };
  const sent = async () => {
    const events = [];
    for (const blob of beacons.splice(0)) events.push(...JSON.parse(await blob.text()));
    return events;
  };
  try {
    prepareCollector(() => false);
    startCollector(() => false);
    collectPageView('/', 'Home');
    flushCollector();
    const [first] = await sent();
    assert.equal(first.meta.is_new_visitor, 1);

    // 29:59 idle: same session. (Each event refreshes last-seen, so
    // step the stored last-seen back instead of waiting.)
    const seenKey = 'portfolio-analytics:session-seen';
    store.set(seenKey, String(now - (30 * 60 * 1000 - 1000)));
    collectCustomEvent('contact_click', { method: 'email' });
    flushCollector();
    const [within] = await sent();
    assert.equal(within.session_id, first.session_id, '29:59 idle keeps the session');
    assert.equal(within.visitor_id, first.visitor_id);

    // Exactly 30:00 idle: still the same session (rotation is > 30min).
    store.set(seenKey, String(now - 30 * 60 * 1000));
    collectCustomEvent('contact_click', { method: 'email' });
    flushCollector();
    const [exact] = await sent();
    assert.equal(exact.session_id, first.session_id, 'exactly 30:00 keeps the session');

    // 30:00.001 idle: new session, same visitor.
    store.set(seenKey, String(now - 30 * 60 * 1000 - 1));
    collectCustomEvent('contact_click', { method: 'email' });
    flushCollector();
    const [rotated] = await sent();
    assert.notEqual(rotated.session_id, first.session_id, 'past 30:00 rotates the session');
    assert.equal(rotated.visitor_id, first.visitor_id, 'visitor survives session rotation');
  } finally {
    Date.now = previous.dateNow;
    globalThis.fetch = previous.fetch;
    for (const key of ['window', 'document', 'navigator']) {
      if (previous[key] === undefined) delete globalThis[key];
      else setGlobal(key, previous[key]);
    }
  }
});

test('round5/redesign: project id paths resolve to titles', async () => {
  const { projectPathLabel } = await import('./analyticsAggregate.mjs');
  const titles = new Map([['11111111-1111-4111-8111-111111111111', 'Alpha Project']]);
  assert.deepEqual(
    projectPathLabel('/projects/11111111-1111-4111-8111-111111111111', titles),
    { label: 'Project: Alpha Project', sub: '' },
  );
  assert.equal(projectPathLabel('/ar/projects/11111111-1111-4111-8111-111111111111', titles).label,
    'Project: Alpha Project (AR)');
  assert.equal(projectPathLabel('/projects/99999999-9999-4999-8999-999999999999', titles).label,
    'Project', 'unknown id falls back to plain Project, never a UUID');
  assert.deepEqual(projectPathLabel('/projects', titles), { label: '/projects', sub: '' },
    'the list page stays itself, distinct from detail pages');
  assert.deepEqual(projectPathLabel('/', null), { label: '/', sub: '' });
  assert.deepEqual(projectPathLabel('', undefined), { label: '/', sub: '' });
});

test('source classification: AI vs search vs social vs referral vs direct', async () => {
  const { classifySource, aggregateEvents: aggregate } = await import('./analyticsAggregate.mjs');
  const cases = [
    ['https://chatgpt.com/', {}, 'AI assistant', 'ChatGPT'],
    ['https://chat.openai.com/c/abc', {}, 'AI assistant', 'ChatGPT'],
    ['https://www.perplexity.ai/search', {}, 'AI assistant', 'Perplexity'],
    ['https://gemini.google.com/app', {}, 'AI assistant', 'Gemini'],
    ['https://claude.ai/chat', {}, 'AI assistant', 'Claude'],
    ['https://copilot.microsoft.com/', {}, 'AI assistant', 'Copilot'],
    ['https://you.com/search', {}, 'AI assistant', 'You.com'],
    ['https://poe.com/', {}, 'AI assistant', 'Poe'],
    ['https://www.google.com.eg/', {}, 'Search', 'Google'],
    ['https://www.bing.com/search', {}, 'Search', 'Bing'],
    ['https://duckduckgo.com/', {}, 'Search', 'DuckDuckGo'],
    ['https://search.yahoo.com/', {}, 'Search', 'Yahoo'],
    ['https://search.brave.com/', {}, 'Search', 'Brave'],
    ['https://www.ecosia.org/', {}, 'Search', 'Ecosia'],
    ['https://yandex.com/', {}, 'Search', 'Yandex'],
    ['https://l.linkedin.com/', {}, 'Social', 'LinkedIn'],
    ['https://github.com/JinxX404', {}, 'Social', 'GitHub'],
    ['https://x.com/someone', {}, 'Social', 'X'],
    ['https://www.facebook.com/', {}, 'Social', 'Facebook'],
    ['https://www.instagram.com/', {}, 'Social', 'Instagram'],
    ['https://wa.me/', {}, 'Social', 'WhatsApp'],
    ['https://t.me/channel', {}, 'Social', 'Telegram'],
    ['https://news.example.org/story', {}, 'Referral', 'news.example.org'],
    ['', {}, 'Direct/unknown', '(direct)'],
    ['/projects', {}, 'Direct/unknown', '(direct)'],
    ['https://moatazz.site/projects', {}, 'Direct/unknown', '(direct)'],
    ['not a url', {}, 'Direct/unknown', '(direct)'],
    // UTM overrides a stripped/unknown referrer, exactly.
    ['', { utm_source: 'chatgpt' }, 'AI assistant', 'ChatGPT'],
    ['https://www.google.com/', { utm_source: 'linkedin' }, 'Social', 'LinkedIn'],
    ['', { utm_source: 'newsletter' }, 'Referral', 'newsletter'],
  ];
  for (const [referrer, utm, channel, source] of cases) {
    assert.deepEqual(classifySource(referrer, utm), { channel, source }, `${referrer} ${JSON.stringify(utm)}`);
  }
  // Channel conversions: one AI session that leads, one search bounce.
  const stats = aggregate([
    { created_at: '2026-12-12T10:00:00Z', event_type: 'page_view', event_name: 'page_view', path: '/',
      visitor_id: 'v1', session_id: 's1', referrer: 'https://chatgpt.com/', utm: {}, meta: {}, device: {}, element: {} },
    { created_at: '2026-12-12T10:01:00Z', event_type: 'custom', event_name: 'generate_lead', path: '/',
      visitor_id: 'v1', session_id: 's1', referrer: 'https://chatgpt.com/', utm: {}, meta: { verified: true }, device: {}, element: {} },
    { created_at: '2026-12-12T11:00:00Z', event_type: 'page_view', event_name: 'page_view', path: '/',
      visitor_id: 'v2', session_id: 's2', referrer: 'https://www.google.com/', utm: {}, meta: {}, device: {}, element: {} },
  ], { days: 1, now: new Date('2026-12-12T12:00:00Z') });
  assert.deepEqual(stats.trafficChannels, [
    { channel: 'AI assistant', sessions: 1, leads: 1, contactClicks: 0, cvDownloads: 0, convertedSessions: 1, leadSessions: 1, conversionRate: 100, leadRate: 100 },
    { channel: 'Search', sessions: 1, leads: 0, contactClicks: 0, cvDownloads: 0, convertedSessions: 0, leadSessions: 0, conversionRate: 0, leadRate: 0 },
  ]);
  assert.deepEqual(stats.trafficSources, [
    { label: 'ChatGPT · AI assistant', count: 1 },
    { label: 'Google · Search', count: 1 },
  ]);
  assert.equal(stats.recentSessions[0].source.channel, 'Search');
});
