// Own analytics collector (issue #91, phase 1): every page view and every
// click on links/buttons, batched to /.netlify/functions/track and stored
// in Supabase analytics_events for the admin dashboard. Runs alongside GA,
// under the settings-readiness gate and away from excluded admin/login
// paths, enforced by the caller in Layout.jsx.
//
// No personal data: no IP is sent, mailto:/tel: hrefs are reduced to the
// scheme, element text is trimmed and email/phone-looking values dropped
// again server-side. Never blocks navigation; every failure is silent.
//
// Lifecycle (settings readiness + early queue):
//   idle     — nothing prepared yet; direct collect* calls queue pending.
//   pending  — prepareCollector() ran before settings are known.
//              Listeners capture page views, clicks, custom events, scroll
//              depth and engagement into an in-memory queue (cap 50).
//              NOTHING is sent and no visitor/session id is written to
//              storage in this state, so dropping the queue leaves no
//              trace of the queued activity.
//   active   — startCollector() ran (gate passed): pending events are
//              materialised with identity and flushed, new events batch
//              and flush on a timer / hide / pagehide.
//   disabled — setCollectorEnabled(false)/stopCollector() (settings
//              unknown or an excluded route): both queues are
//              dropped, listeners and collect* become no-ops. Re-enabling
//              resumes capture for the current route without re-counting
//              its page view; scroll/engagement accrued before the
//              gate was disabled is discarded, not carried over.
//
// JS error reporting (issue #141): window 'error' + 'unhandledrejection'
// are recorded as custom js_error events on this same collector — no
// third-party error service. Same gates as everything else: captured
// into the pending queue before settings are known, dropped if the gate
// fails, never on admin/login paths. public/error-init.js queues errors that fire before
// this module loads (in memory only, capped); prepareCollector drains
// that queue through the same path. Message/stack/source are stripped
// of emails, phone numbers, URL query strings and secret-shaped
// key=value pairs, then truncated, here and again in track.mjs.
// Client-side rate limit: identical errors dedupe for a minute, at
// most 5 reports per rolling minute and 20 per page load, so an error
// loop cannot flood the collector (the endpoint has its own stricter
// per-IP error limit on top of the general one).
//
// Scroll depth + engagement (per page view, reset by collectPageView):
// max scroll % is tracked on scroll/resize, milestones 25/50/75/90 fire
// once each as scroll_depth custom events, and page_engagement fires on
// route change, pagehide and tab-hide with the visible time accrued
// since the last segment (hidden time never counts). Segments sum to
// the page's total visible time; a duplicate segment with no new time
// and no new scroll depth is suppressed.

import { sendToSentry } from './sentry.mjs';

const VISITOR_KEY = 'portfolio-analytics:visitor';
// Owner/test opt-out: set once via ?internal=1 (cleared by
// ?internal=0) in the owner's or an audit browser; that browser then
// records nothing. Automated browsers (navigator.webdriver) are
// excluded outright — owner/audit traffic was inflating every panel.
export const INTERNAL_FLAG_KEY = 'portfolio-analytics:internal';
const SESSION_KEY = 'portfolio-analytics:session';
const SESSION_SEEN_KEY = 'portfolio-analytics:session-seen';
const SESSION_IDLE_MS = 30 * 60 * 1000; // GA-style 30-minute session timeout
const ENDPOINT = '/.netlify/functions/track';
const MAX_BATCH = 20;
const MAX_QUEUE = 200; // active queue, offline cap
export const MAX_PENDING_EVENTS = 50; // pre-settings in-memory queue cap
const MAX_PENDING_SENTRY_EVENTS = 20;
export const SCROLL_MILESTONES = [25, 50, 75, 90];
// Matches the track endpoint's numeric cap for engagement_ms.
const MAX_ENGAGEMENT_MS = 60 * 60 * 1000;

/**
 * Is this traffic internal/test and therefore never recorded?
 * Pure: callers pass the signals. `search` may carry the one-time
 * ?internal=1 opt-in (or ?internal=0 to clear it); a stored flag from
 * an earlier visit counts even without the param.
 */
export function isInternalTraffic({ webdriver = false, storedFlag = null, search = '' } = {}) {
  if (webdriver) return true;
  try {
    const param = new URLSearchParams(String(search || '')).get('internal');
    if (param === '1' || param === 'true') return true;
    if (param === '0' || param === 'false') return false;
  } catch { /* malformed query: fall through to the stored flag */ }
  return storedFlag === '1' || storedFlag === 'true';
}

/** Live check against this browser; persists/clears the flag from the
 *  ?internal= param so one visit opts the browser out (or back in). */
export function internalTrafficNow() {
  if (typeof window === 'undefined') return false;
  try {
    const search = window.location?.search || '';
    const param = new URLSearchParams(search).get('internal');
    if (param === '1' || param === 'true') {
      try { window.localStorage?.setItem(INTERNAL_FLAG_KEY, '1'); } catch { /* blocked storage: param still applies this visit */ }
    } else if (param === '0' || param === 'false') {
      try { window.localStorage?.removeItem(INTERNAL_FLAG_KEY); } catch { /* ignore */ }
    }
    let storedFlag = null;
    try { storedFlag = window.localStorage?.getItem(INTERNAL_FLAG_KEY); } catch { storedFlag = null; }
    return isInternalTraffic({
      webdriver: typeof navigator !== 'undefined' && navigator.webdriver === true,
      storedFlag,
      search,
    });
  } catch {
    return false; // analytics exclusion must never break the page
  }
}

const looksLikeEmail = (value) => /@/.test(value);
const looksLikePhone = (value) => /^\+?[\d\s().-]{7,}$/.test(value);

const normalizeDigits = (value) => String(value).replace(/\u0000/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
  .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
  .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
  .replace(/[\uff10-\uff19]/g, (d) => String(d.charCodeAt(0) - 0xff10))
  .replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x966))
  .replace(/\uFF20/g, '@')
  .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
  .replace(/[\u2010-\u2015]/g, '-');
export function stripPhones(value) {
  const uuids = [];
  const protectedValue = normalizeDigits(value).replace(/[\uE000\uE001]/g, '').replace(
    /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g,
    (m) => { uuids.push(m); return `\uE000${uuids.length - 1}\uE001`; },
  );
  return protectedValue
    .replace(/\(?\+?\d[\d\s().\/_,|:-]{7,}\d\)?/g, (m) => {
      const digits = m.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15 ? ' ' : m;
    })
    .replace(/\b\d{10,15}\b/g, ' ')
    .replace(/\uE000(\d+)\uE001/g, (_, i) => uuids[Number(i)] || '');
}
export function cleanText(value, max = 80) {
  if (typeof value !== 'string') return '';
  value = value.slice(0, 2000);
  const stripped = stripPhones(normalizeDigits(value)
    .replace(/[\w.+-]+\s*(?:\[at\]|\(at\))\s*[\w-]+\s*(?:\[dot\]|\(dot\)|\.)\s*[\w.]+/gi, ' ')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' '));
  const trimmed = stripped.replace(/\s+/g, ' ').trim().slice(0, max).replace(/[\ud800-\udbff]$/, '');
  if (!trimmed || looksLikeEmail(trimmed) || looksLikePhone(trimmed)) return '';
  return trimmed;
}

/** href safe to store: mailto/tel collapse to the scheme, query dropped for
 *  same-site paths except utm params are captured separately. */
export function sanitizeHref(href) {
  if (typeof href !== 'string' || !href) return '';
  // In-page anchors (#work, case-study TOC): store the fragment itself.
  // Resolving it against the site origin would store '/' and make every
  // section jump look like a home-page click in the dashboard.
  if (href.startsWith('#')) {
    const frag = stripPhones(normalizeDigits(href).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ''));
    return frag.replace(/[^\p{L}\p{N}\-_:.#]/gu, '').slice(0, 100);
  }
  if (/^mailto:/i.test(href.trim())) return 'mailto:';
  if (/^tel:/i.test(href.trim())) return 'tel:';
  try {
    const url = new URL(href, 'https://moatazz.site');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    // wa.me/<phone> and api.whatsapp.com/send?phone= embed the number.
    if (url.hostname === 'wa.me' || url.hostname.endsWith('.wa.me') || url.hostname === 'whatsapp.com' || url.hostname.endsWith('.whatsapp.com')) return url.origin;
    if (url.hostname === 'moatazz.site' || url.hostname === 'www.moatazz.site') {
      // Strip email/phone-shaped segments, mirroring the server's
      // cleanUrlPath; the raw pathname used to carry them through.
      return stripPhones(normalizeDigits(url.pathname)
        .replace(/[\w.+-]+@[^/\s]*/g, ''))
        .replace(/[\s<>"'`\\]/g, '').slice(0, 300);
    }
    // External hrefs/referrers are origin-only (mirrors track.mjs
    // cleanHref): the path identifies a person/account, the site is
    // all the dashboard needs.
    return url.origin;
  } catch {
    return '';
  }
}

// --- JS error reporting (#141) -------------------------------------------
// Caps keep the whole meta object inside the endpoint's 1000-byte jsonb
// budget (message + stack + source + ids), so the server shrink loop
// does not have to halve the stack on ordinary reports.
export const MAX_ERROR_MESSAGE_CHARS = 160;
export const MAX_ERROR_STACK_CHARS = 520;
export const MAX_ERROR_SOURCE_CHARS = 120;

/**
 * Error message/stack safe to store. Unlike cleanText this preserves
 * stack line breaks and Firefox's fn@file:line frames, so it cannot
 * reuse cleanText's whitespace collapse or blanket @-token removal.
 * Strips: URL query/hash (tokens ride there), secret-shaped
 * key=value pairs, bearer/JWT tokens, emails, phone numbers (via
 * stripPhones, which protects UUIDs). Mirrored by cleanErrorText in
 * netlify/functions/track.mjs — keep the two in step. Pure.
 */
export function sanitizeErrorText(value, max = MAX_ERROR_MESSAGE_CHARS, multiline = false) {
  if (typeof value !== 'string' || !value) return '';
  let text = normalizeDigits(value.slice(0, 4000))
    // Query strings/fragments on absolute and root-relative URLs.
    .replace(/(https?:\/\/[^\s'")\]]+?)[?#][^\s'")\]]*/gi, '$1')
    .replace(/(^|[\s('"])(\/[A-Za-z0-9._~%/-]*)\?[^\s'")\]]*/g, '$1$2')
    // Secret-shaped assignments and credentials, before email/phone
    // stripping so a token containing @ or digits is already gone.
    .replace(/\b(token|secret|password|passwd|api[_-]?key|auth|authorization|cookie|session)\b(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, '[redacted]')
    .replace(/[\w.+-]+\s*(?:\[at\]|\(at\))\s*[\w-]+\s*(?:\[dot\]|\(dot\)|\.)\s*[\w.]+/gi, ' ')
    // Email, but not a Firefox stack frame (fn@file.js:10:5): the
    // :line:col after the "TLD" is what tells them apart.
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+(?![\w.]|\s*:\d)/g, ' ');
  text = stripPhones(text).replace(/[<>"'`\\]/g, ' ');
  if (multiline) {
    text = text.split(/\r\n|\r|\n/)
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 12)
      .join('\n');
  } else {
    text = text.replace(/\s+/g, ' ').trim();
  }
  text = text.slice(0, max).trim().replace(/[\ud800-\udbff]$/, '');
  // Pure email/phone only: a stack legitimately contains @ (Firefox
  // frames) and long digit runs (line:col), so looksLikeEmail's
  // any-@ check would drop every Firefox stack.
  if (!text || /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(text) || looksLikePhone(text)) return '';
  return text;
}

/**
 * Script URL safe to store: origin + path for http(s) (the file is
 * the point, unlike referrers), path only for same-site relative
 * URLs, bare scheme for blob:/data:/extension sources. Query/hash
 * never survive. Mirrored by cleanErrorSource in track.mjs. Pure.
 */
export function sanitizeErrorSource(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const raw = value.trim().slice(0, 2000);
  try {
    const url = new URL(raw, 'https://moatazz.site');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return url.protocol;
    const path = stripPhones(normalizeDigits(url.pathname)
      .replace(/[\w.+-]+@[^/\s]*/g, ''))
      .replace(/[\s<>"'`\\]/g, '');
    const isOwn = url.hostname === 'moatazz.site' || url.hostname === 'www.moatazz.site';
    return `${isOwn ? '' : url.origin}${path}`.slice(0, MAX_ERROR_SOURCE_CHARS)
      .replace(/[\ud800-\udbff]$/, '');
  } catch {
    return '';
  }
}

/**
 * Client error rate gate. allow(signature, now) records and returns
 * true only when the report may go out: same signature at most once
 * per dedupe window, at most maxPerWindow reports per rolling
 * window, at most maxTotal per page load. Pure apart from its own
 * state; `now` is injectable for tests.
 */
export function createErrorRateGate({
  windowMs = 60_000, maxPerWindow = 5, maxTotal = 20, dedupeMs = 60_000,
} = {}) {
  const timestamps = [];
  const lastBySignature = new Map();
  let total = 0;
  return {
    allow(signature, now = Date.now()) {
      if (total >= maxTotal) return false;
      const last = lastBySignature.get(signature);
      if (last != null && now - last < dedupeMs) return false;
      while (timestamps.length && timestamps[0] <= now - windowMs) timestamps.shift();
      if (timestamps.length >= maxPerWindow) return false;
      timestamps.push(now);
      lastBySignature.set(signature, now);
      // Bound the signature map on a long-lived SPA session.
      if (lastBySignature.size > 100) {
        for (const [key, at] of lastBySignature) {
          if (now - at >= dedupeMs) lastBySignature.delete(key);
        }
      }
      total += 1;
      return true;
    },
    snapshot: () => ({ total, inWindow: timestamps.length }),
  };
}

/** Report fields from an unhandledrejection reason. Arbitrary objects
 *  are never serialised (they can carry form values/PII); only a
 *  string message/name is taken. Pure. */
export function errorReportFromReason(reason) {
  if (reason instanceof Error) {
    return { message: reason.message || reason.name || '', stack: reason.stack || '' };
  }
  if (typeof reason === 'string') return { message: reason, stack: '' };
  if (reason && typeof reason === 'object') {
    const message = typeof reason.message === 'string' ? reason.message : '';
    const stack = typeof reason.stack === 'string' ? reason.stack : '';
    if (message || stack) return { message, stack };
  }
  return { message: `Unhandled rejection (${reason === null ? 'null' : typeof reason})`, stack: '' };
}

export function parseUtm(search = '') {
  const utm = {};
  try {
    const params = new URLSearchParams(search);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
      // UTM tags are identifiers, not prose: cleanText's phone
      // stripping mangled dated tags (live-verify-20261212 became
      // live-verify-). Strip emails/markup only, keep digits/dashes.
      const value = stripPhones(String(params.get(key) || '')
        .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
        .replace(/[^\s@]+@[^\s@]*/g, ' '))
        .replace(/[<>"'`\\]/g, '')
        .replace(/\s+/g, ' ').trim().slice(0, 100);
      if (value) utm[key] = value;
    }
  } catch {
    // Malformed query string: no utm data.
  }
  return utm;
}

const BROWSER_RULES = [
  // In-app webviews first: their UAs also contain Chrome/Safari tokens.
  [/FBAN|FBAV|FB_IAB|FBIOS/i, 'Facebook (in-app)'],
  [/Instagram/i, 'Instagram (in-app)'],
  [/WhatsApp/i, 'WhatsApp (in-app)'],
  [/Telegram/i, 'Telegram (in-app)'],
  [/TikTok|musical_ly|BytedanceWebview|\btrill_/i, 'TikTok (in-app)'],
  [/LinkedInApp/i, 'LinkedIn (in-app)'],
  [/Twitter for (iPhone|iPad|Android)/i, 'X (in-app)'],
  [/Snapchat\//i, 'Snapchat (in-app)'],
  [/Pinterest/i, 'Pinterest (in-app)'],
  [/Reddit\//i, 'Reddit (in-app)'],
  [/Discord\//i, 'Discord (in-app)'],
  [/ChatGPT\//i, 'ChatGPT (in-app)'],
  [/Perplexity\//i, 'Perplexity (in-app)'],
  [/\bGSA\//i, 'Google app (in-app)'],
  [/Teams\//i, 'Teams (in-app)'],
  [/Slack\//i, 'Slack (in-app)'],
  // Chromium-based browsers that embed Chrome/ in their UA.
  [/SamsungBrowser/i, 'Samsung Internet'],
  [/Ecosia\//i, 'Ecosia'],
  [/Orion\//i, 'Orion'],
  [/Comet\//i, 'Comet'],
  [/\bDia\//i, 'Dia'],
  [/VivoBrowser/i, 'Vivo Browser'],
  [/HeyTapBrowser/i, 'HeyTap Browser'],
  [/DuckDuckGo|Ddg\//i, 'DuckDuckGo'],
  [/YaBrowser|Yandex/i, 'Yandex'],
  [/Vivaldi/i, 'Vivaldi'],
  [/\bArc\//i, 'Arc'],
  [/Brave\//i, 'Brave'],
  [/TorBrowser/i, 'Tor'],
  [/OPR\/[^)]*GX|Opera GX/i, 'Opera GX'],
  [/Opera Mini|OPiOS/i, 'Opera Mini'],
  [/UCBrowser|UCWEB/i, 'UC Browser'],
  [/MiuiBrowser|MiBrowser|XiaoMi/i, 'Mi Browser'],
  [/HuaweiBrowser/i, 'Huawei Browser'],
  [/QQBrowser/i, 'QQ Browser'],
  [/Whale\//i, 'Naver Whale'],
  [/Silk\//i, 'Amazon Silk'],
  [/EdgA\/|EdgiOS\/|Edg\/|Edge\//i, 'Edge'],
  [/OPR\/|Opera|OPT\//i, 'Opera'],
  [/FxiOS|Firefox\//i, 'Firefox'],
  [/Chromium\//i, 'Chromium'],
  [/CriOS|Chrome\//i, 'Chrome'],
  [/Safari\//i, 'Safari'],
];

/** Browser name from a user-agent string. Order matters (see rules). */
export function browserFromUserAgent(userAgent = '') {
  const ua = String(userAgent || '');
  for (const [pattern, name] of BROWSER_RULES) {
    if (pattern.test(ua)) return name;
  }
  return 'Other';
}

export function deviceInfo(userAgent = '', screenWidth = 0, hints = {}) {
  const ua = String(userAgent);
  const type = /smart-tv|smarttv|hbbtv/i.test(ua)
    ? 'tv'
    : /ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))
      ? 'tablet'
      : /mobi|android|iphone/i.test(ua)
        ? 'mobile'
        : 'desktop';
  // Brave hides behind a Chrome UA; navigator.brave is its client-side
  // tell (passed in as a hint so this stays pure/testable).
  const browser = hints?.brave ? 'Brave' : browserFromUserAgent(ua);
  const os = /\bCrOS\b/i.test(ua)
    ? 'ChromeOS'
    : /kaios/i.test(ua)
      ? 'KaiOS'
      : /harmonyos/i.test(ua)
        ? 'HarmonyOS'
        : /tizen/i.test(ua)
          ? 'Tizen'
          : /playstation/i.test(ua)
            ? 'PlayStation'
            : /windows/i.test(ua)
              ? 'Windows'
              : /android/i.test(ua)
                ? 'Android'
                : /iphone|ipad|\bios\b/i.test(ua)
                  ? 'iOS'
                  : /mac os/i.test(ua)
                    ? 'macOS'
                    : /linux/i.test(ua)
                      ? 'Linux'
                      : 'Other';
  return { type, browser, os, screen: Math.min(10000, Math.max(0, Math.round(Number(screenWidth) || 0))) };
}

/**
 * Scroll progress as a percentage of the scrollable distance: 0 at the
 * top, 100 at the very bottom. A page that fits the viewport (nothing
 * to scroll) is 0 (no depth reached, #147); a missing/zero document height
 * is 0 rather than a guess.
 */
export function scrollPercent(scrollY, viewportHeight, documentHeight) {
  const doc = Number(documentHeight) || 0;
  if (doc <= 0) return 0;
  const scrollable = doc - (Number(viewportHeight) || 0);
  if (scrollable <= 0) return 0; // fits viewport: no scroll depth was reached
  const pct = ((Number(scrollY) || 0) / scrollable) * 100;
  return Math.min(100, Math.max(0, pct));
}

/** Milestones reached at `pct` that have not fired yet (Set or array). */
export function crossedMilestones(pct, fired) {
  const already = fired instanceof Set ? fired : new Set(fired || []);
  return SCROLL_MILESTONES.filter((threshold) => pct >= threshold && !already.has(threshold));
}

/** Visible engagement for one segment, capped at an hour. Pure. */
export function visibleEngagementMs(accumulatedMs, visibleSince, now) {
  const base = Math.max(0, Number(accumulatedMs) || 0);
  const live = visibleSince == null ? 0 : Math.max(0, (Number(now) || 0) - visibleSince);
  return Math.min(MAX_ENGAGEMENT_MS, Math.round(base + live));
}

/**
 * Push onto the bounded pending queue. When full, the oldest
 * non-page-view is evicted first so an early page view survives a burst
 * of clicks; if everything queued is a page view, the oldest goes.
 * Pure apart from mutating `queue`; returns it.
 */
export function enqueuePendingEvent(queue, event, cap = MAX_PENDING_EVENTS) {
  if (queue.length >= cap) {
    const evict = queue.findIndex((item) => item?.event_type !== 'page_view');
    queue.splice(evict === -1 ? 0 : evict, 1);
  }
  queue.push(event);
  return queue;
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
      // Two tabs first-visiting together: adopt the stored winner so
      // both tabs converge on one id instead of diverging.
      value = storage?.getItem(key) || value;
    }
    return String(value).slice(0, 64);
  } catch {
    return randomId().slice(0, 64);
  }
}

let mode = 'idle'; // idle | pending | active | disabled
let queue = []; // materialised, unsent (active only)
let pendingQueue = []; // descriptors captured before the gate passed
let pendingSentryQueue = []; // sanitised Sentry payloads held before activation
let identity = null;
let newVisitorFlagPending = false;
let newVisitorFlagInQueue = false; // flagged view queued but not yet flushed
let isExcludedPathFn = null;
let listenersInstalled = false;
let flushTimer = null;
let scrollScheduled = false;
// Per-page-view scroll/engagement state; suspendedPage remembers only
// the route across a disable so re-enabling can resume timing for it.
let pageState = null;
let suspendedPage = null;
const errorRateGate = createErrorRateGate();

function getIdentity() {
  if (!identity) {
    let isNewVisitor = false;
    try { isNewVisitor = !window.localStorage?.getItem(VISITOR_KEY); } catch { isNewVisitor = false; }
    identity = {
      visitor_id: storedId('localStorage', VISITOR_KEY),
      session_id: currentSessionId(),
    };
    // Only the first materialised page view carries the flag; the
    // dashboard counts distinct visitors either way.
    newVisitorFlagPending = isNewVisitor;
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
    const lastSeen = Math.min(now, Number(storage?.getItem(SESSION_SEEN_KEY)) || 0);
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

function rotateSessionIfIdle(id) {
  // Keep the session alive while active; rotate after an idle gap even
  // within one long-lived tab.
  try {
    const storage = window.localStorage;
    const now = Date.now();
    const lastSeen = Math.min(now, Number(storage?.getItem(SESSION_SEEN_KEY)) || 0);
    const storedSession = storage?.getItem(SESSION_KEY);
    const storedVisitor = storage?.getItem(VISITOR_KEY);
    if (storedVisitor && storedVisitor !== id.visitor_id) id.visitor_id = String(storedVisitor).slice(0, 64);
    if (!storedSession && lastSeen && now - lastSeen <= SESSION_IDLE_MS) {
      storage?.setItem(SESSION_KEY, id.session_id);
      storage?.setItem(SESSION_SEEN_KEY, String(now));
    } else if (now - lastSeen > SESSION_IDLE_MS) {
      id.session_id = currentSessionId();
    } else if (storedSession && storedSession !== id.session_id) {
      // Another tab rotated the shared session; adopt it instead of
      // diverging into a second concurrent session for one visitor.
      id.session_id = String(storedSession).slice(0, 64);
      storage?.setItem(SESSION_SEEN_KEY, String(now));
    } else {
      storage?.setItem(SESSION_SEEN_KEY, String(now));
    }
  } catch { /* silent */ }
}

/**
 * Context snapshot for one event, captured when the event happens (a
 * pending event flushed after an SPA navigation still belongs to the
 * page it happened on). Deliberately touches no storage: identity is
 * only added when the event is materialised in active mode.
 */
function snapshotContext(pathInput) {
  const raw = String(pathInput || window.location?.pathname || '/');
  // Query strings can carry tokens/emails and fragment top-pages;
  // utm params are captured separately.
  // Trailing slash is the same page (/projects/ == /projects): normalise
  // so top-pages does not split one page into two rows.
  const path = (raw.split(/[?#]/)[0].slice(0, 300) || '/').replace(/(.)\/+$/, '$1');
  const query = raw.includes('?')
    ? raw.slice(raw.indexOf('?')).split('#')[0]
    : (path.replace(/\/$/, '') === (window.location?.pathname || '/').replace(/\/$/, '') ? (window.location?.search || '') : '');
  return {
    path,
    lang: /^\/ar(\/|$)/i.test(path) ? 'ar' : 'en',
    referrer: sanitizeHref(typeof document !== 'undefined' ? document.referrer || '' : ''),
    utm: parseUtm(query),
    device: deviceInfo(
      typeof navigator !== 'undefined' ? navigator.userAgent : '',
      window.screen?.width,
      { brave: typeof navigator !== 'undefined' && Boolean(navigator.brave) },
    ),
  };
}

function materialize(descriptor) {
  const id = getIdentity();
  rotateSessionIfIdle(id);
  const event = { ...id, ...descriptor, meta: { ...descriptor.meta, event_id: descriptor.meta?.event_id || randomId() } };
  if (newVisitorFlagPending) { // first event of any kind carries it
    event.meta = { ...event.meta, is_new_visitor: 1 };
    newVisitorFlagPending = false;
    newVisitorFlagInQueue = true;
  }
  return event;
}

let flushFailures = 0;
let collectorGeneration = 0;
let inFlightBatches = [];
function flushBatch(batch) {
  const generation = collectorGeneration;
  const body = JSON.stringify(batch);
  inFlightBatches.push(batch);
  const done = () => { inFlightBatches = inFlightBatches.filter((b) => b !== batch); };
  const requeue = () => {
    flushFailures += 1;
    if (mode === 'active' && generation === collectorGeneration && flushFailures <= 5) {
      queue = [...batch, ...queue].sort((a,b)=>(a.meta?.client_ts||0)-(b.meta?.client_ts||0)).slice(0, MAX_QUEUE);
      if (flushTimer) { window.clearTimeout?.(flushTimer); flushTimer = null; }
      flushTimer = window.setTimeout(() => { flushTimer = null; flushCollector(); },
        Math.min(30000, 1500 * 2 ** flushFailures));
    }
  };
  const beacon = () => {
    // Last resort only: sendBeacon reports queueing, not delivery, so
    // a 503 from track used to look like success and the batch was
    // lost instead of requeued. fetch+keepalive is primary because it
    // survives pagehide AND surfaces the response status.
    try {
      if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
        return navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }));
      }
    } catch { /* fall through */ }
    return false;
  };
  try {
    if (typeof fetch !== 'function') {
      if (beacon()) flushFailures = 0; else requeue();
      done();
      return;
    }
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      // keepalive bodies are capped (~64KB); an oversized batch sent
      // with keepalive rejects outright, so only small batches use it.
      keepalive: body.length <= 60000,
    }).then((res) => {
      done();
      if (res.status >= 400 && res.status < 500) return; // poison batch: drop
      if (!res.ok) { requeue(); return; } // 5xx: server asked to retry later
      flushFailures = 0;
    }).catch(() => {
      done();
      // Network-level failure (offline, unload race): one beacon
      // attempt before requeueing. If the fetch actually landed, the
      // duplicate carries the same event_ids and aggregation dedupes.
      if (beacon()) { flushFailures = 0; return; }
      requeue();
    });
  } catch {
    done();
    if (!beacon()) requeue();
  }
}

/** Send every queued batch now (active mode only). Returns events sent. */
export function flushCollector() {
  if (mode !== 'active' || !queue.length || typeof window === 'undefined') return 0;
  if (flushTimer) { window.clearTimeout?.(flushTimer); flushTimer = null; }
  // Drain every queued batch: pagehide may be the last chance to send.
  let sent = 0;
  while (queue.length) {
    const batch = queue.splice(0, MAX_BATCH);
    flushBatch(batch);
    sent += batch.length;
  }
  newVisitorFlagInQueue = false;
  return sent;
}

function scheduleFlush() {
  if (flushTimer || typeof window === 'undefined') return;
  // Clicks otherwise sit queued until hide/pagehide, so the dashboard
  // feed lags a whole visit behind. One short debounce keeps it live
  // without a request per click.
  flushTimer = window.setTimeout(() => { flushTimer = null; flushCollector(); }, 1500);
}

function enqueue(event) {
  queue.push(event);
  if (queue.length > MAX_QUEUE) {
    const evicted = queue.splice(0, queue.length - MAX_QUEUE);
    // The flagged first view was evicted unsent: the visitor is still
    // new, so the next page view must carry the flag instead.
    if (evicted.some((item) => item.meta?.is_new_visitor)) {
      newVisitorFlagPending = true;
      newVisitorFlagInQueue = false;
    }
  }
  if (queue.length >= MAX_BATCH) flushCollector();
  else scheduleFlush();
}

/** Record one descriptor according to the current mode. */
function record(descriptor) {
  if (mode === 'disabled') return false;
  if (internalTrafficNow()) return false;
  // Client event time: rows in one batch share a single server
  // created_at (one insert transaction), so without this the dashboard
  // cannot order a fast journey (home -> projects -> project inside one
  // 1.5s batch) and exit pages/journeys come out scrambled.
  if (descriptor.meta?.client_ts == null) {
    descriptor = { ...descriptor, meta: { ...descriptor.meta, client_ts: Date.now() } };
  }
  if (mode === 'active') {
    enqueue(materialize(descriptor));
    return true;
  }
  // idle/pending: in memory only, nothing sent, no identity written.
  enqueuePendingEvent(pendingQueue, descriptor);
  return true;
}

function isVisible() {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

function currentRouteKey() {
  return `${window.location?.pathname || '/'}${window.location?.search || ''}`;
}

function updateScroll(emitMilestones = true) {
  if (!pageState || mode === 'disabled' || typeof window === 'undefined') return;
  const pathname = window.location?.pathname || '/';
  // An SPA navigation whose collectPageView effect has not run yet:
  // scroll on the new page must not be attributed to the old one.
  if (pageState.path !== pathname) return;
  if (isExcludedPathFn?.(pathname)) return;
  const doc = typeof document !== 'undefined' ? document : null;
  const pct = scrollPercent(
    window.scrollY ?? window.pageYOffset ?? 0,
    window.innerHeight || doc?.documentElement?.clientHeight || 0,
    Math.max(doc?.documentElement?.scrollHeight || 0, doc?.body?.scrollHeight || 0),
  );
  if (pct > pageState.maxScrollPct) pageState.maxScrollPct = pct;
  if (!emitMilestones) return;
  pageState.resumed = false;
  for (const threshold of crossedMilestones(pct, pageState.firedMilestones)) {
    pageState.firedMilestones.add(threshold);
    record({
      ...pageState.context,
      event_type: 'custom',
      event_name: 'scroll_depth',
      meta: { scroll_pct: threshold, view_id: pageState.viewId },
    });
  }
}

function beginPage(routeKey, path, viewId) {
  pageState = {
    routeKey,
    path,
    // One id per page-view instance: revisiting / in one session is a
    // second view, and engagement/scroll samples must not merge the two.
    viewId: viewId || randomId(),
    context: snapshotContext(routeKey),
    maxScrollPct: 0,
    firedMilestones: new Set(),
    accumulatedMs: 0,
    visibleSince: isVisible() ? Date.now() : null,
    lastEmittedScrollPct: -1,
    resumed: false,
  };
  // Restored/short pages: record the depth already seen as the max,
  // but milestones only fire on an actual scroll/resize — the final
  // page_engagement carries the max either way, so a short page does
  // not emit four milestone events on load.
  updateScroll(false);
}

/**
 * Emit one page_engagement segment for the current page view and reset
 * the segment clock. Segments sum to total visible time; a segment
 * with no new visible time and no new scroll depth (e.g. pagehide
 * right after tab-hide) is suppressed instead of double-counting.
 */
function emitEngagement(pause = false) {
  if (!pageState || mode === 'disabled') return false;
  const now = Date.now();
  const engagementMs = visibleEngagementMs(pageState.accumulatedMs, pageState.visibleSince, now);
  const scrollPct = Math.round(Math.min(100, Math.max(0, pageState.maxScrollPct)));
  pageState.accumulatedMs = 0;
  // pagehide pauses even though visibilityState may still read
  // 'visible': a back/forward-cache restore must not count frozen time.
  pageState.visibleSince = !pause && isVisible() ? now : null;
  if (engagementMs === 0 && scrollPct === pageState.lastEmittedScrollPct) return false;
  pageState.lastEmittedScrollPct = scrollPct;
  pageState.resumed = false;
  return record({
    ...pageState.context,
    event_type: 'custom',
    event_name: 'page_engagement',
    meta: { engagement_ms: engagementMs, scroll_pct: scrollPct, view_id: pageState.viewId },
  });
}

/**
 * Finish the current page view's engagement (e.g. navigating into an
 * excluded admin/login route, where no collectPageView follows) and
 * flush what is queued. Returns whether a segment was emitted.
 */
export function endPageEngagement() {
  if (!pageState) return false;
  const emitted = emitEngagement();
  pageState = null;
  if (mode === 'active') flushCollector();
  return emitted;
}

/**
 * Record one page view and (re)start scroll/engagement tracking for
 * it, emitting the previous page's engagement segment first. Before
 * the gate passes the view is queued pending; while disabled it is a
 * no-op. A duplicate call for the route already being tracked is a
 * no-op, so settings effect re-runs cannot double-count.
 * Caller enforces the readiness gate; excluded paths are dropped here too
 * once prepare/start has supplied the predicate.
 */
export function collectPageView(path, title) {
  if (typeof window === 'undefined' || mode === 'disabled') return false;
  try {
    const routeKey = String(path || currentRouteKey());
    const pathname = routeKey.split(/[?#]/)[0] || '/';
    if (isExcludedPathFn?.(pathname)) return false;
    if (pageState?.routeKey === routeKey && !pageState.resumed) return false;
    if (pageState && pageState.routeKey !== routeKey) emitEngagement();
    // Same route re-collected after a disable/re-enable cycle with an
    // intervening navigation: the resumed segment is artificial (it
    // started when the gate re-opened, in this same effect), so it is
    // discarded rather than emitted as a zero-length sample.
    beginPage(routeKey, pathname);
    return record({
      ...pageState.context,
      event_type: 'page_view',
      event_name: 'page_view',
      // Caller passes the route's title: document.title still holds the
      // previous page's title when the SPA effect runs.
      meta: {
        view_id: pageState.viewId,
        title: cleanText(
          title || (typeof document !== 'undefined' ? document.title : ''),
          120,
        ),
      },
    });
  } catch {
    return false; // Silent: analytics must never break the page.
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
    // Gallery thumbnails are buttons wrapping an <img>: innerText is
    // empty, the alt text is the label a human would recognise.
    text: cleanText(
      el.innerText || el.value || el.getAttribute('aria-label')
        || el.querySelector?.('img')?.alt || '',
      80,
    ),
    href: sanitizeHref(el.getAttribute('href') || ''),
    section: cleanText(section, 60),
  };
}

function installListeners() {
  if (listenersInstalled || typeof window === 'undefined' || typeof document === 'undefined') return;
  listenersInstalled = true;
  const onClick = (event) => {
    try {
      if (mode === 'disabled') return;
      // Middle-click arrives as auxclick (button 1), not click; right
      // click (button 2) is not a navigation and stays unrecorded.
      if (event.type === 'auxclick' ? event.button !== 1 : (event.button != null && event.button !== 0)) return;
      if (isExcludedPathFn?.(window.location.pathname)) return;
      const element = elementInfo(event.target);
      if (!element) return;
      record({
        ...snapshotContext(window.location.pathname),
        event_type: 'click',
        event_name: 'click',
        element,
        meta: {},
      });
    } catch {
      // Silent.
    }
  };
  // JS errors (#141). Setting the flag retires error-init.js's early
  // queue: from here this listener is the only capture path, so an
  // error is never queued raw AND reported. Resource-load errors
  // (img/script) do not bubble to window and are not JS errors; the
  // target guard keeps any that arrive out. collectClientError
  // applies the mode/exclusion/rate-limit gates.
  window.__portfolioErrorCollectorActive = true;
  window.addEventListener('error', (event) => {
    try {
      if (event.target && event.target !== window) return;
      collectClientError({
        kind: 'error',
        message: event.message || event.error?.message || '',
        stack: event.error?.stack || '',
        source: event.filename || '',
        line: event.lineno,
        col: event.colno,
      });
    } catch { /* silent */ }
  });
  window.addEventListener('unhandledrejection', (event) => {
    try {
      collectClientError({ kind: 'unhandledrejection', ...errorReportFromReason(event.reason) });
    } catch { /* silent */ }
  });
  document.addEventListener('click', onClick, { capture: true, passive: true });
  document.addEventListener('auxclick', onClick, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    try {
      if (mode === 'disabled') return;
      if (document.visibilityState === 'hidden') {
        emitEngagement();
        flushCollector();
      } else if (pageState && pageState.visibleSince == null
        && pageState.path === window.location.pathname) {
        pageState.visibleSince = Date.now();
        updateScroll(false);
      }
    } catch { /* silent */ }
  });
  window.addEventListener('pagehide', () => {
    try {
      if (mode === 'disabled') return;
      emitEngagement(true);
      flushCollector();
    } catch { /* silent */ }
  });
  window.addEventListener('pageshow', () => {
    // Back/forward-cache restore: pagehide already emitted a segment;
    // resume timing without re-counting the page view.
    try {
      if (mode === 'disabled' || !pageState) return;
      if (isVisible() && pageState.visibleSince == null
        && pageState.path === window.location.pathname) {
        pageState.visibleSince = Date.now();
        updateScroll(false);
      }
    } catch { /* silent */ }
  });
  const onScroll = () => {
    if (mode === 'disabled' || !pageState || scrollScheduled) return;
    if (typeof window.requestAnimationFrame === 'function') {
      scrollScheduled = true;
      window.requestAnimationFrame(() => {
        scrollScheduled = false;
        try { updateScroll(true); } catch { /* silent */ }
      });
    } else {
      try { updateScroll(true); } catch { /* silent */ }
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
}

/**
 * Arm capture before settings are known: listeners go on and
 * events queue in memory (pending), nothing is sent and no identity is
 * stored. Layout calls this on mount, then startCollector() if the
 * gate passes or dropPendingCollector() + setCollectorEnabled(false)
 * if it does not. No-op while disabled — preparing must never undo a
 * route changes. Returns the current mode.
 */
export function prepareCollector(isExcludedPath) {
  if (typeof window === 'undefined') return mode;
  if (isExcludedPath) isExcludedPathFn = isExcludedPath;
  if (mode === 'disabled') { clearEarlyErrors(); return mode; }
  if (mode === 'idle') mode = 'pending';
  installListeners();
  drainEarlyErrors(); // pre-load errors (#141) join the pending queue
  return mode;
}

/**
 * Activate collection (gate passed): flush the pending queue with
 * identity attached, resume engagement timing if this re-enables a
 * revoked session on the same route, and capture from now on. Safe to
 * call on every route change. Returns the current mode.
 */
export function startCollector(isExcludedPath) {
  if (typeof window === 'undefined') return mode;
  if (isExcludedPath) isExcludedPathFn = isExcludedPath;
  installListeners();
  const wasDisabled = mode === 'disabled';
  mode = 'active';
  if (wasDisabled && suspendedPage) {
    const routeKey = currentRouteKey();
    const pathname = routeKey.split(/[?#]/)[0] || '/';
    if (suspendedPage.routeKey === routeKey && !isExcludedPathFn?.(pathname)) {
      // Same view instance resumes: keep its view_id so pre/post-revoke
      // scroll milestones and engagement stay one sample, not two.
      beginPage(routeKey, pathname, suspendedPage.viewId);
      pageState.maxScrollPct = Math.max(pageState.maxScrollPct, suspendedPage.maxScrollPct || 0);
      pageState.firedMilestones = new Set(suspendedPage.firedMilestones || []);
      pageState.lastEmittedScrollPct = suspendedPage.lastEmittedScrollPct ?? -1;
      pageState.resumed = true;
    }
    suspendedPage = null;
  }
  drainEarlyErrors(); // in case start ran without prepare (#141)
  if (pendingQueue.length) {
    const pending = pendingQueue.splice(0, pendingQueue.length);
    for (const descriptor of pending) enqueue(materialize(descriptor));
    flushCollector();
  }
  if (pendingSentryQueue.length) {
    const pendingSentry = pendingSentryQueue.splice(0, pendingSentryQueue.length);
    for (const payload of pendingSentry) sendToSentry(payload);
  }
  return mode;
}

/**
 * Settings/route gate switch. Disabling drops both queues,
 * discards scroll/engagement accrued so far, and makes listeners and
 * collect* no-ops; the current route is remembered so re-enabling on
 * it resumes timing without a second page view. Enabling is exactly
 * startCollector(). Returns the current mode.
 */
export function setCollectorEnabled(enabled) {
  if (enabled) return startCollector();
  collectorGeneration += 1; // invalidate in-flight batches
  clearEarlyErrors(); // raw pre-load errors leave no trace after a gate closes
  pendingSentryQueue = [];
  if (mode === 'disabled') return mode;
  if (pageState) {
    const droppedMilestones = new Set(queue
      .filter((e) => e.event_name === 'scroll_depth' && e.meta?.view_id === pageState.viewId)
      .map((e) => e.meta.scroll_pct));
    suspendedPage = { routeKey: pageState.routeKey, path: pageState.path, viewId: pageState.viewId, maxScrollPct: pageState.maxScrollPct, firedMilestones: [...pageState.firedMilestones].filter((m) => !droppedMilestones.has(m)), lastEmittedScrollPct: pageState.lastEmittedScrollPct };
  }
  pageState = null;
  // A flagged first view dropped unsent when the gate closes must not turn
  // this visitor into a "returning" one: restore the flag.
  if (newVisitorFlagInQueue || queue.some((e) => e.meta?.is_new_visitor) || inFlightBatches.some((b) => b.some((e) => e.meta?.is_new_visitor))) {
    newVisitorFlagPending = true;
    newVisitorFlagInQueue = false;
  }
  queue = [];
  pendingQueue = [];
  pendingSentryQueue = [];
  if (flushTimer && typeof window !== 'undefined') {
    window.clearTimeout?.(flushTimer);
    flushTimer = null;
  }
  mode = 'disabled';
  return mode;
}

/** Stop collection entirely (see setCollectorEnabled(false)). */
export function stopCollector() {
  return setCollectorEnabled(false);
}

/**
 * Discard events captured before the gate passed (settings failed). In
 * pending/idle mode the in-progress page tracking goes with them, so
 * a later settings read starts the current page cleanly. Active events are
 * untouched. Returns how many pending events were dropped.
 */
export function dropPendingCollector() {
  const dropped = pendingQueue.length;
  pendingQueue = [];
  pendingSentryQueue = [];
  clearEarlyErrors();
  if (mode === 'pending' || mode === 'idle') {
    pageState = null;
    suspendedPage = null;
  }
  return dropped;
}

/** Current visitor/session ids, for joining a server-verified lead
 * row to this session's funnel. Empty unless the collector is active
 * (identity is only created after the analytics gate passes) and the
 * traffic is not internal/test (excluded browsers record nothing, so
 * their lead must not join — or create — a funnel session). */
export function analyticsIds() {
  if (typeof window === 'undefined' || mode !== 'active' || internalTrafficNow()) return {};
  try {
    const id = getIdentity();
    return { visitor_id: id.visitor_id, session_id: id.session_id };
  } catch {
    return {};
  }
}

/**
 * Record a named custom event (form_start, contact_click, ...).
 * Queued pending before the gate passes, dropped while disabled or on
 * an excluded path. Context params are allowlisted here and again by
 * the track endpoint; numeric scroll_pct/engagement_ms are clamped.
 */
export function collectCustomEvent(name, params = {}) {
  if (typeof window === 'undefined' || mode === 'disabled') return false;
  // KPI events are server-verified only (contact-submit writes
  // generate_lead after saving; /cv writes cv_download). The client
  // copy would be forgeable and double-count the server row, so it
  // never enters the own collector. GA still receives it via
  // trackEvent in analytics.js.
  if (name === 'generate_lead' || name === 'cv_download') return false;
  try {
    const pathname = window.location?.pathname || '/';
    if (isExcludedPathFn?.(pathname)) return false;
    // Allowlisted context params so dashboard can split contact/social/
    // project events by method/network/location like GA does.
    const meta = {};
    for (const key of ['method', 'language', 'network', 'location', 'link_type', 'field', 'outcome']) {
      const value = cleanText(String(params?.[key] ?? ''), 60);
      if (value) meta[key] = value;
    }
    // project_id is a uuid: cleanText's phone stripping would mangle
    // its digit/hyphen runs, so ids get an id-shaped cleaner instead.
    const projectId = String(params?.project_id ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
    if (projectId) meta.project_id = projectId;
    const fileName = stripPhones(String(params?.file_name ?? '')
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' '))
      .replace(/[^\p{L}\p{N} .()\-]/gu, '').trim().slice(0, 100);
    if (fileName) meta.file_name = fileName;
    if (Number.isFinite(params?.scroll_pct)) {
      meta.scroll_pct = Math.round(Math.min(100, Math.max(0, params.scroll_pct)));
    }
    if (Number.isFinite(params?.engagement_ms)) {
      meta.engagement_ms = Math.round(Math.min(MAX_ENGAGEMENT_MS, Math.max(0, params.engagement_ms)));
    }
    return record({
      ...snapshotContext(pathname),
      event_type: 'custom',
      event_name: cleanText(String(name || ''), 80) || 'custom',
      meta,
    });
  } catch {
    return false; // Silent: called from click handlers; never break navigation.
  }
}

// Known browser noise with no actionable signal: ResizeObserver loop
// warnings fire on healthy pages, and a bare cross-origin "Script
// error." carries no message, stack or source to act on.
const isNoiseError = (message, stack, source) => (
  /^ResizeObserver loop (limit exceeded|completed with undelivered notifications)/.test(message)
  || (/^Script error\.?$/.test(message) && !stack && !source)
);

/**
 * Record one JS error as a custom js_error event (#141). Goes through
 * the same record() path as page views/clicks, so settings gating is
 * identical: pending in memory before the gate passes, dropped while
 * disabled or on an excluded admin/login path (checked against the
 * path the error happened on, which the early queue preserves).
 * Sanitised + rate-limited here; track.mjs re-sanitises and applies
 * its own per-IP error limit. Returns whether it was recorded.
 */
export function collectClientError(input = {}) {
  if (typeof window === 'undefined' || mode === 'disabled') return false;
  try {
    const pathname = String(input.path || window.location?.pathname || '/').split(/[?#]/)[0] || '/';
    if (isExcludedPathFn?.(pathname)) return false;
    const kind = input.kind === 'unhandledrejection' ? 'unhandledrejection' : 'error';
    const stack = sanitizeErrorText(
      typeof input.stack === 'string' ? input.stack : '', MAX_ERROR_STACK_CHARS, true,
    );
    const source = sanitizeErrorSource(typeof input.source === 'string' ? input.source : '');
    let message = sanitizeErrorText(
      typeof input.message === 'string' ? input.message : '', MAX_ERROR_MESSAGE_CHARS,
    );
    if (isNoiseError(message, stack, source)) return false;
    if (!message && !stack) return false;
    if (!message) message = 'Unknown error';
    const line = Number.isFinite(input.line) && input.line > 0 ? Math.round(input.line) : 0;
    const col = Number.isFinite(input.col) && input.col > 0 ? Math.round(input.col) : 0;
    const signature = `${kind}|${message}|${source}|${line}`;
    if (!errorRateGate.allow(signature)) return false;
    const meta = { error_kind: kind, error_message: message };
    if (stack) meta.error_stack = stack;
    if (source) meta.error_source = source;
    if (line) meta.error_line = line;
    if (col) meta.error_col = col;
    // Early-queue errors keep their original time (bounded: a stale
    // or future timestamp from a tampered queue must not distort
    // ordering); record() stamps client_ts itself when absent.
    const ts = Number(input.ts);
    if (Number.isFinite(ts) && ts > 0 && ts <= Date.now() + 60_000) meta.client_ts = ts;
    const recorded = record({
      ...snapshotContext(pathname),
      event_type: 'custom',
      event_name: 'js_error',
      meta,
    });
    // Sentry mirror: send immediately when active, or hold in the bounded
    // pending queue until startCollector() activates or drop/disable clears it.
    const sentryPayload = { message, stack, source, line, col, kind, path: pathname };
    if (recorded && mode === 'active') {
      sendToSentry(sentryPayload);
    } else if (recorded && (mode === 'pending' || mode === 'idle')) {
      if (pendingSentryQueue.length >= MAX_PENDING_SENTRY_EVENTS) pendingSentryQueue.shift();
      pendingSentryQueue.push(sentryPayload);
    }
    return recorded;
  } catch {
    return false; // Silent: error reporting must never throw.
  }
}

/**
 * Drain public/error-init.js's in-memory queue of errors that fired
 * before this module loaded. Each entry re-enters through
 * collectClientError, so settings/exclusion/rate-limit rules apply
 * exactly as for live errors. The queue is always cleared, including
 * when the gate later fails (dropPendingCollector/setCollectorEnabled
 * clear it too, so early errors captured before settings load leave no trace).
 */
function drainEarlyErrors() {
  if (typeof window === 'undefined') return 0;
  const early = window.__portfolioEarlyErrors;
  if (!Array.isArray(early) || !early.length) return 0;
  window.__portfolioEarlyErrors = [];
  let recorded = 0;
  for (const entry of early.slice(0, 5)) {
    if (entry && typeof entry === 'object' && collectClientError(entry)) recorded += 1;
  }
  return recorded;
}

function clearEarlyErrors() {
  if (typeof window !== 'undefined') window.__portfolioEarlyErrors = [];
}

/** Diagnostics/tests: current mode and queue depths. */
export function collectorSnapshot() {
  return {
    mode,
    pending: pendingQueue.length,
    pendingSentry: pendingSentryQueue.length,
    queued: queue.length,
    pagePath: pageState?.path || null,
    maxScrollPct: pageState ? Math.round(pageState.maxScrollPct) : null,
  };
}
