// Issue #141: JS error reporting on the own collector — client
// sanitising/rate-limit/consent gates, server re-sanitising and
// sub-rate-limit, dashboard aggregation and CSV surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  collectClientError,
  collectorSnapshot,
  createErrorRateGate,
  dropPendingCollector,
  errorReportFromReason,
  flushCollector,
  prepareCollector,
  sanitizeErrorSource,
  sanitizeErrorText,
  setCollectorEnabled,
  startCollector,
} from './collector.js';
import {
  cleanErrorSource,
  cleanErrorText,
  createRateLimiter,
  sanitizeEvents,
  trimErrorRows,
} from '../../netlify/functions/track.mjs';
import { aggregateEvents } from './analyticsAggregate.mjs';
import { buildAnalyticsCsv } from './analyticsCsv.mjs';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

test('#141 client sanitiser strips PII, queries and secrets, keeps stack shape', () => {
  const message = sanitizeErrorText(
    'Failed for user@example.com call +20 100 123 4567 token=abc123secret Bearer xyz987',
  );
  assert.ok(!message.includes('user@example.com'), message);
  assert.ok(!message.includes('100 123 4567'), message);
  assert.ok(!message.includes('abc123secret'), message);
  assert.ok(!message.includes('xyz987'), message);
  assert.match(message, /token=\[redacted\]/);

  const stack = sanitizeErrorText([
    'TypeError: boom at https://moatazz.site/projects?token=sekret&x=1',
    '    at render (https://moatazz.site/assets/index-AbC123.js:10:20)',
    'handler@https://moatazz.site/assets/index-AbC123.js:30:5',
    'fn@chunk.js:7:9',
  ].join('\n'), 520, true);
  assert.ok(!stack.includes('sekret'), stack);
  assert.ok(!stack.includes('?token'), stack);
  assert.match(stack, /at render \(https:\/\/moatazz\.site\/assets\/index-AbC123\.js:10:20\)/);
  assert.match(stack, /handler@https:\/\/moatazz\.site\/assets\/index-AbC123\.js:30:5/);
  assert.match(stack, /fn@chunk\.js:7:9/, 'Firefox frame is not eaten as an email');

  const jwt = sanitizeErrorText('auth eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart failed');
  assert.ok(!jwt.includes('eyJ'), jwt);

  assert.equal(sanitizeErrorText('x'.repeat(500), 160).length, 160, 'message truncated');
  const manyLines = sanitizeErrorText(Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n'), 520, true);
  assert.ok(manyLines.split('\n').length <= 12, 'stack lines capped');
  assert.ok(manyLines.length <= 520, 'stack chars capped');
  assert.equal(sanitizeErrorText('user@example.com'), '', 'pure email drops');
  assert.equal(sanitizeErrorText(42), '');
});

test('#141 error source: origin+path only, query never survives', () => {
  assert.equal(
    sanitizeErrorSource('https://moatazz.site/assets/index-AbC123.js?v=1#x'),
    '/assets/index-AbC123.js',
  );
  assert.equal(
    sanitizeErrorSource('https://cdn.example.com/lib.js?key=sekret'),
    'https://cdn.example.com/lib.js',
  );
  assert.equal(sanitizeErrorSource('blob:https://moatazz.site/1234'), 'blob:');
  assert.equal(sanitizeErrorSource(''), '');
  assert.equal(cleanErrorSource('https://moatazz.site/assets/a.js?t=1'), '/assets/a.js');
});

test('#141 client rate gate dedupes and caps per window and per page load', () => {
  const gate = createErrorRateGate({ windowMs: 60_000, maxPerWindow: 3, maxTotal: 4, dedupeMs: 60_000 });
  assert.equal(gate.allow('a', 0), true);
  assert.equal(gate.allow('a', 1000), false, 'identical error deduped');
  assert.equal(gate.allow('b', 1000), true);
  assert.equal(gate.allow('c', 1000), true);
  assert.equal(gate.allow('d', 1000), false, 'window cap');
  assert.equal(gate.allow('d', 61_000), true, 'window slides');
  assert.equal(gate.allow('e', 62_000), false, 'page-load total cap');
  assert.equal(gate.snapshot().total, 4);
});

test('#141 rejection reasons: message/stack only, objects never serialised', () => {
  const fromError = errorReportFromReason(new Error('boom'));
  assert.equal(fromError.message, 'boom');
  assert.match(fromError.stack, /Error: boom/);
  assert.deepEqual(errorReportFromReason('plain failure'), { message: 'plain failure', stack: '' });
  assert.deepEqual(
    errorReportFromReason({ message: 'db failed', code: 'PGRST', email: 'user@example.com' }),
    { message: 'db failed', stack: '' },
  );
  const opaque = errorReportFromReason({ email: 'user@example.com', password: 'hunter2' });
  assert.ok(!opaque.message.includes('user@example.com'));
  assert.ok(!opaque.message.includes('hunter2'));
  assert.match(errorReportFromReason(null).message, /null/);
});

test('#141 server re-sanitises, confines error fields to js_error rows', () => {
  // Percent-encoded email must not slip past the server cleaner.
  assert.ok(!cleanErrorText('failed for user%40example.com', 160).includes('example.com'));

  const rows = sanitizeEvents([
    {
      event_type: 'custom', event_name: 'js_error', path: '/projects',
      session_id: 'sess-1', visitor_id: 'vis-1',
      element: { tag: 'button', text: 'user@example.com' },
      meta: {
        error_kind: 'unhandledrejection',
        error_message: 'Boom user@example.com token=sekret123',
        error_stack: 'at f (https://moatazz.site/assets/a.js?token=sekret:1:2)\n'.repeat(30),
        error_source: 'https://moatazz.site/assets/a.js?v=9',
        error_line: 12, error_col: 3,
      },
    },
    {
      // Error fields on a non-error event are stripped, not stored.
      event_type: 'custom', event_name: 'contact_click', path: '/',
      meta: { method: 'email', error_message: 'user@example.com', error_stack: 'x' },
    },
    {
      // Empty report after cleaning: dropped entirely.
      event_type: 'custom', event_name: 'js_error', path: '/',
      meta: { error_message: 'user@example.com' },
    },
    {
      // Admin paths never record, errors included.
      event_type: 'custom', event_name: 'js_error', path: '/admin/analytics',
      meta: { error_message: 'admin boom' },
    },
    {
      event_type: 'custom', event_name: 'js_error', path: '/ar/projects',
      meta: { error_kind: 'whatever', error_stack: 'at g (https://moatazz.site/a.js:1:1)' },
    },
  ]);
  assert.equal(rows.length, 3);
  const [err, click, arErr] = rows;
  assert.equal(err.event_name, 'js_error');
  assert.equal(err.meta.error_kind, 'unhandledrejection');
  assert.ok(!err.meta.error_message.includes('user@example.com'));
  assert.ok(!err.meta.error_message.includes('sekret123'));
  assert.ok(!err.meta.error_stack.includes('sekret'));
  assert.equal(err.meta.error_source, '/assets/a.js');
  assert.equal(err.meta.error_line, 12);
  assert.deepEqual(err.element, {}, 'no element data on error rows');
  assert.ok(
    new TextEncoder().encode(JSON.stringify(err.meta)).length <= 1000,
    'meta fits the jsonb budget',
  );
  assert.equal(click.meta.error_message, undefined);
  assert.equal(click.meta.error_stack, undefined);
  assert.equal(arErr.lang, 'ar');
  assert.equal(arErr.meta.error_kind, 'error', 'kind allowlisted');
  assert.equal(arErr.meta.error_message, 'Unknown error', 'stack-only report kept');
});

test('#141 server error sub-limit trims errors, keeps other rows', () => {
  const limiter = createRateLimiter({ maxRequests: 1000, maxEvents: 3 });
  const rows = [
    { event_name: 'page_view' },
    { event_name: 'js_error', id: 1 },
    { event_name: 'js_error', id: 2 },
    { event_name: 'js_error', id: 3 },
    { event_name: 'js_error', id: 4 },
    { event_name: 'click' },
  ];
  const trimmed = trimErrorRows(rows, limiter, 'ip-hash');
  assert.deepEqual(trimmed.map((r) => r.event_name), ['page_view', 'js_error', 'js_error', 'js_error', 'click']);
  // Budget spent: further errors all trimmed, views still land.
  assert.deepEqual(
    trimErrorRows([{ event_name: 'js_error' }, { event_name: 'page_view' }], limiter, 'ip-hash')
      .map((r) => r.event_name),
    ['page_view'],
  );
  assert.deepEqual(trimErrorRows([{ event_name: 'page_view' }], limiter, 'other'), [{ event_name: 'page_view' }]);
});

test('#141 aggregate + CSV surface error count, messages and latest reports', () => {
  const base = {
    event_type: 'custom', event_name: 'js_error', path: '/projects', lang: 'en',
    device: { type: 'mobile', browser: 'Chrome', os: 'Android' },
  };
  const stats = aggregateEvents([
    { ...base, created_at: '2026-12-14T10:00:00Z', session_id: 's1', visitor_id: 'v1', meta: { error_kind: 'error', error_message: 'Boom A', error_stack: 'at f (a.js:1:1)', error_source: '/assets/a.js', error_line: 1, error_col: 2 } },
    { ...base, created_at: '2026-12-14T11:00:00Z', session_id: 's1', visitor_id: 'v1', meta: { error_kind: 'error', error_message: 'Boom A' } },
    { ...base, created_at: '2026-12-14T12:00:00Z', session_id: 's2', visitor_id: 'v2', meta: { error_kind: 'unhandledrejection', error_message: 'Boom B' } },
    { event_type: 'page_view', event_name: 'page_view', path: '/', created_at: '2026-12-14T12:30:00Z', session_id: 's2', visitor_id: 'v2', meta: {} },
  ], { days: 0 });
  assert.equal(stats.jsErrors.count, 3);
  assert.equal(stats.jsErrors.sessions, 2);
  assert.equal(stats.jsErrors.visitors, 2);
  assert.deepEqual(stats.jsErrors.topMessages.map((m) => [m.label, m.count]), [['Boom A', 2], ['Boom B', 1]]);
  assert.equal(stats.jsErrors.recent[0].message, 'Boom B', 'latest first');
  assert.equal(stats.jsErrors.recent[0].kind, 'unhandledrejection');
  assert.equal(stats.jsErrors.recent[2].stack, 'at f (a.js:1:1)');

  const csv = buildAnalyticsCsv(stats, { scrub: (t) => t });
  assert.match(csv, /JS errors,3/);
  assert.match(csv, /# JS error messages/);
  assert.match(csv, /Boom A,2/);
});

test('#141 wiring: early queue script, dashboard panel, migration, privacy copy', () => {
  const indexHtml = read('index.html');
  assert.ok(indexHtml.includes('<script src="/error-init.js"></script>'), 'early queue loaded');
  assert.ok(
    indexHtml.indexOf('/error-init.js') < indexHtml.indexOf('/src/index.jsx'),
    'before the app bundle',
  );
  const errorInit = read('public/error-init.js');
  assert.match(errorInit, /__portfolioEarlyErrors/);
  assert.match(errorInit, /__portfolioErrorCollectorActive/, 'goes dormant once collector listens');
  assert.match(errorInit, /queue\.length >= 5/, 'bounded queue');

  const manager = read('src/pages/admin-dashboard/components/AnalyticsManager.jsx');
  assert.match(manager, /JsErrorsPanel/);
  assert.match(manager, /JavaScript errors/);
  assert.match(manager, /stats\.jsErrors/);

  const migration = read('supabase/migrations/022_js_error_events.sql');
  for (const key of ['error_kind', 'error_message', 'error_stack', 'error_source', 'error_line', 'error_col']) {
    assert.ok(migration.includes(`'${key}'`), `migration allows ${key}`);
  }

  const messages = read('src/i18n/messages.mjs');
  assert.match(messages, /technical error reports/);
});

// One sequential journey: early queue -> pending -> consent denied ->
// re-granted -> live capture, with a fake browser (singleton state).
test('#141 collector lifecycle: consent gate, exclusion, dedupe, noise', async () => {
  const previous = {
    window: globalThis.window, document: globalThis.document,
    navigator: globalThis.navigator, fetch: globalThis.fetch,
  };
  const setGlobal = (key, value) => Object.defineProperty(globalThis, key, {
    value, configurable: true, writable: true,
  });
  const storageData = new Map();
  const localStorage = {
    getItem: (k) => storageData.get(k) ?? null,
    setItem: (k, v) => storageData.set(k, String(v)),
  };
  const windowListeners = new Map();
  const fakeWindow = {
    location: { pathname: '/', search: '' },
    localStorage,
    sessionStorage: localStorage,
    screen: { width: 390 },
    innerHeight: 800,
    scrollY: 0,
    addEventListener: (type, fn) => {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    setTimeout: () => 1,
    clearTimeout: () => {},
    __portfolioEarlyErrors: [
      { kind: 'error', message: 'early boom user@example.com', stack: 'at boot (a.js:1:1)', source: 'https://moatazz.site/assets/a.js', line: 1, col: 1, path: '/', ts: Date.now() - 1000 },
      { kind: 'error', message: 'admin boom', stack: '', source: '', line: 0, col: 0, path: '/admin', ts: Date.now() - 900 },
    ],
  };
  const dispatch = (type, event = {}) => {
    for (const fn of windowListeners.get(type) || []) fn({ type, target: fakeWindow, ...event });
  };
  const sent = [];
  try {
    setGlobal('window', fakeWindow);
    setGlobal('document', {
      addEventListener: () => {},
      referrer: '',
      title: 'Home',
      visibilityState: 'visible',
      documentElement: { scrollHeight: 2000, clientHeight: 800 },
      body: { scrollHeight: 2000 },
    });
    setGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/120.0', sendBeacon: () => false });
    setGlobal('fetch', async (url, options) => {
      sent.push(JSON.parse(options.body));
      return { ok: true, status: 204 };
    });

    const isExcluded = (p) => /^\/(ar\/)?(admin|login)(\/|$)/.test(p);
    prepareCollector(isExcluded);
    assert.equal(collectorSnapshot().mode, 'pending');
    assert.equal(collectorSnapshot().pending, 1, 'early public error queued, admin one dropped');
    assert.deepEqual(fakeWindow.__portfolioEarlyErrors, [], 'early queue drained');
    assert.equal(fakeWindow.__portfolioErrorCollectorActive, true);

    const liveError = {
      message: 'live boom',
      error: { message: 'live boom', stack: 'at render (https://moatazz.site/assets/a.js:2:3)' },
      filename: 'https://moatazz.site/assets/a.js?token=sekret',
      lineno: 2, colno: 3,
    };
    dispatch('error', liveError);
    dispatch('error', liveError); // identical: deduped
    dispatch('error', { message: 'ResizeObserver loop limit exceeded', error: null, filename: '', lineno: 0, colno: 0 });
    dispatch('error', { message: 'Script error.', error: null, filename: '', lineno: 0, colno: 0 });
    dispatch('unhandledrejection', { reason: new Error('rejected boom') });
    assert.equal(collectorSnapshot().pending, 3, 'live + rejection queued; dupe/noise dropped');

    // Consent denied: pending dropped, collector disabled, no capture.
    dropPendingCollector();
    setCollectorEnabled(false);
    assert.equal(collectorSnapshot().pending, 0);
    dispatch('error', { ...liveError, message: 'while disabled', error: { message: 'while disabled', stack: 'x' } });
    assert.equal(collectClientError({ message: 'while disabled 2' }), false);
    fakeWindow.__portfolioEarlyErrors = [{ kind: 'error', message: 'stale', path: '/' }];
    setCollectorEnabled(false);
    assert.deepEqual(fakeWindow.__portfolioEarlyErrors, [], 'revocation clears raw early queue');

    // Re-grant on an admin path: still excluded. On a public path: sent.
    fakeWindow.location.pathname = '/admin/analytics';
    startCollector(isExcluded);
    dispatch('error', { ...liveError, message: 'admin live', error: { message: 'admin live', stack: 'x' } });
    assert.equal(collectorSnapshot().queued, 0, 'admin errors never recorded');

    fakeWindow.location.pathname = '/projects';
    assert.equal(collectClientError({
      kind: 'error',
      message: 'after grant, call +20 100 123 4567',
      stack: 'at f (https://moatazz.site/assets/a.js:5:6)',
      source: 'https://moatazz.site/assets/a.js?v=1',
      line: 5, col: 6,
    }), true);
    flushCollector();
    await Promise.resolve();
    assert.equal(sent.length, 1);
    const [event] = sent[0];
    assert.equal(event.event_type, 'custom');
    assert.equal(event.event_name, 'js_error');
    assert.equal(event.path, '/projects');
    assert.ok(!event.meta.error_message.includes('100 123 4567'), event.meta.error_message);
    assert.equal(event.meta.error_source, '/assets/a.js');
    assert.equal(event.meta.error_line, 5);
    assert.ok(event.visitor_id && event.session_id, 'identity attached only after grant');
  } finally {
    setCollectorEnabled(false);
    setGlobal('window', previous.window);
    setGlobal('document', previous.document);
    setGlobal('navigator', previous.navigator);
    setGlobal('fetch', previous.fetch);
  }
});
