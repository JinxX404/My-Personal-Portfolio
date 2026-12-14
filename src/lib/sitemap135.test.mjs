import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import sitemapHandler, { loadProjectRows } from '../../netlify/functions/sitemap.mjs';

test('settings query uses the /rest/v1/ prefix and newest row (#135)', async () => {
  const source = await readFile(new URL('../../netlify/functions/sitemap.mjs', import.meta.url), 'utf8');
  assert.match(source, /\/rest\/v1\/portfolio_settings\?select=updated_at&order=updated_at\.desc&limit=1/);
  assert.doesNotMatch(source, /loadRows\('portfolio_settings/);
});

test('project rows paginate past the PostgREST 1000-row cap (#135)', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    const offset = Number(new URL(url).searchParams.get('offset'));
    const count = offset === 0 ? 1000 : 3;
    return {
      ok: true,
      json: async () => Array.from({ length: count }, (_, i) => ({ id: `p-${offset + i}` })),
    };
  };
  const rows = await loadProjectRows({
    fetchImpl,
    supabaseUrl: 'https://example.supabase.co',
    anonKey: 'anon',
  });
  assert.equal(rows.length, 1003);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /limit=1000&offset=0/);
  assert.match(urls[1], /limit=1000&offset=1000/);
});

test('non-GET/HEAD sitemap requests are 405 (#135)', async () => {
  const response = await sitemapHandler({ method: 'POST' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, HEAD');
});

test('sitemap response carries security headers (#135)', async () => {
  const response = await sitemapHandler({ method: 'GET' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.match(response.headers.get('strict-transport-security'), /includeSubDomains/);
  const body = await response.text();
  assert.match(body, /moatazz\.site\/privacy/);
});

test('static fallback sitemap includes privacy EN+AR (#135)', async () => {
  const fallback = await readFile(new URL('../../public/sitemap.xml', import.meta.url), 'utf8');
  assert.match(fallback, /<loc>https:\/\/moatazz\.site\/privacy<\/loc>/);
  assert.match(fallback, /<loc>https:\/\/moatazz\.site\/ar\/privacy<\/loc>/);
  assert.equal((fallback.match(/<url>/g) || []).length, 8);
});
