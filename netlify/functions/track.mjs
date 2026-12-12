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

function clean(value, max) {
  if (typeof value !== 'string') return '';
  const trimmed = value.replace(/\s+/g, ' ').trim().slice(0, max);
  if (!trimmed || looksLikeEmail(trimmed) || looksLikePhone(trimmed)) return '';
  return trimmed;
}

function cleanHref(value) {
  if (typeof value !== 'string' || !value) return '';
  if (value.startsWith('mailto:')) return 'mailto:';
  if (value.startsWith('tel:')) return 'tel:';
  return clean(value, 300);
}

function cleanJsonObject(value, allowedKeys, maxValue = 120) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const key of allowedKeys) {
    const raw = value[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) out[key] = raw;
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
    const path = clean(item.path, 300);
    // Never record admin/login activity, even if a client sends it.
    if (/^\/(ar\/)?(admin|login|forgot-password)(\/|$)/.test(path)) continue;
    rows.push({
      event_type: eventType,
      event_name: clean(item.event_name, 80) || eventType,
      path,
      lang: item.lang === 'ar' ? 'ar' : 'en',
      session_id: clean(item.session_id, 64),
      visitor_id: clean(item.visitor_id, 64),
      referrer: cleanHref(item.referrer),
      utm: cleanJsonObject(item.utm, ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'], 100),
      device: cleanJsonObject(item.device, ['type', 'browser', 'os', 'screen'], 40),
      element: cleanJsonObject(item.element, ['tag', 'text', 'href', 'section'], 120),
      meta: cleanJsonObject(item.meta, ['title'], 120),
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
    });
  } catch {
    // Best effort: a lost analytics batch must never affect visitors.
  }
  return new Response(null, { status: 204 });
};
