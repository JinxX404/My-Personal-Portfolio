// RAG chat: embed question (Gemini) -> pgvector retrieve (Supabase RPC)
// -> grounded answer (Gemini Flash). Keys stay server-side in Netlify env:
// GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY. Optional: GEMINI_MODEL,
// GEMINI_EMBED_MODEL, ALLOWED_ORIGINS / SITE_ORIGIN (extra allowed hosts),
// ALLOW_PREVIEW_ORIGINS=1 (allow *.netlify.app), RAG_DAILY_QUESTION_CAP
// (global daily ceiling, default 500, 0 disables).
// Abuse layers (no Turnstile friction for visitors): application/json
// only, Origin/Sec-Fetch-Site allowlist (same pattern as contact-submit
// and track), 10/min/IP, answer cache, and the global daily cap counted
// from rag_questions so distributed callers cannot drain the free
// Gemini quota. Direct scripted callers can forge Origin; the cap is
// the hard ceiling for them.
import { readEnv } from './ga-history.mjs';
import { checkRateLimit } from '../lib/rateLimit.mjs';
import { isRequestOriginAllowed } from '../lib/originGuard.mjs';
import { rerankChunks, renumberCitations, citationsFrom, cleanQuestion, cleanHistory, retrievalQuery, redactPii, systemPrompt, userPrompt, isArabic, refuseText, cleanAnswer, isRefusal, lexicalChunks } from '../lib/rag.mjs';

const REQUEST_BUDGET_MS = 9000;
const MAX_BODY_BYTES = 8192;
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

// RAG_DAILY_QUESTION_CAP: unset = 500, "0" = deliberately disabled.
// Anything else non-numeric/negative is a config typo: fall back to the
// default ceiling (never silently disable it) and flag it for logging.
export function parseDailyCap(raw) {
  if (raw === '' || raw == null) return { cap: 500, invalid: false };
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) return { cap: 500, invalid: true };
  return { cap: Number.parseInt(text, 10), invalid: false };
}
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const hits = new Map();

export function createHandler({ fetchImpl = fetch, env = readEnv, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  // Repeat standalone questions (suggestion chips) served from memory:
  // saves free-tier quota for genuinely new questions. 30-min TTL.
  const answerCache = new Map();
  const VERSION_TTL_MS = 30000;
  let corpusVer = { value: null, checkedAt: -Infinity };
  const getCorpusVersion = async (supabaseUrl, svc, timeoutFor, remainingMs) => {
    const t = now();
    if (t - corpusVer.checkedAt < VERSION_TTL_MS) return corpusVer.value;
    const prev = corpusVer.value;
    if (remainingMs() < 400) return prev ?? '';
    try {
      const vr = await fetchImpl(
        `${supabaseUrl}/rest/v1/rag_chunks?select=updated_at&order=updated_at.desc&limit=1`,
        { headers: svc, signal: timeoutFor(1500) },
      );
      if (vr.ok) {
        const rows = await vr.json();
        const next = Array.isArray(rows) ? String(rows[0]?.updated_at || '') : '';
        if (prev !== null && next !== prev) answerCache.clear();
        corpusVer = { value: next, checkedAt: t };
        return next;
      }
    } catch {}
    corpusVer = { value: prev ?? '', checkedAt: t };
    return corpusVer.value;
  };
  let capWarned = false;
  // Free-tier Gemini returns transient 5xx/network errors under bursts; retry
  // once inside the remaining request deadline. Never retry 429: each retry
  // burns more free-tier quota and delays the fallback model.
  const fetchRetry = async (url, makeOpts, label, capMs, timeoutFor, remainingMs) => {
    let last;
    for (const wait of [0, 1000]) {
      if (wait) {
        if (remainingMs() <= wait + 400) break;
        await sleep(wait);
      }
      if (remainingMs() < 300) {
        last = last || new Error('timeout');
        break;
      }
      try {
        const r = await fetchImpl(url, makeOpts(timeoutFor(capMs)));
        if (r.ok || ![500, 502, 503, 504].includes(r.status)) return r;
        last = new Error(`${label} ${r.status}`);
      } catch (e) { last = e; }
    }
    throw last || new Error(label);
  };
  return async (req, context) => {
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' }, { Allow: 'POST' });
    // Simple cross-origin posts use text/plain to dodge preflight;
    // requiring JSON forces a preflight this function never approves.
    if (!/^application\/json\b/i.test(req.headers.get('content-type') || '')) {
      return json(415, { error: 'Invalid request.' });
    }
    if (!isRequestOriginAllowed(req, env)) {
      return json(403, { error: 'Invalid request.' });
    }
    const deadlineMs = now() + REQUEST_BUDGET_MS;
    const remainingMs = () => deadlineMs - now();
    const timeoutFor = (capMs) => (AbortSignal.timeout
      ? AbortSignal.timeout(Math.max(1, Math.min(capMs, remainingMs())))
      : undefined);

    const ip = context?.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown';
    const rate = checkRateLimit(hits, ip, { limit: 10, windowMs: 60000, nowMs: now() });
    if (!rate.allowed) {
      return json(429, { error: 'Too many questions. Wait a minute.' },
        { 'Retry-After': String(rate.retryAfterSeconds) });
    }

    const declaredLength = Number(req.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return json(413, { error: 'Question too long.' });
    }
    let payload;
    const raw = await req.text().catch(() => '');
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return json(413, { error: 'Question too long.' });
    try { payload = JSON.parse(raw); } catch { return json(400, { error: 'Invalid request.' }); }
    const question = cleanQuestion(payload?.question);
    if (!question) return json(400, { error: 'Ask a question first.' });
    const history = cleanHistory(payload?.history);
    const hasLatin = /[A-Za-z]/.test(question);
    const lang = isArabic(question) ? 'ar' : hasLatin ? 'en' : (payload?.lang === 'ar' ? 'ar' : 'en');
    // Follow-ups carry no topic: expand retrieval with the previous topic.
    const query = retrievalQuery(question, history);

    const geminiKey = env('GEMINI_API_KEY');
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
    const supabaseUrl = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL') || '').replace(/\/+$/, '');
    if (!geminiKey || !serviceKey || !supabaseUrl) {
      return json(503, { error: lang === 'ar' ? 'المساعد مش متاح دلوقتي. كلّم معتز على واتساب.' : 'Assistant is not available right now. Message Moataz on WhatsApp.' });
    }
    const svc = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' };
    const baseCacheKey = history.length ? null : `${lang}:${redactPii(question).toLowerCase().replace(/\s+/g, ' ')}`;
    if (baseCacheKey && answerCache.size > 0) {
      const ver = await getCorpusVersion(supabaseUrl, svc, timeoutFor, remainingMs);
      const cacheKey = `${ver}:${baseCacheKey}`;
      const hit = answerCache.get(cacheKey);
      if (hit && now() - hit.at < 1800000) return json(200, hit.body);
      if (hit) answerCache.delete(cacheKey);
    }
    // Global daily cap: per-IP limits multiply across IPs/instances, so
    // count today's logged questions (UTC day) as the hard ceiling.
    // Cached answers above bypass it (they cost no quota). Count-query
    // failure fails open: availability over a cap that only matters
    // under sustained abuse, and per-IP limits still apply.
    const { cap: dailyCap, invalid: capInvalid } = parseDailyCap(env('RAG_DAILY_QUESTION_CAP'));
    if (capInvalid && !capWarned) {
      capWarned = true;
      console.error('rag-chat invalid RAG_DAILY_QUESTION_CAP, falling back to default cap 500');
    }
    if (dailyCap > 0 && remainingMs() >= 400) {
      try {
        const dayStart = new Date(now()); dayStart.setUTCHours(0, 0, 0, 0);
        const cr = await fetchImpl(`${supabaseUrl}/rest/v1/rag_questions?select=id&created_at=gte.${dayStart.toISOString()}&limit=1`, {
          headers: { ...svc, Prefer: 'count=exact' }, signal: timeoutFor(1500),
        });
        const total = Number.parseInt((cr.headers.get('content-range') || '').split('/')[1], 10);
        if (!cr.ok || !Number.isFinite(total)) {
          // Fail open (availability), but never silently.
          console.warn('rag-chat daily-cap count failed', cr.status);
        } else if (total >= dailyCap) {
          console.warn('rag-chat daily-cap reached', dailyCap);
          return json(200, { answer: lang === 'ar' ? 'المساعد مشغول دلوقتي. جرّب بعد شوية أو كلّم معتز واتساب.' : 'Assistant is busy right now. Try again shortly or WhatsApp Moataz.', citations: [], answered: false, stage: 'daily-cap' });
        }
      } catch (err) {
        console.warn('rag-chat daily-cap count failed', err?.name || 'error');
      }
    }
    const embedModel = env('GEMINI_EMBED_MODEL') || 'gemini-embedding-001';
    // gemini-2.5-flash is closed to new projects (404 "no longer available
    // to new users", Dec 2026); default to its replacement, fall back once.
    // Fallbacks must be models new projects can use: 2.5-flash-lite is
    // existing-users-only (404 for this project, seen live stage).
    const models = [...new Set([env('GEMINI_MODEL') || 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'])];

    let chunks = [];
    try {
      const er = await fetchRetry(
        `${GEMINI}/${embedModel}:embedContent`,
        (signal) => ({
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
          body: JSON.stringify({ content: { parts: [{ text: query }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: 768 }),
          signal,
        }),
        'embed',
        3500,
        timeoutFor,
        remainingMs,
      );
      if (!er.ok) throw new Error(`embed ${er.status}`);
      const embedding = (await er.json())?.embedding?.values;
      if (!Array.isArray(embedding) || embedding.length !== 768 || !embedding.every(Number.isFinite)) throw new Error('embed shape');
      if (remainingMs() < 300) throw new Error('timeout');
      const mr = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/match_rag_chunks`, {
        method: 'POST', headers: svc,
        body: JSON.stringify({ query_embedding: embedding, match_count: 6, match_lang: lang }),
        signal: timeoutFor(2500),
      });
      if (!mr.ok) throw new Error(`match ${mr.status}`);
      const rows = await mr.json();
      if (!Array.isArray(rows)) throw new Error('match shape');
      chunks = rerankChunks(query, rows);
      // Only enrich matched queries with core context (identity/skills/
      // overview): never let core backfill bypass the refusal gate.
      if (chunks.length > 0 && remainingMs() >= 1500) {
        try {
          const cr = await fetchImpl(`${supabaseUrl}/rest/v1/rag_chunks?select=source,source_id,title,url,lang,content&lang=eq.${lang}&or=(source.eq.profile,source.eq.skill,and(source.eq.project,source_id.eq.overview))&limit=10`, { headers: svc, signal: timeoutFor(1500) });
          if (cr.ok) {
            const coreRows = await cr.json();
            if (Array.isArray(coreRows)) {
              const seen = new Set(chunks.map((c) => `${c.source}:${c.source_id}`));
              for (const c of coreRows) {
                const k = `${c.source}:${c.source_id}`;
                if (!seen.has(k) && typeof c.title === 'string' && typeof c.content === 'string') {
                  seen.add(k); chunks.push({ ...c, similarity: 0, rawSimilarity: 0 });
                }
              }
              chunks = chunks.slice(0, 10);
            }
          }
        } catch (err) {
          console.warn('rag-chat core-context fetch failed', err?.name || 'error');
        }
      }
    } catch (e) {
      // Embedding/match outage (free-tier 429 bursts): fall back to
      // lexical retrieval over same-language chunks so chat still answers.
      if (remainingMs() >= 400) {
        try {
          const lr = await fetchImpl(`${supabaseUrl}/rest/v1/rag_chunks?select=source,source_id,title,url,lang,content&lang=eq.${lang}&limit=200`, { headers: svc, signal: timeoutFor(2000) });
          if (lr.ok) chunks = lexicalChunks(query, await lr.json());
        } catch {}
      }
      if (!chunks.length) {
        // 200, not 502: Cloudflare replaces origin 502 bodies with plain
        // "error code: 502", which breaks the chat UI's JSON parse.
        return json(200, { answer: lang === 'ar' ? 'حصلت مشكلة. جرّب تاني أو كلّم معتز واتساب.' : 'Something went wrong. Try again or WhatsApp Moataz.', citations: [], answered: false, stage: String(e?.message || 'retrieve').slice(0, 40) });
      }
    }

    const log = (answered) => {
      if (remainingMs() < 250) return Promise.resolve();
      return fetchImpl(`${supabaseUrl}/rest/v1/rag_questions`, {
        method: 'POST', headers: svc,
        body: JSON.stringify({ question: redactPii(question), lang, answered, top_similarity: chunks[0]?.similarity ?? null }),
        signal: timeoutFor(1000),
      }).catch(() => {});
    };

    if (!chunks.length) { await log(false); return json(200, { answer: refuseText(lang), citations: [], answered: false }); }

    let lastErr = 'generate';
    for (const model of models) {
      if (remainingMs() < 500) {
        lastErr = 'timeout';
        break;
      }
      try {
        const gr = await fetchRetry(
          `${GEMINI}/${model}:generateContent`,
          (signal) => ({
            method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt({ lang, hasHistory: history.length > 0 }) }] },
              contents: [{ role: 'user', parts: [{ text: userPrompt({ question, chunks, history }) }] }],
              // No sampling params: Gemini 3 models reject temperature etc.
              generationConfig: { maxOutputTokens: 800 },
            }),
            signal,
          }),
          'generate',
          5500,
          timeoutFor,
          remainingMs,
        );
        if (!gr.ok) throw new Error(`generate ${gr.status}`);
        const answer = cleanAnswer((await gr.json())?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').slice(0, 2000));
        if (!answer) throw new Error('empty answer');
        if (isRefusal(answer)) { await log(false); return json(200, { answer: renumberCitations(answer, []), citations: [], answered: false }); }
        await log(true);
        const citations = citationsFrom(chunks, answer);
        const body = { answer: renumberCitations(answer, citations), citations: citations.map(({ sourceN, sourceNs, ...c }) => c), answered: true };
        if (baseCacheKey) {
          const ver = await getCorpusVersion(supabaseUrl, svc, timeoutFor, remainingMs);
          const cacheKey = `${ver}:${baseCacheKey}`;
          if (answerCache.size >= 200) answerCache.delete(answerCache.keys().next().value);
          answerCache.set(cacheKey, { at: now(), body });
        }
        return json(200, body);
      } catch (e) { lastErr = String(e?.message || 'generate').slice(0, 40); }
    }
    await log(false);
    return json(200, { answer: lang === 'ar' ? 'المساعد مشغول دلوقتي. جرّب بعد شوية أو كلّم معتز واتساب.' : 'Assistant is busy right now. Try again shortly or WhatsApp Moataz.', citations: [], answered: false, stage: lastErr });
  };
}
export default createHandler();
