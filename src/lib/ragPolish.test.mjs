// fix8 RAG polish: Escape stale closure, duplicate citation chips,
// isRefusal false-positives on partial answers, index freshness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { citationsFrom, renumberCitations, normalizeCitationUrl, isRefusal } from '../../netlify/lib/rag.mjs';
import { createHandler as chatHandler } from '../../netlify/functions/rag-chat.mjs';
import { createHandler as reindexHandler, fetchIndexStatus } from '../../netlify/functions/rag-reindex.mjs';
import { dedupeCitations } from './ragCitations.mjs';
import { fetchAiIndexStatus, indexFreshness } from './ragAdmin.mjs';

const chunk = (o = {}) => ({ source: 'project', source_id: '1', title: 'Blog', url: '/projects/1', lang: 'en', content: 'x', ...o });

// (a) Escape: handler registered once must read live open state via ref,
// never the initial open=false closure; focus returns to the pill.
test('Escape closes via openRef, not stale closure', () => {
  const s = readFileSync(new URL('../components/style-d/RagChat.jsx', import.meta.url), 'utf8');
  assert.match(s, /const openRef = useRef\(false\)/);
  assert.match(s, /e\.key === 'Escape' && openRef\.current/);
  assert.match(s, /next\(openRef\.current\)/);
  assert.match(s, /openRef\.current = true/);
  assert.match(s, /openRef\.current = false/);
  assert.doesNotMatch(s, /next\(open\)/);
  assert.match(s, /pillRef\.current\?\.focus\(\)/);
  assert.match(s, /dedupeCitations\(m\.citations\)/);
});

// (b) Duplicate chips: same normalized URL collapses server-side, order
// kept, max 3, aliased markers renumber onto the surviving chip.
test('citationsFrom dedupes by normalized URL, aliases renumber', () => {
  const chunks = [
    chunk({ source: 'timeline', source_id: 't1', title: 'ITI', url: '/#experience' }),
    chunk({ source: 'timeline', source_id: 't2', title: 'DEPI', url: '/#experience' }),
    chunk({ source: 'profile', source_id: 'identity', title: 'About', url: '/about-story/' }),
    chunk({ source: 'profile', source_id: 'about', title: 'About 2', url: '/about-story' }),
    chunk({ source_id: '9', title: 'P9', url: '/projects/9' }),
    chunk({ source_id: '10', title: 'P10', url: '/projects/10' }),
  ];
  const c = citationsFrom(chunks, 'A [1] B [2] C [3] D [4] E [5] F [6].');
  assert.deepEqual(c.map((x) => x.url), ['/#experience', '/about-story/', '/projects/9']);
  assert.deepEqual(c.map((x) => x.n), [1, 2, 3]);
  assert.deepEqual(c[0].sourceNs, [1, 2]);
  assert.equal(renumberCitations('A [1] B [2] C [4] D [6].', c), 'A [1] B [1] C [2] D.');
  // distinct anchors / query order / trailing slash normalization
  assert.notEqual(normalizeCitationUrl('/#skills'), normalizeCitationUrl('/#contact'));
  assert.equal(normalizeCitationUrl('/projects/?b=2&a=1'), normalizeCitationUrl('/projects?a=1&b=2'));
  assert.equal(normalizeCitationUrl('//evil.com'), null);
  assert.equal(normalizeCitationUrl('https://evil.com'), null);
});

test('client dedupeCitations keeps order, max 3, drops dup/junk urls', () => {
  const out = dedupeCitations([
    { n: 1, title: 'A', url: '/#experience' }, { n: 2, title: 'B', url: '/#experience' },
    { n: 3, title: 'C', url: '/projects/1/' }, { n: 4, title: 'D', url: '/projects/1' },
    { n: 5, title: 'E', url: '/projects/2' }, { n: 6, title: 'F', url: '/projects/3' },
    { n: 7, title: 'G', url: null }, null, { n: 8, url: '//evil.com' },
  ]);
  assert.deepEqual(out.map((x) => x.n), [1, 3, 5]);
  assert.deepEqual(dedupeCitations(null), []);
});

// (c) Refusal only when it leads; partial answers keep citations (EN+AR).
test('isRefusal: true refusals lead, partials mention gap later', () => {
  for (const s of [
    "I don't have that in the portfolio. Message Moataz on WhatsApp.",
    'I do not have that information [5].',
    'Sorry, I don\'t have his rates.',
    'Sorry. Not in the portfolio.',
    'No. I do not have that detail [1].',
    "Moataz's .NET portfolio doesn't mention pricing [1].",
    "His ASP.NET Core and Node.js portfolio doesn't list rates.",
    'I cannot find his salary.',
    "I don't know his age.",
    'Moataz does not list his rates',
    'The portfolio does not have that',
    'معنديش المعلومة دي في البورتفوليو. كلّم معتز على واتساب.',
    'لا، معنديش المعلومة دي.',
    'مش متاح في البورتفوليو [1]',
    'غير متاح في الموقع',
    'لا يوجد معلومات عن راتبه',
    'مفيش بيانات عن ده',
    'لا يمتلك البورتفوليو هذه المعلومة',
    'لا تتوفر لدي هذه المعلومات [3].',
    'ليس لدى موقع معتز هذه المعلومات',
    'لا توجد معلومات حول مرتبه',
  ]) assert.equal(isRefusal(s), true, s);
  for (const s of [
    'He built a blog with a CMS [1]. His rates are not listed in the portfolio.',
    'He ships APIs with .NET and Node.js [1]. Pricing is not mentioned.',
    'Moataz works with .NET and Angular [1], but no information about his salary is listed.',
    'His strongest skills are C# and Angular [1]; his exact years per skill are not mentioned.',
    'بنى مدونة بلوحة تحكم [1]. لا تتوفر معلومات عن أسعاره في البورتفوليو.',
    'مهاراته الأساسية .NET و Angular [1]، لكن لا توجد معلومات عن مرتبه.',
    'Moataz built Mostashar [1].',
    '', null, undefined,
  ]) assert.equal(isRefusal(s), false, String(s));
});

test('handler: partial answer stays answered with citations; refusal strips', async () => {
  const env = (k) => ({ GEMINI_API_KEY: 'g', SUPABASE_SERVICE_ROLE_KEY: 'svc',
    VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' }[k] || '');
  const core = [
    chunk({ source: 'profile', source_id: 'identity', title: 'Moataz Mohammed', url: '/about-story', content: 'Developer' }),
    chunk({ source: 'skill', source_id: 'all', title: 'Skills', url: '/#skills', content: 'C#, Angular' }),
    chunk({ source: 'project', source_id: 'overview', title: 'All projects', url: '/projects', content: 'Overview' }),
  ];
  const mock = (answer) => async (url) => {
    if (url.includes('embedContent')) return Response.json({ embedding: { values: Array(768).fill(0.1) } });
    if (url.includes('match_rag_chunks')) return Response.json([{ ...chunk(), similarity: 0.9 }]);
    if (url.includes('select=updated_at')) return Response.json([{ updated_at: '2026-12-18T12:00:00Z' }]);
    if (url.includes('/rest/v1/rag_chunks')) return Response.json(core);
    if (url.includes('generateContent')) return Response.json({ candidates: [{ content: { parts: [{ text: answer }] } }] });
    return url.includes('reserve_rag_question') ? Response.json(1) : Response.json({}, { status: 201 });
  };
  const req = () => new Request('https://moatazz.site/.netlify/functions/rag-chat',
    { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://moatazz.site' }, body: JSON.stringify({ question: 'Blog and rates?' }) });
  const partial = await (await chatHandler({ fetchImpl: mock('He built a blog [1]. His rates are not listed.'), env, sleep: async () => {} })(req(), { ip: '7.7.7.1' })).json();
  assert.equal(partial.answered, true);
  assert.deepEqual(partial.citations.map((x) => x.url), ['/projects/1']);
  assert.ok(!('sourceNs' in partial.citations[0]) && !('sourceN' in partial.citations[0]));
  const refusal = await (await chatHandler({ fetchImpl: mock("I don't have that information [1]."), env, sleep: async () => {} })(req(), { ip: '7.7.7.2' })).json();
  assert.equal(refusal.answered, false);
  assert.deepEqual(refusal.citations, []);
});

test('answerCache invalidates when rag_chunks updated_at advances past version TTL', async () => {
  const env = (k) => ({ GEMINI_API_KEY: 'g', SUPABASE_SERVICE_ROLE_KEY: 'svc',
    VITE_SUPABASE_URL: 'https://x.supabase.co' }[k] || '');
  let t = Date.parse('2026-12-18T12:00:00Z');
  let ver = '2026-12-18T12:00:00Z';
  let genCalls = 0;
  const fetchImpl = async (url) => {
    if (url.includes('embedContent')) return Response.json({ embedding: { values: Array(768).fill(0.1) } });
    if (url.includes('match_rag_chunks')) return Response.json([{ ...chunk(), similarity: 0.9 }]);
    if (url.includes('select=updated_at')) return Response.json([{ updated_at: ver }]);
    if (url.includes('/rest/v1/rag_chunks')) return Response.json([chunk({ source: 'profile', source_id: 'identity', title: 'Moataz' })]);
    if (url.includes('generateContent')) {
      genCalls += 1;
      return Response.json({ candidates: [{ content: { parts: [{ text: `Answer v${genCalls} [1].` }] } }] });
    }
    return url.includes('reserve_rag_question') ? Response.json(1) : Response.json({}, { status: 201 });
  };
  const h = chatHandler({ fetchImpl, env, now: () => t, sleep: async () => {} });
  const ask = (ip) => h(new Request('https://moatazz.site/.netlify/functions/rag-chat', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://moatazz.site' },
    body: JSON.stringify({ question: 'What has he built?' }),
  }), { ip }).then((r) => r.json());

  const first = await ask('7.7.8.1');
  assert.match(first.answer, /v1/);
  assert.equal(genCalls, 1);

  t += 5000;
  const cached = await ask('7.7.8.2');
  assert.match(cached.answer, /v1/);
  assert.equal(genCalls, 1);

  t += 31000;
  ver = '2026-12-18T12:05:00Z';
  const fresh = await ask('7.7.8.3');
  assert.match(fresh.answer, /v2/);
  assert.equal(genCalls, 2);
});

// (d) Freshness: max(updated_at) + exact count, admin-gated GET, no Gemini needed.
const NOW = Date.parse('2026-12-17T12:00:00Z');
const statusFetch = ({ updatedAt, total }) => async (url, opts = {}) => {
  if (url.includes('/rest/v1/rag_chunks?select=updated_at')) {
    assert.match(url, /order=updated_at\.desc/);
    assert.equal(opts.headers.Prefer, 'count=exact');
    return new Response(JSON.stringify(updatedAt ? [{ updated_at: updatedAt }] : []),
      { status: 200, headers: { 'content-type': 'application/json', 'content-range': updatedAt ? `0-0/${total}` : `*/${total}` } });
  }
  if (url.includes('/auth/v1/user')) return Response.json({ id: 'u1', factors: [{ status: 'verified' }] });
  if (url.includes('/rpc/is_admin')) return Response.json(true);
  return Response.json({}, { status: 404 });
};
const jwt = (aal) => `h.${Buffer.from(JSON.stringify({ aal })).toString('base64url')}.s`;
const renv = (k) => ({ SUPABASE_SERVICE_ROLE_KEY: 'svc-test',
  VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' }[k] || ''); // no GEMINI key
const getReq = (headers = {}) => new Request('https://moatazz.site/.netlify/functions/rag-reindex', { headers });

test('fetchIndexStatus: fresh, stale >7d, empty/unknown', async () => {
  const fresh = await fetchIndexStatus({ fetchImpl: statusFetch({ updatedAt: '2026-12-16T12:00:00Z', total: 94 }),
    supabaseUrl: 'https://x.supabase.co', serviceKey: 'svc-test', now: () => NOW });
  assert.deepEqual(fresh, { chunks: 94, lastRebuiltAt: '2026-12-16T12:00:00.000Z', ageDays: 1, stale: false });
  const stale = await fetchIndexStatus({ fetchImpl: statusFetch({ updatedAt: '2026-12-01T12:00:00Z', total: 94 }),
    supabaseUrl: 'https://x.supabase.co', serviceKey: 'svc-test', now: () => NOW });
  assert.equal(stale.stale, true); assert.equal(stale.ageDays, 16);
  const empty = await fetchIndexStatus({ fetchImpl: statusFetch({ updatedAt: null, total: 0 }),
    supabaseUrl: 'https://x.supabase.co', serviceKey: 'svc-test', now: () => NOW });
  assert.deepEqual(empty, { chunks: 0, lastRebuiltAt: null, ageDays: null, stale: true });
});

test('GET rag-reindex: AAL2/service-key gated, unauth 401, AAL1 403, no Gemini needed', async () => {
  const h = reindexHandler({ fetchImpl: statusFetch({ updatedAt: '2026-12-16T12:00:00Z', total: 94 }), env: renv, now: () => NOW });
  assert.equal((await h(getReq(), { ip: '8.8.8.1' })).status, 401);
  assert.equal((await h(getReq({ authorization: `Bearer ${jwt('aal1')}` }), { ip: '8.8.8.2' })).status, 403);
  const ok = await h(getReq({ authorization: `Bearer ${jwt('aal2')}` }), { ip: '8.8.8.3' });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.deepEqual(body, { ok: true, chunks: 94, lastRebuiltAt: '2026-12-16T12:00:00.000Z', ageDays: 1, stale: false });
  assert.ok(!JSON.stringify(body).includes('svc-test'));
  const svc = await h(getReq({ 'x-service-key': 'svc-test' }), { ip: '8.8.8.4' });
  assert.equal(svc.status, 200);
  const del = new Request('https://moatazz.site/.netlify/functions/rag-reindex', { method: 'DELETE' });
  assert.equal((await h(del, { ip: '8.8.8.5' })).status, 405);
});

test('admin freshness display: fresh/stale/unknown + status fetch wiring', async () => {
  assert.match(indexFreshness({ chunks: 94, lastRebuiltAt: '2026-12-16T12:00:00Z' }, NOW).message, /Last rebuilt .*94 chunks/);
  assert.equal(indexFreshness({ chunks: 94, lastRebuiltAt: '2026-12-16T12:00:00Z' }, NOW).stale, false);
  const stale = indexFreshness({ chunks: 94, lastRebuiltAt: '2026-12-01T12:00:00Z' }, NOW);
  assert.equal(stale.stale, true); assert.match(stale.message, /over 7 days ago/);
  const unknown = indexFreshness({}, NOW);
  assert.equal(unknown.stale, true); assert.match(unknown.message, /unknown/);

  let seen;
  const out = await fetchAiIndexStatus({ getToken: async () => 'tok', now: NOW,
    fetchImpl: async (url, opts) => { seen = { url, opts };
      return { ok: true, status: 200, json: async () => ({ ok: true, chunks: 94, lastRebuiltAt: '2026-12-16T12:00:00Z' }) }; } });
  assert.equal(seen.opts.method, 'GET');
  assert.equal(seen.opts.headers.authorization, 'Bearer tok');
  assert.equal(out.ok, true); assert.equal(out.stale, false); assert.equal(out.chunks, 94);
  const noTok = await fetchAiIndexStatus({ getToken: async () => '', fetchImpl: async () => { throw new Error('no'); } });
  assert.equal(noTok.ok, false); assert.equal(noTok.stale, true);

  const tab = readFileSync(new URL('../pages/admin-dashboard/components/settings-tabs/AiSettingsTab.jsx', import.meta.url), 'utf8');
  assert.match(tab, /fetchAiIndexStatus/);
  assert.match(tab, /useEffect\(\(\) => \{ loadFreshness\(\); \}/);
  assert.match(tab, /freshness\.message/);
  assert.match(tab, /freshness\?\.stale/);
  assert.match(tab, /Rebuild AI index/);
});
