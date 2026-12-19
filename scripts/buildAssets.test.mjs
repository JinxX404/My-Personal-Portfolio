import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAssetsBuild } from './build-assets.mjs';

test('asset build failure clears both manifests and cached derivative directories', (t) => {
  const projectRoot = mkdtempSync(join(tmpdir(), 'portfolio-assets-'));
  t.after(() => rmSync(projectRoot, { recursive: true, force: true }));

  const publicDir = join(projectRoot, 'public');
  mkdirSync(join(publicDir, 'image-variants'), { recursive: true });
  mkdirSync(join(publicDir, 'screenshot-slices'), { recursive: true });
  writeFileSync(join(publicDir, 'image-variants', 'stale.webp'), 'stale');
  writeFileSync(join(publicDir, 'screenshot-slices', 'stale.avif'), 'stale');
  writeFileSync(join(publicDir, 'image-variants.json'), '{"images":{"stale":true}}\n');
  writeFileSync(join(publicDir, 'screenshot-slices.json'), '{"images":{"stale":true}}\n');

  const calls = [];
  const warnings = [];
  runAssetsBuild({
    projectRoot,
    run: (script) => {
      calls.push(script);
      if (script === 'build-screenshot-slices.mjs') throw new Error('Supabase is unavailable');
    },
    warn: (message) => warnings.push(message),
  });

  const variants = JSON.parse(readFileSync(join(publicDir, 'image-variants.json'), 'utf8'));
  const slices = JSON.parse(readFileSync(join(publicDir, 'screenshot-slices.json'), 'utf8'));
  assert.deepEqual(calls, ['build-icons.mjs', 'build-screenshot-slices.mjs']);
  assert.deepEqual(variants.images, {});
  assert.deepEqual(slices.images, {});
  assert.equal(variants.widths.join(','), '480,880');
  assert.equal(slices.sliceHeight, 2000);
  assert.equal(warnings.length, 1);
  assert.equal(existsSync(join(publicDir, 'image-variants')), false);
  assert.equal(existsSync(join(publicDir, 'screenshot-slices')), false);
});
