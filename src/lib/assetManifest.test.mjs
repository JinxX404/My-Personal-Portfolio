import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAssetManifestLoader,
  EMPTY_ASSET_MANIFEST,
  IMAGE_VARIANTS_MANIFEST,
  SCREENSHOT_SLICES_MANIFEST,
} from './assetManifest.mjs';
import { originalSourceAfterDerivativeError, variantPartsFor } from './imageVariants.mjs';

test('asset manifests load once and fall back to originals on HTTP and JSON failures', async () => {
  let calls = 0;
  const load = createAssetManifestLoader(async () => {
    calls += 1;
    return new Response('unavailable', { status: 503 });
  });

  const [first, second] = await Promise.all([load(IMAGE_VARIANTS_MANIFEST), load(IMAGE_VARIANTS_MANIFEST)]);
  assert.equal(calls, 1);
  assert.equal(first, EMPTY_ASSET_MANIFEST);
  assert.equal(second, EMPTY_ASSET_MANIFEST);

  const invalidJson = createAssetManifestLoader(async () => ({
    ok: true,
    json: async () => { throw new SyntaxError('invalid JSON'); },
  }));
  assert.equal(await invalidJson(SCREENSHOT_SLICES_MANIFEST), EMPTY_ASSET_MANIFEST);
});

test('variant manifests provide derivatives and missing derivatives use the original URL', async () => {
  const manifest = {
    images: {
      'https://cdn.example/cover.jpg': {
        width: 1440,
        height: 900,
        sources: [
          { type: 'image/webp', src: '/image-variants/cover-880.webp', width: 880, height: 550 },
          { type: 'image/avif', src: '/image-variants/cover-880.avif', width: 880, height: 550 },
        ],
      },
    },
  };
  const original = 'https://cdn.example/cover.jpg';
  const parts = variantPartsFor(original, manifest);
  assert.equal(parts.src, '/image-variants/cover-880.webp');
  assert.equal(originalSourceAfterDerivativeError(original, parts.src), original);
  assert.equal(variantPartsFor('https://cdn.example/new.jpg', manifest), null);
  assert.equal(originalSourceAfterDerivativeError(original, original), null);
});
