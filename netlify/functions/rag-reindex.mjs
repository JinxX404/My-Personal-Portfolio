// Admin-only RAG reindex: runs ingestion server-side so GEMINI_API_KEY
// never leaves Netlify env. Gate: verifyAdmin (AAL2 when TOTP enrolled,
// same as contact-reply) via Bearer token, OR x-service-key header equal
// to SUPABASE_SERVICE_ROLE_KEY (timing-safe compare) for scripted runs.
// Returns chunk counts only; no content, no keys.
import { timingSafeEqual } from 'node:crypto';
import { readEnv, verifyAdmin } from './ga-history.mjs';
import { reindexRag } from '../lib/ragIngest.mjs';

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

export function serviceKeyMatches(given, expected) {
  if (!given || !expected) return false;
  const a = Buffer.from(String(given)); const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

const hits = new Map();
let running = false;
export function createHandler({ fetchImpl = fetch, env = readEnv, now = () => Date.now(), reindex = reindexRag } = {}) {
  return async (req, context) => {
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    const supabaseUrl = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL') || '').replace(/\/+$/, '');
    const anonKey = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
    const geminiKey = env('GEMINI_API_KEY');
    if (!supabaseUrl || !serviceKey || !geminiKey) {
      return json(503, { error: 'RAG reindex is not configured (Gemini / service key).' });
    }
    if (!serviceKeyMatches(req.headers.get('x-service-key'), serviceKey)) {
      const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
      const verified = await verifyAdmin({ fetchImpl, supabaseUrl, anonKey, token });
      if (!verified.ok) return json(verified.status, { error: verified.error });
    }
    const ip = context?.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown';
    const recent = (hits.get(ip) || []).filter((t) => now() - t < 3600000);
    if (recent.length >= 5) return json(429, { error: 'Reindex limit reached. Try again later.' });
    if (running) return json(409, { error: 'Reindex already running.' });
    recent.push(now()); hits.set(ip, recent);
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
