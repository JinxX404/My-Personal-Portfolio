import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHandler } from '../../netlify/functions/backup-export.mjs';
import { BACKUP_TABLES } from '../../netlify/lib/backupExport.mjs';
import { runBackupExport } from './backupAdmin.mjs';

const makeJwt = (payload) => {
  const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.sig`;
};

const envFor = (overrides = {}) => {
  const values = {
    SUPABASE_URL: 'https://proj.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    CONTEXT: 'production',
    ...overrides,
  };
  return (name) => values[name] || '';
};

const makeAuthFetch = ({ user, isAdmin = true, onData } = {}) => async (url, opts = {}) => {
  const u = String(url);
  if (u.endsWith('/auth/v1/user')) {
    if (!user) return new Response('{}', { status: 401 });
    return new Response(JSON.stringify(user), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  if (u.endsWith('/rest/v1/rpc/is_admin')) {
    return new Response(JSON.stringify(isAdmin), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  if (onData) return onData(u, opts);
  throw new Error(`Unexpected fetch: ${u}`);
};

const aal2User = { id: 'admin-1', factors: [{ id: 'f1', status: 'verified' }] };
const aal2Token = makeJwt({ sub: 'admin-1', aal: 'aal2' });
const aal1Token = makeJwt({ sub: 'admin-1', aal: 'aal1' });

const assertSecurityHeaders = (res) => {
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
};

test('backup-export enforces method, origin, config, and security headers', async () => {
  const handler = createHandler({ env: envFor(), fetchImpl: makeAuthFetch({ user: aal2User }) });

  const getRes = await handler(new Request('https://moatazz.site/.netlify/functions/backup-export', { method: 'GET' }), { ip: '198.51.100.1' });
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('allow'), 'POST');
  assertSecurityHeaders(getRes);

  const crossSiteRes = await handler(new Request('https://moatazz.site/.netlify/functions/backup-export', {
    method: 'POST',
    headers: { 'sec-fetch-site': 'cross-site' },
  }), { ip: '198.51.100.2' });
  assert.equal(crossSiteRes.status, 403);
  assertSecurityHeaders(crossSiteRes);

  const badOriginRes = await handler(new Request('https://moatazz.site/.netlify/functions/backup-export', {
    method: 'POST',
    headers: { origin: 'https://evil.example' },
  }), { ip: '198.51.100.3' });
  assert.equal(badOriginRes.status, 403);
  assertSecurityHeaders(badOriginRes);

  const unconfigured = createHandler({ env: envFor({ SUPABASE_SERVICE_ROLE_KEY: '' }) });
  const unconfRes = await unconfigured(new Request('https://moatazz.site/.netlify/functions/backup-export', {
    method: 'POST',
    headers: { origin: 'https://moatazz.site' },
  }), { ip: '198.51.100.4' });
  assert.equal(unconfRes.status, 503);
  assertSecurityHeaders(unconfRes);
});

test('backup-export enforces verifyAdmin (missing token, AAL1 MFA, non-admin)', async () => {
  const req = (token) => new Request('https://moatazz.site/.netlify/functions/backup-export', {
    method: 'POST',
    headers: {
      origin: 'https://moatazz.site',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });

  const handler = createHandler({
    env: envFor(),
    authHits: new Map(),
    fetchImpl: makeAuthFetch({ user: aal2User, isAdmin: true }),
  });

  const missing = await handler(req(''), { ip: '198.51.100.10' });
  assert.equal(missing.status, 401);
  assertSecurityHeaders(missing);

  const aal1 = await handler(req(aal1Token), { ip: '198.51.100.11' });
  assert.equal(aal1.status, 403);
  assertSecurityHeaders(aal1);

  const nonAdminHandler = createHandler({
    env: envFor(),
    authHits: new Map(),
    fetchImpl: makeAuthFetch({ user: aal2User, isAdmin: false }),
  });
  const nonAdmin = await nonAdminHandler(req(aal2Token), { ip: '198.51.100.12' });
  assert.equal(nonAdmin.status, 403);
  assertSecurityHeaders(nonAdmin);
});

test('backup-export exports all 11 tables incl. contact_replies with order, 416 EOF, private check, compact JSON, and x-upsert false', async () => {
  assert.ok(BACKUP_TABLES.includes('contact_replies'));
  assert.equal(BACKUP_TABLES.length, 11);

  const seenTableOrders = [];
  let bucketChecked = false;
  let uploadedHeaders = null;
  let uploadedBody = null;
  let uploadedUrl = '';

  const exact1000 = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1 }));
  const fetchImpl = makeAuthFetch({
    user: aal2User,
    isAdmin: true,
    onData: async (url, opts) => {
      if (url.includes('/rest/v1/')) {
        const parsed = new URL(url);
        const table = parsed.pathname.split('/rest/v1/')[1];
        const order = parsed.searchParams.get('order');
        seenTableOrders.push({ table, order, range: opts.headers?.Range });
        if (table === 'analytics_events') {
          if (opts.headers?.Range === '0-999') {
            return new Response(JSON.stringify(exact1000), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          return new Response('', { status: 416 });
        }
        if (table === 'contact_replies') {
          return new Response(JSON.stringify([{ id: 'r1' }]), {
            status: 200,
            headers: { 'content-type': 'application/json', 'content-range': '0-0/1' },
          });
        }
        return new Response('[]', {
          status: 200,
          headers: { 'content-type': 'application/json', 'content-range': '*/0' },
        });
      }
      if (url.endsWith('/storage/v1/bucket/backups')) {
        bucketChecked = true;
        return new Response(JSON.stringify({ id: 'backups', public: false }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/storage/v1/object/backups/')) {
        uploadedUrl = url;
        uploadedHeaders = opts.headers;
        uploadedBody = opts.body;
        return new Response('{}', { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const handler = createHandler({
    env: envFor(),
    authHits: new Map(),
    now: () => Date.parse('2026-12-20T12:00:00.000Z'),
    fetchImpl,
  });

  const res = await handler(new Request('https://moatazz.site/.netlify/functions/backup-export', {
    method: 'POST',
    headers: {
      origin: 'https://moatazz.site',
      authorization: `Bearer ${aal2Token}`,
    },
  }), { ip: '198.51.100.20' });

  assert.equal(res.status, 200);
  assertSecurityHeaders(res);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.object, 'backup-2026-12-20T12-00-00-000Z.json');
  assert.equal(body.counts.analytics_events, 1000);
  assert.equal(body.counts.contact_replies, 1);
  assert.equal(Object.keys(body.counts).length, 11);
  assert.deepEqual(body.skipped, []);

  assert.equal(bucketChecked, true);
  assert.match(uploadedUrl, /\/storage\/v1\/object\/backups\/backup-2026-12-20T12-00-00-000Z\.json$/);
  assert.equal(uploadedHeaders['x-upsert'], 'false');
  assert.equal(uploadedBody.includes('\n  '), false, 'payload should be compact JSON');
  assert.equal(body.size_bytes, Buffer.byteLength(uploadedBody));

  assert.equal(seenTableOrders.find((x) => x.table === 'admin_users')?.order, 'user_id.asc');
  for (const table of BACKUP_TABLES.filter((t) => t !== 'admin_users')) {
    assert.equal(seenTableOrders.find((x) => x.table === table)?.order, 'id.asc', `${table} order`);
  }
});

test('backup-export rate-limits per IP and blocks concurrent exports', async () => {
  let releaseExport;
  const pendingExport = new Promise((resolve) => { releaseExport = resolve; });
  const handler = createHandler({
    env: envFor(),
    authHits: new Map(),
    fetchImpl: makeAuthFetch({ user: aal2User, isAdmin: true }),
    exportFn: async () => {
      await pendingExport;
      return { exported_at: '2026-12-20T12:00:00.000Z', tables: { projects: [] }, skipped: [] };
    },
    uploadFn: async () => 'backups/ok.json',
  });

  const makeReq = () => new Request('https://moatazz.site/.netlify/functions/backup-export', {
    method: 'POST',
    headers: { origin: 'https://moatazz.site', authorization: `Bearer ${aal2Token}` },
  });

  const firstPromise = handler(makeReq(), { ip: '198.51.100.30' });
  await new Promise((r) => setTimeout(r, 15));
  const concurrent = await handler(makeReq(), { ip: '198.51.100.30' });
  assert.equal(concurrent.status, 409);
  assertSecurityHeaders(concurrent);

  releaseExport();
  const first = await firstPromise;
  assert.equal(first.status, 200);

  for (let i = 0; i < 4; i += 1) {
    const r = await handler(makeReq(), { ip: '198.51.100.30' });
    assert.equal(r.status, 200);
  }
  const limited = await handler(makeReq(), { ip: '198.51.100.30' });
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get('retry-after'));
  assertSecurityHeaders(limited);
});

test('backup-export module omits custom config.path so Netlify serves /.netlify/functions/backup-export', async () => {
  const source = await readFile(new URL('../../netlify/functions/backup-export.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /export\s+const\s+config\s*=/);
});

test('backupAdmin maps HTTP errors and timeouts cleanly', async () => {
  await assert.rejects(() => runBackupExport({ accessToken: '' }), /Missing admin session/);

  const timeoutErr = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
  await assert.rejects(
    () => runBackupExport({ accessToken: 'tok', fetchImpl: async () => { throw timeoutErr; } }),
    /timed out/i,
  );

  await assert.rejects(
    () => runBackupExport({ accessToken: 'tok', fetchImpl: async () => new Response('{}', { status: 403 }) }),
    /authenticator code/i,
  );

  await assert.rejects(
    () => runBackupExport({ accessToken: 'tok', fetchImpl: async () => new Response('{}', { status: 409 }) }),
    /already running/i,
  );

  const ok = await runBackupExport({
    accessToken: 'tok',
    fetchImpl: async () => new Response(JSON.stringify({ ok: true, object: 'b.json', size_bytes: 12 }), { status: 200 }),
  });
  assert.equal(ok.object, 'b.json');
});

test('migration 031 drops legacy function/duplicate index and records contact_replies grants', async () => {
  const migration = await readFile(
    new URL('../../supabase/migrations/031_cleanup_and_contact_replies_grants.sql', import.meta.url),
    'utf8',
  );
  assert.match(migration.replace(/^--.*$/gm, ''), /^\s*begin;/i);
  assert.match(migration, /commit;\s*$/i);
  assert.match(migration, /drop function if exists public\.contact_force_server_fields\(\);/i);
  assert.match(migration, /drop index if exists public\.analytics_events_created_at_desc_idx;/i);
  assert.match(migration, /revoke all on table public\.contact_replies from public, anon, authenticated;/i);
  assert.match(migration, /grant select, insert on table public\.contact_replies to authenticated;/i);
});
