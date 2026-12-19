// Admin-only RAG reindex + index freshness. POST runs ingestion
// server-side so GEMINI_API_KEY never leaves Netlify env. GET returns
// freshness only (chunk count + last rebuilt time) so the admin AI Chat
// tab can warn when the index is stale instead of rebuild being blind.
// No migration needed: ingestion stamps updated_at=now() on every chunk
// row it upserts and deletes stale rows, so max(updated_at) is the last
// rebuild time and the exact row count is the chunk count.
// Gate (both methods): verifyAdmin (AAL2 when TOTP enrolled, same as
// contact-reply) via Bearer token, OR x-service-key header equal to
// SUPABASE_SERVICE_ROLE_KEY (timing-safe compare) for scripted runs.
// Returns counts/timestamps only; no content, no keys.
import { createHash, timingSafeEqual } from 'node:crypto';
import { checkRateLimit } from '../lib/rateLimit.mjs';
import { clientIpFrom, readEnv, verifyAdmin } from './ga-history.mjs';
import { reindexRag } from '../lib/ragIngest.mjs';

const REQUEST_BUDGET_MS = 9000;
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

export function serviceKeyMatches(given, expected) {
  if (!given || !expected) return false;
  const a = createHash('sha256').update(String(given)).digest();
  const b = createHash('sha256').update(String(expected)).digest();
  return timingSafeEqual(a, b);
}

export const INDEX_STALE_MS = 7 * 24 * 60 * 60 * 1000;

// Freshness from existing rag_chunks rows via PostgREST: newest
// updated_at first, exact count in the content-range header.
export async function fetchIndexStatus({ fetchImpl = fetch, supabaseUrl, serviceKey, now = () => Date.now(), timeoutMs = 4000 } = {}) {
  const r = await fetchImpl(
    `${supabaseUrl}/rest/v1/rag_chunks?select=updated_at&order=updated_at.desc&limit=1`,
    {
      headers: {
        apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
        Prefer: 'count=exact',
      },
      signal: AbortSignal.timeout ? AbortSignal.timeout(Math.max(1, timeoutMs)) : undefined,
    });
  if (!r.ok) throw new Error(`status ${r.status}`);
  const rows = await r.json().catch(() => []);
  const range = r.headers?.get?.('content-range') || '';
  const total = Number(range.split('/')[1]);
  const chunks = Number.isFinite(total) ? total : (Array.isArray(rows) ? rows.length : 0);
  const last = Array.isArray(rows) && rows[0]?.updated_at ? new Date(rows[0].updated_at) : null;
  const lastRebuiltAt = last && Number.isFinite(last.getTime()) ? last.toISOString() : null;
  const ageMs = lastRebuiltAt ? now() - last.getTime() : null;
  return {
    chunks,
    lastRebuiltAt,
    ageDays: ageMs == null ? null : Math.max(0, Math.floor(ageMs / 86400000)),
    // Unknown (empty index / no timestamp) counts as stale: the admin
    // should rebuild rather than trust a silent blank.
    stale: ageMs == null || ageMs > INDEX_STALE_MS,
  };
}

const hits = new Map();
let running = false;
// JSON parse errors and transport exceptions may include private response text.
function failureStage(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'timeout';
  const message = String(error?.message || '');
  if (/^(?:timeout|bad embedding shape|no chunks collected)$/.test(message)) return message;
  if (/^(?:projects|services|skills|skill_categories|portfolio_settings|status|embed|upsert|list|stale delete) (?:\d{3}|invalid response|changed during rebuild|incomplete page)$/.test(message)) return message;
  return 'upstream unavailable';
}
export function createHandler({
  fetchImpl = fetch,
  env = readEnv,
  now = () => Date.now(),
  reindex = reindexRag,
  indexStatus = fetchIndexStatus,
  authHits,
} = {}) {
  return async (req, context) => {
    if (req.method !== 'POST' && req.method !== 'GET') return json(405, { error: 'Method not allowed.' }, { Allow: 'GET, POST' });
    const deadlineMs = now() + REQUEST_BUDGET_MS;
    const remainingMs = () => deadlineMs - now();
    const ip = clientIpFrom(req, context);
    const supabaseUrl = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL') || '').replace(/\/+$/, '');
    const anonKey = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
    const geminiKey = env('GEMINI_API_KEY');
    // Freshness needs no Gemini key; only an actual rebuild does.
    if (!supabaseUrl || !serviceKey || (req.method === 'POST' && !geminiKey)) {
      return json(503, { error: 'RAG reindex is not configured (Gemini / service key).' });
    }
    if (!serviceKeyMatches(req.headers.get('x-service-key'), serviceKey)) {
      const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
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
    }
    if (req.method === 'GET') {
      if (remainingMs() < 250) return json(502, { error: 'Index status failed (timeout).' });
      try {
        const status = await indexStatus({
          fetchImpl,
          supabaseUrl,
          serviceKey,
          now,
          timeoutMs: Math.min(4000, remainingMs()),
        });
        return json(200, { ok: true, ...status });
      } catch (e) {
        return json(502, { error: `Index status failed (${failureStage(e)}).` });
      }
    }
    const recent = (hits.get(ip) || []).filter((t) => now() - t < 3600000);
    if (recent.length >= 5) {
      const retryAfterSeconds = Math.max(1, Math.ceil((3600000 - (now() - recent[0])) / 1000));
      return json(429, { error: 'Reindex limit reached. Try again later.' }, { 'Retry-After': String(retryAfterSeconds) });
    }
    if (running) return json(409, { error: 'Reindex already running.' });
    checkRateLimit(hits, ip, { limit: 5, windowMs: 3600000, nowMs: now() }); // bounded + LRU
    const budgetedFetch = (url, opts = {}) => {
      const left = remainingMs();
      if (left < 250) return Promise.reject(new Error('timeout'));
      const timeoutSig = AbortSignal.timeout ? AbortSignal.timeout(Math.max(1, Math.min(4500, left))) : undefined;
      let signal = timeoutSig || opts.signal;
      if (timeoutSig && opts.signal) {
        signal = typeof AbortSignal.any === 'function' ? AbortSignal.any([opts.signal, timeoutSig]) : timeoutSig;
      }
      return fetchImpl(url, { ...opts, signal });
    };
    running = true;
    let timer;
    try {
      const left = remainingMs();
      if (left < 250) throw new Error('timeout');
      const result = await Promise.race([
        reindex({
          fetchImpl: budgetedFetch, supabaseUrl, serviceKey, geminiKey,
          embedModel: env('GEMINI_EMBED_MODEL') || undefined,
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), Math.max(1, left));
        }),
      ]);
      return json(200, { ok: true, ...result });
    } catch (e) {
      // Stage + status only (e.g. "embed 429"); never upstream bodies/keys.
      return json(502, { error: `Reindex failed (${failureStage(e)}).` });
    } finally {
      if (timer) clearTimeout(timer);
      running = false;
    }
  };
}
export default createHandler();
