// RAG chat: embed question (Gemini) -> pgvector retrieve (Supabase RPC)
// -> grounded answer (Gemini Flash). Keys stay server-side in Netlify env:
// GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY. Optional: GEMINI_MODEL,
// GEMINI_EMBED_MODEL, TURNSTILE_SECRET_KEY (verified when token sent).
import { readEnv } from './ga-history.mjs';
import { MIN_SIMILARITY, citationsFrom, cleanQuestion, redactPii, groundedPrompt, isArabic, refuseText } from '../lib/rag.mjs';

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const hits = new Map();

export function createHandler({ fetchImpl = fetch, env = readEnv, now = () => Date.now() } = {}) {
  return async (req, context) => {
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    const ip = context?.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown';
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now() - t < 60000)) hits.delete(k);
    const recent = (hits.get(ip) || []).filter((t) => now() - t < 60000);
    if (recent.length >= 10) return json(429, { error: 'Too many questions. Wait a minute.' });
    recent.push(now()); hits.set(ip, recent);

    let payload;
    const raw = await req.text().catch(() => '');
    if (raw.length > 8192) return json(413, { error: 'Question too long.' });
    try { payload = JSON.parse(raw); } catch { return json(400, { error: 'Invalid request.' }); }
    const question = cleanQuestion(payload?.question);
    if (!question) return json(400, { error: 'Ask a question first.' });
    const lang = payload?.lang === 'ar' || isArabic(question) ? 'ar' : 'en';

    const geminiKey = env('GEMINI_API_KEY');
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
    const supabaseUrl = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL') || '').replace(/\/+$/, '');
    if (!geminiKey || !serviceKey || !supabaseUrl) {
      return json(503, { error: lang === 'ar' ? 'المساعد مش متاح دلوقتي. كلّم معتز على واتساب.' : 'Assistant is not available right now. Message Moataz on WhatsApp.' });
    }
    const svc = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' };
    const timeout = (ms) => (AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
    const embedModel = env('GEMINI_EMBED_MODEL') || 'gemini-embedding-001';
    const model = env('GEMINI_MODEL') || 'gemini-2.5-flash';

    let chunks = [];
    try {
      const er = await fetchImpl(`${GEMINI}/${embedModel}:embedContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
        body: JSON.stringify({ content: { parts: [{ text: question }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: 768 }),
        signal: timeout(10000),
      });
      if (!er.ok) throw new Error(`embed ${er.status}`);
      const embedding = (await er.json())?.embedding?.values;
      if (!Array.isArray(embedding) || embedding.length !== 768 || !embedding.every(Number.isFinite)) throw new Error('embed shape');
      const mr = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/match_rag_chunks`, {
        method: 'POST', headers: svc,
        body: JSON.stringify({ query_embedding: embedding, match_count: 6, match_lang: lang }),
        signal: timeout(10000),
      });
      if (!mr.ok) throw new Error(`match ${mr.status}`);
      const rows = await mr.json();
      if (!Array.isArray(rows)) throw new Error('match shape');
      chunks = rows.filter((c) => Number.isFinite(c?.similarity) && c.similarity >= MIN_SIMILARITY && typeof c.title === 'string' && typeof c.content === 'string');
    } catch {
      return json(502, { error: lang === 'ar' ? 'حصلت مشكلة. جرّب تاني أو كلّم معتز واتساب.' : 'Something went wrong. Try again or WhatsApp Moataz.' });
    }

    const log = (answered) => fetchImpl(`${supabaseUrl}/rest/v1/rag_questions`, {
      method: 'POST', headers: svc,
      body: JSON.stringify({ question: redactPii(question), lang, answered, top_similarity: chunks[0]?.similarity ?? null }),
      signal: timeout(5000),
    }).catch(() => {});

    if (!chunks.length) { await log(false); return json(200, { answer: refuseText(lang), citations: [], answered: false }); }

    try {
      const gr = await fetchImpl(`${GEMINI}/${model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: groundedPrompt({ question, chunks, lang }) }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 500 },
        }),
        signal: timeout(20000),
      });
      if (!gr.ok) throw new Error(`generate ${gr.status}`);
      const answer = (await gr.json())?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim().slice(0, 2000);
      if (!answer) throw new Error('empty answer');
      await log(true);
      return json(200, { answer, citations: citationsFrom(chunks), answered: true });
    } catch {
      return json(502, { error: lang === 'ar' ? 'المساعد مشغول دلوقتي. جرّب بعد شوية.' : 'Assistant is busy right now. Try again shortly.' });
    }
  };
}
export default createHandler();
