import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import {
  SLICE_HEIGHT,
  contiguousReadyHeight,
  framePartsFor,
  planSliceSpans,
  requestCount,
  scrollLimit,
} from './screenshotSlices.mjs';
import { originalSourceAfterDerivativeError } from './imageVariants.mjs';

test('long screenshots split into about 2000px slices', () => {
  assert.equal(SLICE_HEIGHT, 2000);
  assert.deepEqual(planSliceSpans(10083), [
    { y: 0, height: 2000 },
    { y: 2000, height: 2000 },
    { y: 4000, height: 2000 },
    { y: 6000, height: 2000 },
    { y: 8000, height: 2000 },
    { y: 10000, height: 83 },
  ]);
  assert.deepEqual(planSliceSpans(1874), [{ y: 0, height: 1874 }]);
  assert.deepEqual(planSliceSpans(0), []);
});

test('scroll stops at the last decoded slice', () => {
  assert.equal(contiguousReadyHeight([true, false, true], [500, 500, 500]), 500);
  assert.equal(contiguousReadyHeight([true, true], [400, 200]), 600);
  assert.equal(scrollLimit(1250, 620), 630);
  assert.equal(scrollLimit(400, 620), 0);
  assert.equal(scrollLimit(620, 620), 0);
});

test('later slices wait until the decoded prefix catches up', () => {
  const heights = [1250, 1250, 1250, 400];
  assert.equal(requestCount({ viewport: 620, heights, ready: [] }), 1);
  assert.equal(requestCount({ viewport: 620, heights, ready: [true] }), 2);
  assert.equal(requestCount({ viewport: 620, offset: 700, heights, ready: [true, true] }), 3);
  assert.equal(requestCount({
    viewport: 700,
    heights: [400, 400, 400],
    ready: [],
  }), 2);
  assert.equal(requestCount({ heights: [0, 0] }), 1);
  assert.equal(requestCount({ heights: [] }), 0);
});

test('a screenshot without derivatives keeps the original url', () => {
  const manifest = {
    images: {
      'https://cdn.example/long.jpg': {
        slices: [{
          sources: [
            { type: 'image/avif', src: '/screenshot-slices/a/0-1440.avif', width: 1440, height: 2000 },
            { type: 'image/webp', src: '/screenshot-slices/a/0-800.webp', width: 800, height: 1111 },
            { type: 'image/avif', src: '/screenshot-slices/a/0-800.avif', width: 800, height: 1111 },
            { type: 'image/webp', src: '/screenshot-slices/a/0-1440.webp', width: 1440, height: 2000 },
          ],
        }],
      },
    },
  };
  assert.equal(framePartsFor('https://cdn.example/new-upload.jpg', manifest), null);
  const parts = framePartsFor('https://cdn.example/long.jpg', manifest);
  assert.equal(parts[0].src, '/screenshot-slices/a/0-1440.webp');
  assert.equal(parts[0].srcSet, '/screenshot-slices/a/0-800.webp 800w, /screenshot-slices/a/0-1440.webp 1440w');
  assert.equal(parts[0].width, 1440);
  assert.equal(parts[0].height, 2000);
  assert.equal(
    parts[0].avifSrcSet,
    '/screenshot-slices/a/0-800.avif 800w, /screenshot-slices/a/0-1440.avif 1440w'
  );
  assert.equal(parts[0].narrowAvif, '/screenshot-slices/a/0-800.avif');
  assert.equal(parts[0].narrowSrc, '/screenshot-slices/a/0-800.webp');
});

test('the public slice manifest only names files present in a clean checkout', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../public/screenshot-slices.json', import.meta.url), 'utf8'));
  const entries = Object.entries(manifest.images);
  for (const [src, entry] of entries) {
    const parts = framePartsFor(src, manifest);
    assert.ok(parts?.length, `parts for ${src}`);
    for (const slice of entry.slices) {
      for (const source of slice.sources) {
        assert.ok(existsSync(new URL(`../../public${source.src}`, import.meta.url)), source.src);
      }
    }
    // Responsive candidates must exist, not just a single fixed file.
    assert.match(parts[0].srcSet, /800w/);
    assert.match(parts[0].avifSrcSet, /1440w/);
  }
  assert.equal(manifest.images && typeof manifest.images, 'object');
  const view = readFileSync(new URL('../pages/case-study-detail/CaseStudyView.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(view, /useAssetManifest\(SCREENSHOT_SLICES_MANIFEST\)/);
  assert.match(view, /framePartsFor\(image\.src, sliceManifest\)/);
  assert.match(view, /onError=\{\(\) =>/);
  assert.equal(originalSourceAfterDerivativeError('https://cdn.example/long.jpg', '/screenshot-slices/a/0.webp'),
    'https://cdn.example/long.jpg');
  assert.equal(originalSourceAfterDerivativeError('https://cdn.example/long.jpg', 'https://cdn.example/long.jpg'), null);
});

test('scripts page past 1000-row caps and slices build is atomic', () => {
  const audit = readFileSync(new URL('../../scripts/storage-audit.mjs', import.meta.url), 'utf8');
  assert.match(audit, /offset/);
  assert.match(audit, /Range:/);
  const slices = readFileSync(new URL('../../scripts/build-screenshot-slices.mjs', import.meta.url), 'utf8');
  assert.match(slices, /stagingDir/);
  assert.doesNotMatch(slices, /rmSync\(outDir/);
  const tailwind = readFileSync(new URL('../../tailwind.config.js', import.meta.url), 'utf8');
  assert.doesNotMatch(tailwind, /safelist:\s*\[/);
  assert.doesNotMatch(tailwind, /@tailwindcss\/typography/);
});
