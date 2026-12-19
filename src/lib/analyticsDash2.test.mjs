import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateEvents } from './analyticsAggregate.mjs';
import { buildAnalyticsCsv } from './analyticsCsv.mjs';

const NOW = { days: 7, now: new Date('2026-12-12T12:00:00Z') };
const row = (over = {}) => ({
  created_at: '2026-12-12T10:00:00Z',
  event_type: 'page_view',
  event_name: 'page_view',
  path: '/',
  lang: 'en',
  visitor_id: 'v1',
  session_id: 's1',
  device: {},
  element: {},
  meta: {},
  ...over,
});

test('geo breakdowns count distinct visitors, country_name preferred', () => {
  const egypt = { country: 'EG', country_name: 'Egypt', region: 'Cairo Governorate', city: 'Cairo' };
  const stats = aggregateEvents([
    row({ device: egypt }),
    // Same visitor, many events: still one visitor for Egypt/Cairo.
    row({ event_type: 'click', event_name: 'click', device: egypt }),
    row({ event_type: 'click', event_name: 'click', device: egypt }),
    // Second visitor, code only (no country_name yet).
    row({ visitor_id: 'v2', session_id: 's2', device: { country: 'EG', city: 'Giza' } }),
    row({ visitor_id: 'v3', session_id: 's3', device: { country: 'SA', country_name: 'Saudi Arabia', region: 'Riyadh Region', city: 'Riyadh' } }),
    // Older rows without geo are ignored, not bucketed as unknown.
    row({ visitor_id: 'v4', session_id: 's4', device: { type: 'mobile' } }),
    row({ visitor_id: 'v5', session_id: 's5', device: null }),
  ], NOW);
  assert.deepEqual(stats.topCountries, [
    { label: 'Egypt', count: 2 },
    { label: 'Saudi Arabia', count: 1 },
  ]);
  assert.deepEqual(stats.topRegions, [
    { label: 'Cairo Governorate, Egypt', count: 1 },
    { label: 'Riyadh Region, Saudi Arabia', count: 1 },
  ]);
  assert.deepEqual(stats.topCities, [
    { label: 'Cairo, Egypt', count: 1 },
    { label: 'Giza, Egypt', count: 1 },
    { label: 'Riyadh, Saudi Arabia', count: 1 },
  ]);
});

test('engagement average, median and sample count', () => {
  const engagement = (ms, session) => row({
    event_type: 'custom', event_name: 'page_engagement', session_id: session,
    meta: { engagement_ms: ms, scroll_pct: 40 },
  });
  const stats = aggregateEvents([
    engagement(10000, 's1'),
    engagement(20000, 's2'),
    engagement(60000, 's3'),
    engagement('30000', 's4'), // numeric string from jsonb still counts
    engagement(-5, 's5'), // corrupt: dropped
    engagement(48 * 60 * 60 * 1000, 's6'), // beyond a day: dropped
    engagement(undefined, 's7'),
    row({ event_type: 'custom', event_name: 'scroll_depth', meta: { scroll_pct: 50 } }),
  ], NOW);
  assert.equal(stats.engagementSamples, 4);
  assert.equal(stats.avgEngagementMs, 30000);
  assert.equal(stats.medianEngagementMs, 25000);

  const odd = aggregateEvents([engagement(5000, 's1'), engagement(15000, 's2'), engagement(90000, 's3')], NOW);
  assert.equal(odd.medianEngagementMs, 15000);
  assert.equal(odd.avgEngagementMs, 36667);
});

test('scroll depth uses max per session+page across both event kinds', () => {
  const scroll = (pct, over = {}) => row({
    event_type: 'custom', event_name: 'scroll_depth', meta: { scroll_pct: pct }, ...over,
  });
  const stats = aggregateEvents([
    // View 1: thresholds fire in steps, engagement reports final max 92.
    scroll(25), scroll(50), scroll(75),
    row({ event_type: 'custom', event_name: 'page_engagement', meta: { engagement_ms: 45000, scroll_pct: 92 } }),
    // View 2 (same session, other page): stopped at 30.
    scroll(25, { path: '/projects' }),
    row({ event_type: 'custom', event_name: 'page_engagement', path: '/projects', meta: { engagement_ms: 8000, scroll_pct: 30 } }),
    // View 3: engagement only, never scrolled.
    row({ event_type: 'custom', event_name: 'page_engagement', session_id: 's2', visitor_id: 'v2', meta: { engagement_ms: 3000, scroll_pct: 0 } }),
    // Corrupt / out-of-range values clamp or drop.
    scroll(140, { session_id: 's3', visitor_id: 'v3' }),
    scroll('deep', { session_id: 's4', visitor_id: 'v4' }),
    scroll(null, { session_id: 's5', visitor_id: 'v5' }),
  ], NOW);
  assert.equal(stats.scrollSamples, 4);
  assert.deepEqual(stats.scrollDepth, [
    { threshold: 25, count: 3, pct: 75 },
    { threshold: 50, count: 2, pct: 50 },
    { threshold: 75, count: 2, pct: 50 },
    { threshold: 90, count: 2, pct: 50 },
  ]);
  assert.equal(stats.avgScrollPct, 55.5); // (92 + 30 + 0 + 100) / 4
});

test('missing geo/engagement/scroll data degrades to zeros and empties', () => {
  for (const stats of [aggregateEvents([], NOW), aggregateEvents([row()], NOW), aggregateEvents(null, NOW)]) {
    assert.deepEqual(stats.topCountries, []);
    assert.deepEqual(stats.topRegions, []);
    assert.deepEqual(stats.topCities, []);
    assert.equal(stats.avgEngagementMs, null);
    assert.equal(stats.medianEngagementMs, null, 'no samples: median unknown, not 0');
    assert.equal(stats.engagementSamples, 0);
    assert.equal(stats.avgScrollPct, null);
    assert.equal(stats.scrollSamples, 0);
    assert.deepEqual(stats.scrollDepth, [
      { threshold: 25, count: 0, pct: 0 },
      { threshold: 50, count: 0, pct: 0 },
      { threshold: 75, count: 0, pct: 0 },
      { threshold: 90, count: 0, pct: 0 },
    ]);
  }
});

test('AUD-055 engagement/scroll without visitor_id or session_id keys by index, CSV escapes newline and pipe', () => {
  const stats = aggregateEvents([
    row({ event_type: 'custom', event_name: 'page_engagement', visitor_id: null, session_id: null, meta: { view_id: 'vA', engagement_ms: 10000, scroll_pct: 50 } }),
    row({ event_type: 'custom', event_name: 'page_engagement', visitor_id: null, session_id: null, meta: { view_id: 'vA', engagement_ms: 20000, scroll_pct: 75 } }),
  ], NOW);
  assert.equal(stats.engagementSamples, 2);
  assert.equal(stats.scrollSamples, 2);

  const csv = buildAnalyticsCsv({
    topPages: [
      { label: '|cmd', count: 1 },
      { label: '\n=1+1', count: 2 },
    ],
  });
  assert.ok(csv.includes("'|cmd"));
  assert.ok(csv.includes("'\n=1+1"));
});
