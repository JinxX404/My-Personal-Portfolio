import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('#143 unused tailwind plugins are gone from package.json and lockfile', () => {
  const pkg = JSON.parse(read('../../package.json'));
  const lock = read('../../package-lock.json');
  for (const name of ['@tailwindcss/typography', '@tailwindcss/aspect-ratio']) {
    assert.equal(pkg.devDependencies[name], undefined, name);
    assert.equal(pkg.dependencies[name], undefined, name);
    assert.ok(!lock.includes(`node_modules/${name}`), `${name} still in lockfile`);
  }
  // forms is kept deliberately (base input styles relied on implicitly).
  assert.ok(pkg.dependencies['@tailwindcss/forms']);
  assert.match(read('../../tailwind.config.js'), /require\('@tailwindcss\/forms'\)/);
});

test('#144 raster icons are regenerated from favicon.svg (Style D mark)', async () => {
  const sharp = (await import('sharp')).default;
  const hasGeneratedAssets = existsSync(fileURLToPath(new URL('../../public/icon-maskable-512.png', import.meta.url)));
  for (const [file, size] of [
    ['favicon-32.png', 32], ['apple-touch-icon.png', 180],
    ['icon-192.png', 192], ['icon-512.png', 512],
    ...(hasGeneratedAssets ? [['icon-maskable-512.png', 512]] : []),
  ]) {
    const meta = await sharp(fileURLToPath(new URL(`../../public/${file}`, import.meta.url))).metadata();
    assert.equal(meta.width, size, file);
    assert.equal(meta.height, size, file);
  }
  // Corner pixel and 16/32/48 ICO entries reflect Style D once build-icons.mjs runs.
  assert.match(read('../../scripts/build-icons.mjs'), /background: '#141412'/);
  if (hasGeneratedAssets) {
    const { data, info } = await sharp(fileURLToPath(new URL('../../public/icon-512.png', import.meta.url)))
      .raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([...data.subarray(0, 3)], [0x14, 0x14, 0x12]);
    assert.equal(info.width, 512);
    const ico = readFileSync(new URL('../../public/favicon.ico', import.meta.url));
    assert.equal(ico.readUInt16LE(2), 1);
    assert.equal(ico.readUInt16LE(4), 3);
    assert.deepEqual([ico[6], ico[22], ico[38]], [16, 32, 48]);
  }
});

test('#144 unknown Netlify function names are a 404, not the SPA shell', async () => {
  const { htmlStatus, shouldServeNotFound } = await import('./styleD.mjs');
  assert.equal(shouldServeNotFound('/.netlify/functions/nope'), true);
  assert.equal(htmlStatus({ pathname: '/.netlify/functions/nope' }), 404);
  // No redirect rule may target /.netlify/*: Netlify rejects such paths
  // and drops the rule with a deploy warning. The edge function above is
  // the 404 guard.
  assert.equal(existsSync(new URL('../../public/_redirects', import.meta.url)), false);
  const toml = read('../../netlify.toml');
  assert.ok(!/^\s*(from\s*=\s*")?\/\.netlify\/functions\/\*/m.test(toml), 'netlify.toml');
});

test('#144 component render smoke tests (SSR first paint)', async () => {
  const { build } = await import('vite');
  const { mkdtempSync, readdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const outDir = mkdtempSync(join(tmpdir(), 'render-smoke-'));
  await build({
    logLevel: 'silent', publicDir: false,
    ssr: { noExternal: true },
    build: {
      ssr: 'src/lib/renderSmoke.entry.jsx', outDir, emptyOutDir: true,
      rollupOptions: { output: { manualChunks: undefined } },
    },
  });
  const entryFile = readdirSync(outDir).find((f) => /^renderSmoke\.entry\.(m?js)$/.test(f));
  const { renders } = await import(pathToFileURL(join(outDir, entryFile)).href);
  assert.match(renders.bidiText(), /hello world/);
  assert.match(renders.appImage(), /<img[^>]+src="\/x\.jpg"[^>]+alt="cover"/);
  assert.doesNotMatch(renders.toastEmpty(), /role="alert"/);
  assert.match(renders.loadErrorEn(), /role="alert"/);
  assert.match(renders.loadErrorAr(), /role="alert"/);
  assert.notEqual(renders.loadErrorEn(), renders.loadErrorAr(), 'Arabic load error is localized');
  assert.match(renders.workBlockEmpty(), /<section[^>]+id="work"/);
});

test('#139 maskable icon claimed in both manifests; Arabic manifest starts at /ar', async () => {
  const en = JSON.parse(read('../../public/manifest.json'));
  const ar = JSON.parse(read('../../public/manifest-ar.json'));
  for (const manifest of [en, ar]) {
    const maskable = manifest.icons.find((icon) => icon.purpose === 'maskable');
    assert.equal(maskable.src, '/icon-maskable-512.png?v=dark-m-20261214');
    assert.equal(maskable.sizes, '512x512');
  }
  assert.equal(ar.lang, 'ar');
  assert.equal(ar.dir, 'rtl');
  assert.equal(ar.start_url, '/ar');
  assert.equal(ar.id, '/ar');
  assert.equal(ar.theme_color, ar.background_color);
  // Edge head swaps the manifest link on Arabic pages only.
  const { buildPreview, injectHead, HEAD_START, HEAD_END } = await import('./linkPreview.mjs');
  const html = `<html lang="en"><head><link rel="manifest" href="/manifest.json" />${HEAD_START}${HEAD_END}</head><body><noscript><p>EN</p></noscript><div id="root"></div></body></html>`;
  assert.match(injectHead(html, buildPreview({ pathname: '/ar/projects' })), /href="\/manifest-ar\.json\?v=dark-m-20261214"/);
  assert.match(injectHead(html, buildPreview({ pathname: '/projects' })), /href="\/manifest\.json"/);
});

test('#139 llms.txt enumerates project URLs via a function, static fallback in sync', async () => {
  const { buildLlms, loadProjectRows } = await import('../../netlify/functions/llms.mjs');
  const projects = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'Alpha [Demo]', title_ar: 'ألفا' },
    { id: '22222222-2222-4222-8222-222222222222', title: 'Beta', title_ar: '' },
    { id: 'bad id!', title: 'Nope' },
  ];
  const text = buildLlms(projects, {
    settings: {
      profile: { full_name: 'Test Owner', full_name_ar: 'Arabic Name', location: 'Cairo' },
      social_links: { github: 'https://github.com/example', leetcode: 'https://leetcode.com/u/example' },
    },
    skills: [{ name: 'Postgres' }],
    services: [{ title: 'Design', deliverables: [{ text: 'Mockup', text_ar: 'Localized mockup' }] }],
  });
  assert.match(text, /\[Alpha Demo\]\(https:\/\/moatazz\.site\/projects\/11111111-1111-4111-8111-111111111111\)/);
  assert.match(text, /\[ألفا\]\(https:\/\/moatazz\.site\/ar\/projects\/11111111-1111-4111-8111-111111111111\)/);
  assert.match(text, /\[Beta\]\(https:\/\/moatazz\.site\/ar\/projects\/22222222-2222-4222-8222-222222222222\)/);
  assert.doesNotMatch(text, /bad id/);
  for (const value of ['Test Owner', 'Arabic Name', 'Cairo', 'Postgres', 'Mockup', 'Localized mockup', 'https://github.com/example']) {
    assert.ok(text.includes(value), value);
  }
  assert.doesNotMatch(text, /leetcode/i);
  assert.equal(read('../../public/llms.txt'), buildLlms([]), 'static fallback must equal buildLlms([])');
  const rows = await loadProjectRows({
    supabaseUrl: 'https://example.supabase.co', anonKey: 'anon',
    fetchImpl: async () => ({ ok: true, json: async () => projects.slice(0, 2) }),
  });
  assert.equal(rows.length, 2);
  const handler = (await import('../../netlify/functions/llms.mjs')).default;
  assert.equal((await handler({ method: 'POST' })).status, 405);
});

test('#138 header nav targets are 44px without growing the header', () => {
  const css = read('../styles/style-d.css');
  assert.match(css, /\.d-top a, \.d-top button \{ min-height: 44px;/);
  assert.match(css, /\.d-top \{\n  display: flex;[\s\S]*?padding: 8px 32px;/);
  assert.match(css, /\.d-top \{ padding: 2px 14px;/);
});

test('#138 toast live region is per-message; errors are alerts', () => {
  const toast = read('../components/Toast.jsx');
  assert.doesNotMatch(toast, /aria-live="polite"\n    >/);
  assert.match(toast, /role=\{toast\.type === 'error' \? 'alert' : 'status'\}/);
  assert.match(toast, /aria-atomic="true"/);
});

test('#148 meta titles clip to 60 chars, name suffix survives', async () => {
  const { clipMetaTitle, formatPageTitle, MAX_META_TITLE } = await import('./pageMeta.js');
  const long = 'Freelance Brain: AI Knowledge Base for Freelancers With Smart Search and More';
  const title = formatPageTitle(long, { full_name: 'Moataz Mohammed' });
  assert.ok(title.length <= MAX_META_TITLE, title);
  assert.ok(title.endsWith(' | Moataz Mohammed'), title);
  assert.match(title, /… \| Moataz Mohammed$/);
  assert.equal(clipMetaTitle('Short title'), 'Short title');
  assert.ok(clipMetaTitle('word '.repeat(30)).length <= MAX_META_TITLE);
  const { buildPreview } = await import('./linkPreview.mjs');
  const id = '11111111-1111-4111-8111-111111111111';
  const preview = buildPreview({
    pathname: `/projects/${id}`,
    settings: { profile: { full_name: 'Moataz Mohammed' } },
    project: { id, title: long, description: 'd', publishing_status: 'published', visibility: 'public' },
  });
  assert.ok(preview.title.length <= MAX_META_TITLE, preview.title);
});

test('#148 providers fetch only on routes that need them; selects narrowed', async () => {
  const { dataNeedsForPath } = await import('./providerRoutes.mjs');
  assert.deepEqual(dataNeedsForPath('/'), { projects: true, skills: true });
  assert.deepEqual(dataNeedsForPath('/ar'), { projects: true, skills: true });
  assert.deepEqual(dataNeedsForPath('/projects'), { projects: true, skills: false });
  assert.deepEqual(dataNeedsForPath('/ar/projects/abc'), { projects: true, skills: false });
  assert.deepEqual(dataNeedsForPath('/admin/skills'), { projects: true, skills: true });
  for (const path of ['/privacy', '/ar/privacy', '/about-story', '/login', '/nope', '/ar/nope']) {
    assert.deepEqual(dataNeedsForPath(path), { projects: false, skills: false }, path);
  }
  const projectsService = read('../services/projectsService.js');
  assert.match(projectsService, /PROJECT_COLUMNS/);
  assert.doesNotMatch(projectsService, /select: "\*"/);
  const skillsService = read('../services/skillsService.js');
  assert.doesNotMatch(skillsService, /select: "\*"/);
  const settings = read('../context/PortfolioSettingsContext.jsx');
  assert.doesNotMatch(settings, /select: '\*'/);
  assert.doesNotMatch(settings, /\.select\('\*'\)/);
  assert.match(read('../Routes.jsx'), /dataNeedsForPath/);
});

test('#137 responsive variants for non-tall screenshots and covers', async () => {
  const { variantPartsFor, variantUrlFor, variantWidthsFor } = await import('./imageVariants.mjs');
  assert.deepEqual(variantWidthsFor(1440), [480, 880]);
  assert.deepEqual(variantWidthsFor(1440, [480, 880, 1280]), [480, 880, 1280]);
  assert.deepEqual(variantWidthsFor(700), [480, 700]);
  assert.deepEqual(variantWidthsFor(320), [320]);
  assert.deepEqual(variantWidthsFor(0), []);

  const manifest = JSON.parse(read('../../public/image-variants.json'));
  const entries = Object.entries(manifest.images);
  const hasVariants = existsSync(fileURLToPath(new URL('../../public/image-variants', import.meta.url)));
  if (hasVariants) assert.ok(entries.length >= 90, `only ${entries.length} variant images`);
  else assert.deepEqual(entries, [], 'a clean checkout has no generated derivative manifest entries');
  const { statSync } = await import('node:fs');
  let heroes = 0;
  for (const [url, entry] of entries) {
    assert.match(url, /^https:\/\//);
    if (entry.kind === 'hero') heroes += 1;
    const parts = variantPartsFor(url, manifest);
    assert.ok(parts.avifSrcSet.includes('480w'), url);
    assert.ok(parts.srcSet.includes('880w') || entry.width < 880, url);
    if (hasVariants) {
      for (const source of entry.sources) {
        const file = fileURLToPath(new URL(`../../public${source.src}`, import.meta.url));
        assert.ok(existsSync(file), source.src);
        assert.equal(statSync(file).size, source.bytes, source.src);
      }
    }
    assert.ok(variantUrlFor(url, manifest, 880).endsWith('.webp'), url);
  }
  if (hasVariants) assert.ok(heroes >= 11, `only ${heroes} heroes`);
  assert.equal(variantPartsFor('https://example.com/new-upload.jpg', manifest), null);

  // Wiring: gallery, case hero and home strip use the derivatives.
  assert.match(read('../pages/case-study-detail/CaseStudyView.jsx'), /ResponsiveImage/);
  assert.match(read('../components/style-d/WorkBlock.jsx'), /ResponsiveImage/);
  assert.doesNotMatch(read('../components/ResponsiveImage.jsx'), /data\/image-variants\.json/);
  assert.doesNotMatch(read('../components/style-d/WorkBlock.jsx'), /data\/image-variants\.json/);
  assert.match(read('../../netlify.toml'), /\/image-variants\/\*/);
  // Compressed fallback placeholder (generated at build time by build-icons.mjs).
  const fallbackPath = fileURLToPath(new URL('../../public/assets/images/no_image.png', import.meta.url));
  if (existsSync(fallbackPath)) assert.ok(statSync(fallbackPath).size < 100_000, 'no_image.png is compressed');
});

test('build generates binaries, none committed (#137)', () => {
  assert.match(read('../../netlify.toml'), /assets:build && npm run build/);
  assert.match(read('../../.gitignore'), /public\/image-variants\//);
  assert.match(read('../../scripts/build-assets.mjs'), /build-screenshot-slices/);
});

test('llms returns partial public data without caching a failed table read', async (t) => {
  const { default: handler } = await import('../../netlify/functions/llms.mjs?partial');
  const before = globalThis.Netlify;
  t.after(() => {
    if (before === undefined) delete globalThis.Netlify;
    else globalThis.Netlify = before;
  });
  globalThis.Netlify = { env: { get: (key) => ({
    VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon-test',
  })[key] } };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/skills?')) return new Response('', { status: 503 });
    if (url.includes('/portfolio_settings?')) return Response.json([{ profile: { full_name: 'Example owner' } }]);
    if (url.includes('/projects?')) return Response.json([{ id: 'project-1', title: 'Example case' }]);
    return Response.json([]);
  });
  const response = await handler({ method: 'GET' });
  assert.equal(calls.length, 4);
  assert.ok(calls.every(({ options }) => options.headers.apikey === 'anon-test' && options.signal === calls[0].options.signal));
  assert.ok(calls.some(({ url }) => url.includes('visibility=eq.public')));
  assert.ok(calls.some(({ url }) => url.includes('published=eq.true')));
  assert.equal(response.headers.get('netlify-cdn-cache-control'), 'no-store');
  assert.match(await response.text(), /Example owner[\s\S]+Example case/);
  await handler({ method: 'HEAD' });
  assert.equal(calls.length, 8);
});
