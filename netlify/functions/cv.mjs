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
// short timeout, and any failure still returns the redirect. Caveats: bots
// and crawlers hitting /cv will count as downloads, and the client-side
// analytics consent switch (currently off, owner decision in #39) cannot be
// seen from the server, so this ping does not honour it. The own-
// collector row carries the same coarse geo as track.mjs (country/
// region/city from Netlify's edge; no IP, no coordinates).

import { cleanHref, clientIpHash, createRateLimiter, deviceFromUserAgent, parseGeo } from './track.mjs';

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') {
    return '';
  }
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** The CV URL from a portfolio_settings profile row, or '' when there is none. */
export function cvTargetFromProfile(profile) {
  for (const raw of [profile?.cv_url, profile?.resume_url]) {
    const url = typeof raw === 'string' ? raw.trim() : '';
    if (!url || url.length > 2048) continue;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') continue;
    // Never redirect visitors to a URL embedding credentials.
      parsed.username = '';
      parsed.password = '';
      return parsed.toString();
    } catch { /* try next candidate */ }
  }
  return '';
}

let cvTargetInFlight = null;
async function loadCvTarget() {
  if (cvTargetInFlight) return cvTargetInFlight;
  cvTargetInFlight = loadCvTargetInner().finally(() => { cvTargetInFlight = null; });
  return cvTargetInFlight;
}
async function loadCvTargetInner() {
  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const anonKey = readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return '';
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/portfolio_settings?select=profile&order=updated_at.desc&limit=1`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
      // Bounded: a hung Supabase must not hang the /cv redirect itself.
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined,
    });
    if (!response.ok) {
      console.error(`cv: Supabase HTTP ${response.status}`);
      return '';
    }
    const rows = await response.json();
    return cvTargetFromProfile(Array.isArray(rows) ? rows[0]?.profile : null);
  } catch (error) {
    console.error(`cv: ${error instanceof Error ? error.message : 'request failed'}`);
    return '';
  }
}

/** Small stable string hash (FNV-1a), returned as an unsigned integer. */
function hashString(value) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Measurement Protocol payload for one /cv visit. The client_id is an
 * anonymous daily hash of user-agent + accept-language — no IP address or
 * other personal data is sent or stored. `now` is injectable for tests.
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
      const value = rawUtm.slice(0, 500)
        .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
        .replace(/[\u09e6-\u09ef]/g, (d) => String(d.charCodeAt(0) - 0x9e6))
        .replace(/[\u0e50-\u0e59]/g, (d) => String(d.charCodeAt(0) - 0xe50))
        .replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g,
          (m) => { uuids.push(m); return `\uE000${uuids.length - 1}\uE001`; })
        .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
        .replace(/[^\s@]+@[^\s@]*/g, ' ')
        .replace(/[<>"'`\\]/g, '')
        .replace(/\+?\d[\d\s().\/_,|:-]{7,}\d/g, (m) => (m.replace(/\D/g, '').length >= 10 ? ' ' : m))
        .replace(/\s+/g, ' ').trim().slice(0, 100)
        .replace(/\uE000(\d+)\uE001/g, (_, i) => uuids[Number(i)] || '');
      if (value) utm[key] = value;
    }
  } catch {
    // No/invalid URL: no campaign.
  }
  return utm;
}

export function cvDownloadPayload(request, now = new Date()) {
  const headers = request?.headers;
  const userAgent = headers?.get?.('user-agent') || '';
  const language = headers?.get?.('accept-language') || '';
  const utm = cvUtm(request);
  const utmQuery = new URLSearchParams(utm).toString();
  const day = now.toISOString().slice(0, 10);
  const clientId = `${hashString(`${userAgent}|${language}|${day}`)}.${hashString(`${day}|${language}|${userAgent}`)}`;
  // GA4 Measurement Protocol events without a session_id are processed but
  // do not surface properly in Realtime, so send one: epoch-seconds shaped,
  // derived from the same anonymous daily hash (stable for the same
  // user-agent/language within a day, no personal data).
  const dayStartSeconds = Math.floor(Date.parse(`${day}T00:00:00Z`) / 1000);
  const sessionId = dayStartSeconds + (hashString(`${day}|${userAgent}|${language}|session`) % 86400);
  return {
    client_id: clientId,
    timestamp_micros: now.getTime() * 1000,
    // Consent-mode filtering can silently drop Measurement Protocol events
    // that carry no consent state. The owner decided against a consent
    // banner and analytics is on (#39), so state granted explicitly.
    consent: { ad_user_data: 'GRANTED', ad_personalization: 'GRANTED' },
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
        page_location: `https://moatazz.site/cv${utmQuery ? `?${utmQuery}` : ''}`,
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
export async function pingCvDownload(request, fetchImpl = fetch) {
  const measurementId = readEnv('GA_MEASUREMENT_ID');
  const apiSecret = readEnv('GA_API_SECRET');
  if (!measurementId || !apiSecret) return false;
  const body = JSON.stringify(cvDownloadPayload(request));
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
 * anonymous daily hash doubles as visitor/session id. Bots count,
 * same caveat as the GA ping.
 */
export async function recordCvDownload(request, fetchImpl = fetch, now = new Date(), context) {
  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const insertKey = readEnv('SUPABASE_SERVICE_ROLE_KEY') || readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !insertKey) return false;
  const payload = cvDownloadPayload(request, now);
  const acceptLanguage = request?.headers?.get?.('accept-language') || '';
  const row = {
    event_type: 'custom',
    event_name: 'cv_download',
    path: '/cv',
    // First accept-language range decides, matching the site's ar/en split.
    lang: /^\s*ar\b/i.test(acceptLanguage) && !/^\s*ar[^,]*;\s*q=0(\.0+)?\b/i.test(acceptLanguage) ? 'ar' : 'en',
    session_id: `cv-${payload.events[0].params.session_id}`,
    visitor_id: payload.client_id,
    referrer: cleanHref(request?.headers?.get?.('referer') || ''),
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
export default async (request, context) => {
  const method = request?.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const target = await loadCvTarget();
  if (!target) {
    return new Response('CV not available', {
      status: 404,
      headers: { 'content-type': 'text/plain', 'Cache-Control': 'no-store' },
    });
  }
  // Awaited only within pingCvDownload's short timeout: Netlify may freeze
  // the function once the response is returned, so pure fire-and-forget
  // could lose the event. HEAD (link checkers) redirects without
  // counting as a download. Note: Netlify may present HEAD to the
  // function as GET (live-verified 2026-12-13), so link checkers can
  // still count; there is no reliable distinguishing signal.
  const purpose = `${request?.headers?.get?.('sec-purpose') || ''} ${request?.headers?.get?.('purpose') || ''} ${request?.headers?.get?.('x-purpose') || ''}`;
  const isPrefetch = /prefetch|prerender/i.test(purpose);
  if (method === 'GET' && !isPrefetch
    && cvRateLimiter.check(clientIpHash(request?.headers, context), 1)) {
    await Promise.allSettled([pingCvDownload(request), recordCvDownload(request, fetch, new Date(), context)]);
  }
  return new Response(null, {
    status: 302,
    headers: { Location: target, 'Cache-Control': 'no-store' },
  });
};
