import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanQuestion, groundedPrompt, citationsFrom, refuseText, isArabic, tokenize, retrievalQuery, redactPii, MIN_SIMILARITY } from '../../netlify/lib/rag.mjs';
import { createHandler } from '../../netlify/functions/rag-chat.mjs';

const CORE_CHUNKS = [
  { source: 'profile', source_id: 'identity', title: 'Moataz Mohammed', url: '/about-story', lang: 'en', content: 'Full-Stack .NET Developer' },
  { source: 'skill', source_id: 'all', title: 'Skills', url: '/#skills', lang: 'en', content: 'C#, ASP.NET Core, Angular' },
  { source: 'project', source_id: 'overview', title: 'All projects', url: '/projects', lang: 'en', content: 'Portfolio overview' },
];

test('cleanQuestion caps and rejects junk', () => {
  assert.equal(cleanQuestion('  hi  '), 'hi');
  assert.equal(cleanQuestion('x'), null);
  assert.equal(cleanQuestion(42), null);
  assert.equal(cleanQuestion('a'.repeat(900)).length, 500);
});
test('grounded prompt refuses invention, cites sources', () => {
  const p = groundedPrompt({ question: 'Skills?', lang: 'en', chunks: [{ title: 'Skills', content: 'C#, Angular' }] });
  assert.match(p, /ONLY from the sources/); assert.match(p, /\[1\] Skills/);
});
test('citations dedupe, arabic detect/refuse', () => {
  const c = citationsFrom([{ source: 'project', source_id: '1', title: 'A', url: '/projects/1' },
    { source: 'project', source_id: '1', title: 'A', url: '/projects/1' }], 'Built A [1].');
  assert.equal(c.length, 1);
  // uncited chunks never dumped
  assert.equal(citationsFrom([{ source: 'project', source_id: '1', title: 'A', url: '/projects/1' }], 'No cite.').length, 0);
  assert.ok(isArabic('مهاراته إيه؟')); assert.match(refuseText('ar'), /واتساب/);
});
test('migration is service-only pgvector', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/024_rag_chat.sql', import.meta.url), 'utf8');
  assert.match(sql, /create extension if not exists vector/);
  assert.match(sql, /revoke all on public\.rag_chunks/);
  assert.match(sql, /match_rag_chunks/);
});
const env = (k) => ({ GEMINI_API_KEY: 'g', SUPABASE_SERVICE_ROLE_KEY: 's', VITE_SUPABASE_URL: 'https://x.supabase.co' })[k] || '';
const req = (body, headers = {}) => new Request('https://moatazz.site/.netlify/functions/rag-chat', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://moatazz.site', ...headers }, body: JSON.stringify(body) });
test('handler answers grounded with citations', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('embedContent')) return Response.json({ embedding: { values: Array(768).fill(0.1) } });
    if (url.includes('match_rag_chunks')) return Response.json([{ source: 'project', source_id: '1', title: 'Blog', url: '/projects/1', lang: 'en', content: 'A blog', similarity: 0.9 }]);
    if (url.includes('select=updated_at')) return Response.json([{ updated_at: '2026-12-18T12:00:00Z' }]);
    if (url.includes('/rest/v1/rag_chunks')) return Response.json(CORE_CHUNKS);
    if (url.includes('generateContent')) return Response.json({ candidates: [{ content: { parts: [{ text: 'He built a blog [1].' }] } }] });
    return url.includes('reserve_rag_question') ? Response.json(1) : Response.json({}, { status: 201 });
  };
  const res = await createHandler({ fetchImpl, env })(req({ question: 'What built?' }), { ip: '1.1.1.1' });
  const data = await res.json();
  assert.equal(res.status, 200); assert.match(data.answer, /blog/); assert.equal(data.citations[0].url, '/projects/1');
});
test('handler refuses when nothing retrieved, 503 without key', async () => {
  const logs = [];
  let genCalls = 0;
  const fetchImpl = async (url, opts) => {
    if (url.includes('embedContent')) return Response.json({ embedding: { values: Array(768).fill(0.1) } });
    if (url.includes('match_rag_chunks')) return Response.json([{ source: 'project', source_id: '1', title: 'Blog', url: '/projects/1', lang: 'en', content: 'A blog', similarity: MIN_SIMILARITY - 0.1 }]);
    if (url.includes('select=updated_at')) return Response.json([{ updated_at: '2026-12-18T12:00:00Z' }]);
    if (url.includes('/rest/v1/rag_chunks')) return Response.json(CORE_CHUNKS);
    if (url.includes('generateContent')) { genCalls++; return Response.json({ candidates: [{ content: { parts: [{ text: 'Should not run' }] } }] }); }
    if (url.includes('reserve_rag_question')) return Response.json(1);
    if (url.includes('rag_questions?id=eq.') && opts?.method === 'PATCH') { logs.push(JSON.parse(opts.body)); return Response.json({}, { status: 200 }); }
    return Response.json([]);
  };
  const res = await createHandler({ fetchImpl, env })(req({ question: 'Price?' }), { ip: '2.2.2.2' });
  assert.equal((await res.json()).answered, false);
  assert.equal(genCalls, 0);
  assert.equal(logs[0]?.top_similarity, null);
  const noKey = await createHandler({ fetchImpl, env: () => '' })(req({ question: 'Hi there?' }), { ip: '3.3.3.3' });
  assert.equal(noKey.status, 503);
});

test('quota drain: cross-origin, text/plain, sec-fetch cross-site rejected before any upstream call', async () => {
  let calls = 0;
  const fetchImpl = async (url) => { calls++; return url.includes('reserve_rag_question') ? Response.json(1) : Response.json({}, { status: 201 }); };
  const h = createHandler({ fetchImpl, env });
  const evil = await h(req({ question: 'Skills?' }, { origin: 'https://evil.example' }), { ip: '9.9.9.1' });
  assert.equal(evil.status, 403);
  const plain = await h(req({ question: 'Skills?' }, { 'content-type': 'text/plain' }), { ip: '9.9.9.2' });
  assert.equal(plain.status, 415);
  const noType = await h(new Request('https://moatazz.site/.netlify/functions/rag-chat', { method: 'POST', body: '{}' }), { ip: '9.9.9.3' });
  assert.equal(noType.status, 415);
  const crossSite = await h(req({ question: 'Skills?' }, { 'sec-fetch-site': 'cross-site' }), { ip: '9.9.9.4' });
  assert.equal(crossSite.status, 403);
  const lookalike = await h(req({ question: 'Skills?' }, { origin: 'https://moatazz.site.evil.example' }), { ip: '9.9.9.5' });
  assert.equal(lookalike.status, 403);
  assert.equal(calls, 0);
});
test('quota drain: www/localhost/extra origins allowed, preview only when enabled', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('embedContent')) return Response.json({ embedding: { values: Array(768).fill(0.1) } });
    if (url.includes('match_rag_chunks')) return Response.json([{ source: 'project', source_id: '1', title: 'Blog', url: '/projects/1', lang: 'en', content: 'A blog', similarity: 0.9 }]);
    if (url.includes('select=updated_at')) return Response.json([{ updated_at: '2026-12-18T12:00:00Z' }]);
    if (url.includes('/rest/v1/rag_chunks')) return Response.json(CORE_CHUNKS);
    if (url.includes('generateContent')) return Response.json({ candidates: [{ content: { parts: [{ text: 'He built a blog [1].' }] } }] });
    return url.includes('reserve_rag_question') ? Response.json(1) : Response.json({}, { status: 201 });
  };
  const h = createHandler({ fetchImpl, env });
  for (const [i, origin] of ['https://www.moatazz.site', 'http://localhost:5173', 'http://127.0.0.1:8888'].entries()) {
    const res = await h(req({ question: `What built ${i}?` }, { origin }), { ip: `8.8.8.${i}` });
    assert.equal(res.status, 200, origin);
  }
  const previewOff = await h(req({ question: 'What built?' }, { origin: 'https://deploy-preview-1--moatazportfolio.netlify.app' }), { ip: '8.8.8.9' });
  assert.equal(previewOff.status, 403);
  const envPreview = (k) => k === 'ALLOW_PREVIEW_ORIGINS' ? '1' : env(k);
  const previewOn = await createHandler({ fetchImpl, env: envPreview })(
    req({ question: 'What built preview?' }, { origin: 'https://deploy-preview-1--moatazportfolio.netlify.app' }), { ip: '8.8.8.10' });
  assert.equal(previewOn.status, 200);
});
test('daily cap: at ceiling returns busy without embed/generate; cache still serves', async () => {
  let embedCalls = 0; let genCalls = 0;
  const fetchImpl = async (url) => {
    if (url.includes('reserve_rag_question')) return Response.json(null);
    if (url.includes('embedContent')) { embedCalls++; return Response.json({ embedding: { values: Array(768).fill(0.1) } }); }
    if (url.includes('generateContent')) { genCalls++; return Response.json({ candidates: [{ content: { parts: [{ text: 'x [1].' }] } }] }); }
    return url.includes('reserve_rag_question') ? Response.json(1) : Response.json({}, { status: 201 });
  };
  const res = await createHandler({ fetchImpl, env })(req({ question: 'Skills?' }), { ip: '7.7.7.1' });
  const data = await res.json();
  assert.equal(res.status, 200); assert.equal(data.answered, false); assert.equal(data.stage, 'daily-cap');
  assert.match(data.answer, /busy/); assert.equal(embedCalls, 0); assert.equal(genCalls, 0);
  const ar = await createHandler({ fetchImpl, env })(req({ question: 'مهاراته إيه؟', lang: 'ar' }), { ip: '7.7.7.2' });
  assert.match((await ar.json()).answer, /مشغول/);
});
test('daily cap: reservation success answers; reservation failure fails closed; cap 0 still reserves unlimited', async () => {
  const base = async (url) => {
    if (url.includes('embedContent')) return Response.json({ embedding: { values: Array(768).fill(0.1) } });
    if (url.includes('match_rag_chunks')) return Response.json([{ source: 'project', source_id: '1', title: 'Blog', url: '/projects/1', lang: 'en', content: 'A blog', similarity: 0.9 }]);
    if (url.includes('select=updated_at')) return Response.json([{ updated_at: '2026-12-18T12:00:00Z' }]);
    if (url.includes('/rest/v1/rag_chunks')) return Response.json(CORE_CHUNKS);
    if (url.includes('generateContent')) return Response.json({ candidates: [{ content: { parts: [{ text: 'He built a blog [1].' }] } }] });
    return url.includes('reserve_rag_question') ? Response.json(1) : Response.json({}, { status: 201 });
  };
  assert.equal((await (await createHandler({ fetchImpl: base, env })(req({ question: 'Below cap?' }), { ip: '7.7.7.3' })).json()).answered, true);
  // Fail-closed: a broken reservation spends no Gemini quota.
  let embedCalls = 0;
  const broken = async (url, opts) => {
    if (url.includes('reserve_rag_question')) throw new Error('down');
    if (url.includes('embedContent')) embedCalls++;
    return base(url, opts);
  };
  const brokenRes = await (await createHandler({ fetchImpl: broken, env })(req({ question: 'Broken reservation?' }), { ip: '7.7.7.4' })).json();
  assert.equal(brokenRes.answered, false);
  assert.equal(brokenRes.stage, 'reservation-failed');
  assert.equal(embedCalls, 0);
  // Cap 0 = unlimited, but the reservation row is still the log.
  let reserveBody = null;
  const counting = async (url, opts) => {
    if (url.includes('reserve_rag_question')) reserveBody = JSON.parse(opts.body);
    return base(url, opts);
  };
  const envOff = (k) => k === 'RAG_DAILY_QUESTION_CAP' ? '0' : env(k);
  assert.equal((await (await createHandler({ fetchImpl: counting, env: envOff })(req({ question: 'Cap off?' }), { ip: '7.7.7.5' })).json()).answered, true);
  assert.equal(reserveBody.daily_cap, 0);
});

test('redactPii covers punctuation and Arabic-Indic phone formats without breaking years or UUIDs', () => {
  assert.equal(redactPii('Call (010) 123-4567'), 'Call [phone]');
  assert.equal(redactPii('Call 0100.123.4567'), 'Call [phone]');
  assert.equal(redactPii('Call 0100/123/4567'), 'Call [phone]');
  assert.equal(redactPii('رقمي ٠١٠٠١٢٣٤٥٦٧'), 'رقمي [phone]');
  assert.equal(redactPii('اتصل +٢٠ ١٠٠ ١٢٣ ٤٥٦٧'), 'اتصل [phone]');
  assert.equal(redactPii('Studied 2021-2025 with 3 projects'), 'Studied 2021-2025 with 3 projects');
  assert.equal(redactPii('عنده ٣ مشاريع'), 'عنده ٣ مشاريع');
  const id = '12345678-1234-1234-1234-123456789012';
  assert.equal(redactPii(`Project ${id}`), `Project ${id}`);
});

test('tokenize handles Arabic diacritics, letter normalization, short tech terms, and final-alif non-followups', () => {
  const arTokens = tokenize('مطوّر تطبيقات عن بُعد');
  assert.ok(arTokens.includes('مطور'));
  assert.ok(arTokens.includes('بعد'));
  assert.deepEqual(tokenize('خبره'), tokenize('خبرة'));
  assert.deepEqual(tokenize('أسيوط'), tokenize('اسيوط'));
  assert.deepEqual(tokenize('مستشفى'), tokenize('مستشفي'));
  assert.ok(tokenize('سنة').includes('سنه'));

  const tech = tokenize('AI CV JS TS C# .NET EF DB UI UX');
  for (const term of ['ai', 'cv', 'js', 'ts', 'c#', '.net', 'ef', 'db', 'ui', 'ux']) {
    assert.ok(tech.includes(term), `missing ${term}`);
  }

  const hist = [{ role: 'user', text: 'Tell me about Mostashar' }, { role: 'assistant', text: 'Mostashar is a legal app [1].' }];
  const qJava = 'عايز اعرف تفاصيل أكتر عن كل المشروعات والتطبيقات اللي اشتغل عليها معتز محمد باستخدام لغة جافا';
  const qThanks = 'لو سمحت عايز أعرف قائمة المهارات والتقنيات الأساسية اللي معتز محمد بيستخدمها في شغله اليومي شكرا';
  assert.equal(retrievalQuery(qJava, hist), qJava);
  assert.equal(retrievalQuery(qThanks, hist), qThanks);
  assert.match(retrievalQuery('وفكرته إيه؟', hist), /Mostashar/);
});
