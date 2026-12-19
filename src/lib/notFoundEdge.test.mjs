import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import notFoundStatus, { clearProjectExistsCache, config as notFoundConfig } from '../../netlify/edge-functions/not-found-status.mjs';
import { shouldServeNotFound } from './styleD.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Simulates Netlify: the SPA fallback answers the shell as 200 HTML with
// the path's immutable cache header; real files answer with their type.
function run(pathname, upstream, method = 'GET') {
  const request = new Request(`https://moatazz.site${pathname}`, { method });
  return notFoundStatus(request, { next: async () => upstream });
}

const shell = (status = 200) => new Response('<html>shell</html>', {
  status,
  headers: {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'public, max-age=31536000, immutable',
  },
});

test('missing assets answer plain-text 404 no-store, never immutable HTML (#128)', async () => {
  for (const path of ['/assets/nope-xyz.js', '/fonts/nope.woff2', '/screenshot-slices/nope.webp', '/nope.png']) {
    const response = await run(path, shell());
    assert.equal(response.status, 404, path);
    assert.match(response.headers.get('content-type'), /text\/plain/, path);
    assert.equal(response.headers.get('cache-control'), 'no-store', path);
    assert.equal(await response.text(), 'Not found\n', path);
  }
  // Already-404 HTML from the _redirects rule gets the same treatment.
  const redirected = await run('/assets/nope.js', shell(404));
  assert.equal(redirected.status, 404);
  assert.equal(redirected.headers.get('cache-control'), 'no-store');
  // HEAD: headers only.
  const head = await run('/assets/nope.js', shell(), 'HEAD');
  assert.equal(head.status, 404);
  assert.equal(await head.text(), '');
});

test('real files and real pages pass through untouched', async () => {
  const js = new Response('code', { status: 200, headers: { 'content-type': 'text/javascript' } });
  assert.equal(await run('/assets/app-abc.js', js), js);
  const xml = new Response('<urlset/>', { status: 200, headers: { 'content-type': 'application/xml' } });
  assert.equal(await run('/sitemap.xml', xml), xml);
  const page = shell();
  assert.equal(await run('/projects', page), page);
  assert.equal(await run('/projects/', shell()).then((r) => r.status), 200);
});

test('unknown pages still get the SPA shell with 404 + noindex', async () => {
  const response = await run('/nope-xyz', shell());
  assert.equal(response.status, 404);
  assert.match(response.headers.get('content-type'), /text\/html/);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
});

test('redirect rules live in netlify.toml only, public/_redirects removed (AUD-023)', async () => {
  assert.equal(existsSync(join(root, 'public/_redirects')), false, 'public/_redirects must be removed');
  const toml = (await readFile(join(root, 'netlify.toml'), 'utf8')).replace(/\r\n/g, '\n');
  const blocks = [...toml.matchAll(/\[\[redirects\]\]([\s\S]*?)(?=\n\[\[|$)/g)].map((m) => m[1]);
  const rules = blocks.map((block) => ({
    from: block.match(/^\s*from\s*=\s*"([^"]+)"/m)?.[1],
    to: block.match(/^\s*to\s*=\s*"([^"]+)"/m)?.[1],
    status: Number(block.match(/^\s*status\s*=\s*(\d+)/m)?.[1]),
  }));
  const spaIdx = rules.findIndex((r) => r.from === '/*' && r.status === 200);
  assert.ok(spaIdx > 0, 'SPA fallback stays last');
  assert.equal(rules[0].from, '/cv');
  assert.equal(rules[0].to, '/.netlify/functions/cv');
  assert.equal(rules[0].status, 200);
  for (const prefix of ['/assets/*', '/fonts/*', '/screenshot-slices/*', '/image-variants/*']) {
    const idx = rules.findIndex((r) => r.from === prefix && r.status === 404);
    assert.ok(idx > 0 && idx < spaIdx, `${prefix} 404 rule before SPA fallback`);
  }
  for (const alias of ['/ar/sitemap.xml', '/SITEMAP.XML', '/sitemap.xml/']) {
    const idx = rules.findIndex((r) => r.from === alias && r.to === '/sitemap.xml' && r.status === 301);
    assert.ok(idx > 0 && idx < spaIdx, `${alias} 301 rule before SPA fallback`);
  }
  assert.equal(rules.some((r) => r.from === '//*'), false, 'no protocol-relative //* rule');
});

test('missing /assets/*.html overwrites immutable cache and sets noindex (AUD-034)', async () => {
  for (const status of [200, 404]) {
    const response = await run('/assets/missing.html', shell(status));
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.match(response.headers.get('content-type'), /text\/html/);
  }
  const head = await run('/assets/missing.html', shell(404), 'HEAD');
  assert.equal(head.status, 404);
  assert.equal(head.headers.get('cache-control'), 'no-store');
  assert.equal(head.headers.get('x-robots-tag'), 'noindex');
  assert.equal(await head.text(), '');
});

test('multi-slash paths redirect same-origin only, never protocol-relative (AUD-023/AUD-034)', async () => {
  for (const path of ['//projects', '///evil.com', '//evil.com/path']) {
    const response = await run(path, shell());
    assert.equal(response.status, 301, path);
    const location = response.headers.get('location');
    assert.ok(location.startsWith('https://moatazz.site/'), `${path} -> ${location}`);
    assert.doesNotMatch(location, /^\/\//);
  }
});

test('projectExists lookup is cached per edge instance for 30s (AUD-034)', async () => {
  clearProjectExistsCache();
  const prevNetlify = globalThis.Netlify;
  const prevFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.Netlify = {
      env: { get: (k) => ({ VITE_SUPABASE_URL: 'https://proj.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' })[k] || '' },
    };
    globalThis.fetch = async () => {
      calls += 1;
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const id = '11111111-1111-4111-8111-111111111111';
    const first = await run(`/projects/${id}`, shell());
    const second = await run(`/projects/${id}`, shell());
    assert.equal(first.status, 404);
    assert.equal(second.status, 404);
    assert.equal(calls, 1, 'second lookup served from cache');
  } finally {
    globalThis.Netlify = prevNetlify;
    globalThis.fetch = prevFetch;
    clearProjectExistsCache();
  }
});

test('not-found excludedPath and link-preview published_at / error-init.js (AUD-034)', async () => {
  assert.ok(notFoundConfig.excludedPath.includes('/error-init.js'));
  assert.ok(notFoundConfig.excludedPath.includes('/image-variants.json'));
  assert.ok(notFoundConfig.excludedPath.includes('/screenshot-slices.json'));
  assert.ok(notFoundConfig.excludedPath.includes('/.netlify/functions/cv'));
  assert.ok(!notFoundConfig.excludedPath.includes('/assets/*'));
  assert.ok(!notFoundConfig.excludedPath.includes('/.netlify/*'));
  assert.equal(shouldServeNotFound('/error-init.js'), false);
  assert.equal(shouldServeNotFound('/image-variants.json'), false);
  assert.equal(shouldServeNotFound('/screenshot-slices.json'), false);
  const lp = await readFile(join(root, 'netlify/edge-functions/link-preview.mjs'), 'utf8');
  assert.match(lp, /'published_at'/);
  assert.match(lp, /'\/error-init\.js'/);
});

test('/index.html stays 200, not a 404 shell (#128/#151)', async () => {
  const page = shell();
  assert.equal(await run('/index.html', page), page);
});

test('Sheet focus trap does not depend on inline onClose identity (#138)', async () => {
  const src = await readFile(join(root, 'src/components/admin/AdminPrimitives.jsx'), 'utf8');
  assert.match(src, /onCloseRef\.current = onClose/);
  assert.match(src, /\}, \[isOpen\]\);/);
  assert.doesNotMatch(src, /\[isOpen, onClose\]/);
});
