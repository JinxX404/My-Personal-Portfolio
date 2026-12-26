// Contact endpoint. This function is the only writer of
// contact_submissions (#126): migration 018 drops the anon INSERT policy,
// so there is no browser fallback to a direct insert.
// - Turnstile fails CLOSED: without TURNSTILE_SECRET_KEY the endpoint
//   answers 503 captcha_not_configured (and logs it) instead of silently
//   accepting un-captcha'd leads. The site key is live in the bundle, so
//   a missing/misscoped secret must be loud, not invisible. Verify the
//   secret is set in Netlify Production (Functions scope) before deploy.
// - With RESEND_API_KEY, ALERT_EMAIL_TO and ALERT_EMAIL_FROM set, a new
//   message also sends an email alert; without them it is skipped silently.
//   A failed email never fails the request: the message is already saved.
// - Inserts require SUPABASE_SERVICE_ROLE_KEY. Without it the function
//   answers 503 not_configured instead of inserting with the anon key:
//   an anon insert would bypass Turnstile/rate-limit/alert and, after
//   migration 018, is rejected by RLS anyway.
import { readJson } from '../lib/readJson.mjs';
import { sendContactAlert } from '../lib/contactAlert.mjs';
import { checkRateLimit } from '../lib/rateLimit.mjs';
import { isAllowedHost, isRequestOriginAllowed } from '../lib/originGuard.mjs';

const INSERT_PATH = '/rest/v1/contact_submissions';
const MAX_BODY_BYTES = 32768;
const REQUEST_BUDGET_MS = 9000;
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') {
    return '';
  }

  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

function json(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function clean(value, max) {
  if (typeof value !== 'string') return null;
  // NUL/control chars and lone surrogates make Postgres reject the whole
  // insert and the message is lost (#149); strip them, keep \n/\t.
  const wellFormed = typeof value.toWellFormed === 'function' ? value.toWellFormed() : value;
  const trimmed = wellFormed.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (!trimmed) return null;
  // Slice can split a surrogate pair at the cap; re-well-form so the
  // insert never carries a lone surrogate Postgres would reject.
  const capped = trimmed.slice(0, max);
  return typeof capped.toWellFormed === 'function' ? capped.toWellFormed() : capped.replace(/[\ud800-\udbff]$/, '');
}
export { clean as cleanContactField };

const contactHits = new Map();
export default async (req, context) => {
  if (req.method !== 'POST') {
    return json({ ok: false, error: 'Method not allowed' }, 405, { Allow: 'POST' });
  }

  if (!/^application\/json\b/i.test(req.headers.get('content-type') || '')) {
    return json({ ok: false, error: 'Invalid request' }, 415);
  }
  if (!isRequestOriginAllowed(req, readEnv)) {
    return json({ ok: false, error: 'Invalid request' }, 403);
  }
  const deadlineMs = Date.now() + REQUEST_BUDGET_MS;
  const remainingMs = () => deadlineMs - Date.now();
  const stepSignal = (capMs) => (AbortSignal.timeout
    ? AbortSignal.timeout(Math.max(1, Math.min(capMs, remainingMs())))
    : undefined);

  const ip = context?.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown';
  const rate = checkRateLimit(contactHits, ip, { limit: 10, windowMs: 60000 });
  if (!rate.allowed) {
    return json({ ok: false, error: 'Too many requests. Please try again shortly.' }, 429,
      { 'Retry-After': String(rate.retryAfterSeconds) });
  }
  const { status, data: body } = await readJson(req, MAX_BODY_BYTES);
  if (status) return json({ ok: false, error: 'Invalid request' }, status);
  // No silent slicing of validated fields: clean with a generous cap,
  // then reject with the exact field + limit so the visitor can fix it.
  // Limits mirror client + DB checks: name 2-100, email <=254,
  // subject <=200, message 10-5000, phone <=30.
  const name = clean(body?.name, 1000);
  const email = clean(body?.email, 1000);
  const subject = clean(body?.subject, 1000) || 'Website message';
  const message = clean(body?.message, 20000);
  const phone = clean(body?.phone, 1000);
  const invalid = (field, error) => json({ ok: false, code: 'validation_failed', field, error }, 400);
  if (!name) return invalid('name', 'Enter your name.');
  if (name.length < 2) return invalid('name', 'Name is too short — enter at least 2 characters.');
  if (name.length > 100) return invalid('name', 'Name is too long — use at most 100 characters.');
  if (!email) return invalid('email', 'Enter your email address.');
  if (email.length > 254) return invalid('email', 'Email is too long — use at most 254 characters.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return invalid('email', 'Enter a valid email address.');
  if (subject.length > 200) return invalid('subject', 'Subject is too long — use at most 200 characters.');
  if (!message) return invalid('message', 'Enter a message.');
  if (message.length < 10) return invalid('message', 'Message is too short — write at least 10 characters.');
  if (message.length > 5000) return invalid('message', 'Message is too long — use at most 5000 characters.');
  if (phone && phone.length > 30) return invalid('phone', 'Phone is too long — use at most 30 characters.');

  const secret = readEnv('TURNSTILE_SECRET_KEY');
  if (!secret) {
    console.error('contact-submit captcha_not_configured: TURNSTILE_SECRET_KEY unset, refusing lead (fail-closed)');
    return json({ ok: false, code: 'captcha_not_configured', error: 'Could not send your message. Please try again later.' }, 503);
  }
  {
    const token = clean(body?.turnstileToken, 2048);
    if (!token) {
      return json({ ok: false, code: 'captcha_required', error: 'Complete the captcha and try again.' }, 400);
    }

    const verifyBody = new URLSearchParams({ secret, response: token });
    if (ip && ip !== 'unknown') verifyBody.set('remoteip', ip);
    let verifyResponse;
    if (remainingMs() < 300) {
      return json({ ok: false, error: 'Captcha check failed. Please try again.' }, 502);
    }
    try {
      verifyResponse = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: verifyBody,
        signal: stepSignal(3500),
      });
    } catch (err) {
      console.error('contact-submit captcha_verify_network_failed', err?.name || 'error');
      return json({ ok: false, error: 'Captcha check failed. Please try again.' }, 502);
    }

    const verifyPayload = await verifyResponse.json().catch(() => ({}));
    if (!verifyResponse.ok || verifyPayload.success !== true) {
      console.error('contact-submit captcha_failed', verifyResponse.status, verifyPayload['error-codes'] || []);
      return json({ ok: false, error: 'Captcha check failed. Please try again.' }, 403);
    }
    // A token minted for another hostname (same site key reused, loose
    // Cloudflare hostname allowlist) must not verify here.
    const captchaHost = String(verifyPayload.hostname || '').replace(/\.+$/, '').toLowerCase();
    if (!captchaHost || !isAllowedHost(captchaHost, readEnv)) {
      console.error('contact-submit captcha_hostname_mismatch', verifyResponse.status);
      return json({ ok: false, error: 'Captcha check failed. Please try again.' }, 403);
    }
  }

  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const insertKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !insertKey) {
    console.error('contact-submit not_configured', { hasUrl: !!supabaseUrl, hasKey: !!insertKey });
    return json({ ok: false, code: 'not_configured', error: 'Contact form is not configured.' }, 503);
  }

  const row = {
    name,
    email,
    phone,
    subject,
    message,
  };

  if (remainingMs() < 300) {
    return json({ ok: false, code: 'insert_failed', error: 'Could not send your message. Please try again.' }, 502);
  }
  let insertResponse;
  try {
    insertResponse = await fetch(`${supabaseUrl}${INSERT_PATH}`, {
      method: 'POST',
      headers: {
        apikey: insertKey,
        Authorization: `Bearer ${insertKey}`,
        'content-type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(row),
      signal: stepSignal(3500),
    });
  } catch (err) {
    console.error('contact-submit insert_failed network', err?.name || 'error');
    return json({ ok: false, code: 'insert_failed', error: 'Could not send your message. Please try again.' }, 502);
  }

  if (!insertResponse.ok) {
    // Status + PostgREST error code ONLY. The response body must never
    // be logged: constraint violations echo the failing row (name,
    // email, phone, message) in `details`, i.e. lead PII in Netlify logs.
    const errBody = await insertResponse.json().catch(() => ({}));
    const errCode = typeof errBody?.code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(errBody.code)
      ? errBody.code : 'unknown';
    console.error('contact-submit insert_failed', insertResponse.status, errCode);
    if (errCode === '23514') {
      // Check-violation: name the field from the constraint name only
      // (never log/echo details, which contain the row). Specific
      // message instead of a generic failure.
      const text = `${errBody?.message || ''} ${errBody?.details || ''}`;
      const byConstraint = [
        [/name/, 'name', 'Name must be between 2 and 100 characters.'],
        [/email/, 'email', 'Enter a valid email address of at most 254 characters.'],
        [/phone/, 'phone', 'Phone is too long — use at most 30 characters.'],
        [/subject/, 'subject', 'Subject is too long — use at most 200 characters.'],
        [/message/, 'message', 'Message must be between 10 and 5000 characters.'],
      ];
      const hit = byConstraint.find(([re]) => re.test(text));
      if (hit) return json({ ok: false, code: 'validation_failed', field: hit[1], error: hit[2] }, 400);
      return json({ ok: false, code: 'validation_failed', error: 'One field does not meet its length limit — check name (2-100), subject (max 200) and message (10-5000).' }, 400);
    }
    return json({ ok: false, code: 'insert_failed', error: 'Could not send your message. Please try again.' }, 502);
  }

  // Awaited so the runtime does not stop before the email is out; capped by remaining budget.
  const alertBudget = Math.min(2500, remainingMs());
  if (alertBudget >= 300) {
    await sendContactAlert(row, readEnv, { timeoutMs: alertBudget });
  }

  return json({ ok: true }, 201);
};
