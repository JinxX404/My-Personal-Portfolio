// Own analytics collector (issue #91, phase 1): every page view and every
// click on links/buttons, batched to /.netlify/functions/track and stored
// in Supabase analytics_events for the admin dashboard. Runs alongside GA,
// under exactly the same gates (consent switch + excluded admin/login
// paths, enforced by the caller in Layout.jsx).
//
// No personal data: no IP is sent, mailto:/tel: hrefs are reduced to the
// scheme, element text is trimmed and email/phone-looking values dropped
// again server-side. Never blocks navigation; every failure is silent.

const VISITOR_KEY = 'portfolio-analytics:visitor';
const SESSION_KEY = 'portfolio-analytics:session';
const ENDPOINT = '/.netlify/functions/track';
const MAX_BATCH = 20;

const looksLikeEmail = (value) => /@/.test(value);
const looksLikePhone = (value) => /^\+?[\d\s().-]{7,}$/.test(value);

export function cleanText(value, max = 80) {
  if (typeof value !== 'string') return '';
  const trimmed = value.replace(/\s+/g, ' ').trim().slice(0, max);
  if (!trimmed || looksLikeEmail(trimmed) || looksLikePhone(trimmed)) return '';
  return trimmed;
}

/** href safe to store: mailto/tel collapse to the scheme, query dropped for
 *  same-site paths except utm params are captured separately. */
export function sanitizeHref(href) {
  if (typeof href !== 'string' || !href) return '';
  if (href.startsWith('mailto:')) return 'mailto:';
  if (href.startsWith('tel:')) return 'tel:';
  try {
    const url = new URL(href, 'https://moatazz.site');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    // wa.me/<phone> and api.whatsapp.com/send?phone= embed the number.
    if (url.hostname === 'wa.me' || url.hostname.endsWith('whatsapp.com')) return url.origin;
    if (url.hostname === 'moatazz.site' || url.hostname === 'www.moatazz.site') {
      return url.pathname.slice(0, 300);
    }
    return `${url.origin}${url.pathname}`.slice(0, 300);
  } catch {
    return '';
  }
}

export function parseUtm(search = '') {
  const utm = {};
  try {
    const params = new URLSearchParams(search);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
      const value = cleanText(params.get(key) || '', 100);
      if (value) utm[key] = value;
    }
  } catch {
    // Malformed query string: no utm data.
  }
  return utm;
}

export function deviceInfo(userAgent = '', screenWidth = 0) {
  const ua = String(userAgent);
  const type = /ipad|tablet/i.test(ua)
    ? 'tablet'
    : /mobi|android|iphone/i.test(ua)
      ? 'mobile'
      : 'desktop';
  const browser = /edg\//i.test(ua)
    ? 'Edge'
    : /opr\/|opera/i.test(ua)
      ? 'Opera'
      : /firefox\//i.test(ua)
        ? 'Firefox'
        : /chrome\/|crios/i.test(ua)
          ? 'Chrome'
          : /safari\//i.test(ua)
            ? 'Safari'
            : 'Other';
  const os = /windows/i.test(ua)
    ? 'Windows'
    : /android/i.test(ua)
      ? 'Android'
      : /iphone|ipad|ios/i.test(ua)
        ? 'iOS'
        : /mac os/i.test(ua)
          ? 'macOS'
          : /linux/i.test(ua)
            ? 'Linux'
            : 'Other';
  return { type, browser, os, screen: Number(screenWidth) || 0 };
}

function randomId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    // fall through
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function storedId(storage, key) {
  try {
    let value = storage?.getItem(key);
    if (!value) {
      value = randomId();
      storage?.setItem(key, value);
    }
    return value.slice(0, 64);
  } catch {
    return randomId().slice(0, 64);
  }
}

let queue = [];
let started = false;
let identity = null;

function getIdentity() {
  if (!identity) {
    identity = {
      visitor_id: storedId(window.localStorage, VISITOR_KEY),
      session_id: storedId(window.sessionStorage, SESSION_KEY),
    };
  }
  return identity;
}

function baseEvent() {
  return {
    ...getIdentity(),
    path: window.location.pathname.slice(0, 300),
    lang: /^\/ar(\/|$)/.test(window.location.pathname) ? 'ar' : 'en',
    referrer: sanitizeHref(document.referrer || ''),
    utm: parseUtm(window.location.search),
    device: deviceInfo(navigator.userAgent, window.screen?.width),
  };
}

export function flushCollector() {
  if (!queue.length || typeof window === 'undefined') return;
  // Drain every queued batch: pagehide may be the last chance to send.
  while (queue.length > MAX_BATCH) flushBatch(queue.splice(0, MAX_BATCH));
  flushBatch(queue.splice(0, MAX_BATCH));
}

function flushBatch(batch) {
  const body = JSON.stringify(batch);
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon(ENDPOINT, blob)) return;
    }
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Silent: analytics must never break the page.
  }
}

function enqueue(event) {
  queue.push(event);
  if (queue.length >= MAX_BATCH) flushCollector();
}

/** Record one page view. Caller enforces consent/excluded-path gates. */
export function collectPageView(path) {
  if (typeof window === 'undefined') return;
  enqueue({
    ...baseEvent(),
    event_type: 'page_view',
    event_name: 'page_view',
    // Query strings can carry tokens/emails and fragment top-pages;
    // utm params are captured separately in baseEvent.
    path: String(path || window.location.pathname).split(/[?#]/)[0].slice(0, 300),
    meta: { title: cleanText(document.title, 120) },
  });
  // Page views flush soon so the dashboard feed feels live; clicks batch.
  window.setTimeout(flushCollector, 800);
}

function elementInfo(target) {
  const el = target?.closest?.('a, button, [role="button"]');
  if (!el) return null;
  const sectionEl = el.closest('[data-section], header, footer, main, nav, section[id]');
  const section =
    sectionEl?.getAttribute?.('data-section') ||
    sectionEl?.id ||
    sectionEl?.tagName?.toLowerCase() ||
    '';
  return {
    tag: el.tagName.toLowerCase(),
    text: cleanText(el.innerText || el.getAttribute('aria-label') || '', 80),
    href: sanitizeHref(el.getAttribute('href') || ''),
    section: cleanText(section, 60),
  };
}

/**
 * Start click capture + flush-on-hide once. Caller enforces the same
 * consent/excluded-path gates as GA before calling; clicks on excluded
 * paths are dropped here too, so navigating into /admin stops recording.
 */
export function startCollector(isExcludedPath) {
  if (started || typeof window === 'undefined') return;
  started = true;
  document.addEventListener(
    'click',
    (event) => {
      try {
        if (isExcludedPath?.(window.location.pathname)) return;
        const element = elementInfo(event.target);
        if (!element) return;
        enqueue({
          ...baseEvent(),
          event_type: 'click',
          event_name: 'click',
          element,
          meta: {},
        });
      } catch {
        // Silent.
      }
    },
    { capture: true, passive: true },
  );
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushCollector();
  });
  window.addEventListener('pagehide', flushCollector);
}

/**
 * Record a named custom event (generate_lead, cv_download, ...).
 * No-op until startCollector ran, so the consent/excluded gates that
 * guard startCollector guard these too. Params are allowlisted by the
 * track endpoint (meta.title only today); name is length-capped there.
 */
export function collectCustomEvent(name) {
  if (!started || typeof window === 'undefined') return;
  enqueue({
    ...baseEvent(),
    event_type: 'custom',
    event_name: cleanText(String(name || ''), 80) || 'custom',
    meta: {},
  });
  window.setTimeout(flushCollector, 800);
}
