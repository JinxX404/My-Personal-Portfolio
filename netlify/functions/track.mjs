// Analytics collector endpoint (issue #91, phase 1). The browser batches
// page views + clicks (+ JS error reports as custom js_error events,
// #141, re-sanitised and sub-rate-limited below) here; rows land in
// Supabase analytics_events
// (migration 015) for the admin dashboard. Inserts use
// SUPABASE_SERVICE_ROLE_KEY only (migration 025): anon INSERT on
// analytics_events is revoked, so direct PostgREST inserts with the
// public anon key cannot poison counts or fill the DB. Without the
// service key the collector gets 503 and retries (#147).
// Always answers 204 for well-formed batches (even when storage is not
// configured yet, e.g. before migration 015 is applied) so the collector
// never retries or surfaces errors to visitors. No personal data is
// stored: email/phone-looking values are stripped, mailto:/tel: hrefs
// collapse to the scheme, and no IP address is recorded. Coarse geo
// (country/region/city from Netlify's edge, never latitude/longitude or
// the raw IP) is merged into the device jsonb server-side, and a
// per-IP-hash in-memory rate limit silently drops floods with the same
// 204, so limits are never surfaced to (or probed by) clients.

import { readJson } from '../lib/readJson.mjs';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { isRequestOriginAllowed } from '../lib/originGuard.mjs';

const INSERT_PATH = '/rest/v1/analytics_events';
const MAX_EVENTS = 20;
const MAX_BODY_BYTES = 64 * 1024;
export const MAX_JSONB_BYTES = 950;
const EVENT_TYPES = new Set(['page_view', 'click', 'custom']);
// Custom-event allowlist. Anything else is dropped, never stored under
// a made-up name. KPI events are deliberately absent: generate_lead is
// written server-side by contact-submit after the message is saved,
// and cv_download by the /cv function (method cv_link) — a client
// asserting either through this endpoint is forgery, not a conversion.
export const CUSTOM_EVENT_ALLOWLIST = new Set([
  'form_start', 'form_field_interaction', 'form_submit_attempt',
  'form_validation_failed', 'form_submit_failed', 'rag_question',
  'contact_click', 'social_click', 'project_link_click',
  'scroll_depth', 'page_engagement', 'js_error',
]);
export const CLIENT_FORBIDDEN_KPI_EVENTS = new Set(['generate_lead', 'cv_download']);
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};
const PROTECTED_META_KEYS = new Set(['view_id', 'project_id', 'event_id']);
const META_SHED_ORDER = [
  'error_stack', 'error_source', 'error_message', 'title', 'file_name',
  'location', 'network', 'field', 'outcome', 'language', 'method',
  'link_type', 'error_col', 'error_line', 'error_kind', 'client_ts',
  'engagement_ms', 'scroll_pct', 'is_new_visitor',
];
const utf8Encoder = new TextEncoder();
const utf8Bytes = (value) => utf8Encoder.encode(String(value ?? '')).length;

/** Conservative estimate of PostgreSQL binary jsonb column size (AUD-032). */
export function estimateJsonbBytes(obj) {
  if (!obj || typeof obj !== 'object') return 8;
  let total = 8;
  for (const [key, value] of Object.entries(obj)) {
    total += 8 + utf8Bytes(key);
    if (typeof value === 'string') total += utf8Bytes(value);
    else if (typeof value === 'number') total += 16;
    else if (typeof value === 'boolean' || value === null) total += 4;
    else total += utf8Bytes(JSON.stringify(value));
  }
  return total;
}

function fitsJsonbBudget(obj) {
  return estimateJsonbBytes(obj) <= MAX_JSONB_BYTES
    && utf8Bytes(JSON.stringify(obj)) <= MAX_JSONB_BYTES;
}

function fitJsonbBudget(obj, field) {
  if (!obj || typeof obj !== 'object') return;
  const protectedKeys = field === 'meta' ? PROTECTED_META_KEYS : new Set();
  while (!fitsJsonbBudget(obj)) {
    const shrinkable = Object.entries(obj)
      .filter(([k, v]) => !protectedKeys.has(k) && typeof v === 'string' && v.length > 10)
      .sort((a, b) => utf8Bytes(b[1]) - utf8Bytes(a[1]));
    if (!shrinkable.length) break;
    const [key, value] = shrinkable[0];
    const nextLen = Math.max(10, Math.floor(value.length / 2));
    obj[key] = value.slice(0, nextLen).replace(/[\ud800-\udbff]$/, '');
  }
  if (fitsJsonbBudget(obj)) return;
  if (field === 'meta') {
    for (const key of META_SHED_ORDER) {
      if (fitsJsonbBudget(obj)) return;
      if (Object.prototype.hasOwnProperty.call(obj, key)) delete obj[key];
    }
  }
  const remaining = Object.entries(obj)
    .filter(([k]) => !protectedKeys.has(k))
    .sort((a, b) => (utf8Bytes(b[0]) + utf8Bytes(JSON.stringify(b[1]))) - (utf8Bytes(a[0]) + utf8Bytes(JSON.stringify(a[1]))));
  for (const [key] of remaining) {
    if (fitsJsonbBudget(obj)) return;
    delete obj[key];
  }
}

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') {
    return '';
  }
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

const looksLikeEmail = (value) => /@/.test(value);
const looksLikePhone = (value) => /^\+?[\d\s().-]{7,}$/.test(value);

// IDs are uuid-shaped: digits+hyphens can match the phone pattern in
// clean() and get blanked, silently undercounting visitors/sessions.
const normalizePii = (value) => {
  let out = String(value).replace(/\u0000/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
  for (let i = 0; i < 4; i += 1) {
    try { const decoded = decodeURIComponent(out); if (decoded === out) break; out = decoded; } catch { break; }
  }
  return out
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[\uff10-\uff19]/g, (d) => String(d.charCodeAt(0) - 0xff10))
    .replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[\u09e6-\u09ef]/g, (d) => String(d.charCodeAt(0) - 0x9e6))
    .replace(/[\u0e50-\u0e59]/g, (d) => String(d.charCodeAt(0) - 0xe50))
    .replace(/[\u00b9\u00b2\u00b3\u2070\u2074-\u2079]/g, (d) => '1230456789'['\u00b9\u00b2\u00b3\u2070\u2074\u2075\u2076\u2077\u2078\u2079'.indexOf(d)] || d)
    .replace(/[\u2022\u00b7\u30fb]/g, '-')
    .replace(/[\ufe6b\u24d0]/g, '@')
    .replace(/\uFF20/g, '@')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\u2010-\u2015]/g, '-');
};
const stripPhones = (value) => {
  const uuids = [];
  const protectedValue = normalizePii(value).replace(/[\uE000\uE001]/g, '').replace(
    /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g,
    (m) => { uuids.push(m); return `\uE000${uuids.length - 1}\uE001`; },
  );
  return protectedValue
  .replace(/\(?\+?\d[\d\s().\/_,|:\-]{7,}\d\)?/g, (m) => {
    const digits = m.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15 ? ' ' : m;
  })
    .replace(/\b\d{10,15}\b/g, ' ')
    .replace(/\uE000(\d+)\uE001/g, (_, i) => uuids[Number(i)] || '');
};
export function cleanId(value) {
  if (typeof value !== 'string') return '';
  const normalized = normalizePii(value).trim();
  if (/[@+\s]/.test(normalized)) return '';
  const digits = normalized.replace(/\D/g, '');
  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(normalized);
  if (!isUuid && digits.length >= 10) {
    // Phone-shaped ids must not slip through with a letter glued on
    // ("a201133789572", "2011-3378-9572-x", "tel201133789572" all
    // passed the old trailing-letter-only check and stored the number
    // as a visitor/session id). A 10+ digit run (separators between
    // digits ignored), or 10+ digits with only a few letters around
    // them, is a phone number, not an id. Real ids are UUIDs (above)
    // or base36 fallbacks whose digit runs are short.
    const digitRun = normalized.replace(/(\d)[.,|:_\/-]+(?=\d)/g, '$1');
    const letters = normalized.replace(/[^A-Za-z]/g, '').length;
    if (/\d{10,}/.test(digitRun) || letters <= 8) return '';
  }
  if (/^[\w-]+\.[a-z]{2,}$/i.test(normalized)) return '';
  return normalized.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

function clean(value, max) {
  if (typeof value !== 'string') return '';
  value = value.slice(0, 2000);
  const stripped = stripPhones(normalizePii(value)
    .replace(/[\w.+-]+\s*(?:\[at\]|\(at\))\s*[\w-]+\s*(?:\[dot\]|\(dot\)|\.)\s*[\w.]+/gi, ' ')
    .replace(/[<>"'`\\]/g, ' ')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
    .replace(/[^\s@]+@[^\s@]*/g, ' '));
  const trimmed = stripped.replace(/\s+/g, ' ').trim().slice(0, max).replace(/[\ud800-\udbff]$/, '');
  if (!trimmed || looksLikeEmail(trimmed) || looksLikePhone(trimmed)) return '';
  return trimmed;
}

/** URL path safe to store. NOT clean(): its phone stripping mangles
 * uuid project paths (/projects/<uuid> collapsed to /projects/ in the
 * dashboard, found by round-5 browser profiles). Only email-shaped
 * segments, whitespace and markup characters are removed. */
function cleanUrlPath(value, max = 300) {
  if (typeof value !== 'string') return '';
  value = value.slice(0, 2000);
  return stripPhones(normalizePii(value)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '')
    .replace(/[^/\s@]+@[^/\s]*/g, ''))
    .replace(/[\s<>"'`\\]/g, '')
    .slice(0, max).replace(/[\ud800-\udbff]$/, '');
}

export function cleanHref(value) {
  if (typeof value !== 'string' || !value) return '';
  value = value.slice(0, 2000);
  // In-page anchors keep their fragment (see collector sanitizeHref).
  if (value.startsWith('#')) {
    return stripPhones(normalizePii(value).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ''))
      .replace(/[^\p{L}\p{N}\-_:.#]/gu, '').slice(0, 100).replace(/[\ud800-\udbff]$/, '');
  }
  if (/^mailto:/i.test(value.trim())) return 'mailto:';
  if (/^tel:/i.test(value.trim())) return 'tel:';
  // Only http(s)/same-site paths survive; query+hash are dropped so
  // tokens/emails in URLs are never stored, and javascript:/data:
  // hrefs cannot reach the dashboard. wa.me/<phone> collapses to origin.
  try {
    const url = new URL(value, 'https://moatazz.site');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (
      url.hostname === 'wa.me' || url.hostname.endsWith('.wa.me') ||
      url.hostname === 'whatsapp.com' ||
      url.hostname.endsWith('.whatsapp.com')
    ) {
      return url.origin;
    }
    if (url.hostname === 'moatazz.site' || url.hostname === 'www.moatazz.site') {
      return cleanUrlPath(url.pathname, 300);
    }
    // External hrefs are origin-only, like referrers (#147): the path
    // identifies a person or account (linkedin.com/in/<name>,
    // t.me/<user>, a profile/repo slug) and the dashboard only needs
    // which site was clicked. Project demo/repo identity rides in
    // project_link_click meta instead.
    return url.origin;
  } catch {
    return '';
  }
}

/** External referrers are stored as origin only (#147): a profile path
 * can identify the referring person; the site is all classification needs. */
export function cleanReferrer(value) {
  const cleaned = cleanHref(value);
  if (!cleaned || cleaned.startsWith('/') || cleaned.startsWith('#')) return cleaned.startsWith('/') ? cleaned : '';
  try { return new URL(cleaned).origin; } catch { return ''; }
}

/**
 * JS error message/stack safe to store (#141). Mirrors
 * sanitizeErrorText in src/lib/collector.js — keep the two in step.
 * Preserves stack line breaks and Firefox fn@file:line frames (so
 * clean()'s whitespace collapse and blanket @-token removal cannot
 * be reused); strips URL query/hash, secret-shaped key=value pairs,
 * bearer/JWT tokens, emails and phone numbers. normalizePii also
 * percent-decodes, so encoded PII cannot slip past. Pure.
 */
export function cleanErrorText(value, max, multiline = false) {
  if (typeof value !== 'string' || !value) return '';
  let text = normalizePii(value.slice(0, 4000))
    .replace(/(https?:\/\/[^\s'")\]]+?)[?#][^\s'")\]]*/gi, '$1')
    .replace(/(^|[\s('"])(\/[A-Za-z0-9._~%/-]*)\?[^\s'")\]]*/g, '$1$2')
    .replace(/\b(token|secret|password|passwd|api[_-]?key|auth|authorization|cookie|session)\b(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, '[redacted]')
    .replace(/[\w.+-]+\s*(?:\[at\]|\(at\))\s*[\w-]+\s*(?:\[dot\]|\(dot\)|\.)\s*[\w.]+/gi, ' ')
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

/** Script URL safe to store (#141): origin + path, query/hash never.
 *  Mirrors sanitizeErrorSource in collector.js. Pure. */
export function cleanErrorSource(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const raw = value.trim().slice(0, 2000);
  try {
    const url = new URL(raw, 'https://moatazz.site');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return url.protocol;
    const path = cleanUrlPath(url.pathname, 300);
    const isOwn = url.hostname === 'moatazz.site' || url.hostname === 'www.moatazz.site';
    return `${isOwn ? '' : url.origin}${path}`.slice(0, 120)
      .replace(/[\ud800-\udbff]$/, '');
  } catch {
    return '';
  }
}

/**
 * Allowlisted jsonb fields. Numbers are only kept for keys declared
 * numeric (with a per-key cap, default 100000 — screen widths and the
 * like); a number under a text key is stringified and cleaned instead
 * of reaching the dashboard with the wrong type. Booleans under a
 * numeric key become 1/0 (is_new_visitor may arrive either way).
 */
function cleanJsonObject(value, allowedKeys, maxValue = 120, options = {}) {
  const numericKeys = new Set(options.numericKeys || []);
  const idKeys = new Set(options.idKeys || []);
  const numericCaps = options.numericCaps || {};
  const textCaps = options.textCaps || {};
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const key of allowedKeys) {
    const raw = value[key];
    if (numericKeys.has(key)) {
      const num = typeof raw === 'boolean' ? (raw ? 1 : 0) : raw;
      if (typeof num === 'number' && Number.isFinite(num)) {
        const cap = numericCaps[key] ?? 100000;
        out[key] = Math.min(cap, Math.max(0, Math.round(num)));
      }
    } else if (idKeys.has(key)) {
      // uuid-shaped ids: clean()'s phone stripping would mangle them.
      const id = cleanId(raw);
      if (id) out[key] = id;
    } else if (key.startsWith('utm_')) {
      // Campaign tags are identifiers: phone stripping mangled dated
      // tags (live-verify-20261212 -> live-verify-). Emails/markup only.
      const tag = typeof raw === 'string'
        ? stripPhones(normalizePii(raw.slice(0, 2000)).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
          .replace(/[^\s@]+@[^\s@]*/g, ' ').replace(/[<>"'`\\]/g, ''))
          .replace(/\s+/g, ' ').trim().slice(0, 100)
        : '';
      if (tag) out[key] = tag;
    } else if (key === 'file_name') {
      const name = typeof raw === 'string'
        ? stripPhones(normalizePii(raw.slice(0, 2000)).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' '))
          .replace(/[^\p{L}\p{N} .()\-]/gu, '').trim().slice(0, 100)
        : '';
      if (name) out[key] = name;
    } else if (key === 'error_message' || key === 'error_stack') {
      // #141: dedicated cleaner (stack lines / Firefox frames survive,
      // PII/secrets/URL queries do not). Caps match collector.js.
      const text = cleanErrorText(raw, key === 'error_stack' ? 520 : 160, key === 'error_stack');
      if (text) out[key] = text;
    } else if (key === 'error_source') {
      const source = cleanErrorSource(raw);
      if (source) out[key] = source;
    } else if (key === 'href') {
      const href = cleanHref(raw);
      if (href) out[key] = href;
    } else {
      const text = clean(typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : raw, textCaps[key] ?? maxValue);
      if (text) out[key] = text;
    }
  }
  return out;
}

// Mirrors collector.js browser detection (kept identical on purpose).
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

/** Device/browser/OS from a user-agent string (server-side rows, e.g.
/cv, where no client collector ran). Mirrors collector deviceInfo.
Brave cannot be told from Chrome server-side (same UA), so /cv rows
from Brave read as Chrome; client-collected rows detect it properly. */
export function deviceFromUserAgent(userAgent = '') {
  const ua = String(userAgent || '');
  return {
    type: /smart-tv|smarttv|hbbtv/i.test(ua) ? 'tv'
      : /ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua)) ? 'tablet'
        : /mobi|android|iphone/i.test(ua) ? 'mobile' : 'desktop',
    browser: browserFromUserAgent(ua),
    os: /\bCrOS\b/i.test(ua) ? 'ChromeOS'
      : /kaios/i.test(ua) ? 'KaiOS'
        : /harmonyos/i.test(ua) ? 'HarmonyOS'
          : /tizen/i.test(ua) ? 'Tizen'
            : /playstation/i.test(ua) ? 'PlayStation'
              : /windows/i.test(ua) ? 'Windows'
                : /android/i.test(ua) ? 'Android'
                  : /iphone|ipad|\bios\b/i.test(ua) ? 'iOS'
                    : /mac os/i.test(ua) ? 'macOS'
                      : /linux/i.test(ua) ? 'Linux' : 'Other',
  };
}

// --- Geo -----------------------------------------------------------------
// Netlify resolves geo at the edge: functions v2 get context.geo, and
// the same data rides the x-nf-geo header (base64-encoded JSON) for
// other runtimes. Shape: { country: { code, name }, subdivision:
// { code, name }, city, latitude, longitude, timezone }. Only the
// coarse fields are kept — latitude/longitude/timezone are dropped.

const GEO_KEYS = ['country', 'country_name', 'region', 'city'];

/** Clean raw geo fields (any source) into storable device fields. Pure. */
export function cleanGeoFields(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const country = typeof raw.country === 'string' ? raw.country.trim().toUpperCase() : '';
  if (/^[A-Z]{2}$/.test(country)) out.country = country;
  const countryName = clean(raw.country_name, 60);
  if (countryName) out.country_name = countryName;
  const region = clean(raw.region, 60);
  if (region) out.region = region;
  const city = clean(raw.city, 80);
  if (city) out.city = city;
  return out;
}

/** Flatten a Netlify geo object (nested or flat variants) to raw fields. */
function geoFieldsFromObject(geo) {
  if (!geo || typeof geo !== 'object') return {};
  const country = geo.country;
  const subdivision = geo.subdivision || geo.region;
  return {
    country:
      (country && typeof country === 'object' ? country.code : country) ||
      geo.country_code ||
      geo.countryCode ||
      '',
    country_name:
      (country && typeof country === 'object' ? country.name : '') ||
      geo.country_name ||
      geo.countryName ||
      '',
    region:
      (subdivision && typeof subdivision === 'object'
        ? subdivision.name || subdivision.code
        : subdivision) ||
      geo.region_name ||
      geo.region_code ||
      '',
    city: geo.city || '',
  };
}

function decodeGeoHeader(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 4096) return null;
  try {
    if (trimmed.startsWith('{')) return JSON.parse(trimmed);
    // Base64 (or base64url), possibly unpadded. Decode as UTF-8 so
    // city names like "São Paulo" survive.
    const base64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

/** Region subtag of the first accept-language range that carries one. */
function headerGet(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    try {
      return headers.get(name) || '';
    } catch {
      return '';
    }
  }
  if (typeof headers === 'object') {
    const value = headers[name] ?? headers[name.toLowerCase()];
    return typeof value === 'string' ? value : '';
  }
  return '';
}

/**
 * Coarse geo for one request. Accepts any mix of: a Headers-like or
 * plain-object headers, a Netlify context ({ geo, ip }), a request
 * ({ headers }), or a raw geo object. Priority per field: context.geo
 * over the x-nf-geo header; accept-language region only fills a
 * missing country. Returns {} when nothing is known. Pure.
 */
export function parseGeo(headers, context) {
  let headerSource = headers;
  let contextGeo = null;
  for (const arg of [headers, context]) {
    if (!arg || typeof arg !== 'object') continue;
    if (arg.geo && typeof arg.geo === 'object') contextGeo = arg.geo;
    if (arg.headers && typeof arg.headers === 'object') headerSource = arg.headers;
  }
  // A bare geo object passed directly (has country/city, no headers).
  if (!contextGeo && headers && typeof headers === 'object' && !headers.headers &&
      typeof headers.get !== 'function' && ('country' in headers || 'city' in headers)) {
    contextGeo = headers;
  }
  const fromHeader = geoFieldsFromObject(decodeGeoHeader(headerGet(headerSource, 'x-nf-geo')));
  const fromContext = geoFieldsFromObject(contextGeo);
  const merged = { ...fromHeader };
  for (const key of GEO_KEYS) {
    if (fromContext[key]) merged[key] = fromContext[key];
  }
  // Country is connection geo only (#147): an Accept-Language region is
  // the browser's language, not where the connection appears to come from.
  return cleanGeoFields(merged);
}

// --- Rate limiting -------------------------------------------------------
// In-memory sliding window per IP hash. Per-instance only (Netlify may
// run several), which still bounds a single-source flood; the batch /
// body caps and RLS constraints bound the rest. The IP itself is never
// stored or logged: the bucket key is a SHA-256 of IP + a random
// per-instance salt + the UTC day, so keys cannot be reversed to IPs
// (a known-salt hash of an IPv4 address would be brute-forceable) and
// rotate daily even on a long-lived instance.

const RATE_SALT = randomBytes(16).toString('hex');

/** Bucket key for a request: hashed client IP, never the IP itself. */
export function clientIpHash(headers, context, now = new Date()) {
  let headerSource = headers;
  let ip = '';
  for (const arg of [headers, context]) {
    if (!arg || typeof arg !== 'object') continue;
    if (typeof arg.ip === 'string' && arg.ip) ip = arg.ip;
    if (arg.headers && typeof arg.headers === 'object') headerSource = arg.headers;
  }
  if (!ip) ip = headerGet(headerSource, 'x-nf-client-connection-ip');
  if (!ip) {
    // Behind Netlify the first x-forwarded-for hop is the client;
    // only used when Netlify's own header/context IP is absent.
    ip = headerGet(headerSource, 'x-forwarded-for').split(',')[0].trim();
  }
  // No IP at all (local dev, odd proxies): bucket by user-agent +
  // language instead of one shared bucket that would throttle every
  // such visitor together. Weaker (rotatable), but only a fallback.
  const identity = ip || `${headerGet(headerSource, 'user-agent')}|${headerGet(headerSource, 'accept-language')}`;
  const day = now.toISOString().slice(0, 10);
  return createHash('sha256').update(`${RATE_SALT}|${day}|${identity}`).digest('hex').slice(0, 32);
}

/**
 * Sliding-window limiter factory. `check(key, eventCount)` counts one
 * request plus its events atomically; the handler uses the two phases
 * (allowRequest before body parsing, allowEvents once the batch size
 * is known) so floods are dropped before parsing. Rejected attempts
 * are not recorded, so a client recovers as soon as its accepted
 * traffic ages out. `now` is injectable for tests.
 */
export function createRateLimiter(options = {}) {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 120;
  const maxEvents = options.maxEvents ?? 600;
  const maxKeys = options.maxKeys ?? 10_000;
  const now = options.now || (() => Date.now());
  const buckets = new Map(); // key -> { requests: number[], events: [ts, count][] }
  let checksSinceSweep = 0;

  function pruneBucket(bucket, at) {
    const cutoff = at - windowMs;
    bucket.requests = bucket.requests.filter((ts) => ts > cutoff);
    bucket.events = bucket.events.filter(([ts]) => ts > cutoff);
    return bucket.requests.length === 0 && bucket.events.length === 0;
  }

  function prune(at = now()) {
    for (const [key, bucket] of buckets) {
      if (pruneBucket(bucket, at)) buckets.delete(key);
    }
    // Hard cap on memory: evict oldest-inserted buckets first.
    while (buckets.size > maxKeys) {
      buckets.delete(buckets.keys().next().value);
    }
  }

  function bucketFor(key, at) {
    let bucket = buckets.get(key);
    if (!bucket) {
      if (buckets.size >= maxKeys) prune(at);
      while (buckets.size >= maxKeys && buckets.size > 0) {
        buckets.delete(buckets.keys().next().value);
      }
      bucket = { requests: [], events: [] };
      buckets.set(key, bucket);
    } else {
      pruneBucket(bucket, at);
      buckets.delete(key); // LRU: active buckets are evicted last
      buckets.set(key, bucket);
    }
    checksSinceSweep += 1;
    if (checksSinceSweep >= 1000) {
      checksSinceSweep = 0;
      prune(at);
    }
    return bucket;
  }

  function allowRequest(key) {
    const at = now();
    const bucket = bucketFor(key, at);
    if (bucket.requests.length >= maxRequests) return false;
    bucket.requests.push(at);
    return true;
  }

  function allowEvents(key, eventCount) {
    const count = Math.max(0, Math.floor(eventCount) || 0);
    if (count === 0) return true;
    const at = now();
    const bucket = bucketFor(key, at);
    const used = bucket.events.reduce((sum, [, n]) => sum + n, 0);
    if (used + count > maxEvents) return false;
    bucket.events.push([at, count]);
    return true;
  }

  function check(key, eventCount = 1) {
    // Atomic: a batch rejected for events must not consume a request
    // slot either, or event floods would also burn the request budget.
    const count = Math.max(0, Math.floor(eventCount) || 0);
    const at = now();
    const bucket = bucketFor(key, at);
    const used = bucket.events.reduce((sum, [, n]) => sum + n, 0);
    if (bucket.requests.length >= maxRequests || used + count > maxEvents) return false;
    bucket.requests.push(at);
    if (count > 0) bucket.events.push([at, count]);
    return true;
  }

  return { check, allowRequest, allowEvents, prune, size: () => buckets.size };
}

const rateLimiter = createRateLimiter();
// JS errors (#141) get a much stricter sub-limit than general events
// (30/min per IP hash vs 600): a broken deploy or an error loop must
// not be able to fill analytics_events, and legitimate error volume
// from one visitor is a handful. Excess error rows are trimmed from
// the batch; page views/clicks in the same batch still land.
const errorRateLimiter = createRateLimiter({ maxRequests: Number.MAX_SAFE_INTEGER, maxEvents: 30 });

/**
 * Trim js_error rows to what the error limiter allows for `key`,
 * keeping every non-error row and the earliest allowed errors.
 * A rejected allowEvents records nothing, so probing down from the
 * full count finds the largest allowance that fits. Pure apart from
 * the limiter's state.
 */
export function trimErrorRows(rows, limiter, key) {
  const errorCount = rows.filter((r) => r.event_name === 'js_error').length;
  if (!errorCount) return rows;
  let allowed = 0;
  for (let n = errorCount; n > 0; n -= 1) {
    if (limiter.allowEvents(key, n)) { allowed = n; break; }
  }
  if (allowed >= errorCount) return rows;
  let kept = 0;
  return rows.filter((r) => r.event_name !== 'js_error' || (kept += 1) <= allowed);
}

/**
 * Known-bot user-agent check. CUBOT is a phone brand, not a bot: its
 * UA ("... CUBOT P80 ...") matched /bot/ and every CUBOT visitor was
 * silently dropped. Strip the brand token before matching; real bots
 * (Googlebot, bingbot, HeadlessChrome, ...) still match. Pure.
 */
export function isBotUserAgent(userAgent = '') {
  const ua = String(userAgent || '').replace(/cubot/gi, ' ');
  return /bot|crawler|spider|headless|prerender|lighthouse|pingdom|uptime/i.test(ua);
}

/**
 * Stable pseudonymous identity for one connection: HMAC-SHA256 of the
 * client IP (or UA+language when no IP is visible) under `secret`,
 * domain-separated by `domain`. Unlike clientIpHash this does NOT
 * rotate daily and does not depend on a per-instance salt, so the
 * same visitor keeps the same /cv identity across days and function
 * instances as long as the secret is unchanged. The IP itself is
 * never returned, stored or logged. Pure given the secret.
 */
export function stableIdentityHash(headers, context, secret, domain = 'cv-identity') {
  let headerSource = headers;
  let ip = '';
  for (const arg of [headers, context]) {
    if (!arg || typeof arg !== 'object') continue;
    if (typeof arg.ip === 'string' && arg.ip) ip = arg.ip;
    if (arg.headers && typeof arg.headers === 'object') headerSource = arg.headers;
  }
  if (!ip) ip = headerGet(headerSource, 'x-nf-client-connection-ip');
  if (!ip) ip = headerGet(headerSource, 'x-forwarded-for').split(',')[0].trim();
  const identity = ip
    ? `ip:${ip}`
    : `ua:${headerGet(headerSource, 'user-agent')}|${headerGet(headerSource, 'accept-language')}`;
  return createHmac('sha256', String(secret)).update(`${domain}|${identity}`).digest('hex');
}

/** Normalize a client path; '' when it is not a same-site path at all. */
function cleanPath(value) {
  if (typeof value !== 'string') return '';
  let decoded = value.slice(0, 2000);
  for (let i = 0; i < 3; i += 1) {
    try { const next = decodeURIComponent(decoded); if (next === decoded) break; decoded = next; } catch { break; }
  }
  const raw = decoded.split(/[?#]/)[0].trim().replace(/\\/g, '/');
  if (!raw || raw.includes('://') || raw.startsWith('//')) return '';
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  // /projects/ is /projects; one page must not split into two rows.
  let resolved = withSlash.replace(/\/{2,}/g, '/');
  for (let i = 0; i < 10; i += 1) {
    const next = resolved.replace(/\/\.\//g, '/').replace(/\/[^/]+\/\.\.(?=\/|$)/g, '');
    if (next === resolved) break;
    resolved = next;
  }
  return cleanUrlPath(resolved, 300).replace(/\/{2,}/g, '/').replace(/@/g, '').replace(/(.)\/+$/, '$1');
}

const EXCLUDED_PREFIXES = [
  'admin', 'login', 'forgot-password', 'reset-password', 'admin-dashboard', 'projects-manager',
  'project-manager', 'messages-manager', 'skills-manager', 'services-manager',
  'settings-manager',
];

function isExcludedPath(path) {
  // Decode %61dmin-style escapes, collapse slashes and fold case before
  // matching: the router renders admin for /ADMIN and //admin too, and
  // the legacy *-manager aliases are admin pages. Client predicate
  // (pageMeta isAnalyticsExcludedPath) must stay in step with this list.
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Keep the raw path; the matching below still applies.
  }
  const normalized = decoded.replace(/\\/g, '/').replace(/\/{2,}/g, '/')
    .replace(/\/\.\//g, '/').replace(/\/[^/]+\/\.\.(?=\/|$)/g, '').replace(/\/\.\.(?=\/|$)/g, '').replace(/\/\.(?=\/|$)/g, '')
    .toLowerCase().replace(/\/+$/, '');
  const base = normalized.startsWith('/ar/') ? normalized.slice(3) : normalized;
  return EXCLUDED_PREFIXES.some((prefix) => base === `/${prefix}` || base.startsWith(`/${prefix}/`));
}

/**
 * Validate + sanitize one client batch into insertable rows. Pure.
 * `geo` is the server-derived parseGeo() result; it overrides any
 * client-sent device geo fields per key (client values only survive
 * for fields the server could not resolve).
 */
export function sanitizeEvents(payload, geo = {}) {
  if (!Array.isArray(payload)) return [];
  const serverGeo = cleanGeoFields(geo);
  const rows = [];
  for (const item of payload.slice(0, MAX_EVENTS)) {
    if (!item || typeof item !== 'object') continue;
    const eventType = EVENT_TYPES.has(item.event_type) ? item.event_type : null;
    if (!eventType) continue;
    const path = cleanPath(item.path);
    if (!path) continue;
    // Never record admin/login activity, even if a client sends it.
    if (isExcludedPath(path)) continue;
    const rawDevice = cleanJsonObject(item.device, ['type', 'browser', 'os', 'screen'], 40,
      { numericKeys: ['screen'], numericCaps: { screen: 10000 } });
    const DEVICE_TYPES = new Set(['mobile', 'tablet', 'desktop', 'tv']);
    const BROWSERS = new Set(BROWSER_RULES.map(([, name]) => name).concat('Other'));
    const OSES = new Set(['Windows', 'Android', 'iOS', 'macOS', 'Linux', 'ChromeOS', 'KaiOS', 'HarmonyOS', 'Tizen', 'PlayStation', 'Other']);
    const device = {};
    if (DEVICE_TYPES.has(rawDevice.type)) device.type = rawDevice.type;
    if (BROWSERS.has(rawDevice.browser)) device.browser = rawDevice.browser;
    if (OSES.has(rawDevice.os)) device.os = rawDevice.os;
    if (rawDevice.screen) device.screen = rawDevice.screen;
    // Geo is server-derived only; client-claimed geo is spoofable and
    // the real collector never sends it.
    Object.assign(device, serverGeo);
    // Name is derived from type for views/clicks and identifier-shaped
    // for customs: a click row spoofing event_name 'generate_lead' (or
    // 'page_engagement') must not count as a lead/engagement sample.
    const rawName = clean(item.event_name, 64);
    if (eventType === 'custom' && !CUSTOM_EVENT_ALLOWLIST.has(rawName)) continue;
    const eventName = eventType !== 'custom' ? eventType : rawName;
    const row = {
      event_type: eventType,
      event_name: eventName,
      path,
      lang: /^\/ar(\/|$)/i.test(path) ? 'ar' : 'en',
      session_id: cleanId(item.session_id),
      visitor_id: cleanId(item.visitor_id),
      referrer: (() => { const r = cleanReferrer(item.referrer); return /^(https?:\/\/|\/)/.test(r) && !/[0-9]{10,}/.test(r) ? r : ''; })(),
      utm: cleanJsonObject(item.utm, ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'], 100),
      device,
      element: cleanJsonObject(item.element, ['tag', 'text', 'href', 'section'], 120),
      meta: cleanJsonObject(
        item.meta,
        ['title', 'method', 'language', 'network', 'location', 'link_type', 'field', 'outcome', 'file_name', 'view_id', 'project_id', 'event_id', 'is_new_visitor', 'scroll_pct', 'engagement_ms', 'client_ts', 'error_kind', 'error_message', 'error_stack', 'error_source', 'error_line', 'error_col'],
        120,
        {
          numericKeys: ['is_new_visitor', 'scroll_pct', 'engagement_ms', 'client_ts', 'error_line', 'error_col'],
          idKeys: ['view_id', 'project_id', 'event_id'],
          // scroll_pct is a percentage; engagement_ms may legitimately
          // exceed the default 100000 cap, so allow up to one hour.
          // client_ts is epoch ms, capped at year 2100.
          numericCaps: {
            is_new_visitor: 1, scroll_pct: 100, engagement_ms: 3_600_000,
            client_ts: 4_102_444_800_000, error_line: 10_000_000, error_col: 10_000_000,
          },
        },
      ),
    };
    if (eventName === 'js_error') {
      // #141: an error row with neither message nor stack after
      // cleaning is noise/spam, not a report. Kind is allowlisted,
      // and element data has no place on an error row.
      if (!row.meta.error_message && !row.meta.error_stack) continue;
      if (!row.meta.error_message) row.meta.error_message = 'Unknown error';
      row.meta.error_kind = row.meta.error_kind === 'unhandledrejection'
        ? 'unhandledrejection' : 'error';
      row.element = {};
    } else {
      // Error fields only ever ride js_error rows, so no other event
      // name becomes a free-text channel into the dashboard.
      for (const key of ['error_kind', 'error_message', 'error_stack', 'error_source', 'error_line', 'error_col']) {
        delete row.meta[key];
      }
    }
    rows.push(row);
  }
  for (const row of rows) {
    for (const field of ['utm', 'device', 'element', 'meta']) {
      fitJsonbBudget(row[field], field);
    }
  }
  return rows;
}

export default async (req, context) => {
  if (req.method !== 'POST') {
    return new Response(null, { status: 405, headers: { Allow: 'POST', ...SECURITY_HEADERS } });
  }
  if (!/^application\/json\b/i.test(req.headers.get('content-type') || '')) {
    return new Response(null, { status: 415, headers: SECURITY_HEADERS });
  }
  // Browsers always send Origin on POST; reject cross-origin browser
  // posts so other sites cannot inject events into the dashboard.
  // (Non-browser clients can fake it — flood risk is bounded by the
  // rate limit and batch/body caps, not eliminated.) Checked before
  // reading the body so rejected posts cost no parsing.
  if (!isRequestOriginAllowed(req, readEnv)) {
    return new Response(null, { status: 204, headers: SECURITY_HEADERS });
  }
  // Rate limit: 120 requests/min and 600 events/min per IP hash.
  // Excess is dropped with the same silent 204 as success — a 429
  // would tell flooders exactly where the limit sits and could make
  // the collector retry; visitors never see either way.
  const bucketKey = clientIpHash(req.headers, context);
  if (!rateLimiter.allowRequest(bucketKey)) {
    return new Response(null, { status: 204, headers: SECURITY_HEADERS });
  }
  const { status, data: payload } = await readJson(req, MAX_BODY_BYTES);
  if (status) return new Response(null, { status, headers: SECURITY_HEADERS });
  if (isBotUserAgent(req.headers.get('user-agent') || '')) {
    return new Response(null, { status: 204, headers: SECURITY_HEADERS }); // known bots are not visitors (#147)
  }
  const rows = trimErrorRows(
    sanitizeEvents(payload, parseGeo(req.headers, context)), errorRateLimiter, bucketKey,
  );
  if (!rows.length) return new Response(null, { status: 204, headers: SECURITY_HEADERS });
  if (!rateLimiter.allowEvents(bucketKey, rows.length)) {
    return new Response(null, { status: 204, headers: SECURITY_HEADERS });
  }

  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const insertKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !insertKey) return new Response(null, { status: 503, headers: SECURITY_HEADERS }); // collector retries (#147)

  // Global daily ceiling across every function instance/IP: the
  // per-IP limiter above multiplies with distributed callers. The
  // capped-insert RPC (migration 033) counts today's rows and inserts
  // under an advisory lock, so concurrent instances cannot overshoot.
  // Before that migration lands the RPC 404s; fall back to a count
  // check + plain insert (near-hard: a concurrent batch can overshoot
  // by its own size) and log it, instead of dropping all analytics.
  const capRaw = Number.parseInt(readEnv('ANALYTICS_DAILY_EVENT_CAP'), 10);
  const dailyCap = Number.isFinite(capRaw) && capRaw > 0 ? capRaw : 20000;
  const svcHeaders = {
    apikey: insertKey,
    Authorization: `Bearer ${insertKey}`,
    'content-type': 'application/json',
  };
  const timeout = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(3000) : undefined);
  try {
    const rpc = await fetch(`${supabaseUrl}/rest/v1/rpc/insert_analytics_events_capped`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ rows, daily_cap: dailyCap }),
      signal: timeout(),
    });
    if (rpc.ok) return new Response(null, { status: 204, headers: SECURITY_HEADERS });
    if (rpc.status !== 404 && rpc.status !== 400) {
      console.error(`track: capped insert HTTP ${rpc.status}`);
      return new Response(null, { status: 503, headers: SECURITY_HEADERS });
    }
    console.error('track: capped-insert RPC missing (apply migration 033); count-check fallback');
    const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
    const countRes = await fetch(
      `${supabaseUrl}${INSERT_PATH}?select=id&created_at=gte.${dayStart.toISOString()}&limit=1`,
      { headers: { ...svcHeaders, Prefer: 'count=exact' }, signal: timeout() },
    );
    const total = Number.parseInt((countRes.headers.get('content-range') || '').split('/')[1], 10);
    if (countRes.ok && Number.isFinite(total) && total + rows.length > dailyCap) {
      return new Response(null, { status: 204, headers: SECURITY_HEADERS }); // ceiling reached: drop silently
    }
    const response = await fetch(`${supabaseUrl}${INSERT_PATH}`, {
      method: 'POST',
      headers: { ...svcHeaders, Prefer: 'return=minimal' },
      body: JSON.stringify(rows),
      signal: timeout(),
    });
    // fetch resolves on HTTP errors too; log the status only (never
    // the key or body) so a broken insert is visible in function logs
    // instead of silently undercounting.
    if (!response.ok) {
      console.error(`track: Supabase HTTP ${response.status}`);
      return new Response(null, { status: 503, headers: SECURITY_HEADERS }); // surface so collector requeues (#147)
    }
  } catch {
    return new Response(null, { status: 503, headers: SECURITY_HEADERS });
  }
  return new Response(null, { status: 204, headers: SECURITY_HEADERS });
};
