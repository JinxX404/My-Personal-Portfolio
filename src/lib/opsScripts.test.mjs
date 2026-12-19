import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BACKUP_TABLES, backupFilename, exportBackup, fetchTable } from '../../scripts/backup-export.mjs';
import { UPTIME_PATHS, checkUptime } from '../../scripts/uptime-check.mjs';

test('backup tables cover content, messages, analytics and RAG', () => {
  for (const t of ['projects', 'portfolio_settings', 'contact_submissions', 'analytics_events', 'rag_chunks']) {
    assert.ok(BACKUP_TABLES.includes(t), t);
  }
  assert.match(backupFilename(new Date('2026-12-17T10:00:00Z')), /^backup-2026-12-17T10-00-00-000Z\.json$/);
});

test('fetchTable pages past the row cap with Range headers', async () => {
  const ranges = [];
  const fetchImpl = async (url, opts) => {
    ranges.push(opts.headers.Range);
    const from = Number(opts.headers.Range.split('-')[0]);
    const rows = from === 0 ? Array.from({ length: 2 }, (_, i) => ({ id: i })) : [{ id: 2 }];
    return { ok: true, json: async () => rows };
  };
  const rows = await fetchTable(fetchImpl, 'https://x.supabase.co', 'k', 'projects', 2);
  assert.equal(rows.length, 3);
  assert.deepEqual(ranges, ['0-1', '2-3']);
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
