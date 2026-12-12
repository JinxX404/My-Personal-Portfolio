// Analytics collector endpoint (issue #91, phase 1). The browser batches
// page views + clicks here; rows land in Supabase analytics_events
// (migration 015) for the admin dashboard. Inserts use
// SUPABASE_SERVICE_ROLE_KEY when set, otherwise the anon key relying on
// the RLS insert-only policy — same env pattern as contact-submit.
// Always answers 204 for well-formed batches (even when storage is not
// configured yet, e.g. before migration 015 is applied) so the collector
// never retries or surfaces errors to visitors. No personal data is
// stored: email/phone-looking values are stripped, mailto:/tel: hrefs
// collapse to the scheme, and no IP address is recorded.

const INSERT_PATH = '/rest/v1/analytics_events';
const MAX_EVENTS = 20;
const MAX_BODY_BYTES = 64 * 1024;
const EVENT_TYPES = new Set(['page_view', 'click', 'custom']);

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
function cleanId(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

function clean(value, max) {
  if (typeof value !== 'string') return '';
  const stripped = value
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, ' ');
  const trimmed = stripped.replace(/\s+/g, ' ').trim().slice(0, max);
  if (!trimmed || looksLikeEmail(trimmed) || looksLikePhone(trimmed)) return '';
  return trimmed;
}

function cleanHref(value) {
  if (typeof value !== 'string' || !value) return '';
  if (value.startsWith('mailto:')) return 'mailto:';
  if (value.startsWith('tel:')) return 'tel:';
  // Only http(s)/same-site paths survive; query+hash are dropped so
  // tokens/emails in URLs are never stored, and javascript:/data:
  // hrefs cannot reach the dashboard. wa.me/<phone> collapses to origin.
  try {
    const url = new URL(value, 'https://moatazz.site');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (url.hostname === 'wa.me' || url.hostname.endsWith('whatsapp.com')) return url.origin;
    if (url.hostname === 'moatazz.site' || url.hostname === 'www.moatazz.site') {
      return clean(url.pathname, 300);
    }
    return clean(`${url.origin}${url.pathname}`, 300);
  } catch {
    return '';
  }
}

function cleanJsonObject(value, allowedKeys, maxValue = 120) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const key of allowedKeys) {
    const raw = value[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) out[key] = Math.min(100000, Math.max(0, Math.round(raw)));
    else if (key === 'href') {
      const href = cleanHref(raw);
      if (href) out[key] = href;
    } else {
      const text = clean(raw, maxValue);
      if (text) out[key] = text;
    }
  }
  return out;
}

/** Validate + sanitize one client batch into insertable rows. Pure. */
export function sanitizeEvents(payload) {
  if (!Array.isArray(payload)) return [];
  const rows = [];
  for (const item of payload.slice(0, MAX_EVENTS)) {
    if (!item || typeof item !== 'object') continue;
    const eventType = EVENT_TYPES.has(item.event_type) ? item.event_type : null;
    if (!eventType) continue;
    const path = clean(String(item.path || '').split(/[?#]/)[0], 300);
    // Never record admin/login activity, even if a client sends it.
    if (/^\/(ar\/)?(admin|login|forgot-password)(\/|$)/.test(path)) continue;
    rows.push({
      event_type: eventType,
      event_name: clean(item.event_name, 80) || eventType,
      path,
      lang: item.lang === 'ar' ? 'ar' : 'en',
      session_id: cleanId(item.session_id),
      visitor_id: cleanId(item.visitor_id),
      referrer: cleanHref(item.referrer),
      utm: cleanJsonObject(item.utm, ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'], 100),
      device: cleanJsonObject(item.device, ['type', 'browser', 'os', 'screen'], 40),
      element: cleanJsonObject(item.element, ['tag', 'text', 'href', 'section'], 120),
      meta: cleanJsonObject(item.meta, ['title', 'method', 'language', 'network', 'location', 'link_type', 'is_new_visitor'], 120),
    });
  }
  return rows;
}

export default async (req) => {
  if (req.method !== 'POST') {
    return new Response(null, { status: 405 });
  }
  let payload;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return new Response(null, { status: 413 });
    payload = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }

  // Browsers always send Origin on POST; reject cross-origin browser
  // posts so other sites cannot inject events into the dashboard.
  // (Non-browser clients can fake it — flood risk is bounded by the
  // batch/body caps and RLS constraints, not eliminated.)
  const origin = req.headers.get('origin');
  if (origin) {
    try {
      const host = new URL(origin).hostname;
      if (!['moatazz.site', 'www.moatazz.site', 'localhost', '127.0.0.1'].includes(host)) {
        return new Response(null, { status: 204 });
      }
    } catch {
      return new Response(null, { status: 204 });
    }
  }
  const rows = sanitizeEvents(payload);
  if (!rows.length) return new Response(null, { status: 204 });

  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const insertKey =
    readEnv('SUPABASE_SERVICE_ROLE_KEY') || readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !insertKey) return new Response(null, { status: 204 });

  try {
    await fetch(`${supabaseUrl}${INSERT_PATH}`, {
      method: 'POST',
      headers: {
        apikey: insertKey,
        Authorization: `Bearer ${insertKey}`,
        'content-type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(rows),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined,
    });
  } catch {
    // Best effort: a lost analytics batch must never affect visitors.
  }
  return new Response(null, { status: 204 });
};
