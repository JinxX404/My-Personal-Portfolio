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
// seen from the server, so this ping does not honour it.

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') {
    return '';
  }
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** The CV URL from a portfolio_settings profile row, or '' when there is none. */
export function cvTargetFromProfile(profile) {
  const raw = profile?.cv_url || profile?.resume_url;
  const url = typeof raw === 'string' ? raw.trim() : '';
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

async function loadCvTarget() {
  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const anonKey = readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return '';
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/portfolio_settings?select=profile&limit=1`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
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
export function cvDownloadPayload(request, now = new Date()) {
  const headers = request?.headers;
  const userAgent = headers?.get?.('user-agent') || '';
  const language = headers?.get?.('accept-language') || '';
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
    events: [{
      name: 'cv_download',
      // TEMP (#24 diagnosis): debug_mode routes this event to GA DebugView
      // so we can see whether Measurement Protocol hits are accepted at
      // all — the ping logs HTTP 204 but the event surfaces in neither
      // Realtime nor the standard Events report. Remove after the
      // DebugView check; debug events are excluded from standard reports.
      params: { method: 'cv_link', session_id: sessionId, engagement_time_msec: 1, debug_mode: 1 },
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
  } catch (error) {
    console.error(`cv: GA ping failed (${error?.name || 'Error'})`);
    return false;
  } finally {
    clearTimeout(timer);
  }
  // TEMP (#24 diagnosis): Measurement Protocol returns 204 even when it
  // silently drops the event (wrong secret, invalid payload), and this
  // event has surfaced in neither DebugView, Realtime, nor the standard
  // Events report. The debug validation endpoint answers with the actual
  // validationMessages for the same payload — log them (never the secret
  // or full URL) so the drop reason is visible in the function logs.
  // Remove together with debug_mode once diagnosed.
  const validationController = new AbortController();
  const validationTimer = setTimeout(() => validationController.abort(), 1500);
  try {
    const validation = await fetchImpl(`https://www.google-analytics.com/debug/mp/collect?${query}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: validationController.signal,
    });
    const result = await validation.json();
    const messages = Array.isArray(result?.validationMessages) ? result.validationMessages : [];
    console.log(messages.length
      ? `cv: GA validation ${JSON.stringify(messages)}`
      : 'cv: GA validation ok');
  } catch (error) {
    console.error(`cv: GA validation failed (${error?.name || 'Error'})`);
  } finally {
    clearTimeout(validationTimer);
  }
  return true;
}

export default async (request) => {
  const target = await loadCvTarget();
  if (!target) {
    return new Response('CV not available', { status: 404, headers: { 'content-type': 'text/plain' } });
  }
  // Awaited only within pingCvDownload's short timeout: Netlify may freeze
  // the function once the response is returned, so pure fire-and-forget
  // could lose the event.
  await pingCvDownload(request);
  return new Response(null, {
    status: 302,
    headers: { Location: target, 'Cache-Control': 'no-store' },
  });
};
