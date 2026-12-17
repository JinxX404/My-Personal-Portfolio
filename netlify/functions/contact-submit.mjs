// Contact endpoint. This function is the only writer of
// contact_submissions (#126): migration 018 drops the anon INSERT policy,
// so there is no browser fallback to a direct insert.
// - Without TURNSTILE_SECRET_KEY the insert still succeeds, so a
//   half-configured captcha cannot take the form offline.
// - With RESEND_API_KEY, ALERT_EMAIL_TO and ALERT_EMAIL_FROM set, a new
//   message also sends an email alert; without them it is skipped silently.
//   A failed email never fails the request: the message is already saved.
// - Inserts require SUPABASE_SERVICE_ROLE_KEY. Without it the function
//   answers 503 not_configured instead of inserting with the anon key:
//   an anon insert would bypass Turnstile/rate-limit/alert and, after
//   migration 018, is rejected by RLS anyway.
import { sendContactAlert } from '../lib/contactAlert.mjs';

const INSERT_PATH = '/rest/v1/contact_submissions';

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
    headers: { 'content-type': 'application/json', ...extraHeaders },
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
  const origin = req.headers.get('origin');
  if (origin) {
    try {
      const host = new URL(origin).hostname.replace(/\.+$/, '');
      const extraHosts = (readEnv('ALLOWED_ORIGINS') || readEnv('SITE_ORIGIN')).split(',').map((s) => { try { return new URL(s.trim()).hostname; } catch { return s.trim(); } }).filter(Boolean);
      if (!['moatazz.site', 'www.moatazz.site', 'localhost', '127.0.0.1', ...extraHosts].includes(host)
        && !(readEnv('ALLOW_PREVIEW_ORIGINS') === '1' && host.endsWith('.netlify.app'))) {
        return json({ ok: false, error: 'Invalid request' }, 403);
      }
    } catch { return json({ ok: false, error: 'Invalid request' }, 403); }
  }
  const ip = context?.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown';
  const nowMs = Date.now();
  const hits = (contactHits.get(ip) || []).filter((t) => nowMs - t < 60000);
  if (hits.length >= 10) return json({ ok: false, error: 'Too many requests. Please try again shortly.' }, 429);
  hits.push(nowMs); contactHits.set(ip, hits);
  if (contactHits.size > 10000) contactHits.delete(contactHits.keys().next().value);
  let body;
  try {
    const text = await req.text();
    if (new TextEncoder().encode(text).length > 32768) {
      return json({ ok: false, error: 'Invalid request' }, 413);
    }
    body = JSON.parse(text);
  } catch {
    return json({ ok: false, error: 'Invalid request' }, 400);
  }

  const name = clean(body?.name, 200);
  const email = clean(body?.email, 320);
  const subject = clean(body?.subject, 200) || 'Website message';
  const message = clean(body?.message, 5000);

  if (!name || !email || !message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ ok: false, error: 'Name, email and message are required.' }, 400);
  }

  const secret = readEnv('TURNSTILE_SECRET_KEY');
  if (secret) {
    const token = clean(body?.turnstileToken, 2048);
    if (!token) {
      return json({ ok: false, code: 'captcha_required', error: 'Complete the captcha and try again.' }, 400);
    }

    const verifyBody = new URLSearchParams({ secret, response: token });
    let verifyResponse;
    try {
      verifyResponse = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: verifyBody,
        signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
      });
    } catch {
      return json({ ok: false, error: 'Captcha check failed. Please try again.' }, 502);
    }

    const verifyPayload = await verifyResponse.json().catch(() => ({}));
    if (!verifyResponse.ok || verifyPayload.success !== true) {
      console.error('contact-submit captcha_failed', verifyResponse.status, verifyPayload['error-codes'] || []);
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
    phone: clean(body?.phone, 50),
    subject,
    message,
  };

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
      signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
    });
  } catch {
    return json({ ok: false, code: 'insert_failed', error: 'Could not send your message. Please try again.' }, 502);
  }

  if (!insertResponse.ok) {
    console.error('contact-submit insert_failed', insertResponse.status, (await insertResponse.text().catch(() => '')).slice(0, 300));
    return json({ ok: false, code: 'insert_failed', error: 'Could not send your message. Please try again.' }, 502);
  }

  // Awaited so the runtime does not stop before the email is out; capped by a timeout.
  await sendContactAlert(row, readEnv);

  return json({ ok: true }, 201);
};
