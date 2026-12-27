import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  collectorSnapshot,
  collectCustomEvent,
  collectPageView,
  crossedMilestones,
  dropPendingCollector,
  endPageEngagement,
  enqueuePendingEvent,
  flushCollector,
  prepareCollector,
  scrollPercent,
  setCollectorEnabled,
  startCollector,
  visibleEngagementMs,
} from './collector.js';
import {
  cleanGaParams,
  dropPendingGaEvents,
  flushPendingGaEvents,
  pendingGaEventCount,
  setGaEnabled,
  trackEvent,
} from './analytics.js';

test('scrollPercent: scrollable progress, short pages, degenerate input', () => {
  assert.equal(scrollPercent(0, 1000, 2000), 0);
  assert.equal(scrollPercent(250, 1000, 2000), 25);
  assert.equal(scrollPercent(1000, 1000, 2000), 100);
  assert.equal(scrollPercent(5000, 1000, 2000), 100, 'overscroll clamps');
  assert.equal(scrollPercent(-50, 1000, 2000), 0, 'negative clamps');
  assert.equal(scrollPercent(0, 1000, 800), 0, 'page fits viewport: no depth reached (#147)');
  assert.equal(scrollPercent(0, 1000, 0), 0, 'no document height: no guess');
  assert.equal(scrollPercent(undefined, undefined, undefined), 0);
});

test('crossedMilestones fires each threshold once per page', () => {
  assert.deepEqual(crossedMilestones(24, new Set()), []);
  assert.deepEqual(crossedMilestones(25, new Set()), [25]);
  assert.deepEqual(crossedMilestones(80, new Set([25, 50])), [75]);
  assert.deepEqual(crossedMilestones(95, [25, 50, 75, 90]), []);
  assert.deepEqual(crossedMilestones(100, new Set()), [25, 50, 75, 90]);
});

test('visibleEngagementMs sums visible segments and caps at an hour', () => {
  assert.equal(visibleEngagementMs(1000, 5000, 8000), 4000);
  assert.equal(visibleEngagementMs(1000, null, 8000), 1000, 'hidden: no live time');
  assert.equal(visibleEngagementMs(0, 8000, 5000), 0, 'clock skew never negative');
  assert.equal(visibleEngagementMs(90_000_000, null, 0), 3_600_000, 'matches track endpoint cap');
});

test('enqueuePendingEvent caps the queue and preserves page views', () => {
  const queue = [{ event_type: 'page_view', event_name: 'page_view' }];
  for (let i = 0; i < 60; i += 1) enqueuePendingEvent(queue, { event_type: 'click', i }, 50);
  assert.equal(queue.length, 50);
  assert.equal(queue[0].event_type, 'page_view', 'early page view survives a click burst');
  assert.equal(queue.at(-1).i, 59, 'newest events are kept');
  const views = Array.from({ length: 3 }, (_, i) => ({ event_type: 'page_view', i }));
  enqueuePendingEvent(views, { event_type: 'page_view', i: 3 }, 3);
  assert.deepEqual(views.map((v) => v.i), [1, 2, 3], 'all page views: oldest evicted');
});

test('cleanGaParams drops personal data, bad keys and non-finite numbers', () => {
  assert.deepEqual(
    cleanGaParams({
      method: ' email ',
      note: 'a@b.com',
      phone: '+20 100 123 4567',
      count: 3,
      ratio: Number.NaN,
      infinite: Number.POSITIVE_INFINITY,
      flag: true,
      'bad-key': 'x',
      nested: { a: 1 },
      empty: '  ',
    }),
    { method: 'email', count: 3, flag: true },
  );
});

test('layout wires the gate: prepare, GA disable, flush (no consent UI)', async () => {
  const layout = await readFile(new URL('../components/Layout.jsx', import.meta.url), 'utf8');
  assert.ok(layout.includes('prepareCollector(isAnalyticsExcludedPath)'), 'early capture armed on mount');
  assert.ok(!layout.includes('ConsentBanner'), 'no consent banner');
  assert.ok(!layout.includes('#consent'), 'no consent footer link');
  assert.ok(layout.includes('dropPendingCollector()'), 'pending dropped when gate fails');
  assert.ok(layout.includes('setCollectorEnabled(false)'), 'collector disabled on revocation');
  assert.ok(layout.includes('setGaEnabled(false)'), 'GA queue disabled on revocation');
  assert.ok(layout.includes("window.gtag('consent', 'update', { analytics_storage: 'denied' })"), 'GA consent denied');
  assert.ok(layout.includes("window.gtag('consent', 'update', { analytics_storage: 'granted' })"), 'GA consent granted');
  assert.ok(layout.includes('window[`ga-disable-${disableGaId}`] = true'), 'ga-disable set on revocation');
  assert.ok(layout.includes('window[`ga-disable-${gaId}`] = false'), 'ga-disable cleared on grant');
  assert.ok(layout.includes('flushPendingGaEvents()'), 'pending GA events flushed after init');
  assert.ok(layout.includes('endPageEngagement()'), 'engagement finished entering excluded routes');
  assert.ok(layout.includes('confirmed: false'), 'pending view distinguished from confirmed');
  assert.ok(layout.includes('gaCountedRef'), 'GA route counted once across revoke/re-grant');
});

// One sequential journey through the singleton state machines:
// pending -> active -> disabled -> re-enabled, with a fake browser.
test('collector + GA lifecycle: pending queue, scroll, engagement, revocation', async () => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: globalThis.navigator,
    fetch: globalThis.fetch,
    dateNow: Date.now,
  };
  let now = 1_700_000_000_000;
  Date.now = () => now;

  const storageData = new Map();
  const localStorage = {
    getItem: (k) => storageData.get(k) ?? null,
    setItem: (k, v) => storageData.set(k, String(v)),
  };
  const listeners = { window: new Map(), document: new Map() };
  const addListener = (bucket) => (type, fn) => {
    if (!listeners[bucket].has(type)) listeners[bucket].set(type, []);
    listeners[bucket].get(type).push(fn);
  };
  const dispatch = (bucket, type, event = {}) => {
    for (const fn of listeners[bucket].get(type) || []) fn({ type, ...event });
  };
  const beacons = [];
  const transports = [];
  const gtagCalls = [];

  const setGlobal = (key, value) => Object.defineProperty(globalThis, key, {
    value, configurable: true, writable: true,
  });
  setGlobal('window', {
    location: { pathname: '/', search: '?utm_source=test', href: 'https://moatazz.site/?utm_source=test' },
    localStorage,
    screen: { width: 390 },
    innerHeight: 1000,
    scrollY: 0,
    setTimeout,
    clearTimeout,
    addEventListener: addListener('window'),
    requestAnimationFrame: (cb) => { cb(); return 1; },
  });
  setGlobal('document', {
    referrer: 'https://www.google.com/search?q=secret',
    title: 'Home',
    visibilityState: 'visible',
    documentElement: { scrollHeight: 2000, clientHeight: 1000 },
    body: { scrollHeight: 2000 },
    addEventListener: addListener('document'),
  });
  setGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile',
    // Beacon is fallback only now; if it fires, the batch lands in the
    // same capture list and the keepalive assertion below catches it.
    sendBeacon: (url, blob) => { transports.push('beacon'); beacons.push({ url, blob, beacon: true }); return true; },
  });
  // fetch+keepalive is the primary transport.
  globalThis.fetch = async (url, options) => {
    transports.push(options.keepalive ? 'fetch-keepalive' : 'fetch');
    beacons.push({ url, blob: new Blob([options.body]), keepalive: options.keepalive });
    return { ok: true, status: 204 };
  };
  const sentEvents = async () => {
    const events = [];
    for (const { blob } of beacons.splice(0)) events.push(...JSON.parse(await blob.text()));
    return events;
  };
  const isExcluded = (path) => path.startsWith('/admin') || path.startsWith('/login');

  try {
    // --- pending: capture everything, send nothing, store nothing ---
    assert.equal(prepareCollector(isExcluded), 'pending');
    assert.equal(collectPageView('/?utm_source=test', 'Home'), true);
    assert.equal(collectPageView('/?utm_source=test', 'Home'), false, 'duplicate view suppressed');
    assert.equal(collectCustomEvent('generate_lead', { method: 'contact_form', scroll_pct: 999 }), false, 'client KPI events are server-verified only');
    assert.equal(collectCustomEvent('form_submit_attempt', { scroll_pct: 999 }), true);
    const section = { getAttribute: () => 'hero', id: '', tagName: 'SECTION' };
    const link = {
      tagName: 'A',
      innerText: 'WhatsApp +20 11 3378 9572',
      getAttribute: (name) => (name === 'href' ? 'https://wa.me/201133789572' : null),
      closest: () => section,
    };
    dispatch('document', 'click', { button: 0, target: { closest: () => link } });
    // GA has no gtag yet: the event queues instead of being lost, and
    // the collector queues its copy too. page_view via trackEvent is
    // refused so the early queue can never double-count a view.
    assert.equal(trackEvent('contact_click', { method: 'email', location: 'hero', note: 'a@b.com' }), true);
    assert.equal(trackEvent('page_view', { page_path: '/' }), false);
    assert.equal(pendingGaEventCount(), 1);

    window.scrollY = 500; // 50% of the 1000px scrollable distance
    dispatch('window', 'scroll');
    dispatch('window', 'scroll'); // milestones fire once each
    now += 5000;
    document.visibilityState = 'hidden';
    dispatch('document', 'visibilitychange');
    now += 60_000; // hidden time must not count as engagement
    document.visibilityState = 'visible';
    dispatch('document', 'visibilitychange');
    now += 3000;

    assert.equal(beacons.length, 0, 'nothing sent while pending');
    assert.equal(storageData.size, 0, 'no visitor/session id stored before the gate passes');
    assert.equal(collectorSnapshot().mode, 'pending');
    assert.ok(collectorSnapshot().pending >= 6);

    // --- gate passes: pending flushes with identity attached ---
    assert.equal(startCollector(isExcluded), 'active');
    const flushed = await sentEvents();
    assert.ok(transports.length > 0 && transports.every((t) => t === 'fetch-keepalive'), 'fetch+keepalive primary, beacon unused');
    assert.deepEqual(
      flushed.map((e) => e.event_name),
      ['page_view', 'form_submit_attempt', 'click', 'contact_click', 'scroll_depth', 'scroll_depth', 'page_engagement'],
    );
    assert.equal(flushed[0].meta.is_new_visitor, 1);
    assert.equal(flushed[0].utm.utm_source, 'test');
    assert.equal(flushed[0].referrer, 'https://www.google.com', 'referrer is origin-only');
    assert.ok(flushed[0].visitor_id && flushed[0].session_id, 'identity added at flush time');
    assert.equal(flushed[1].meta.scroll_pct, 100, 'numeric meta clamped');
    assert.equal(flushed[2].element.href, 'https://wa.me', 'phone number never stored');
    assert.ok(!JSON.stringify(flushed).includes('3378'), 'no phone digits anywhere');
    assert.deepEqual(flushed.slice(4, 6).map((e) => e.meta.scroll_pct), [25, 50]);
    assert.equal(flushed[6].meta.engagement_ms, 5000, 'hidden segment: visible time only');
    assert.equal(flushed[6].meta.scroll_pct, 50, 'max scroll carried');
    assert.ok(flushed[6].meta.view_id, 'segment tied to its page-view instance');
    assert.equal(typeof flushed[6].meta.client_ts, 'number', 'client event time stamped');

    // --- GA pending flush: kept without gtag, sent once with it ---
    assert.equal(flushPendingGaEvents(), 0, 'no gtag: queue kept');
    assert.equal(pendingGaEventCount(), 1);
    window.gtag = (...args) => gtagCalls.push(args);
    assert.equal(flushPendingGaEvents(), 1);
    assert.deepEqual(gtagCalls, [['event', 'contact_click', { method: 'email', location: 'hero', page_path: '/' }]]);
    assert.equal(flushPendingGaEvents(), 0, 'second flush sends nothing');

    // --- route change: previous engagement segment, then new view ---
    window.location = { pathname: '/projects', search: '', href: 'https://moatazz.site/projects' };
    window.scrollY = 0;
    assert.equal(collectPageView('/projects', 'Projects'), true);
    assert.equal(flushCollector() > 0, true);
    const navEvents = await sentEvents();
    assert.deepEqual(navEvents.map((e) => e.event_name), ['page_engagement', 'page_view']);
    assert.equal(navEvents[0].path, '/', 'engagement belongs to the page left');
    assert.equal(navEvents[0].meta.engagement_ms, 3000, 'second segment sums with the first');
    assert.equal(navEvents[0].meta.scroll_pct, 50);

    // Milestones reset per page view.
    window.scrollY = 750;
    dispatch('window', 'scroll');
    window.scrollY = 900;
    dispatch('window', 'scroll');
    flushCollector();
    const scrollEvents = await sentEvents();
    assert.deepEqual(scrollEvents.map((e) => e.meta.scroll_pct), [25, 50, 75, 90]);

    // --- revocation: queues dropped, capture stops, GA stops ---
    assert.equal(collectCustomEvent('contact_click', { method: 'email' }), true);
    assert.equal(collectorSnapshot().queued, 1);
    assert.equal(setCollectorEnabled(false), 'disabled');
    assert.equal(collectorSnapshot().queued, 0, 'unsent queue dropped on revocation');
    assert.equal(collectCustomEvent('contact_click', { method: 'email' }), false);
    assert.equal(collectPageView('/projects', 'Projects'), false);
    dispatch('document', 'click', { button: 0, target: { closest: () => link } });
    dispatch('window', 'scroll');
    assert.equal(flushCollector(), 0);
    assert.equal(beacons.length, 0, 'nothing captured or sent while disabled');

    delete window.gtag;
    assert.equal(trackEvent('social_click', { network: 'github' }), true, 'GA queues while enabled');
    assert.equal(setGaEnabled(false), false);
    assert.equal(pendingGaEventCount(), 0, 'pending GA dropped on revocation');
    assert.equal(trackEvent('social_click', { network: 'github' }), false, 'GA disabled: no queueing');
    assert.equal(setGaEnabled(true), true);
    window.gtag = (...args) => gtagCalls.push(args);
    assert.equal(trackEvent('social_click', { network: 'github' }), true);
    assert.deepEqual(gtagCalls.at(-1), ['event', 'social_click', { network: 'github' }]);

    // --- re-grant on the same route: timing resumes, no second view ---
    now += 10_000; // time while revoked must not count
    assert.equal(setCollectorEnabled(true), 'active');
    assert.equal(beacons.length, 0, 're-grant alone sends no page view');
    window.scrollY = 900;
    dispatch('window', 'scroll'); // milestones already sent pre-revoke must not refire
    now += 2000;
    assert.equal(endPageEngagement(), true);
    const resumed = await sentEvents();
    assert.deepEqual(resumed.map((e) => e.event_name), ['page_engagement']);
    assert.equal(resumed.at(-1).meta.engagement_ms, 2000);
    assert.equal(resumed.at(-1).meta.scroll_pct, 90, 'only post-grant visible time counts');

    // --- pagehide/bfcache: frozen time between hide and restore ---
    window.scrollY = 0;
    assert.equal(collectPageView('/projects', 'Projects'), true);
    now += 1000;
    dispatch('window', 'pagehide');
    const hidden = await sentEvents();
    assert.deepEqual(hidden.map((e) => e.event_name), ['page_view', 'page_engagement']);
    assert.equal(hidden[1].meta.engagement_ms, 1000);
    now += 60_000; // frozen in bfcache: must not count
    dispatch('window', 'pageshow');
    now += 500;
    assert.equal(endPageEngagement(), true);
    const restored = await sentEvents();
    assert.deepEqual(restored.map((e) => e.event_name), ['page_engagement']);
    assert.equal(restored[0].meta.engagement_ms, 500);

    // --- excluded paths never record, even while active ---
    window.location = { pathname: '/admin/analytics', search: '', href: 'https://moatazz.site/admin/analytics' };
    assert.equal(collectPageView('/admin/analytics', 'Admin'), false);
    assert.equal(collectCustomEvent('contact_click', { method: 'email' }), false);
    dispatch('document', 'click', { button: 0, target: { closest: () => link } });
    assert.equal(collectorSnapshot().queued, 0);
    assert.equal(dropPendingCollector(), 0, 'no pending left in active mode');

    // GA pending cap: oldest evicted, drop reports the count.
    delete window.gtag;
    window.location = { pathname: '/', search: '', href: 'https://moatazz.site/' };
    for (let i = 0; i < 55; i += 1) trackEvent('contact_click', { method: 'email', location: `l${i}` });
    assert.equal(pendingGaEventCount(), 50);
    assert.equal(dropPendingGaEvents(), 50);
    flushCollector(); // drain collector copies of those clicks
    await sentEvents();
  } finally {
    Date.now = previous.dateNow;
    globalThis.fetch = previous.fetch;
    for (const key of ['window', 'document', 'navigator']) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
    setGaEnabled(true);
  }
});

function setupEarlySentryBrowser(earlyErrors) {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: globalThis.navigator,
    fetch: globalThis.fetch,
  };
  const setGlobal = (key, value) => Object.defineProperty(globalThis, key, {
    value, configurable: true, writable: true,
  });
  const storageData = new Map();
  const localStorage = {
    getItem: (k) => storageData.get(k) ?? null,
    setItem: (k, v) => storageData.set(k, String(v)),
  };
  const sentryCalls = [];
  const fakeWindow = {
    location: {
      pathname: '/',
      search: '',
      origin: 'https://moatazz.site',
      hostname: 'moatazz.site',
      href: 'https://moatazz.site/',
    },
    localStorage,
    sessionStorage: localStorage,
    screen: { width: 1280 },
    innerHeight: 800,
    scrollY: 0,
    setTimeout: () => 1,
    clearTimeout: () => {},
    addEventListener: () => {},
    __portfolioEarlyErrors: earlyErrors.map((e) => ({ ...e })),
  };
  setGlobal('window', fakeWindow);
  setGlobal('document', {
    referrer: '',
    title: 'Home',
    visibilityState: 'visible',
    documentElement: { scrollHeight: 1600, clientHeight: 800 },
    body: { scrollHeight: 1600 },
    addEventListener: () => {},
  });
  setGlobal('navigator', {
    userAgent: 'Mozilla/5.0 Chrome/120.0',
    sendBeacon: () => false,
  });
  setGlobal('fetch', async (url, opts) => {
    if (String(url).includes('ingest.us.sentry.io')) {
      sentryCalls.push({ url: String(url), opts });
    }
    return { ok: true, status: 204 };
  });
  return {
    sentryCalls,
    restore() {
      for (const key of ['window', 'document', 'navigator', 'fetch']) {
        if (previous[key] === undefined) delete globalThis[key];
        else setGlobal(key, previous[key]);
      }
    },
  };
}

test('early-boot js_error queued in pending mode flushes to Sentry on startCollector', async () => {
  const mod = await import('./collector.js?case=early-sentry-flush');
  const env = setupEarlySentryBrowser([
    {
      kind: 'error',
      message: 'Early boot failure for user@example.com',
      stack: 'at boot (https://moatazz.site/assets/app.js:1:2)',
      source: 'https://moatazz.site/assets/app.js?token=secret',
      line: 1,
      col: 2,
      path: '/',
      ts: Date.now() - 500,
    },
  ]);
  const isExcluded = (p) => p.startsWith('/admin') || p.startsWith('/login');
  try {
    assert.equal(mod.prepareCollector(isExcluded), 'pending');
    assert.equal(mod.collectorSnapshot().pending, 1);
    assert.equal(mod.collectorSnapshot().pendingSentry, 1);
    assert.equal(env.sentryCalls.length, 0, 'nothing sent to Sentry before activation');

    assert.equal(mod.startCollector(isExcluded), 'active');
    assert.equal(mod.collectorSnapshot().pendingSentry, 0);
    assert.equal(env.sentryCalls.length, 1);
    const call = env.sentryCalls[0];
    assert.equal(call.opts.method, 'POST');
    assert.deepEqual(call.opts.headers, { 'Content-Type': 'text/plain;charset=UTF-8' });
    assert.equal(call.opts.credentials, 'omit');
    assert.equal(call.opts.mode, 'cors');
    assert.equal(call.opts.keepalive, true);
    const event = JSON.parse(call.opts.body.trim().split('\n')[2]);
    assert.equal(event.environment, 'production');
    assert.equal(event.request.url, 'https://moatazz.site/');
    assert.ok(!event.exception.values[0].value.includes('user@example.com'));

    assert.equal(mod.startCollector(isExcluded), 'active');
    assert.equal(env.sentryCalls.length, 1, 'second startCollector call does not double-send');
  } finally {
    env.restore();
  }
});

test('pending Sentry queue is cleared by dropPendingCollector and setCollectorEnabled(false)', async () => {
  const dropMod = await import('./collector.js?case=early-sentry-drop');
  const dropEnv = setupEarlySentryBrowser([
    { kind: 'error', message: 'Dropped early error', path: '/', ts: Date.now() - 500 },
  ]);
  const isExcluded = (p) => p.startsWith('/admin') || p.startsWith('/login');
  try {
    dropMod.prepareCollector(isExcluded);
    assert.equal(dropMod.collectorSnapshot().pendingSentry, 1);
    assert.equal(dropMod.dropPendingCollector(), 1);
    assert.equal(dropMod.collectorSnapshot().pendingSentry, 0);
    dropMod.startCollector(isExcluded);
    assert.equal(dropEnv.sentryCalls.length, 0);
  } finally {
    dropEnv.restore();
  }

  const revokeMod = await import('./collector.js?case=early-sentry-revoke');
  const revokeEnv = setupEarlySentryBrowser([
    { kind: 'error', message: 'Revoked early error', path: '/', ts: Date.now() - 500 },
  ]);
  try {
    revokeMod.prepareCollector(isExcluded);
    assert.equal(revokeMod.collectorSnapshot().pendingSentry, 1);
    assert.equal(revokeMod.setCollectorEnabled(false), 'disabled');
    assert.equal(revokeMod.collectorSnapshot().pendingSentry, 0);
    revokeMod.startCollector(isExcluded);
    assert.equal(revokeEnv.sentryCalls.length, 0);
  } finally {
    revokeEnv.restore();
  }
});
