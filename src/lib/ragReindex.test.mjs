import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, serviceKeyMatches } from '../../netlify/functions/rag-reindex.mjs';
import { collectChunks, embedChunks, normalizeEmbedding, reindexRag } from '../../netlify/lib/ragIngest.mjs';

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
    if (url.includes('/rest/v1/services') || url.includes('/rest/v1/skill_categories')) return Response.json([]);
    if (url.includes('/rest/v1/skills')) return Response.json([{ name: 'C#' }, { name: 'Angular' }]);
    if (url.includes('/rest/v1/portfolio_settings')) return Response.json([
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
  assert.equal(serviceKeyMatches('svc', 'svc-test'), false);
  assert.equal(serviceKeyMatches('svc-test-extra', 'svc-test'), false);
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
  assert.ok(rows.every((row) => {
    const norm = Math.sqrt(row.embedding.reduce((sum, v) => sum + v * v, 0));
    return Math.abs(norm - 1) < 1e-6;
  }));
  assert.deepEqual(normalizeEmbedding([0, 0, 0]), [0, 0, 0]);
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.includes('id=in.(99)')));
  const embed = calls.find((c) => c.url.includes('batchEmbedContents'));
  assert.equal(embed.headers['x-goog-api-key'], 'gem-test');
});

test('partial reads stop before spending quota or changing the active index', async () => {
  for (const table of ['projects', 'services', 'skills', 'skill_categories', 'portfolio_settings']) {
    const { calls, fetchImpl } = mockFetch();
    const failOne = async (url, opts) => url.includes('/' + table + '?')
      ? new Response('private upstream details', { status: 503 }) : fetchImpl(url, opts);
    await assert.rejects(reindexRag({ fetchImpl: failOne, supabaseUrl: 'https://x', serviceKey: 'k' }),
      { message: table + ' 503' });
    assert.ok(calls.every(c => c.method === 'GET' && !c.url.includes('/rag_chunks')));
  }
});

test('source paging follows the server cap and bounds the project overview in both languages', async () => {
  const { fetchImpl } = mockFetch();
  const ranges = [];
  const paged = async (url, opts) => {
    if (!url.includes('/projects?')) return fetchImpl(url, opts);
    assert.match(url, /order=id\.asc/);
    ranges.push(opts.headers.Range);
    const start = Number(opts.headers.Range.split('-')[0]);
    assert.ok(start < 20);
    return Response.json(Array.from({ length: 10 }, (_, i) => ({
      id: start + i, title: 'Portfolio project with a lengthy display title ' + (start + i),
    })), { status: 206, headers: { 'Content-Range': `${start}-${start + 9}/20` } });
  };
  const chunks = await collectChunks({ fetchImpl: paged, supabaseUrl: 'https://x', serviceKey: 'k' });
  assert.deepEqual(ranges, ['0-999', '10-1009']);
  for (const lang of ['en', 'ar']) {
    const overview = chunks.filter(c => c.lang === lang && c.source_id.startsWith('overview'));
    assert.ok(overview.length >= 2);
    assert.match(overview.at(-1).content, /title 19/);
    assert.ok(overview.every(c => c.content.length <= 800));
  }
});

test('refuse malformed source data and changed page totals', async () => {
  const { fetchImpl } = mockFetch();
  for (const invalid of [true, false]) {
    const broken = async (url, opts) => {
      if (!url.includes('/skills?')) return fetchImpl(url, opts);
      if (invalid) return Response.json({ message: 'not a row array' });
      const range = opts.headers.Range === '0-999' ? '0-0/2' : '1-1/3';
      return Response.json([{ name: 'C#' }], { headers: { 'Content-Range': range } });
    };
    await assert.rejects(collectChunks({ fetchImpl: broken, supabaseUrl: 'https://x', serviceKey: 'k' }),
      invalid ? /skills invalid response/ : /skills changed during rebuild/);
  }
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

test('reindex and status do not echo upstream exception text', async () => {
  const fail = async () => { throw new Error('invalid JSON: private response'); };
  const handler = createHandler({ env, indexStatus: fail, reindex: fail });
  for (const method of ['GET', 'POST']) {
    const res = await handler(new Request('https://example.org', {
      method, headers: { 'x-service-key': 'svc-test' },
    }), { ip: '9.9.8.2' });
    assert.equal(res.status, 502);
    assert.doesNotMatch(await res.text(), /private response/);
  }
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

test('collectChunks: lang isolation, no PII in about, services/levels/philosophy/socials, localized AR titles, collision-safe timeline IDs, <= 800 chars', async () => {
  const calls = [];
  const longTextEn = 'English architecture details '.repeat(45);
  const longTextAr = 'تفاصيل معمارية عربية مفصلة '.repeat(45);
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('/rest/v1/projects')) return Response.json([{
      id: 'p1',
      title: 'Mostashar', title_ar: 'مستشار',
      description: 'Legal app', description_ar: 'تطبيق قانوني',
      technologies: ['C#', 'React'],
      content_sections: [{ title: 'Architecture', title_ar: 'الهندسة', content: longTextEn, content_ar: longTextAr }],
    }]);
    if (url.includes('/rest/v1/services')) {
      assert.match(url, /published=eq\.true/);
      assert.match(url, /order=order_index\.asc/);
      return Response.json([{
        id: 's1', title: 'Full-Stack Apps', title_ar: 'تطبيقات ويب متكاملة',
        description: 'End-to-end builds', description_ar: 'تطوير كامل',
        deliverables: [{ text: 'API', text_ar: 'واجهة برمجية' }], order_index: 1,
      }]);
    }
    if (url.includes('/rest/v1/skills')) return Response.json([
      { name: 'C#', name_ar: 'سي شارب', level: 92, category_id: 'c1', order_index: 1 },
      { name: 'React', name_ar: 'ريأكت', level: 85, category_id: 'c2', order_index: 2 },
    ]);
    if (url.includes('/rest/v1/skill_categories')) return Response.json([
      { id: 'c1', title: 'Backend', title_ar: 'الخلفية' },
      { id: 'c2', title: 'Frontend', title_ar: 'الواجهة' },
    ]);
    if (url.includes('/rest/v1/portfolio_settings')) {
      assert.match(url, /order=updated_at\.desc&limit=1/);
      return Response.json([{
        profile: {
          full_name: 'Moataz Mohammed', full_name_ar: 'معتز محمد',
          title: 'Full-Stack .NET Developer', title_ar: 'مطوّر Full-Stack .NET',
          location: 'Assiut, Egypt', location_ar: 'أسيوط، مصر',
          bio: 'English bio only', bio_ar: 'نبذة عربية فقط',
          intro: 'English intro only', intro_ar: 'مقدمة عربية فقط',
          email: 'secret@example.com', phone: '01001234567', whatsapp: '201001234567',
          cv_url: 'https://cdn.example.com/cv.pdf', avatar: 'https://cdn.example.com/avatar.png',
          experience_years: 2,
        },
        social_links: { github: 'https://github.com/JinxX404', linkedin: 'https://linkedin.com/in/moatazxi', email: 'mailto:secret@example.com' },
        career_data: {
          philosophy: 'Ship clear maintainable software',
          philosophy_ar: 'ابني برامج واضحة وسهلة الصيانة',
          timeline: [
            { id: '1', title: 'ITI', title_ar: 'معهد تكنولوجيا المعلومات', description: 'Track EN', description_ar: 'مسار عربي' },
            { title: 'DEPI', title_ar: 'مبادرة مصر الرقمية', description: 'No explicit id', description_ar: 'بدون معرف' },
          ],
        },
      }]);
    }
    return Response.json([], { status: 404 });
  };

  const chunks = await collectChunks({ fetchImpl, supabaseUrl: 'https://x.supabase.co', serviceKey: 'svc-test' });
  assert.ok(!calls.some((u) => u.includes('/rest/v1/site_settings')), 'dead site_settings fallback removed');
  assert.ok(chunks.every((c) => c.content.length <= 800), 'every chunk stays <= 800 chars');

  const projEn = chunks.filter((c) => c.source === 'project' && c.source_id.startsWith('p1') && c.lang === 'en');
  const projAr = chunks.filter((c) => c.source === 'project' && c.source_id.startsWith('p1') && c.lang === 'ar');
  assert.ok(projEn.length > 1, 'long project chunked');
  assert.ok(projEn.every((c) => !c.content.includes('تفاصيل معمارية')));
  assert.ok(projAr.every((c) => !c.content.includes('English architecture')));
  assert.equal(projAr[0].title, 'مستشار');

  const aboutEn = chunks.find((c) => c.source_id === 'about' && c.lang === 'en');
  const aboutAr = chunks.find((c) => c.source_id === 'about' && c.lang === 'ar');
  assert.equal(aboutAr.title, 'عن معتز محمد');
  assert.ok(!aboutEn.content.includes('نبذة عربية فقط'));
  assert.ok(!aboutAr.content.includes('English bio only'));
  for (const leak of ['secret@example.com', '01001234567', '201001234567', 'cv.pdf', 'avatar.png']) {
    assert.ok(!aboutEn.content.includes(leak), `leaked ${leak} in EN about`);
    assert.ok(!aboutAr.content.includes(leak), `leaked ${leak} in AR about`);
  }

  const srvEn = chunks.find((c) => c.source === 'service' && c.lang === 'en');
  const srvAr = chunks.find((c) => c.source === 'service' && c.lang === 'ar');
  assert.equal(srvEn.url, '/#services');
  assert.equal(srvAr.url, '/ar/#services');
  assert.equal(srvAr.title, 'الخدمات');
  assert.match(srvEn.content, /Full-Stack Apps/);
  assert.match(srvAr.content, /تطبيقات ويب متكاملة/);

  const skillEn = chunks.find((c) => c.source === 'skill' && c.lang === 'en');
  const skillAr = chunks.find((c) => c.source === 'skill' && c.lang === 'ar');
  assert.match(skillEn.content, /C# \(level 92\)/);
  assert.match(skillAr.content, /سي شارب \(level 92\)/);

  const philEn = chunks.find((c) => c.source_id === 'philosophy' && c.lang === 'en');
  const philAr = chunks.find((c) => c.source_id === 'philosophy' && c.lang === 'ar');
  assert.equal(philEn.url, '/about-story');
  assert.equal(philAr.url, '/ar/about-story');
  assert.match(philEn.content, /Ship clear maintainable software/);
  assert.match(philAr.content, /ابني برامج واضحة/);

  const contactEn = chunks.find((c) => c.source_id === 'contact' && c.lang === 'en');
  assert.match(contactEn.content, /https:\/\/github\.com\/JinxX404/);
  assert.match(contactEn.content, /https:\/\/linkedin\.com\/in\/moatazxi/);
  assert.ok(!contactEn.content.includes('secret@example.com'));

  const tlEn = chunks.filter((c) => c.source === 'timeline' && c.lang === 'en');
  const tlAr = chunks.filter((c) => c.source === 'timeline' && c.lang === 'ar');
  assert.equal(new Set(tlEn.map((c) => c.source_id)).size, 2);
  assert.equal(tlAr[0].title, 'معهد تكنولوجيا المعلومات');
  assert.equal(tlAr[1].title, 'مبادرة مصر الرقمية');
});

test('reindexRag paginates rag_chunks past 1000 rows and handles HTTP 416 EOF cleanly', async () => {
  const deleted = [];
  const fetchImpl = async (url, opts = {}) => {
    if (url.includes('batchEmbedContents')) {
      const n = JSON.parse(opts.body).requests.length;
      return Response.json({ embeddings: Array.from({ length: n }, () => ({ values: Array(768).fill(0.1) })) });
    }
    if (url.includes('/rest/v1/projects')) return Response.json([{ id: 'p1', title: 'Blog', description: 'A blog' }]);
    if (url.includes('/rest/v1/services') || url.includes('/rest/v1/skills') || url.includes('/rest/v1/skill_categories')) return Response.json([]);
    if (url.includes('/rest/v1/portfolio_settings')) return Response.json([{ profile: { full_name: 'Moataz' }, career_data: { timeline: [] } }]);
    if (url.includes('/rest/v1/rag_chunks') && opts.method === 'POST') return new Response(null, { status: 201 });
    if (url.includes('/rest/v1/rag_chunks?select=id,source,source_id,lang')) {
      assert.match(url, /order=id\.asc/);
      const range = opts.headers?.Range || opts.headers?.range || '';
      if (range === '0-999') {
        return Response.json(Array.from({ length: 1000 }, (_, i) => ({ id: i + 1, source: 'project', source_id: `old-${i}`, lang: 'en' })));
      }
      if (range === '1000-1999') return new Response(null, { status: 416 });
    }
    if (url.includes('/rest/v1/rag_chunks?id=in.')) {
      deleted.push(url);
      return new Response(null, { status: 204 });
    }
    return Response.json({}, { status: 404 });
  };

  const out = await reindexRag({ fetchImpl, supabaseUrl: 'https://x.supabase.co', serviceKey: 'svc-test', geminiKey: 'gem-test' });
  assert.equal(out.staleDeleted, 1000);
  assert.equal(deleted.length, 5, 'batched deletes in groups of 200');
});
