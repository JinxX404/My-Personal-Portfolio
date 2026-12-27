// Dashboard extras (#102-#108): conversion by channel/source/project,
// project leaderboard, contact funnel, CSV export, GA previous period,
// Search Console endpoint shaping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { aggregateEvents } from './analyticsAggregate.mjs';
import { analyticsCsvFilename, buildAnalyticsCsv } from './analyticsCsv.mjs';
import { gaQueries, summarizeGaReports } from '../../netlify/functions/ga-history.mjs';
import {
  createHandler as createSearchConsoleHandler,
  oauthCredentials,
  searchConsoleQuery,
  summarizeSearchConsole,
} from '../../netlify/functions/search-console.mjs';

const NOW = new Date('2026-12-13T10:00:00Z');
let seq = 0;
const row = (overrides = {}) => ({
  created_at: new Date(NOW.getTime() - (100 - (seq += 1)) * 60000).toISOString(),
  event_type: 'page_view',
  event_name: 'page_view',
  path: '/',
  lang: 'en',
  session_id: 's1',
  visitor_id: 'v1',
  referrer: '',
  utm: {},
  device: {},
  element: {},
  meta: { client_ts: NOW.getTime() - (100 - seq) * 60000 },
  ...overrides,
});
const custom = (name, overrides = {}) => row({ event_type: 'custom', event_name: name, ...overrides });

const PROJECT_A = 'aaaaaaaa-1111-2222-3333-444444444444';
const PROJECT_B = 'bbbbbbbb-1111-2222-3333-444444444444';

function fixture() {
  seq = 0;
  return [
    // Session 1: Google -> project A -> WhatsApp contact (converted)
    row({ session_id: 's1', visitor_id: 'v1', referrer: 'https://www.google.com/' }),
    row({ session_id: 's1', visitor_id: 'v1', path: `/projects/${PROJECT_A}` }),
    custom('project_link_click', { session_id: 's1', visitor_id: 'v1', path: `/projects/${PROJECT_A}`, meta: { project_id: PROJECT_A, link_type: 'demo' } }),
    custom('scroll_depth', { session_id: 's1', visitor_id: 'v1', path: `/projects/${PROJECT_A}`, meta: { scroll_pct: 80, view_id: 'view-a' } }),
    custom('page_engagement', { session_id: 's1', visitor_id: 'v1', path: `/projects/${PROJECT_A}`, meta: { scroll_pct: 90, engagement_ms: 30000, view_id: 'view-a' } }),
    row({ session_id: 's1', visitor_id: 'v1', event_type: 'click', event_name: 'click', element: { href: 'https://wa.me', text: 'WhatsApp' } }),
    // Session 2: Google -> project A -> no conversion
    row({ session_id: 's2', visitor_id: 'v2', referrer: 'https://www.google.com/' }),
    row({ session_id: 's2', visitor_id: 'v2', path: `/ar/projects/${PROJECT_A}` }),
    // Session 3: direct -> project B -> lead after view; contact BEFORE
    // viewing B must not credit B, the lead after must.
    row({ session_id: 's3', visitor_id: 'v3', event_type: 'click', event_name: 'click', element: { href: 'mailto:', text: 'Email' } }),
    row({ session_id: 's3', visitor_id: 'v3', path: `/projects/${PROJECT_B}` }),
    custom('form_start', { session_id: 's3', visitor_id: 'v3', meta: { field: 'name' } }),
    custom('form_field_interaction', { session_id: 's3', visitor_id: 'v3', meta: { field: 'name' } }),
    custom('form_field_interaction', { session_id: 's3', visitor_id: 'v3', meta: { field: 'message' } }),
    custom('form_submit_attempt', { session_id: 's3', visitor_id: 'v3' }),
    custom('generate_lead', { session_id: 's3', visitor_id: 'v3', meta: { method: 'contact_form', verified: true } }),
    // Session 4: ChatGPT -> form started, validation failed, no send
    row({ session_id: 's4', visitor_id: 'v4', referrer: 'https://chatgpt.com/' }),
    custom('form_start', { session_id: 's4', visitor_id: 'v4', meta: { field: 'email' } }),
    custom('form_submit_attempt', { session_id: 's4', visitor_id: 'v4' }),
    custom('form_validation_failed', { session_id: 's4', visitor_id: 'v4', meta: { field: 'email' } }),
    custom('form_submit_attempt', { session_id: 's4', visitor_id: 'v4' }),
    custom('form_submit_failed', { session_id: 's4', visitor_id: 'v4' }),
  ];
}

test('conversion by channel and source is per-session (#103)', () => {
  const stats = aggregateEvents(fixture(), { days: 7, now: NOW });
  const search = stats.trafficChannels.find((c) => c.channel === 'Search');
  assert.equal(search.sessions, 2);
  assert.equal(search.convertedSessions, 1);
  assert.equal(search.conversionRate, 50);
  const ai = stats.trafficChannels.find((c) => c.channel === 'AI assistant');
  assert.equal(ai.conversionRate, 0);
  const google = stats.conversionBySource.find((s) => s.label === 'Google · Search');
  assert.equal(google.sessions, 2);
  assert.equal(google.conversionRate, 50);
  const direct = stats.conversionBySource.find((s) => s.label === 'Direct/unknown');
  assert.equal(direct.leads, 1);
  assert.equal(direct.conversionRate, 100);
});

test('project leaderboard ranks and credits contact-after-view only (#105/#103)', () => {
  const stats = aggregateEvents(fixture(), { days: 7, now: NOW });
  assert.equal(stats.projectLeaderboard.length, 2);
  const [a, b] = stats.projectLeaderboard;
  assert.equal(a.id, PROJECT_A);
  assert.equal(a.views, 2);
  assert.equal(a.sessions, 2);
  assert.equal(a.demoClicks, 1);
  assert.equal(a.avgScrollPct, 90);
  assert.equal(a.avgEngagementMs, 30000);
  assert.equal(a.contactAfterView, 1);
  assert.equal(a.conversionRate, 50);
  assert.equal(b.id, PROJECT_B);
  assert.equal(b.views, 1);
  assert.equal(b.contactAfterView, 1); // lead after view
  assert.equal(b.leadsAfterView, 1);
});

test('contact funnel counts distinct sessions per step (#104)', () => {
  const stats = aggregateEvents(fixture(), { days: 7, now: NOW });
  const { steps, validationFailed, submitFailed, fields, tracked } = stats.contactFunnel;
  assert.equal(tracked, true);
  assert.deepEqual(steps.map((s) => s.sessions), [2, 2, 1]);
  assert.equal(steps[1].rateFromPrevious, 100);
  assert.equal(steps[2].rateFromPrevious, 50);
  assert.equal(validationFailed.sessions, 1);
  assert.equal(submitFailed.sessions, 1);
  assert.equal(fields.find((f) => f.field === 'name').sessions, 1);
});

test('funnel is honest before form_start shipped (#104)', () => {
  seq = 0;
  const stats = aggregateEvents([
    custom('generate_lead', { session_id: 'old', visitor_id: 'v9', meta: { verified: true } }),
  ], { days: 7, now: NOW });
  assert.equal(stats.contactFunnel.tracked, false);
  assert.equal(stats.contactFunnel.steps[2].sessions, 1);
  assert.equal(stats.contactFunnel.steps[2].rateFromPrevious, null);
});

test('CSV export has sections, escapes, and hides project ids (#107)', () => {
  const stats = aggregateEvents(fixture(), { days: 7, now: NOW });
  const csv = buildAnalyticsCsv(stats, {
    rangeLabel: 'Last 7 days',
    generatedAt: '2026-12-13T10:00:00Z',
    scrub: (text) => text.replaceAll(PROJECT_A, 'Project A').replaceAll(PROJECT_B, 'Project B'),
    projectLabel: (id) => (id === PROJECT_A ? 'Project A' : 'Project B'),
  });
  assert.ok(csv.startsWith('\uFEFF'));
  for (const heading of ['# Key numbers', '# Conversion by channel', '# Project leaderboard', '# Contact form funnel', '# Daily']) {
    assert.ok(csv.includes(heading), heading);
  }
  assert.ok(csv.includes('Project A'));
  assert.ok(!csv.includes(PROJECT_A));
  assert.ok(csv.includes('Search,2,1,50'));
  // Formula injection + quoting guards.
  const evil = buildAnalyticsCsv({ topPages: [{ label: '=HYPERLINK("x")', count: 1 }, { label: 'a,"b"', count: 2 }] });
  assert.ok(evil.includes(`'=HYPERLINK`));
  assert.ok(evil.includes('"a,""b"""'));
  assert.equal(analyticsCsvFilename('7d', NOW), 'analytics-7d-2026-12-13.csv');
  assert.equal(analyticsCsvFilename('../etc', NOW), 'analytics-etc-2026-12-13.csv');
});

test('GA previous periods feed deltas (#102)', () => {
  const queries = gaQueries();
  assert.deepEqual(queries.prev28Days.dateRanges, [{ startDate: '55daysAgo', endDate: '28daysAgo' }]);
  assert.deepEqual(queries.prev7Days.dateRanges, [{ startDate: '13daysAgo', endDate: '7daysAgo' }]);
  const report = (users) => ({ rows: [{ metricValues: [{ value: String(users) }, { value: '1' }, { value: '2' }, { value: '3' }] }] });
  const summary = summarizeGaReports({ last28Days: report(10), prev28Days: report(5) }, NOW);
  assert.equal(summary.summaries.last28Days.users, 10);
  assert.equal(summary.summaries.prev28Days.users, 5);
  assert.equal(summarizeGaReports({}, NOW).summaries.prev28Days, null);
});

test('Search Console shaping and window (#108)', () => {
  const query = searchConsoleQuery(NOW);
  assert.equal(query.endDate, '2026-12-10');
  assert.equal(query.startDate, '2026-11-13');
  const summary = summarizeSearchConsole({
    rows: [
      { keys: ['moataz'], clicks: 3, impressions: 100, ctr: 0.03, position: 4.26 },
      { keys: ['portfolio'], clicks: 1, impressions: 200, ctr: 0.005, position: 9 },
      { keys: [''], clicks: 9, impressions: 9 },
      null,
    ],
  });
  assert.equal(summary.queries[0].query, 'portfolio');
  assert.equal(summary.queries[1].ctr, 3);
  assert.equal(summary.queries[1].position, 4.3);
  assert.equal(summary.totals.impressions, 300);
  assert.deepEqual(summarizeSearchConsole({}).queries, []);
});

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA_JSON = JSON.stringify({
  client_email: 'ga-dashboard-reader@example.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const adminFetch = (gscResponse) => async (url) => {
  if (String(url).includes('/auth/v1/user')) {
    return new Response(JSON.stringify({ id: 'admin-1', factors: [] }), { status: 200 });
  }
  if (String(url).includes('/rpc/is_admin')) return new Response('true', { status: 200 });
  if (String(url).includes('oauth2.googleapis.com')) {
    return new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 });
  }
  return gscResponse;
};
const env = (name) => ({
  VITE_SUPABASE_URL: 'https://example.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'anon',
  GA_SERVICE_ACCOUNT_JSON: SA_JSON,
}[name] || '');
const gscRequest = () => new Request('https://moatazz.site/.netlify/functions/search-console', {
  headers: { authorization: 'Bearer session-token' },
});

test('Search Console handler: 403 is a setup state, data flows when connected (#108)', async () => {
  const forbidden = createSearchConsoleHandler({
    fetchImpl: adminFetch(new Response('{}', { status: 403 })),
    env, cache: new Map(),
  });
  const forbiddenBody = await (await forbidden(gscRequest())).json();
  assert.equal(forbiddenBody.connected, false);
  assert.equal(forbiddenBody.reason, 'forbidden');

  const ok = createSearchConsoleHandler({
    fetchImpl: adminFetch(new Response(JSON.stringify({
      rows: [{ keys: ['moataz'], clicks: 2, impressions: 50, ctr: 0.04, position: 3 }],
    }), { status: 200 })),
    env, cache: new Map(),
  });
  const okBody = await (await ok(gscRequest())).json();
  assert.equal(okBody.connected, true);
  assert.equal(okBody.queries[0].query, 'moataz');
  assert.equal(okBody.siteUrl, 'sc-domain:moatazz.site');

  const noSa = createSearchConsoleHandler({
    fetchImpl: adminFetch(new Response('{}', { status: 200 })),
    env: (name) => (name === 'GA_SERVICE_ACCOUNT_JSON' ? '' : env(name)),
    cache: new Map(),
  });
  assert.equal((await (await noSa(gscRequest())).json()).reason, 'no_credentials');

  const unauthenticated = createSearchConsoleHandler({
    fetchImpl: adminFetch(new Response('{}', { status: 200 })), env, cache: new Map(),
  });
  const denied = await unauthenticated(new Request('https://moatazz.site/.netlify/functions/search-console'));
  assert.equal(denied.status, 401);
});

test('Search Console OAuth refresh token preferred over service account (#108)', async () => {
  let tokenBody = '';
  const fetchImpl = async (url, options = {}) => {
    if (String(url).includes('oauth2.googleapis.com')) tokenBody = String(options.body || '');
    return adminFetch(new Response(JSON.stringify({
      rows: [{ keys: ['moataz'], clicks: 1, impressions: 10, ctr: 0.1, position: 2 }],
    }), { status: 200 }))(url, options);
  };
  const oauthEnv = (name) => ({
    GSC_OAUTH_CLIENT_ID: 'cid', GSC_OAUTH_CLIENT_SECRET: 'secret',
    GSC_OAUTH_REFRESH_TOKEN: 'refresh',
  }[name] ?? env(name));
  const handler = createSearchConsoleHandler({ fetchImpl, env: oauthEnv, cache: new Map() });
  const body = await (await handler(gscRequest())).json();
  assert.equal(body.connected, true);
  const params = new URLSearchParams(tokenBody);
  assert.equal(params.get('grant_type'), 'refresh_token');
  assert.equal(params.get('client_id'), 'cid');
  assert.equal(params.get('refresh_token'), 'refresh');
  assert.equal(params.get('assertion'), null);
  // Partial OAuth config falls back / is not treated as configured.
  assert.equal(oauthCredentials((n) => (n === 'GSC_OAUTH_CLIENT_ID' ? 'x' : '')), null);
  assert.deepEqual(oauthCredentials(oauthEnv), {
    clientId: 'cid', clientSecret: 'secret', refreshToken: 'refresh',
  });
});

test('contact panel emits funnel events without field values (#104)', async () => {
  const source = await readFile(new URL('../components/style-d/ContactPanel.jsx', import.meta.url), 'utf8');
  for (const name of ['form_start', 'form_field_interaction', 'form_submit_attempt', 'form_validation_failed', 'form_submit_failed', 'generate_lead']) {
    assert.ok(source.includes(`trackEvent('${name}'`), name);
  }
  // Funnel payloads carry field names only.
  assert.ok(!/trackEvent\('form_[^)]*fields\./.test(source));
});

test('dashboard renders the new panels and CSV button', async () => {
  const source = await readFile(
    new URL('../pages/admin-dashboard/components/AnalyticsManager.jsx', import.meta.url), 'utf8',
  );
  for (const marker of ['Project leaderboard', 'Contact form funnel', 'Search Console queries', 'CSV ↓', '% converted', 'vs previous 28d']) {
    assert.ok(source.includes(marker), marker);
  }
});
