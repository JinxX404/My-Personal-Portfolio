// GA4 custom events (issue #24): contact form sends, WhatsApp/email/CV
// clicks, social clicks and project demo/repo clicks. Page views stay in
// Layout.jsx. Every call here is a no-op when gtag is not loaded (no
// Measurement ID set, or consent required and not granted) and on excluded
// paths (login, admin), so admin pages and logged-out previews stay clean.
//
// Never pass personal data (name, email, message text, phone) in params:
// values that look like an email address or a phone number are dropped.

import { isAnalyticsExcludedPath } from './pageMeta.js';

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
  if (typeof window.gtag !== 'function') return false;
  if (isAnalyticsExcludedPath(window.location.pathname)) return false;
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
