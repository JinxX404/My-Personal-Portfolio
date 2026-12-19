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

test('sendToSentry uses CORS-safelisted fetch as primary transport without calling sendBeacon', async () => {
  let fetched;
  let beaconCalled = false;
  const ok = sendToSentry(
    { message: 'Boom', path: '/projects' },
    {
      origin: 'https://moatazz.site',
      fetchImpl: (url, opts) => {
        fetched = { url, opts };
        return Promise.resolve({ ok: true });
      },
      beacon: () => {
        beaconCalled = true;
        return true;
      },
    },
  );
  assert.equal(ok, true);
  assert.equal(beaconCalled, false);
  assert.match(fetched.url, /sentry_key=5d5b8429/);
  assert.match(fetched.url, /sentry_version=7/);
  assert.equal(fetched.opts.method, 'POST');
  assert.deepEqual(fetched.opts.headers, { 'Content-Type': 'text/plain;charset=UTF-8' });
  assert.equal(fetched.opts.keepalive, true);
  assert.equal(fetched.opts.mode, 'cors');
  assert.equal(fetched.opts.credentials, 'omit');
  const lines = fetched.opts.body.trim().split('\n');
  assert.equal(lines.length, 3);
  const event = JSON.parse(lines[2]);
  assert.equal(event.environment, 'production');
  assert.equal(event.request.url, 'https://moatazz.site/projects');
});

test('sendToSentry falls back to text/plain sendBeacon only when fetch is unavailable or throws synchronously', async () => {
  let unavailableBeacon;
  const ok1 = sendToSentry(
    { message: 'No fetch' },
    {
      origin: 'https://moatazz.site',
      fetchImpl: null,
      beacon: (url, blob) => {
        unavailableBeacon = { url, blob };
        return true;
      },
    },
  );
  assert.equal(ok1, true);
  assert.match(unavailableBeacon.url, /sentry_key=5d5b8429/);
  assert.equal(unavailableBeacon.blob.type, 'text/plain;charset=utf-8');
  assert.equal((await unavailableBeacon.blob.text()).trim().split('\n').length, 3);

  let thrownBeacon;
  const ok2 = sendToSentry(
    { message: 'Sync throw' },
    {
      origin: 'https://moatazz.site',
      fetchImpl: () => { throw new Error('blocked'); },
      beacon: (url, blob) => {
        thrownBeacon = { url, blob };
        return true;
      },
    },
  );
  assert.equal(ok2, true);
  assert.match(thrownBeacon.url, /sentry_key=5d5b8429/);
  assert.equal(thrownBeacon.blob.type, 'text/plain;charset=utf-8');
  assert.equal((await thrownBeacon.blob.text()).trim().split('\n').length, 3);
});

test('sendToSentry disables reporting when explicit DSN or VITE_SENTRY_DSN is empty', () => {
  let calls = 0;
  const fetchImpl = () => { calls += 1; return Promise.resolve({ ok: true }); };
  const beacon = () => { calls += 1; return true; };

  assert.equal(sendToSentry({ message: 'X' }, { dsn: '', fetchImpl, beacon }), false);
  assert.equal(sendToSentry({ message: 'X' }, { dsn: '   ', fetchImpl, beacon }), false);
  assert.equal(sendToSentry({ message: 'X' }, { env: { VITE_SENTRY_DSN: '' }, fetchImpl, beacon }), false);
  assert.equal(sendToSentry({ message: 'X' }, { env: { VITE_SENTRY_DSN: '  ' }, fetchImpl, beacon }), false);
  assert.equal(calls, 0);
});

test('buildEnvelope and sendToSentry derive environment and request.url from runtime host', () => {
  const prod = JSON.parse(buildEnvelope({
    dsn: DEFAULT_SENTRY_DSN,
    message: 'Prod',
    path: '/about-story',
    origin: 'https://moatazz.site',
  }).body.trim().split('\n')[2]);
  assert.equal(prod.environment, 'production');
  assert.equal(prod.request.url, 'https://moatazz.site/about-story');

  const prodWww = JSON.parse(buildEnvelope({
    dsn: DEFAULT_SENTRY_DSN,
    message: 'Prod www',
    path: '/',
    origin: 'https://www.moatazz.site',
  }).body.trim().split('\n')[2]);
  assert.equal(prodWww.environment, 'production');
  assert.equal(prodWww.request.url, 'https://www.moatazz.site/');

  const previewMain = JSON.parse(buildEnvelope({
    dsn: DEFAULT_SENTRY_DSN,
    message: 'Preview root',
    path: '/projects',
    origin: 'https://moatazportfolio.netlify.app',
  }).body.trim().split('\n')[2]);
  assert.equal(previewMain.environment, 'preview');
  assert.equal(previewMain.request.url, 'https://moatazportfolio.netlify.app/projects');

  const previewDeploy = JSON.parse(buildEnvelope({
    dsn: DEFAULT_SENTRY_DSN,
    message: 'Deploy preview',
    path: '/ar',
    origin: 'https://deploy-preview-42--moatazportfolio.netlify.app',
  }).body.trim().split('\n')[2]);
  assert.equal(previewDeploy.environment, 'preview');
  assert.equal(previewDeploy.request.url, 'https://deploy-preview-42--moatazportfolio.netlify.app/ar');

  const dev = JSON.parse(buildEnvelope({
    dsn: DEFAULT_SENTRY_DSN,
    message: 'Local',
    path: '/contact',
    origin: 'http://localhost:5173',
  }).body.trim().split('\n')[2]);
  assert.equal(dev.environment, 'development');
  assert.equal(dev.request.url, 'http://localhost:5173/contact');

  let called = 0;
  const fetchImpl = (url, opts) => {
    called += 1;
    return { url, opts, catch: () => {} };
  };
  for (const localOrigin of ['http://localhost:5173', 'http://127.0.0.1:4173', 'http://[::1]:5173']) {
    assert.equal(sendToSentry({ message: 'Local skip' }, { origin: localOrigin, fetchImpl }), false);
  }
  assert.equal(called, 0);

  const prevWindow = globalThis.window;
  try {
    Object.defineProperty(globalThis, 'window', {
      value: { location: { origin: 'http://localhost:3000', hostname: 'localhost', href: 'http://localhost:3000/' } },
      configurable: true,
      writable: true,
    });
    assert.equal(sendToSentry({ message: 'Window local skip' }, { fetchImpl }), false);
    assert.equal(called, 0);

    let captured;
    assert.equal(sendToSentry(
      { message: 'Allow local', path: '/test' },
      { allowLocal: true, fetchImpl: (url, opts) => { captured = JSON.parse(opts.body.trim().split('\n')[2]); } },
    ), true);
    assert.equal(captured.environment, 'development');
    assert.equal(captured.request.url, 'http://localhost:3000/test');

    let overridden;
    assert.equal(sendToSentry(
      { message: 'Explicit env', path: '/x' },
      { environment: 'staging', fetchImpl: (url, opts) => { overridden = JSON.parse(opts.body.trim().split('\n')[2]); } },
    ), true);
    assert.equal(overridden.environment, 'staging');
    assert.equal(overridden.request.url, 'http://localhost:3000/x');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
  }
});

test('collector mirrors only when active and queues pending; CSP allows ingest', () => {
  const collector = readFileSync(new URL('./collector.js', import.meta.url), 'utf8');
  assert.match(collector, /mode === 'active'[\s\S]{0,120}sendToSentry/);
  assert.match(collector, /pendingSentryQueue/);
  const toml = readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8');
  assert.match(toml, /connect-src[^;]*ingest\.us\.sentry\.io/);
});

test('backup upload posts to private backups bucket', async () => {
  let seen;
  const out = await uploadBackup({
    base: 'https://x.supabase.co', key: 'k', filename: 'backup-1.json', body: '{}',
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/bucket/backups')) return Response.json({ id: 'backups', public: false });
      seen = { url, opts };
      return { ok: true };
    },
  });
  assert.equal(out, 'backups/backup-1.json');
  assert.match(seen.url, /\/storage\/v1\/object\/backups\/backup-1\.json$/);
  assert.equal(seen.opts.method, 'POST');
});

test('a public or unverifiable backup bucket receives no data', async () => {
  for (const info of [{ id: 'backups', public: true }, {}]) {
    await assert.rejects(uploadBackup({
      base: 'https://x.supabase.co', key: 'k', filename: 'backup-1.json', body: '{}',
      fetchImpl: async (_url, opts) => {
        assert.equal(opts.body, undefined);
        return Response.json(info);
      },
    }), /private backup bucket/);
  }
});
