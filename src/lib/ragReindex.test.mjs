import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, serviceKeyMatches } from '../../netlify/functions/rag-reindex.mjs';
import { collectChunks, embedChunks, reindexRag } from '../../netlify/lib/ragIngest.mjs';

const env = (k) => ({
  GEMINI_API_KEY: 'gem-test', SUPABASE_SERVICE_ROLE_KEY: 'svc-test',
  VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon',
}[k] || '');
const req = (headers = {}) => new Request('https://moatazz.site/.netlify/functions/rag-reindex',
  { method: 'POST', headers });

// Mock Supabase REST + Gemini embed; records calls.
function mockFetch({ stale = true } = {}) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });
    if (url.includes('batchEmbedContents')) {
      const n = JSON.parse(opts.body).requests.length;
      return Response.json({ embeddings: Array.from({ length: n }, () => ({ values: Array(768).fill(0.1) })) });
    }
    if (url.includes('/rest/v1/projects')) return Response.json([
      { id: 'p1', title: 'Blog', title_ar: 'مدونة', description: 'A blog', description_ar: 'مدونة شخصية', technologies: ['React'] }]);
    if (url.includes('/rest/v1/skills')) return Response.json([{ name: 'C#' }, { name: 'Angular' }]);
    if (url.includes('/rest/v1/site_settings')) return Response.json([
      { profile: { full_name: 'Moataz Mohammed', full_name_ar: 'معتز محمد', title: 'Full-Stack .NET Developer', title_ar: 'مطوّر Full-Stack .NET', bio: 'Bio', bio_ar: 'سيرة', location: 'Assiut, Egypt' },
        career_data: { timeline: [{ id: 't1', title: 'ITI', title_ar: 'ITI', description: 'Track', description_ar: 'مسار' }] } }]);
    if (url.includes('/rest/v1/rag_chunks') && opts.method === 'POST') return new Response(null, { status: 201 });
    if (url.includes('/rest/v1/rag_chunks?select=')) return Response.json(stale
      ? [{ id: 99, source: 'project', source_id: 'gone', lang: 'en' }] : []);
    if (url.includes('/rest/v1/rag_chunks?id=in.')) return new Response(null, { status: 204 });
    if (url.includes('/auth/v1/user')) return Response.json({ id: 'u1', factors: [{ status: 'verified' }] });
    if (url.includes('/rpc/is_admin')) return Response.json(true);
    return Response.json({}, { status: 404 });
  };
  return { fetchImpl, calls };
}
const jwt = (aal) => `h.${Buffer.from(JSON.stringify({ aal })).toString('base64url')}.s`;

test('serviceKeyMatches is exact and empty-safe', () => {
  assert.ok(serviceKeyMatches('svc-test', 'svc-test'));
  assert.equal(serviceKeyMatches('svc-tesx', 'svc-test'), false);
  assert.equal(serviceKeyMatches('', 'svc-test'), false);
  assert.equal(serviceKeyMatches('svc-test', ''), false);
  assert.equal(serviceKeyMatches(null, null), false);
});

test('collectChunks builds EN+AR chunks incl. contact/hiring', async () => {
  const { fetchImpl } = mockFetch();
  const chunks = await collectChunks({ fetchImpl, supabaseUrl: 'https://x.supabase.co', serviceKey: 'svc-test' });
  // project x2, overview x2, skills x2, identity x2, about x2, contact x2, timeline x2
  assert.equal(chunks.length, 14);
  assert.equal(chunks.filter((c) => c.lang === 'ar').length, 7);
  const idAr = chunks.find((c) => c.source_id === 'identity' && c.lang === 'ar');
  assert.match(idAr.content, /الاسم: معتز محمد/); assert.match(idAr.content, /البورتفوليو/);
  assert.ok(!idAr.content.includes('محفظة'));
  assert.match(chunks.find((c) => c.source_id === 'identity' && c.lang === 'en').content, /Name: Moataz Mohammed/);
  assert.ok(chunks.some((c) => c.source_id === 'contact' && c.lang === 'ar'));
  assert.ok(chunks.every((c) => c.url.startsWith('/')));
});

test('reindexRag embeds, upserts, deletes stale, returns counts', async () => {
  const { fetchImpl, calls } = mockFetch();
  const r = await reindexRag({ fetchImpl, supabaseUrl: 'https://x.supabase.co', serviceKey: 'svc-test', geminiKey: 'gem-test' });
  assert.deepEqual(r, { chunks: 14, byLang: { en: 7, ar: 7 }, staleDeleted: 1 });
  const up = calls.find((c) => c.url.includes('rag_chunks?on_conflict'));
  const rows = JSON.parse(up.body);
  assert.equal(rows.length, 14);
  assert.ok(rows.every((row) => row.embedding.length === 768 && row.updated_at));
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.includes('id=in.(99)')));
  const embed = calls.find((c) => c.url.includes('batchEmbedContents'));
  assert.equal(embed.headers['x-goog-api-key'], 'gem-test');
});

test('embedChunks rejects bad shape and upstream failure without body leak', async () => {
  await assert.rejects(() => embedChunks([{ content: 'x' }], {
    geminiKey: 'k', fetchImpl: async () => Response.json({ embeddings: [{ values: [1, 2] }] }),
  }), /bad embedding shape/);
  await assert.rejects(() => embedChunks([{ content: 'x' }], {
    geminiKey: 'k', fetchImpl: async () => new Response('secret detail', { status: 429 }),
  }), /^Error: embed 429$/);
});

test('handler: service-key header runs reindex, returns counts only', async () => {
  const { fetchImpl } = mockFetch();
  const res = await createHandler({ fetchImpl, env })(req({ 'x-service-key': 'svc-test' }), { ip: '9.9.9.1' });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(data, { ok: true, chunks: 14, byLang: { en: 7, ar: 7 }, staleDeleted: 1 });
  assert.ok(!JSON.stringify(data).includes('svc-test') && !JSON.stringify(data).includes('gem-test'));
});

test('handler: no auth 401, wrong service key falls to admin check, AAL1 403, AAL2 admin ok', async () => {
  const { fetchImpl } = mockFetch();
  const h = createHandler({ fetchImpl, env });
  assert.equal((await h(req(), { ip: '9.9.9.2' })).status, 401);
  assert.equal((await h(req({ 'x-service-key': 'wrong' }), { ip: '9.9.9.3' })).status, 401);
  assert.equal((await h(req({ authorization: `Bearer ${jwt('aal1')}` }), { ip: '9.9.9.4' })).status, 403);
  const ok = await h(req({ authorization: `Bearer ${jwt('aal2')}` }), { ip: '9.9.9.5' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).chunks, 14);
});

test('handler: GET is freshness (401 unauth), 405 other methods, 503 unconfigured, 502 stage-only on embed failure', async () => {
  const { fetchImpl } = mockFetch();
  const h = createHandler({ fetchImpl, env });
  const get = new Request('https://moatazz.site/.netlify/functions/rag-reindex');
  assert.equal((await h(get, { ip: '9.9.9.6' })).status, 401);
  const del = new Request('https://moatazz.site/.netlify/functions/rag-reindex', { method: 'DELETE' });
  assert.equal((await h(del, { ip: '9.9.9.6' })).status, 405);
  const noEnv = createHandler({ fetchImpl, env: () => '' });
  assert.equal((await noEnv(req({ 'x-service-key': 'svc-test' }), { ip: '9.9.9.7' })).status, 503);
  const failing = async (url, opts) => url.includes('batchEmbedContents')
    ? new Response('quota detail with key', { status: 429 }) : fetchImpl(url, opts);
  const res = await createHandler({ fetchImpl: failing, env })(req({ 'x-service-key': 'svc-test' }), { ip: '9.9.9.8' });
  assert.equal(res.status, 502);
  const body = await res.text();
  assert.match(body, /embed 429/);
  assert.ok(!body.includes('quota detail'));
});
