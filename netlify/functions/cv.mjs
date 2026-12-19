// Stable CV link (issue #42): /cv redirects to the CV file the owner set in
// the dashboard (profile.cv_url, or the older resume_url). The target is
// resolved on every request, so replacing the file keeps /cv working with no
// code change. A 302 plus no-store keeps browsers and CDNs from caching a
// stale target after a replacement. Without a CV set, it answers 404.
//
// Issue #24: a /cv visit is also counted in GA4 server-side (Measurement
// Protocol), because the redirect loads no page and client-side gtag never
// sees it. The ping is best-effort only: it runs solely when
// GA_MEASUREMENT_ID and GA_API_SECRET are set in Netlify, is bounded by a
// short timeout, and any failure still returns the redirect. Known bots
// and crawlers hitting /cv redirect without counting (same UA filter as
// track.mjs; CUBOT phones are not bots). Analytics is always on
// (consent UI removed by owner), so every non-bot visit counts. The own-
// collector row carries the same coarse geo as track.mjs (country/
// region/city from Netlify's edge; no IP, no coordinates).
//
// Identity: the visitor/client id is an HMAC of the connection IP
// (UA+language when no IP is visible) under a server secret, so the
// same visitor keeps one identity across days and function instances.
// Secret resolution, first set wins: CV_IDENTITY_SECRET (dedicated,
// recommended) -> ANALYTICS_IDENTITY_SECRET -> SUPABASE_SERVICE_ROLE_KEY
// -> GA_API_SECRET. The fallbacks are domain-separated HMAC keys only;
// the secret itself is never sent or stored, but rotating whichever
// secret is in use re-identifies every /cv visitor once. With none of
// them set, a per-instance random salt is used and identity is only
// stable within that instance's lifetime (documented degradation, not
// a silent daily rotation).

import { cleanReferrer, clientIpHash, createRateLimiter, deviceFromUserAgent, isBotUserAgent, parseGeo, stableIdentityHash } from './track.mjs';
import { randomBytes } from 'node:crypto';
import { resolveSiteOrigin } from '../lib/siteOrigin.mjs';

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') {
    return '';
  }
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

const CV_ASSET_PREFIX = '/storage/v1/object/public/portfolio-assets/';
const REQUEST_BUDGET_MS = 9000;
const BASE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};
const PDF_SECURITY_HEADERS = {
  ...BASE_SECURITY_HEADERS,
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
};

function readHeader(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    try { return headers.get(name) || ''; } catch { return ''; }
  }
  if (typeof headers === 'object') {
    const val = headers[name] ?? headers[name.toLowerCase()];
    return typeof val === 'string' ? val : '';
  }
  return '';
}

function allowedCvOrigin(envOrBase = readEnv) {
  const rawBase = typeof envOrBase === 'function'
    ? (envOrBase('VITE_SUPABASE_URL') || envOrBase('SUPABASE_URL'))
    : (typeof envOrBase === 'string' ? envOrBase : '');
  const trimmed = String(rawBase || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.origin : '';
  } catch {
    return '';
  }
}

/** Validate a CV target strictly against the configured Supabase portfolio-assets prefix. */
export function isAllowedCvUrl(rawUrl, envOrBase = readEnv) {
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!url || url.length > 2048) return '';
  const origin = allowedCvOrigin(envOrBase);
  if (!origin) return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.origin !== origin) return '';
    // Never redirect or proxy using embedded credentials.
    parsed.username = '';
    parsed.password = '';
    if (!parsed.pathname.startsWith(CV_ASSET_PREFIX) || parsed.pathname.length <= CV_ASSET_PREFIX.length) {
      return '';
    }
    let decodedPath;
    try { decodedPath = decodeURIComponent(parsed.pathname); } catch { return ''; }
    if (!decodedPath.startsWith(CV_ASSET_PREFIX) || /(?:^|\/)\.\.(?:\/|$)|\\/.test(decodedPath)) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

/** The CV URL from a portfolio_settings profile row, or '' when invalid/missing. */
export function cvTargetFromProfile(profile, envOrBase = readEnv) {
  for (const raw of [profile?.cv_url, profile?.resume_url]) {
    const allowed = isAllowedCvUrl(raw, envOrBase);
    if (allowed) return allowed;
  }
  return '';
}

let cvTargetInFlight = null;
async function loadCvSettings() {
  if (cvTargetInFlight) return cvTargetInFlight;
  cvTargetInFlight = loadCvSettingsInner().finally(() => { cvTargetInFlight = null; });
  return cvTargetInFlight;
}
async function loadCvSettingsInner() {
  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const anonKey = readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return { ok: false, target: '' };
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/portfolio_settings?select=profile&order=updated_at.desc&limit=1`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
      // Bounded: a hung Supabase must not hang the /cv response itself.
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined,
    });
    if (!response.ok) {
      console.error(`cv: Supabase HTTP ${response.status}`);
      return { ok: false, target: '' };
    }
    const rows = await response.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    return { ok: true, target: cvTargetFromProfile(row?.profile, supabaseUrl) };
  } catch (error) {
    console.error(`cv: ${error instanceof Error ? error.message : 'request failed'}`);
    return { ok: false, target: '' };
  }
}

/**
 * Whether this /cv visit may be counted: always. Analytics is always
 * on and the consent UI was removed by the owner. Pure.
 */
export function cvCountingAllowed() {
  return true;
}

let fallbackSalt = '';
/** Secret for the /cv identity HMAC; see the header for the fallback
 * chain and its rotation consequence. Exported for tests. */
export function cvIdentitySecret(env = readEnv) {
  for (const name of ['CV_IDENTITY_SECRET', 'ANALYTICS_IDENTITY_SECRET',
    'SUPABASE_SERVICE_ROLE_KEY', 'GA_API_SECRET']) {
    const value = env(name);
    if (value) return { secret: value, source: name };
  }
  if (!fallbackSalt) fallbackSalt = randomBytes(16).toString('hex');
  return { secret: fallbackSalt, source: 'per-instance-random' };
}

/**
 * Measurement Protocol payload for one /cv visit. The client_id is a
 * stable HMAC pseudonym for the connection (see header) — no IP
 * address or other personal data is sent or stored. `now`, `context`
 * (for the connection IP) and `secret` are injectable for tests.
 */
/** UTM tags on the shared /cv link itself (?utm_source=linkedin...),
 * cleaned like the collector's parseUtm. Attribution used to be lost:
 * the row/ping carried no campaign at all. Pure. */
export function cvUtm(request) {
  const utm = {};
  try {
    const params = new URL(request?.url || '').searchParams;
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
      const uuids = [];
      let rawUtm = params.get(key) || '';
      for (let i = 0; i < 3; i += 1) { try { const n = decodeURIComponent(rawUtm); if (n === rawUtm) break; rawUtm = n; } catch { break; } }
      const value = rawUtm.replace(/[\uE000\uE001]/g, ' ').slice(0, 500) // strip placeholder chars (#149)
        .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
        .replace(/[\u09e6-\u09ef]/g, (d) => String(d.charCodeAt(0) - 0x9e6))
        .replace(/[\u0e50-\u0e59]/g, (d) => String(d.charCodeAt(0) - 0xe50))
        .replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g,
          (m) => { uuids.push(m); return `\uE000${uuids.length - 1}\uE001`; })
        .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
        .replace(/[^\s@]+@[^\s@]*/g, ' ')
        .replace(/[<>"'`\\]/g, '')
        .replace(/\+?\d[\d\s().\/_,|:-]{7,}\d/g, (m) => { const n = m.replace(/\D/g, '').length; return n >= 10 && n <= 15 ? ' ' : m; })
        .replace(/\s+/g, ' ').trim().slice(0, 100)
        .replace(/\uE000(\d+)\uE001/g, (_, i) => uuids[Number(i)] || '');
      if (value) utm[key] = value;
    }
  } catch {
    // No/invalid URL: no campaign.
  }
  return utm;
}

export function cvDownloadPayload(request, now = new Date(), context, secret, env = readEnv) {
  const headers = request?.headers;
  const utm = cvUtm(request);
  const utmQuery = new URLSearchParams(utm).toString();
  // Stable identity (B2): HMAC under a server secret, no day and no
  // per-instance salt in the input. The old id mixed in the UTC day
  // plus clientIpHash's random per-instance salt, so one visitor was
  // a new "visitor" every day and on every cold instance, inflating
  // visitor counts and breaking returning-visitor math. UA+language
  // still join the identity when no IP is visible, so same-device
  // visitors behind one NAT do not all merge into one.
  const identitySecret = secret || cvIdentitySecret(env).secret;
  const identity = stableIdentityHash(headers, context, identitySecret, 'cv-identity-v1');
  const uaHeaders = {
    'user-agent': readHeader(headers, 'user-agent'),
    'accept-language': readHeader(headers, 'accept-language'),
  };
  const uaIdentity = stableIdentityHash(uaHeaders, undefined, identitySecret, 'cv-ua-v1');
  const toUint32 = (hex) => parseInt(hex.slice(0, 8), 16) >>> 0;
  const clientId = `${toUint32(identity)}.${toUint32(uaIdentity)}`;
  // GA4 Measurement Protocol events without a session_id are processed
  // but do not surface properly in Realtime, so send one: real epoch
  // seconds of the current 30-minute session bucket (GA's session
  // timeout), not a hash squeezed into yesterday. Downloads inside
  // one bucket share a session; the next bucket is a new session.
  const sessionId = Math.floor(now.getTime() / 1800000) * 1800;
  return {
    client_id: clientId,
    timestamp_micros: now.getTime() * 1000,
    // Consent-mode filtering can silently drop Measurement Protocol events
    // that carry no consent state. The owner decided against a consent
    // banner and analytics is on (#39), so state granted explicitly.
    consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' }, // analytics-only story (#147)
    events: [{
      name: 'cv_download',
      params: {
        method: 'cv_link',
        // session_id is typed as a string in the GA docs; a numeric value
        // can be ignored for session attribution, hiding the event from
        // Realtime. engagement_time_msec needs to clear session/engagement
        // thresholds, so send a full second rather than 1ms.
        session_id: String(sessionId),
        engagement_time_msec: 1000,
        page_location: `${resolveSiteOrigin(env)}/cv${utmQuery ? `?${utmQuery}` : ''}`,
        page_title: 'CV download',
        ...utm,
      },
    }],
  };
}

/**
 * Best-effort GA4 ping for a /cv visit. Skips silently when the GA env vars
 * are not set, never throws, and gives up after ~1500ms so the redirect is
 * never held up by tracking. Returns whether the ping was sent. The outcome
 * is logged (status only, never the secret or full URL) so a silent failure
 * is visible in the Netlify function logs.
 */
export async function pingCvDownload(request, fetchImpl = fetch, context, now = new Date()) {
  const measurementId = readEnv('GA_MEASUREMENT_ID');
  const apiSecret = readEnv('GA_API_SECRET');
  if (!measurementId || !apiSecret) return false;
  const body = JSON.stringify(cvDownloadPayload(request, now, context));
  const query = `measurement_id=${encodeURIComponent(measurementId)}&api_secret=${encodeURIComponent(apiSecret)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetchImpl(`https://www.google-analytics.com/mp/collect?${query}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: controller.signal,
    });
    console.log(`cv: GA ping status ${response?.status ?? 'unknown'}`);
    return Boolean(response?.ok);
  } catch (error) {
    console.error(`cv: GA ping failed (${error?.name || 'Error'})`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Count the /cv visit in the own collector too (issue #91 audit):
 * without this, dashboard CV downloads missed every shared /cv link —
 * only CV-button clicks were recorded. Best-effort, no IP/PII; the
 * stable HMAC pseudonym is the visitor id and the session id pairs it
 * with the epoch session bucket, so two visitors in one bucket are
 * two sessions (a bare bucket id merged them into one).
 */
export async function recordCvDownload(request, fetchImpl = fetch, now = new Date(), context) {
  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const insertKey = readEnv('SUPABASE_SERVICE_ROLE_KEY'); // service-role only (migration 025)
  if (!supabaseUrl || !insertKey) return false;
  const payload = cvDownloadPayload(request, now, context);
  const acceptLanguage = request?.headers?.get?.('accept-language') || '';
  const row = {
    event_type: 'custom',
    event_name: 'cv_download',
    path: '/cv',
    // First accept-language range decides, matching the site's ar/en split.
    lang: /^\s*ar\b/i.test(acceptLanguage) && !/^\s*ar[^,]*;\s*q=0(\.0+)?\b/i.test(acceptLanguage) ? 'ar' : 'en',
    session_id: `cv-${payload.client_id}-${payload.events[0].params.session_id}`,
    visitor_id: payload.client_id,
    referrer: cleanReferrer(request?.headers?.get?.('referer') || ''),
    utm: cvUtm(request),
    // Device/browser/OS too, not geo alone, or /cv visitors vanish
    // from those breakdowns while still counting as visitors.
    device: {
      ...deviceFromUserAgent(request?.headers?.get?.('user-agent') || ''),
      ...parseGeo(request?.headers, context),
    },
    element: {},
    meta: { method: 'cv_link' },
  };
  try {
    const response = await fetchImpl(`${supabaseUrl}/rest/v1/analytics_events`, {
      method: 'POST',
      headers: {
        apikey: insertKey,
        Authorization: `Bearer ${insertKey}`,
        'content-type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify([row]),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(1500) : undefined,
    });
    return response.ok;
  } catch {
    return false;
  }
}

const cvRateLimiter = createRateLimiter({ maxRequests: 60, maxEvents: 60 });

/** Filename browsers show/save for /cv, regardless of the storage name. */
export const CV_FILENAME = 'Moataz_Mohammed_CV.pdf';

const PDF_MAGIC = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-

function startsWithPdfMagic(bytes) {
  if (!bytes || bytes.byteLength < PDF_MAGIC.byteLength) return false;
  for (let i = 0; i < PDF_MAGIC.byteLength; i += 1) {
    if (bytes[i] !== PDF_MAGIC[i]) return false;
  }
  return true;
}

function concatBytes(chunks, total) {
  if (chunks.length === 1) return chunks[0];
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/**
 * Serve the CV through /cv with a clean filename. A plain redirect to
 * Supabase storage exposes its timestamped object name
 * (1787..._Moataz_Mohammed_...pdf) as the tab/download name, and
 * Supabase's ?download= forces attachment. Proxying inline keeps the
 * open-in-tab behaviour with Content-Disposition filename set.
 * Range is forwarded for PDF viewers. Any proxy failure falls back
 * to the old redirect — /cv must never break. Exported for tests.
 */
export async function cvFileResponse(request, target, fetchImpl = fetch, envOrBase = readEnv, timeoutMs = 4500) {
  const safeTarget = isAllowedCvUrl(target, envOrBase);
  if (!safeTarget) return null;
  try {
    const headers = {};
    const range = request?.headers?.get?.('range');
    if (range) headers.Range = range;
    const upstream = await fetchImpl(safeTarget, {
      method: request?.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      redirect: 'manual',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(Math.max(1, timeoutMs))
        : undefined,
    });
    const type = upstream?.headers?.get?.('content-type') || '';
    if (!upstream?.ok && upstream?.status !== 206) return null;
    if (!/pdf|octet-stream/i.test(type)) return null;
    const isHead = request?.method === 'HEAD';
    const trimmedRange = (range || '').trim();
    const shouldSniffPdf = !isHead
      && /octet-stream/i.test(type)
      && !/pdf/i.test(type)
      && (!trimmedRange || /^bytes=0-/i.test(trimmedRange));
    let responseBody = isHead ? null : upstream.body;
    if (shouldSniffPdf) {
      if (upstream.body && typeof upstream.body.getReader === 'function') {
        const reader = upstream.body.getReader();
        const peekedChunks = [];
        let peekedLength = 0;
        let streamDone = false;
        while (peekedLength < PDF_MAGIC.byteLength) {
          const { value, done } = await reader.read();
          if (done) {
            streamDone = true;
            break;
          }
          if (value && value.byteLength) {
            const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
            peekedChunks.push(bytes);
            peekedLength += bytes.byteLength;
          }
        }
        const peeked = concatBytes(peekedChunks, peekedLength);
        if (!startsWithPdfMagic(peeked)) {
          await reader.cancel().catch(() => {});
          return null;
        }
        responseBody = new ReadableStream({
          start(controller) {
            if (peeked.byteLength) controller.enqueue(peeked);
            if (streamDone) controller.close();
          },
          async pull(controller) {
            const { value, done } = await reader.read();
            if (done) {
              controller.close();
              return;
            }
            if (value) controller.enqueue(value);
          },
          cancel(reason) {
            return reader.cancel(reason);
          },
        });
      } else if (typeof upstream.arrayBuffer === 'function') {
        const bytes = new Uint8Array(await upstream.arrayBuffer());
        if (!startsWithPdfMagic(bytes)) return null;
        responseBody = bytes;
      } else {
        return null;
      }
    }
    const out = {
      ...PDF_SECURITY_HEADERS,
      'content-type': 'application/pdf',
      'Content-Disposition': `inline; filename="${CV_FILENAME}"; filename*=UTF-8''${CV_FILENAME}`,
      'Cache-Control': 'no-store',
      'Accept-Ranges': 'bytes',
    };
    for (const name of ['content-length', 'content-range', 'etag', 'last-modified']) {
      const value = upstream.headers.get(name);
      if (value) out[name] = value;
    }
    return new Response(responseBody, {
      status: upstream.status === 206 ? 206 : 200,
      headers: out,
    });
  } catch {
    return null;
  }
}

export default async (request, context) => {
  const method = request?.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', ...BASE_SECURITY_HEADERS } });
  }
  const deadlineMs = Date.now() + REQUEST_BUDGET_MS;
  const remainingMs = () => deadlineMs - Date.now();
  const settings = await loadCvSettings();
  if (!settings.ok) {
    return new Response('CV temporarily unavailable', {
      status: 503,
      headers: { 'content-type': 'text/plain', 'Cache-Control': 'no-store', ...BASE_SECURITY_HEADERS },
    });
  }
  const { target } = settings;
  if (!target) {
    return new Response('CV not available', {
      status: 404,
      headers: { 'content-type': 'text/plain', 'Cache-Control': 'no-store', ...BASE_SECURITY_HEADERS },
    });
  }
  // Awaited only within pingCvDownload's short timeout: Netlify may freeze
  // the function once the response is returned, so pure fire-and-forget
  // could lose the event. HEAD (link checkers) and Range chunk fetches
  // skip tracking so one PDF viewer download counts once.
  const purpose = `${request?.headers?.get?.('sec-purpose') || ''} ${request?.headers?.get?.('purpose') || ''} ${request?.headers?.get?.('x-purpose') || ''}`;
  const isPrefetch = /prefetch|prerender/i.test(purpose);
  const isBot = isBotUserAgent(request?.headers?.get?.('user-agent') || '');
  const hasRange = Boolean((request?.headers?.get?.('range') || '').trim());
  if (method === 'GET' && !hasRange && !isPrefetch && !isBot && cvCountingAllowed()
    && cvRateLimiter.check(clientIpHash(request?.headers, context), 1)) {
    const now = new Date(); // one instant: GA + collector share identity/session bucket
    await Promise.allSettled([pingCvDownload(request, fetch, context, now), recordCvDownload(request, fetch, now, context)]);
  }
  const supabaseBase = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const fileTimeoutMs = Math.min(4500, remainingMs());
  const file = fileTimeoutMs >= 300
    ? await cvFileResponse(request, target, fetch, supabaseBase, fileTimeoutMs)
    : null;
  if (file) return file;
  return new Response(null, {
    status: 302,
    headers: { Location: target, 'Cache-Control': 'no-store', ...BASE_SECURITY_HEADERS },
  });
};
