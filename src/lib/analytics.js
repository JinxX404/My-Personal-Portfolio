// GA4 custom events (issue #24): contact form sends, WhatsApp/email/CV
// clicks, social clicks and project demo/repo clicks. Page views stay in
// Layout.jsx. Every call here is a no-op when gtag is not loaded (no
// Measurement ID set, or consent required and not granted) and on excluded
// paths (login, admin), so admin pages and logged-out previews stay clean.
//
// Never pass personal data (name, email, message text, phone) in params:
// values that look like an email address or a phone number are dropped.

import { isAnalyticsExcludedPath } from './pageMeta.js';
import { collectCustomEvent } from './collector.js';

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
 * shouldSend(route) is called only once gtag exists, so views before
 * the tag/consent arrives do not consume the one-shot skip. Returning
 * to the initial route later in the session sends normally.
 *
 * startedExcluded: the visit began on login/admin, where the tag never
 * loads. The first public page is reached by SPA navigation, which
 * enhanced measurement does not cover, so nothing is skipped.
 */
export function createPageViewTracker(initialRoute, { startedExcluded = false } = {}) {
  let coveredRoute = startedExcluded ? null : initialRoute;
  return {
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
    return name.slice(0, 100);
  } catch {
    return '';
  }
}

/**
 * Send one GA4 event. Returns true when it was sent. Only string, number
 * and boolean params are forwarded, and anything that looks like personal
 * data is left out.
 */
export function trackEvent(name, params = {}) {
  if (typeof window === 'undefined') return false;
  if (isAnalyticsExcludedPath(window.location.pathname)) return false;
  // Own collector (issue #91) gets the same named events so dashboard
  // KPIs (leads, CV) are real; no-op until the collector's consent /
  // excluded-path gates let it start. Independent of gtag loading.
  collectCustomEvent(name, params);
  if (typeof window.gtag !== 'function') return false;
  const clean = {};
  for (const [key, value] of Object.entries(params || {})) {
    if (typeof value === 'string') {
      const trimmed = value.trim().slice(0, 100);
      if (!trimmed || looksLikeEmail(trimmed) || looksLikePhone(trimmed)) continue;
      clean[key] = trimmed;
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      clean[key] = value;
    }
  }
  window.gtag('event', name, clean);
  return true;
}

/**
 * One event per contact row (contactRows/sideLinks keys): email and WhatsApp
 * are contact_clicks, CV is a cv_download, social profiles are
 * social_clicks. Phone rows are not tracked. Returns trackEvent's result.
 * The CV event is named cv_download, not file_download: GA4 enhanced
 * measurement auto-fires file_download for the same link, so reusing that
 * name double-counted every CV click (verified live 2026-12-12).
 */
export function trackContactRow(key, { location, language, href } = {}) {
  switch (key) {
    case 'email':
      return trackEvent('contact_click', { method: 'email', location });
    case 'whatsapp':
      return trackEvent('contact_click', { method: 'whatsapp', location });
    case 'cv':
      return trackEvent('cv_download', { file_name: fileNameFromUrl(href || ''), language });
    case 'linkedin':
    case 'github':
      return trackEvent('social_click', { network: key, location });
    default:
      return false;
  }
}
