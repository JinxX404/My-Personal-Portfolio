import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BACKUP_ORDER_BY, BACKUP_TABLES, backupFilename, exportBackup, fetchTable } from '../../scripts/backup-export.mjs';
import { deleteFiles, findUnreferenced } from '../../scripts/storage-audit.mjs';
import { UPTIME_PATHS, checkUptime } from '../../scripts/uptime-check.mjs';

test('backup tables cover content, messages, analytics and RAG', () => {
  for (const t of ['projects', 'portfolio_settings', 'contact_submissions', 'analytics_events', 'rag_chunks']) {
    assert.ok(BACKUP_TABLES.includes(t), t);
  }
  assert.ok(BACKUP_TABLES.indexOf('skill_categories') < BACKUP_TABLES.indexOf('skills'));
  assert.equal(BACKUP_ORDER_BY.admin_users, 'user_id.asc');
  assert.match(backupFilename(new Date('2026-12-17T10:00:00Z')), /^backup-2026-12-17T10-00-00-000Z\.json$/);
});

test('fetchTable pages past the row cap with Range headers', async () => {
  const ranges = [];
  const urls = [];
  const fetchImpl = async (url, opts) => {
    urls.push(url);
    ranges.push(opts.headers.Range);
    assert.ok(opts.signal instanceof AbortSignal);
    const from = Number(opts.headers.Range.split('-')[0]);
    const rows = from === 0 ? Array.from({ length: 2 }, (_, i) => ({ id: i })) : [{ id: 2 }];
    return { ok: true, json: async () => rows };
  };
  const rows = await fetchTable(fetchImpl, 'https://x.supabase.co', 'k', 'projects', 2);
  assert.equal(rows.length, 3);
  assert.deepEqual(ranges, ['0-1', '2-3']);
  assert.ok(urls.every((url) => url.includes('?select=*&order=id.asc')));
});

test('backup paging treats an exact page-boundary 416 as clean EOF', async () => {
  const ranges = [];
  const fetchImpl = async (_url, options) => {
    ranges.push(options.headers.Range);
    if (options.headers.Range === '0-1') {
      return { ok: true, status: 200, json: async () => [{ id: 1 }, { id: 2 }] };
    }
    return { ok: false, status: 416 };
  };
  const rows = await fetchTable(fetchImpl, 'https://x.supabase.co', 'secret', 'projects', 2);
  assert.deepEqual(rows, [{ id: 1 }, { id: 2 }]);
  assert.deepEqual(ranges, ['0-1', '2-3']);
});

test('backup paging retries transient 5xx and fails a first-page 416', async () => {
  let attempts = 0;
  const rows = await fetchTable(async () => {
    attempts += 1;
    if (attempts === 1) return { ok: false, status: 503 };
    return { ok: true, status: 200, json: async () => [{ id: 1 }] };
  }, 'https://x.supabase.co', 'secret', 'projects', 2, { retryDelayMs: 0 });
  assert.deepEqual(rows, [{ id: 1 }]);
  assert.equal(attempts, 2);
  await assert.rejects(
    fetchTable(async () => ({ ok: false, status: 416 }), 'https://x.supabase.co', 'secret', 'projects', 2),
    /projects: HTTP 416/,
  );
});

test('storage audit matches URL-encoded and decoded paths without hiding unrelated files', () => {
  const files = [
    { bucket: 'project-images', path: 'case studies/Prøject 20%/cover image.png', name: 'cover image.png' },
    { bucket: 'project-images', path: 'old/unused.png', name: 'unused.png' },
  ];
  const texts = [JSON.stringify({ image: 'https://cdn.example/case%20studies/Pr%C3%B8ject%2020%25/cover%20image.png' })];
  assert.deepEqual(findUnreferenced(files, texts), [files[1]]);
});

test('storage deletes are sent in batches of at most 100 paths', async () => {
  const sizes = [];
  await deleteFiles('https://x.supabase.co', 'secret', 'project-images', Array.from({ length: 205 }, (_, i) => `f-${i}`), {
    fetchImpl: async (_url, options) => {
      sizes.push(JSON.parse(options.body).prefixes.length);
      return { ok: true, json: async () => [] };
    },
  });
  assert.deepEqual(sizes, [100, 100, 5]);
});

test('exportBackup fails loudly on HTTP error, never silently partial', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({}) });
  await assert.rejects(
    exportBackup({ fetchImpl, base: 'https://x.supabase.co', key: 'k', tables: ['projects'] }),
    /projects: HTTP 401/,
  );
});

test('uptime check: all 200 ok, any failure flips ok, no /cv or rag paths', async () => {
  assert.ok(!UPTIME_PATHS.some((p) => p.includes('cv') || p.includes('rag')));
  const fetchImpl = async (url) => {
    if (url.endsWith('/sitemap.xml')) return new Response(
      '<?xml version="1.0"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.org/</loc></url></urlset>',
      { headers: { 'content-type': 'application/xml; charset=utf-8' } },
    );
    if (url.endsWith('/llms.txt')) return new Response('# Portfolio');
    return new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
  };
  const good = await checkUptime({ fetchImpl });
  assert.equal(good.ok, true);
  const bad = await checkUptime({
    fetchImpl: async (url) => url.endsWith('/ar') ? new Response(null, { status: 500 }) : fetchImpl(url),
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.results.find((r) => r.path === '/ar').status, 500);
  for (const [path, type, text] of [
    ['/sitemap.xml', 'text/html', '<html></html>'],
    ['/sitemap.xml', 'application/xml', '<html></html>'],
    ['/sitemap.xml', 'application/xml', '<urlset></urlset>'],
    ['/llms.txt', 'text/plain', '<html></html>'],
    ['/ar', 'text/plain', 'unavailable'],
  ]) {
    const result = await checkUptime({ paths: [path], fetchImpl: async () =>
      new Response(text, { headers: { 'content-type': type } }) });
    assert.equal(result.ok, false);
    assert.equal(result.results[0].status, 200);
    assert.ok(result.results[0].error);
  }
});

test('docs inventory: README + env example name migrations 027 and env inventory', async () => {
  const root = new URL('../../', import.meta.url);
  const readme = await readFile(new URL('README.md', root), 'utf8');
  const env = await readFile(new URL('.env.example', root), 'utf8');
  const runbook = await readFile(new URL('docs/RUNBOOK.md', root), 'utf8');
  assert.match(readme, /025 analytics inserts service-role only/);
  assert.match(readme, /026 contact trigger/);
  assert.match(readme, /027_js_error_events_lockdown/);
  assert.match(readme, /024 RAG chat/);
  for (const name of ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_EMBED_MODEL', 'ALLOWED_ORIGINS', 'CV_IDENTITY_SECRET', 'ALLOW_PREVIEW_ORIGINS', 'RAG_DAILY_QUESTION_CAP', 'ALERT_TO_EMAIL', 'ALERT_FROM_EMAIL']) {
    assert.ok(env.includes(name), `.env.example missing ${name}`);
  }
  assert.match(runbook, /backup:export/);
  assert.match(runbook, /2027-06-09/);
});

test('backup follows a smaller server cap and rejects incomplete ranges', async () => {
  const paged = async (_url, { headers }) => {
    const from = Number(headers.Range.split('-')[0]);
    assert.ok(from < 3);
    return Response.json([{ id: from }], { status: 206, headers: { 'content-range': `${from}-${from}/3` } });
  };
  assert.deepEqual(await fetchTable(paged, 'https://x', 'k', 'projects'), [{ id: 0 }, { id: 1 }, { id: 2 }]);
  await assert.rejects(fetchTable(async () => Response.json([], {
    headers: { 'content-range': '*/3' },
  }), 'https://x', 'k', 'skills'), /inconsistent export/);
});
