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
import { timingSafeEqual } from 'node:crypto';
import { checkRateLimit } from '../lib/rateLimit.mjs';
import { readEnv, verifyAdmin } from './ga-history.mjs';
import { reindexRag } from '../lib/ragIngest.mjs';

const json = (status, body, extraHeaders = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extraHeaders },
});

export function serviceKeyMatches(given, expected) {
  if (!given || !expected) return false;
  const a = Buffer.from(String(given)); const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

export const INDEX_STALE_MS = 7 * 24 * 60 * 60 * 1000;

// Freshness from existing rag_chunks rows via PostgREST: newest
// updated_at first, exact count in the content-range header.
export async function fetchIndexStatus({ fetchImpl = fetch, supabaseUrl, serviceKey, now = () => Date.now() } = {}) {
  const r = await fetchImpl(
    `${supabaseUrl}/rest/v1/rag_chunks?select=updated_at&order=updated_at.desc&limit=1`,
    {
      headers: {
        apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
        Prefer: 'count=exact',
      },
      signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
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
export function createHandler({ fetchImpl = fetch, env = readEnv, now = () => Date.now(), reindex = reindexRag, indexStatus = fetchIndexStatus } = {}) {
  return async (req, context) => {
    if (req.method !== 'POST' && req.method !== 'GET') return json(405, { error: 'Method not allowed.' });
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
      const verified = await verifyAdmin({ fetchImpl, supabaseUrl, anonKey, token });
      if (!verified.ok) return json(verified.status, { error: verified.error });
    }
    if (req.method === 'GET') {
      try {
        const status = await indexStatus({ fetchImpl, supabaseUrl, serviceKey, now });
        return json(200, { ok: true, ...status });
      } catch (e) {
        return json(502, { error: `Index status failed (${String(e?.message || 'unknown').slice(0, 80)}).` });
      }
    }
    const ip = context?.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown';
    const recent = (hits.get(ip) || []).filter((t) => now() - t < 3600000);
    if (recent.length >= 5) {
      const retryAfterSeconds = Math.max(1, Math.ceil((3600000 - (now() - recent[0])) / 1000));
      return json(429, { error: 'Reindex limit reached. Try again later.' }, { 'Retry-After': String(retryAfterSeconds) });
    }
    if (running) return json(409, { error: 'Reindex already running.' });
    checkRateLimit(hits, ip, { limit: 5, windowMs: 3600000, nowMs: now() }); // bounded + LRU
    running = true;
    try {
      const result = await reindex({
        fetchImpl, supabaseUrl, serviceKey, geminiKey,
        embedModel: env('GEMINI_EMBED_MODEL') || undefined,
      });
      return json(200, { ok: true, ...result });
    } catch (e) {
      // Stage + status only (e.g. "embed 429"); never upstream bodies/keys.
      return json(502, { error: `Reindex failed (${String(e?.message || 'unknown').slice(0, 80)}).` });
    } finally { running = false; }
  };
}
export default createHandler();
