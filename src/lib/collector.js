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
const SESSION_SEEN_KEY = 'portfolio-analytics:session-seen';
const SESSION_IDLE_MS = 30 * 60 * 1000; // GA-style 30-minute session timeout
const ENDPOINT = '/.netlify/functions/track';
const MAX_BATCH = 20;

const looksLikeEmail = (value) => /@/.test(value);
const looksLikePhone = (value) => /^\+?[\d\s().-]{7,}$/.test(value);

export function cleanText(value, max = 80) {
  if (typeof value !== 'string') return '';
  // Strip embedded emails/phones too, not just whole-value matches:
  // a WhatsApp button's visible text contains the number itself.
  const stripped = value
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, ' ');
  const trimmed = stripped.replace(/\s+/g, ' ').trim().slice(0, max);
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

function storedId(storageName, key) {
  // Accessing window.localStorage itself throws in some sandboxed
  // contexts; analytics must never break the page over an id.
  try {
    const storage = window[storageName];
    let value = storage?.getItem(key);
    if (!value) {
      value = randomId();
      storage?.setItem(key, value);
    }
    return String(value).slice(0, 64);
  } catch {
    return randomId().slice(0, 64);
  }
}

let queue = [];
let started = false;
let identity = null;

let isNewVisitor = false;
function getIdentity() {
  if (!identity) {
    try { isNewVisitor = !window.localStorage?.getItem(VISITOR_KEY); } catch { isNewVisitor = false; }
    identity = {
      visitor_id: storedId('localStorage', VISITOR_KEY),
      session_id: currentSessionId(),
    };
  }
  return identity;
}

// GA-like sessions: shared across tabs (localStorage, not per-tab
// sessionStorage) and rotated after 30 minutes idle, so dashboard
// session counts are comparable with GA instead of inflated per tab.
function currentSessionId() {
  try {
    const storage = window.localStorage;
    const now = Date.now();
    const lastSeen = Number(storage?.getItem(SESSION_SEEN_KEY)) || 0;
    let id = storage?.getItem(SESSION_KEY);
    if (!id || now - lastSeen > SESSION_IDLE_MS) {
      id = randomId();
      storage?.setItem(SESSION_KEY, id);
    }
    storage?.setItem(SESSION_SEEN_KEY, String(now));
    return String(id).slice(0, 64);
  } catch {
    return storedId('sessionStorage', SESSION_KEY);
  }
}

function baseEvent() {
  const id = getIdentity();
  // Keep the session alive while active; rotate after idle gap even
  // within one long-lived tab.
  try {
    const storage = window.localStorage;
    const now = Date.now();
    const lastSeen = Number(storage?.getItem(SESSION_SEEN_KEY)) || 0;
    if (now - lastSeen > SESSION_IDLE_MS) {
      id.session_id = currentSessionId();
    } else {
      storage?.setItem(SESSION_SEEN_KEY, String(now));
    }
  } catch { /* silent */ }
  return {
    ...id,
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

let flushTimer = null;
function scheduleFlush() {
  if (flushTimer) return;
  // Clicks otherwise sit queued until hide/pagehide, so the dashboard
  // feed lags a whole visit behind. One short debounce keeps it live
  // without a request per click.
  flushTimer = window.setTimeout(() => { flushTimer = null; flushCollector(); }, 1500);
}

function enqueue(event) {
  queue.push(event);
  if (queue.length > 200) queue.splice(0, queue.length - 200); // offline cap
  if (queue.length >= MAX_BATCH) flushCollector();
  else scheduleFlush();
}

/** Record one page view. Caller enforces consent/excluded-path gates. */
export function collectPageView(path, title) {
  if (typeof window === 'undefined') return;
  try {
    enqueue({
      ...baseEvent(),
      event_type: 'page_view',
      event_name: 'page_view',
      // Query strings can carry tokens/emails and fragment top-pages;
      // utm params are captured separately in baseEvent.
      path: String(path || window.location.pathname).split(/[?#]/)[0].slice(0, 300),
      // Caller passes the route's title: document.title still holds the
      // previous page's title when the SPA effect runs.
      meta: { title: cleanText(title || document.title, 120), ...(isNewVisitor ? { is_new_visitor: 1 } : {}) },
    });
  } catch {
    // Silent: analytics must never break the page.
  }
}

function elementInfo(target) {
  const el = target?.closest?.('a, button, summary, input[type="submit"], [role="button"], [role="link"], [role="tab"], [role="menuitem"]');
  if (!el) return null;
  const sectionEl = el.closest('[data-section], header, footer, main, nav, section[id]');
  const section =
    sectionEl?.getAttribute?.('data-section') ||
    sectionEl?.id ||
    sectionEl?.tagName?.toLowerCase() ||
    '';
  return {
    tag: el.tagName.toLowerCase(),
    text: cleanText(el.innerText || el.value || el.getAttribute('aria-label') || '', 80),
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
  const onClick = (event) => {
    try {
      // Middle-click arrives as auxclick (button 1), not click; right
      // click (button 2) is not a navigation and stays unrecorded.
      if (event.type === 'auxclick' && event.button !== 1) return;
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
  };
  document.addEventListener('click', onClick, { capture: true, passive: true });
  document.addEventListener('auxclick', onClick, { capture: true, passive: true });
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
export function collectCustomEvent(name, params = {}) {
  if (!started || typeof window === 'undefined') return;
  try {
    // Allowlisted context params so dashboard can split contact/social/
    // project events by method/network/location like GA does.
    const meta = {};
    for (const key of ['method', 'language', 'network', 'location', 'link_type']) {
      const value = cleanText(String(params?.[key] ?? ''), 60);
      if (value) meta[key] = value;
    }
    enqueue({
      ...baseEvent(),
      event_type: 'custom',
      event_name: cleanText(String(name || ''), 80) || 'custom',
      meta,
    });
  } catch {
    // Silent: called from click handlers; never break navigation.
  }
}
