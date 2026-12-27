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
import { contactFieldErrors, codePointLength } from '../lib/contactValidation.mjs';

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

function clean(value) {
  if (typeof value !== 'string') return null;
  // NUL/control chars and lone surrogates make Postgres reject the whole
  // insert and the message is lost (#149); strip them, keep \n/\t.
  // No length slice: over-long fields are a validation error below,
  // never silently truncated into a different message.
  const wellFormed = typeof value.toWellFormed === 'function' ? value.toWellFormed() : value;
  const trimmed = wellFormed.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  return trimmed || null;
}
/** Code-point cap, for the Turnstile token only (not user content). */
export function cleanContactField(value, max) {
  const cleaned = clean(value);
  if (!cleaned) return null;
  if (codePointLength(cleaned) <= max) return cleaned;
  return [...cleaned].slice(0, max).join('');
}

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
  const name = clean(body?.name);
  const email = clean(body?.email);
  const subject = clean(body?.subject) || 'Website message';
  const message = clean(body?.message);
  const phone = clean(body?.phone);

  // Same contract as the form and the DB checks (migration 033):
  // code-point lengths (Postgres char_length), strict email, specific
  // field errors. Nothing is truncated. Response keeps the PR #231
  // shape (code/field/error, specific message) and also carries the
  // full fields map of i18n keys for the form.
  const fieldErrors = contactFieldErrors({
    name: name || '', email: email || '', subject, message: message || '', phone: phone || '',
  });
  if (Object.keys(fieldErrors).length) {
    const messages = {
      'contact.form.errName': 'Enter your name.',
      'contact.form.errNameShort': 'Name is too short — enter at least 2 characters.',
      'contact.form.errNameLong': 'Name is too long — use at most 100 characters.',
      'contact.form.errEmail': 'Enter your email address.',
      'contact.form.errEmailLong': 'Email is too long — use at most 254 characters.',
      'contact.form.errEmailInvalid': 'Enter a valid email address.',
      'contact.form.errSubjectLong': 'Subject is too long — use at most 200 characters.',
      'contact.form.errMessage': 'Enter a message.',
      'contact.form.errMessageShort': 'Message is too short — write at least 10 characters.',
      'contact.form.errMessageLong': 'Message is too long — use at most 5000 characters.',
      'contact.form.errPhoneLong': 'Phone is too long — use at most 30 characters.',
    };
    const field = Object.keys(fieldErrors)[0];
    return json({
      ok: false, code: 'validation_failed', field, fields: fieldErrors,
      error: messages[fieldErrors[field]] || 'Please check the highlighted field.',
    }, 400);
  }

  const secret = readEnv('TURNSTILE_SECRET_KEY');
  if (!secret) {
    console.error('contact-submit captcha_not_configured: TURNSTILE_SECRET_KEY unset, refusing lead (fail-closed)');
    return json({ ok: false, code: 'captcha_not_configured', error: 'Could not send your message. Please try again later.' }, 503);
  }
  {
    const token = cleanContactField(body?.turnstileToken, 2048);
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

  // Server-verified generate_lead: written only now that the message
  // is saved, so the dashboard KPI cannot be forged through the track
  // endpoint (which no longer accepts the event from clients at all).
  // Session/visitor ids from the client only join it to the funnel;
  // the event's existence is the server's assertion. Best-effort: a
  // failed analytics insert never fails the saved message, but it is
  // logged instead of vanishing.
  if (remainingMs() >= 500) {
    try {
      const cleanId = (value) => (typeof value === 'string'
        ? value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) : '');
      const lang = body?.lang === 'ar' ? 'ar' : 'en';
      const rawPath = typeof body?.path === 'string' ? body.path.split(/[?#]/)[0] : '/';
      const path = /^\/[A-Za-z0-9/_-]*$/.test(rawPath) && rawPath.length <= 300 ? rawPath : '/';
      const leadRes = await fetch(`${supabaseUrl}/rest/v1/analytics_events`, {
        method: 'POST',
        headers: {
          apikey: insertKey,
          Authorization: `Bearer ${insertKey}`,
          'content-type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify([{
          event_type: 'custom',
          event_name: 'generate_lead',
          path,
          lang,
          session_id: cleanId(body?.session_id),
          visitor_id: cleanId(body?.visitor_id),
          referrer: '',
          utm: {},
          device: {},
          element: {},
          meta: { method: 'contact_form', language: lang, location: 'contact_form', verified: true },
        }]),
        signal: stepSignal(2000),
      });
      if (!leadRes.ok) console.error('contact-submit lead analytics failed', leadRes.status);
    } catch (error) {
      console.error('contact-submit lead analytics failed', error?.name || 'Error');
    }
  }

  // Awaited so the runtime does not stop before the email is out; capped by remaining budget.
  const alertBudget = Math.min(2500, remainingMs());
  if (alertBudget >= 300) {
    await sendContactAlert(row, readEnv, { timeoutMs: alertBudget });
  }

  return json({ ok: true }, 201);
};
