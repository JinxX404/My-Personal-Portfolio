import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDsn, buildEnvelope, sendToSentry, DEFAULT_SENTRY_DSN } from './sentry.mjs';
import { uploadBackup } from '../../scripts/backup-export.mjs';

test('sentry DSN parses to envelope URL', () => {
  const p = parseDsn(DEFAULT_SENTRY_DSN);
  assert.equal(p.host, 'o4512622264778752.ingest.us.sentry.io');
  assert.equal(p.projectId, '4512622267727872');
  assert.match(p.envelopeUrl, /\/api\/4512622267727872\/envelope\/$/);
  assert.equal(parseDsn('nope'), null);
});

test('envelope carries sanitised error, no PII fields', () => {
  const env = buildEnvelope({ dsn: DEFAULT_SENTRY_DSN, message: 'Boom', kind: 'error', path: '/projects' });
  const lines = env.body.trim().split('\n');
  assert.equal(lines.length, 3);
  const event = JSON.parse(lines[2]);
  assert.equal(event.exception.values[0].value, 'Boom');
  assert.equal(event.request.url, 'https://moatazz.site/projects');
});

test('sendToSentry beacons envelope with key', () => {
  let seen;
  const ok = sendToSentry({ message: 'X' }, { beacon: (url) => { seen = url; return true; } });
  assert.equal(ok, true);
  assert.match(seen, /sentry_key=5d5b8429/);
});

test('collector mirrors only when active; CSP allows ingest', () => {
  const collector = readFileSync(new URL('./collector.js', import.meta.url), 'utf8');
  assert.match(collector, /mode === 'active'[\s\S]{0,120}sendToSentry/);
  const toml = readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8');
  assert.match(toml, /connect-src[^;]*ingest\.us\.sentry\.io/);
});

test('backup upload posts to private backups bucket', async () => {
  let seen;
  const out = await uploadBackup({
    base: 'https://x.supabase.co', key: 'k', filename: 'backup-1.json', body: '{}',
    fetchImpl: async (url, opts) => { seen = { url, opts }; return { ok: true }; },
  });
  assert.equal(out, 'backups/backup-1.json');
  assert.match(seen.url, /\/storage\/v1\/object\/backups\/backup-1\.json$/);
  assert.equal(seen.opts.method, 'POST');
});
