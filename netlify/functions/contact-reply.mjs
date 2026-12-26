// Admin reply to a contact message, sent via Resend from the verified
// ALERT_EMAIL_FROM sender, Reply-To the owner inbox (ALERT_EMAIL_TO).
// Gate: verifyAdmin (AAL2 when TOTP enrolled), same as ga-history.
import { readJson } from '../lib/readJson.mjs';
import { clientIpFrom, readEnv, verifyAdmin } from './ga-history.mjs';
import { checkRateLimit } from '../lib/rateLimit.mjs';
import { alertConfig } from '../lib/contactAlert.mjs';

const REQUEST_BUDGET_MS = 9000;
const MAX_BODY_BYTES = 65536;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

const json = (status, body, extraHeaders = {}) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  },
});
const clean = (v, max) => {
  if (typeof v !== 'string') return null;
  const t = (v.toWellFormed ? v.toWellFormed() : v)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (!t) return null;
  const c = t.slice(0, max);
  return c.toWellFormed ? c.toWellFormed() : c.replace(/[\ud800-\udbff]$/, '');
};
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function buildReplyEmail({ message, subject, body, from, replyTo }) {
  const quoted = `\n\n---\nOn ${message.created_at || ''}, ${message.name} wrote:\n${String(message.message || '').split('\n').map((l) => `> ${l}`).join('\n')}`;
  return {
    from, to: [message.email], reply_to: replyTo,
    subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 200),
    text: body + quoted,
    html: `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,Tahoma,Arial,sans-serif;color:#141412;line-height:1.6"><div dir="auto" style="white-space:pre-wrap;font-size:15px">${esc(body)}</div><hr style="border:none;border-top:1px solid #e5e0d5;margin:24px 0"><div dir="auto" style="white-space:pre-wrap;font-size:13px;color:#6b675c">${esc(`On ${message.created_at || ''}, ${message.name} wrote:\n${message.message || ''}`)}</div></body></html>`,
  };
}

const hits = new Map();
export function createHandler({ fetchImpl = fetch, env = readEnv, now = () => Date.now(), authHits } = {}) {
  return async (req, context) => {
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' }, { Allow: 'POST' });
    const deadlineMs = now() + REQUEST_BUDGET_MS;
    const remainingMs = () => deadlineMs - now();
    const stepSignal = (capMs) => (AbortSignal.timeout
      ? AbortSignal.timeout(Math.max(1, Math.min(capMs, remainingMs())))
      : undefined);

    const ip = clientIpFrom(req, context);
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
    const supabaseUrl = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL')).replace(/\/+$/, '');
    const anonKey = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');
    const verified = await verifyAdmin({
      fetchImpl,
      supabaseUrl,
      anonKey,
      token,
      ip,
      now,
      deadlineMs,
      ...(authHits ? { authHits } : {}),
    });
    if (!verified.ok) {
      return json(
        verified.status,
        { error: verified.error },
        verified.retryAfterSeconds ? { 'Retry-After': String(verified.retryAfterSeconds) } : {},
      );
    }

    const rate = checkRateLimit(hits, ip, { limit: 30, windowMs: 3600000, nowMs: now() });
    if (!rate.allowed) return json(429, { error: 'Reply limit reached. Try again later.' }, { 'Retry-After': String(rate.retryAfterSeconds) });

    const { status, data: payload } = await readJson(req, MAX_BODY_BYTES);
    if (status) return json(status, { error: status === 413 ? 'Reply too large.' : 'Invalid request.' });
    const messageId = clean(payload?.messageId, 64);
    const subject = clean(payload?.subject, 1000);
    const body = clean(payload?.body, 20000);
    if (!messageId || !UUID_RE.test(messageId)) return json(400, { code: 'validation_failed', field: 'messageId', error: 'Invalid message.' });
    if (!subject) return json(400, { code: 'validation_failed', field: 'subject', error: 'Enter a reply subject.' });
    if (subject.length > 200) return json(400, { code: 'validation_failed', field: 'subject', error: 'Reply subject is too long — use at most 200 characters.' });
    if (!body) return json(400, { code: 'validation_failed', field: 'body', error: 'Enter reply text.' });
    if (body.length > 10000) return json(400, { code: 'validation_failed', field: 'body', error: 'Reply text is too long — use at most 10000 characters.' });
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
    const config = alertConfig(env);
    if (!serviceKey || !config) return json(503, { error: 'Email sending is not configured (Resend / service key).' });
    const svc = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' };

    if (remainingMs() < 300) return json(502, { error: 'Could not load the message.' });
    let message;
    try {
      const r = await fetchImpl(`${supabaseUrl}/rest/v1/contact_submissions?id=eq.${messageId}&select=*`, {
        headers: svc,
        signal: stepSignal(2500),
      });
      if (!r.ok) {
        console.error('contact-reply lookup_failed', r.status);
        return json(502, { error: 'Could not load the message.' });
      }
      const rows = await r.json();
      if (!Array.isArray(rows)) return json(502, { error: 'Could not load the message.' });
      message = rows[0];
    } catch { return json(502, { error: 'Could not load the message.' }); }
    if (!message?.email) return json(404, { error: 'Message not found.' });

    if (remainingMs() < 400) {
      return json(502, { error: 'Email could not be sent (timeout). Draft kept.' });
    }
    const replyTo = config.to[0];
    let resendId = null; let sendError = null;
    try {
      const r = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify(buildReplyEmail({ message, subject, body, from: config.from, replyTo })),
        signal: stepSignal(3500),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) sendError = `Resend ${r.status}`;
      else resendId = data.id || null;
    } catch { sendError = 'Resend unreachable'; }

    // Record delivery status either way; failed replies stay visible.
    let reply = null;
    if (remainingMs() >= 250) {
      try {
        const r = await fetchImpl(`${supabaseUrl}/rest/v1/contact_replies`, {
          method: 'POST', headers: { ...svc, Prefer: 'return=representation' },
          body: JSON.stringify({ message_id: messageId, subject, body, sent_to: message.email, resend_id: resendId, status: sendError ? 'failed' : 'sent', error: sendError }),
          signal: stepSignal(2500),
        });
        if (r.ok) reply = (await r.json())[0] || null;
      } catch { /* reported below */ }
    }
    if (sendError) return json(502, { error: `Email could not be sent (${sendError}). Draft kept.`, reply });
    if (!reply) return json(502, { error: 'Email sent but could not be saved to the thread.', sent: true });

    let statusUpdated = true;
    if (remainingMs() >= 250) {
      try {
        const patchRes = await fetchImpl(`${supabaseUrl}/rest/v1/contact_submissions?id=eq.${messageId}&select=id`, {
          method: 'PATCH', headers: { ...svc, Prefer: 'return=representation' }, body: JSON.stringify({ status: 'replied' }), signal: stepSignal(2000),
        });
        const updated = patchRes.ok ? await patchRes.json() : [];
        if (!updated?.[0]?.id) {
          statusUpdated = false;
          console.error('contact-reply status_patch_failed', patchRes.status);
        }
      } catch (err) {
        statusUpdated = false;
        console.error('contact-reply status_patch_failed', err?.name || 'error');
      }
    } else {
      statusUpdated = false;
      console.error('contact-reply status_patch_failed', 'budget_exhausted');
    }
    if (!statusUpdated) {
      return json(201, {
        ok: true,
        reply,
        statusUpdated: false,
        warning: 'Reply sent and saved, but message status could not be marked replied.',
      });
    }
    return json(201, { ok: true, reply });
  };
}
export default createHandler();
