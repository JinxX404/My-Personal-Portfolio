import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateEvents } from './analyticsAggregate.mjs';
import { buildAnalyticsCsv } from './analyticsCsv.mjs';
import {
  consentCookieString,
  parseConsentCookie,
} from './privacy.mjs';
import { cvCountingAllowed } from '../../netlify/functions/cv.mjs';
import { summarizeGaReports } from '../../netlify/functions/ga-history.mjs';

const row = (overrides = {}) => ({
  created_at: '2026-12-12T10:00:00Z',
  event_type: 'custom',
  event_name: 'form_start',
  path: '/',
  session_id: 's1',
  visitor_id: 'v1',
  meta: {},
  ...overrides,
});

test('funnel steps are nested and rates never exceed 100% (#134)', () => {
  const stats = aggregateEvents([
    row({ event_name: 'form_submit_attempt', session_id: 's2' }),
    row({ event_name: 'generate_lead', session_id: 's2' }),
    row({ event_name: 'generate_lead', session_id: 's3' }),
  ], { days: 0 });
  const [started, attempted, sent] = stats.contactFunnel.steps;
  assert.equal(started.sessions, 2);
  assert.equal(attempted.sessions, 2);
  assert.equal(sent.sessions, 2);
  assert.ok(attempted.rateFromPrevious <= 100);
  assert.ok(sent.rateFromPrevious <= 100);
  // Raw event counts are unchanged.
  assert.equal(started.events, 0);
  assert.equal(sent.events, 2);
});

test('capped lists carry truncation metadata and the CSV says so (#134)', () => {
  const views = Array.from({ length: 300 }, (_, i) => row({
    event_type: 'page_view',
    event_name: 'page_view',
    path: `/page-${i}`,
    session_id: `s${i}`,
    visitor_id: `v${i}`,
  }));
  const stats = aggregateEvents(views, { days: 0 });
  assert.equal(stats.topPages.length, 250);
  assert.equal(stats.topPages.labelTotal, 300);
  assert.equal(stats.topPages.truncated, true);

  const csv = buildAnalyticsCsv(stats, { rangeLabel: 'All time', truncated: true, maxRows: 10000 });
  assert.match(csv, /Truncated: only the latest 10000 events/);
  assert.match(csv, /showing top 250 of 300 labels/);
});

test('UUID-shaped funnel field names never reach stats or CSV (#134)', () => {
  const stats = aggregateEvents([
    row({
      event_name: 'form_field_interaction',
      meta: { field: 'aaaaaaaa-1111-2222-3333-444444444444' },
    }),
  ], { days: 0 });
  assert.equal(stats.contactFunnel.fields[0].field, 'unknown');
  assert.doesNotMatch(buildAnalyticsCsv(stats), /aaaaaaaa-1111/);
});

test('CV button pointing at /cv counts once, not twice (#134)', () => {
  const stats = aggregateEvents([
    row({
      event_name: 'cv_download',
      meta: { file_name: 'cv', location: 'sidebar' },
      created_at: '2026-12-12T10:00:00Z',
    }),
    row({
      event_name: 'cv_download',
      path: '/cv',
      session_id: 'cv-1',
      visitor_id: 'hash.1',
      meta: { method: 'cv_link' },
      created_at: '2026-12-12T10:00:05Z',
    }),
  ], { days: 0 });
  assert.equal(stats.cvDownloads, 1);
});

test('direct-PDF button plus an unrelated shared /cv link count twice (#134)', () => {
  const stats = aggregateEvents([
    row({
      event_name: 'cv_download',
      meta: { file_name: 'Moataz-CV.pdf', location: 'sidebar' },
      created_at: '2026-12-12T10:00:00Z',
    }),
    row({
      event_name: 'cv_download',
      path: '/cv',
      session_id: 'cv-1',
      visitor_id: 'hash.1',
      meta: { method: 'cv_link' },
      created_at: '2026-12-12T10:00:05Z',
    }),
  ], { days: 0 });
  assert.equal(stats.cvDownloads, 2);
});

test('consent cookie mirror round-trips (#134)', () => {
  assert.match(consentCookieString('granted'), /portfolio-consent-analytics=granted/);
  assert.equal(parseConsentCookie('a=1; portfolio-consent-analytics=denied; b=2'), 'denied');
  assert.equal(parseConsentCookie('a=1'), null);
  assert.equal(parseConsentCookie(''), null);
});

test('/cv counting honours the consent switch (#134)', () => {
  const request = (cookie) => ({
    headers: { get: (name) => (name === 'cookie' ? cookie : null) },
  });
  assert.equal(cvCountingAllowed(request(''), false), true);
  assert.equal(cvCountingAllowed(request(''), true), false);
  assert.equal(cvCountingAllowed(request('portfolio-consent-analytics=denied'), true), false);
  assert.equal(cvCountingAllowed(request('portfolio-consent-analytics=granted'), true), true);
});

test('GA truncation includes the events report cap (#134)', () => {
  const summary = summarizeGaReports({ events: { rowCount: 101, rows: [] } });
  assert.equal(summary.totals.truncated, true);
});
