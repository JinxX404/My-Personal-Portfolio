import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isIgnorable, shouldSkip } from '../../scripts/netlify-ignore.mjs';

test('ignore: docs/tests/migrations-only commits skip build', () => {
  assert.equal(shouldSkip(['README.md', 'docs/RUNBOOK.md']), true);
  assert.equal(shouldSkip(['src/lib/ragPolish.test.mjs']), true);
  assert.equal(shouldSkip(['supabase/migrations/026_x.sql']), true);
  assert.equal(shouldSkip(['scripts/backup-export.mjs']), true);
});
test('ignore: any deployed code builds (fail-safe)', () => {
  assert.equal(shouldSkip(['README.md', 'src/App.jsx']), false);
  assert.equal(shouldSkip(['netlify/functions/rag-chat.mjs']), false);
  assert.equal(shouldSkip(['scripts/build-assets.mjs']), false);
  assert.equal(shouldSkip(['docs/guide.md', 'public/guide.md']), false);
  assert.equal(shouldSkip(['src/content.md']), false);
  assert.equal(shouldSkip(['docs/operations/backup.md', 'CHANGELOG.md']), true);
  assert.equal(shouldSkip(['netlify.toml']), false);
  assert.equal(shouldSkip([]), false);
  assert.equal(isIgnorable('src/lib/foo.test.mjs'), true);
});
test('netlify.toml wires ignore + cache plugin', () => {
  const toml = readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8');
  assert.match(toml, /ignore = "node scripts\/netlify-ignore\.mjs"/);
  assert.match(toml, /package = "\/netlify\/plugins\/cache-build-assets"/);
});
test('asset cache is fingerprint-validated', () => {
  const src = readFileSync(new URL('../../scripts/build-screenshot-slices.mjs', import.meta.url), 'utf8');
  assert.match(src, /assetsFingerprint\(projects\)/);
  assert.match(src, /cacheHit\(fingerprint\)/);
  assert.match(src, /saveCache\(fingerprint\)/);
  assert.match(src, /hero_images, p\.screenshots/);
});
