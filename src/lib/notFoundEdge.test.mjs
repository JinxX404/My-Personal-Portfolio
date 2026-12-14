import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import notFoundStatus from '../../netlify/edge-functions/not-found-status.mjs';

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

test('redirect rules 404 missing asset prefixes before the SPA fallback', async () => {
  const redirects = await readFile(join(root, 'public/_redirects'), 'utf8');
  const lines = redirects.trim().split('\n');
  assert.equal(lines[0], '/cv /.netlify/functions/cv 200', '/cv stays first');
  for (const prefix of ['/assets/*', '/fonts/*', '/screenshot-slices/*']) {
    const at = lines.findIndex((line) => line.startsWith(`${prefix} `));
    assert.ok(at > 0 && lines[at].endsWith(' 404'), `${prefix} 404 rule`);
    assert.ok(at < lines.findIndex((line) => line.startsWith('/* ')), `${prefix} before SPA fallback`);
  }
  const toml = await readFile(join(root, 'netlify.toml'), 'utf8');
  assert.match(toml, /from = "\/assets\/\*"\s*\n\s*to = "\/index\.html"\s*\n\s*status = 404/);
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
