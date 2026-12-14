// GA4 custom events (issue #24): contact form sends, WhatsApp/email/CV
// clicks, social clicks and project demo/repo clicks. Page views stay in
// Layout.jsx. Events are no-ops on excluded paths (login, admin), so
// admin pages and logged-out previews stay clean.
//
// Early queue + revocation: before settings/consent are known, gtag may
// not exist yet, so events queue in memory (cap 50) instead of being
// lost. Layout flushes them once the tag stub is created and the gate
// has passed, or drops them and disables GA (setGaEnabled(false)) when
// consent is denied/revoked, settings fail, or no Measurement ID is
// configured. While disabled, trackEvent sends and queues nothing to
// GA — the own collector has its own identical gate and is unaffected
// by the GA switch (e.g. collector-only when no GA ID is set).
//
// Never pass personal data (name, email, message text, phone) in params:
// values that look like an email address or a phone number are dropped.

import { isAnalyticsExcludedPath } from './pageMeta.js';
import { collectCustomEvent, parseUtm, stripPhones } from './collector.js';

/**
 * Decides which routes the manual page_view effect in Layout.jsx sends.
 *
 * GA enhanced measurement "Page loads" (always on) sends one page_view
 * for the initial document, so the manual effect must skip exactly that
 * route and send every SPA route change. The covered route is anchored
 * to the INITIAL document route, captured on first render — not the
 * route current when gtag initialises. Settings (and therefore the
 * Measurement ID) load async and the tag itself loads at idle, so init
 * can happen after the visitor has already navigated SPA-style to
 * another route; marking that later route covered would skip its manual
 * view while enhanced measurement's view belongs to the initial
 * document, losing the SPA view entirely (observed 2026-12-12: home
 * full load +1, case-study SPA navigation +0).
 *
 * shouldSend(route) is called only once gtag exists and the consent
 * gate has passed, so views before the tag/consent arrives do not
 * consume the one-shot skip. Returning to the initial route later in
 * the session sends normally.
 *
 * startedExcluded: the visit began on login/admin, where the tag never
 * loads. The first public page is reached by SPA navigation, which
 * enhanced measurement does not cover, so nothing is skipped.
 */
export function createPageViewTracker(initialRoute, { startedExcluded = false } = {}) {
  let coveredRoute = startedExcluded ? null : initialRoute;
  return {
    // A navigation away from the initial route before the gate/tag
    // arrives means returning to it later is an SPA view enhanced
    // measurement never covered: the one-shot skip no longer applies.
    noteRoute(route) {
      if (coveredRoute !== null && route !== coveredRoute) coveredRoute = null;
    },
    shouldSend(route) {
      if (coveredRoute !== null) {
        const covered = coveredRoute;
        coveredRoute = null;
        if (route === covered) return false;
      }
      return true;
    },
  };
}

const looksLikeEmail = (value) => /@/.test(value);
// A whole value made only of digits, spaces and phone punctuation.
const looksLikePhone = (value) => /^\+?[\d\s().-]{7,}$/.test(value);

/** Basename of a URL, for the cv_download event. Query strings are dropped. */
export function fileNameFromUrl(href) {
  try {
    const url = new URL(href, 'https://moatazz.site');
    const name = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
    return stripPhones(name).slice(0, 100);
  } catch {
    return '';
  }
}

/**
 * Params safe to forward to GA: identifier-shaped keys only, string
 * values trimmed/capped with email/phone lookalikes dropped, finite
 * numbers and booleans kept, everything else left out. Pure.
 */
export function cleanGaParams(params = {}) {
  const clean = {};
  for (const [key, value] of Object.entries(params || {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(key)) continue;
    if (typeof value === 'string') {
      const trimmed = stripPhones(String(value).slice(0, 500)).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
        .replace(/\s+/g, ' ').trim().slice(0, 100);
      if (!trimmed || looksLikeEmail(trimmed) || looksLikePhone(trimmed)) continue;
      clean[key] = trimmed;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      clean[key] = value;
    } else if (typeof value === 'boolean') {
      clean[key] = value;
    }
  }
  return clean;
}

/**
 * Query string safe to put in a GA page_location for `route`
 * (pathname + search): only the five UTM campaign tags, cleaned by the
 * collector's parseUtm (emails/phones/markup stripped, values capped).
 * Every other query parameter is dropped, so a token, email or search
 * term in the URL never reaches GA. Returns '' or '?utm_...'.
 * Issue #123: Layout.jsx called this helper without it existing, so
 * every manual SPA page_view threw ReferenceError.
 */
export function cleanUtmQuery(route) {
  if (typeof route !== 'string') return '';
  const queryStart = route.indexOf('?');
  if (queryStart === -1) return '';
  const query = route.slice(queryStart + 1).split('#')[0];
  const utm = parseUtm(query);
  const encoded = new URLSearchParams(utm).toString();
  return encoded ? `?${encoded}` : '';
}

export const MAX_PENDING_GA_EVENTS = 50;

// gtag.js load retries (#147): a failed tag download (flaky network,
// blocker that later relents) used to wait for the next route change to
// retry, losing the whole visit's GA data on a single-page read. Layout
// now retries on a timer with capped exponential backoff; after the cap
// it stops (a hard blocker will never relent, and retrying forever
// would just burn requests). Attempt counting is 1-based: the delay
// before retry #1, #2, ... or null when no retry is left.
export const MAX_GA_LOAD_RETRIES = 4;
export function gaLoadRetryDelay(attempt) {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > MAX_GA_LOAD_RETRIES) return null;
  return Math.min(2000 * 2 ** (attempt - 1), 30000);
}
let gaEnabled = true; // pending mode until Layout's gate decides
let pendingGaEvents = [];

/**
 * GA gate switch, driven by Layout. Disabling drops the pending queue
 * and blocks further GA sends/queueing (consent denied/revoked, no
 * Measurement ID, settings unknown). Enabling resumes queueing/sending;
 * it does not flush by itself — Layout flushes after tag init so
 * events land after the config command. Returns the enabled state.
 */
export function setGaEnabled(enabled) {
  gaEnabled = Boolean(enabled);
  if (!gaEnabled) pendingGaEvents = [];
  return gaEnabled;
}

/** Discard queued-but-unsent GA events. Returns how many were dropped. */
export function dropPendingGaEvents() {
  const dropped = pendingGaEvents.length;
  pendingGaEvents = [];
  return dropped;
}

export function pendingGaEventCount() {
  return pendingGaEvents.length;
}

/**
 * Send queued events through gtag, oldest first, each tagged with the
 * page_path it happened on (the visitor may have navigated since).
 * Only custom events are ever queued — page views are Layout's alone,
 * so flushing can never double-count a view. No gtag yet: the queue is
 * kept and 0 returned. Returns how many events were sent.
 */
export function flushPendingGaEvents() {
  if (!gaEnabled || typeof window === 'undefined' || typeof window.gtag !== 'function') return 0;
  const pending = pendingGaEvents;
  pendingGaEvents = [];
  let sent = 0;
  for (const { name, params, pagePath } of pending) {
    try {
      window.gtag('event', name, pagePath && !params.page_path
        ? { ...params, page_path: pagePath }
        : params);
      sent += 1;
    } catch { /* one bad event must not lose the rest */ }
  }
  return sent;
}

/**
 * Send one GA4 event, or queue it until gtag exists. Returns true when
 * the event was sent or accepted into the pending queue; false when it
 * was dropped (excluded path, GA disabled, invalid name, no window).
 * Page views are refused here: Layout owns them, and a second sender
 * is exactly how views double-count.
 */
export function trackEvent(name, params = {}) {
  if (typeof window === 'undefined') return false;
  if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name)) return false;
  if (name.toLowerCase() === 'page_view') return false;
  if (isAnalyticsExcludedPath(window.location.pathname)) return false;
  // Own collector (issue #91) gets the same named events so dashboard
  // KPIs (leads, CV) are real; it queues pending / no-ops under its own
  // consent and excluded-path gates, independent of gtag loading.
  collectCustomEvent(name, params);
  if (!gaEnabled) return false;
  const clean = cleanGaParams(params);
  if (typeof window.gtag === 'function') {
    try { window.gtag('event', name, clean); } catch { return false; }
    return true;
  }
  if (pendingGaEvents.length >= MAX_PENDING_GA_EVENTS) pendingGaEvents.shift();
  pendingGaEvents.push({ name, params: clean, pagePath: window.location.pathname });
  return true;
}

/**
 * One event per contact row (contactRows/sideLinks keys): email and WhatsApp
 * are contact_clicks, CV is a cv_download, social profiles are
 * social_clicks, phone rows are contact_clicks with method phone
 * (the dashboard funnel counts tel: clicks, so methods must too).
 * The CV event is named cv_download, not file_download: GA4 enhanced
 * measurement auto-fires file_download for the same link, so reusing that
 * name double-counted every CV click (verified live 2026-12-12).
 */
export function trackContactRow(key, { location, language, href } = {}) {
  switch (key) {
    case 'email':
      return trackEvent('contact_click', { method: 'email', location, language });
    case 'whatsapp':
      return trackEvent('contact_click', { method: 'whatsapp', location, language });
    case 'phone':
      return trackEvent('contact_click', { method: 'phone', location, language });
    case 'cv':
      // location was accepted by this function but silently dropped for
      // CV rows, so sidebar vs contact-section downloads were identical.
      return trackEvent('cv_download', { file_name: fileNameFromUrl(href || ''), language, location });
    case 'linkedin':
    case 'github':
      return trackEvent('social_click', { network: key, location, language });
    default:
      return false;
  }
}

/**
 * Manual GA views before gtag.js actually loads: enhanced measurement
 * fires its page-load view for the route current AT LOAD, so manual
 * views queued in the stub for that route double-count and the initial
 * route is lost. Queue allowed route occurrences; on load, send every
 * occurrence except the last (covered by enhanced measurement).
 */
export function createGaViewQueue() {
  let loaded = false;
  let queued = [];
  return {
    note(route) { if (!loaded && queued.length < 50) queued.push(route); },
    markLoaded() {
      loaded = true;
      const send = queued.slice(0, -1);
      queued = [];
      return send;
    },
    markLoadedOnly() { loaded = true; },
    drain() { const send = queued; queued = []; return send; },
    reset() { loaded = false; queued = []; },
    get loaded() { return loaded; },
    get pending() { return queued.length; },
  };
}
