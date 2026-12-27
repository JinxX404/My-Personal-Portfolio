import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BACKUP_TABLES, exportBackup } from '../../scripts/backup-export.mjs';
import { checkRateLimit } from '../../netlify/lib/rateLimit.mjs';
import { parseDailyCap, createHandler } from '../../netlify/functions/rag-chat.mjs';
import { createHandler as createReindexHandler } from '../../netlify/functions/rag-reindex.mjs';
import { createHandler as createReplyHandler } from '../../netlify/functions/contact-reply.mjs';
import { createKeepaliveHandler } from '../../netlify/functions/supabase-keepalive.mjs';
import { alertConfig } from '../../netlify/lib/contactAlert.mjs';
import { isAllowedHost, isAllowedOrigin, isRequestOriginAllowed } from '../../netlify/lib/originGuard.mjs';
import { buildRobots } from '../../netlify/functions/robots.mjs';

const root = new URL('../../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

test('backup: dropped tables removed, missing table skipped with warning, other errors abort', async () => {
  assert.ok(!BACKUP_TABLES.includes('tech_stack'));
  assert.ok(!BACKUP_TABLES.includes('faqs'));
  const warnings = [];
  const fetchImpl = async (url) => url.includes('/gone?')
    ? { ok: false, status: 404, json: async () => ({}) }
    : { ok: true, json: async () => [{ id: 1 }] };
  const out = await exportBackup({
    fetchImpl, base: 'https://x.supabase.co', key: 'k',
    tables: ['projects', 'gone'], warn: (m) => warnings.push(m),
  });
  assert.equal(out.tables.projects.length, 1);
  assert.deepEqual(out.skipped, [{ table: 'gone', status: 404 }]);
  assert.match(warnings[0], /skipping missing table gone/);
  const boom = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(
    exportBackup({ fetchImpl: boom, base: 'https://x.supabase.co', key: 'k', tables: ['projects'], warn: () => {} }),
    /projects: HTTP 500/,
  );
  assert.match(await read('.gitignore'), /^backups\/$/m);
});

test('rate limiter: hard bound, LRU touch, Retry-After', () => {
  const hits = new Map();
  for (let i = 0; i < 50; i++) {
    checkRateLimit(hits, `ip-${i}`, { limit: 10, windowMs: 60000, nowMs: 1000 + i, maxKeys: 10 });
  }
  assert.ok(hits.size <= 10, `map bounded, got ${hits.size}`);
  const one = new Map();
  for (let i = 0; i < 10; i++) {
    assert.equal(checkRateLimit(one, 'a', { limit: 10, windowMs: 60000, nowMs: i * 1000 }).allowed, true);
  }
  const blocked = checkRateLimit(one, 'a', { limit: 10, windowMs: 60000, nowMs: 10000 });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 50);
});

test('rag daily cap: invalid env falls back to 500, 0 disables, valid parses', () => {
  assert.deepEqual(parseDailyCap(''), { cap: 500, invalid: false });
  assert.deepEqual(parseDailyCap(undefined), { cap: 500, invalid: false });
  assert.deepEqual(parseDailyCap('0'), { cap: 0, invalid: false });
  assert.deepEqual(parseDailyCap('250'), { cap: 250, invalid: false });
  for (const bad of ['abc', '-5', '10.5', '1e3']) {
    assert.deepEqual(parseDailyCap(bad), { cap: 500, invalid: true }, bad);
  }
});

test('rag invalid cap env still enforces default ceiling (no silent disable)', async () => {
  const env = (k) => ({
    GEMINI_API_KEY: 'g', SUPABASE_SERVICE_ROLE_KEY: 's',
    VITE_SUPABASE_URL: 'https://x.supabase.co', RAG_DAILY_QUESTION_CAP: 'abc',
  }[k] || '');
  let embedCalls = 0;
  let reserveBody = null;
  const fetchImpl = async (url, opts) => {
    if (url.includes('reserve_rag_question')) {
      reserveBody = JSON.parse(opts.body);
      return Response.json(null); // default ceiling reached
    }
    if (url.includes('embedContent')) embedCalls++;
    return Response.json({}, { status: 201 });
  };
  const req = new Request('https://moatazz.site/.netlify/functions/rag-chat', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://moatazz.site' },
    body: JSON.stringify({ question: 'Skills?' }),
  });
  const res = await createHandler({ fetchImpl, env })(req, { ip: '5.5.5.5' });
  assert.equal((await res.json()).stage, 'daily-cap');
  assert.equal(reserveBody.daily_cap, 500, 'invalid cap env falls back to the default ceiling');
  assert.equal(embedCalls, 0);
});

test('contact-submit: Turnstile fail-closed + hostname check, insert log code/status only', async () => {
  const fn = await read('netlify/functions/contact-submit.mjs');
  assert.match(fn, /captcha_not_configured/);
  assert.match(fn, /captcha_hostname_mismatch/);
  assert.match(fn, /verifyPayload\.hostname/);
  assert.match(fn, /'Retry-After'/);
  // No response-body logging (constraint details echo lead PII).
  assert.doesNotMatch(fn, /insertResponse\.text\(\)/);
  assert.doesNotMatch(fn, /slice\(0, 300\)/);
  assert.match(fn, /console\.error\('contact-submit insert_failed', insertResponse\.status, errCode\)/);
});

test('headers/robots/security.txt: COOP set, /cv disallowed, security.txt valid shape', async () => {
  const toml = await read('netlify.toml');
  assert.match(toml, /Cross-Origin-Opener-Policy = "same-origin-allow-popups"/);
  assert.match(buildRobots('https://moatazz.site'), /^Disallow: \/cv$/m);
  assert.match(await read('public/robots.txt'), /^Disallow: \/cv$/m);
  const sec = await read('public/.well-known/security.txt');
  assert.match(sec, /^Contact: https:\/\/moatazz\.site\/$/m);
  assert.match(sec, /^Expires: \d{4}-\d{2}-\d{2}T/m);
  assert.match(sec, /^Canonical: https:\/\/moatazz\.site\/\.well-known\/security\.txt$/m);
});

test('migration 027: guarded generic lockdown of js_error_events', async () => {
  const sql = await read('supabase/migrations/027_js_error_events_lockdown.sql');
  assert.match(sql, /to_regclass\('public\.js_error_events'\) is null/);
  assert.match(sql, /revoke all on table public\.js_error_events from anon, authenticated, public/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /pg_policies/);
  assert.doesNotMatch(sql, /drop table/i);
});

test('AUD-027: originGuard gates localhost by CONTEXT, scopes previews, enforces https and cross-site check', () => {
  const devEnv = (k) => ({ ALLOW_PREVIEW_ORIGINS: '1', ALLOWED_ORIGINS: 'https://Example.Page' })[k] || '';
  const prodEnv = (k) => ({ CONTEXT: 'production', ALLOW_PREVIEW_ORIGINS: '1', SITE_ORIGIN: 'https://Custom.Example' })[k] || '';
  const noPreviewEnv = (k) => ({ CONTEXT: 'production' })[k] || '';

  assert.equal(isAllowedOrigin('http://localhost:5173', devEnv), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:8888', devEnv), true);
  assert.equal(isAllowedOrigin('http://[::1]:5173', devEnv), true);
  assert.equal(isAllowedOrigin('http://localhost:5173', prodEnv), false);
  assert.equal(isAllowedOrigin('http://127.0.0.1:8888', prodEnv), false);
  assert.equal(isAllowedOrigin('http://[::1]:5173', prodEnv), false);

  assert.equal(isAllowedOrigin('https://moatazportfolio.netlify.app', devEnv), true);
  assert.equal(isAllowedOrigin('https://deploy-preview-42--moatazportfolio.netlify.app', devEnv), true);
  assert.equal(isAllowedOrigin('https://evil.netlify.app', devEnv), false);
  assert.equal(isAllowedOrigin('https://moatazportfolio.netlify.app', noPreviewEnv), false);

  assert.equal(isAllowedOrigin('http://moatazz.site', devEnv), false);
  assert.equal(isAllowedOrigin('https://moatazz.site', prodEnv), true);
  assert.equal(isAllowedHost('example.page', devEnv), true);
  assert.equal(isAllowedHost('custom.example', prodEnv), true);
  assert.equal(isAllowedOrigin('null', prodEnv), false);

  const crossSite = new Request('https://moatazz.site/x', {
    method: 'POST',
    headers: { origin: 'https://moatazz.site', 'sec-fetch-site': 'cross-site' },
  });
  assert.equal(isRequestOriginAllowed(crossSite, prodEnv), false);
});

test('AUD-035/AUD-026/AUD-056: contact-reply distinguishes 502 lookup vs 404, reports PATCH failure, validates UUID, UTF-8 cap', async () => {
  const env = (k) => ({
    VITE_SUPABASE_URL: 'https://proj.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'svc',
    RESEND_API_KEY: 're',
    ALERT_EMAIL_FROM: 'Moataz <hi@moatazz.site>',
    ALERT_EMAIL_TO: 'owner@example.com',
  })[k] || '';
  const jwt = `h.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.s`;
  const req = (body, headers = {}) => new Request('https://moatazz.site/.netlify/functions/contact-reply', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const baseAuth = (url) => {
    if (url.includes('/auth/v1/user')) return Response.json({ id: 'u1', factors: [{ status: 'verified' }] });
    if (url.includes('/rpc/is_admin')) return Response.json(true);
    return null;
  };

  // Malformed 36-char hyphen string rejected.
  const badUuid = createReplyHandler({ fetchImpl: async (u) => baseAuth(u), env, authHits: new Map() });
  assert.equal((await badUuid(req({ messageId: '-'.repeat(36), subject: 'Hi', body: 'Hello' }), { ip: '1.1.1.1' })).status, 400);

  // Lookup 500 -> 502, empty rows -> 404.
  const lookup500 = createReplyHandler({
    fetchImpl: async (u) => baseAuth(u) || new Response('err', { status: 500 }),
    env,
    authHits: new Map(),
  });
  assert.equal((await lookup500(req({ messageId: '11111111-1111-4111-8111-111111111111', subject: 'Hi', body: 'Hello' }), { ip: '1.1.1.2' })).status, 502);

  const lookupEmpty = createReplyHandler({
    fetchImpl: async (u) => baseAuth(u) || Response.json([]),
    env,
    authHits: new Map(),
  });
  assert.equal((await lookupEmpty(req({ messageId: '11111111-1111-4111-8111-111111111111', subject: 'Hi', body: 'Hello' }), { ip: '1.1.1.3' })).status, 404);

  // PATCH failure logged and surfaced in response.
  const prevErr = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const patchFail = createReplyHandler({
      fetchImpl: async (u, opts = {}) => {
        const auth = baseAuth(u);
        if (auth) return auth;
        if (u.includes('api.resend.com')) return Response.json({ id: 're_1' });
        if (u.includes('/rest/v1/contact_replies')) return Response.json([{ id: 'r1', status: 'sent' }], { status: 201 });
        if (opts.method === 'PATCH') return new Response('fail', { status: 500 });
        return Response.json([{ id: '11111111-1111-4111-8111-111111111111', name: 'Sara', email: 'sara@example.com', message: 'Hi' }]);
      },
      env,
      authHits: new Map(),
    });
    const res = await patchFail(req({ messageId: '11111111-1111-4111-8111-111111111111', subject: 'Re: Hi', body: 'Thanks' }), { ip: '1.1.1.4' });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.statusUpdated, false);
    assert.match(data.warning, /could not be marked replied/);
    assert.ok(logged.some((line) => line.includes('status_patch_failed')));
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  } finally {
    console.error = prevErr;
  }

  // UTF-8 body cap > 65536 bytes -> 413.
  const bigBody = await badUuid(req({ messageId: '11111111-1111-4111-8111-111111111111', subject: 'Hi', body: 'ع'.repeat(34000) }), { ip: '1.1.1.5' });
  assert.equal(bigBody.status, 413);
});

test('AUD-056/AUD-030: alertConfig comma-only rejected, keepalive text() error still alerts, rag-chat UTF-8 cap + deadline, rag-reindex deadline', async () => {
  assert.equal(alertConfig((k) => ({ RESEND_API_KEY: 'k', ALERT_EMAIL_TO: ' , , ', ALERT_EMAIL_FROM: 's@example.com' })[k] || ''), null);

  const alerts = [];
  const keepalive = createKeepaliveHandler({
    env: (k) => ({ VITE_SUPABASE_URL: 'https://proj.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' })[k] || '',
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => { throw new Error('body reset'); } }),
    alert: async (msg) => { alerts.push(msg); },
  });
  const keepRes = await keepalive();
  assert.equal(keepRes.status, 502);
  assert.deepEqual(alerts, ['HTTP 503']);
  assert.equal(keepRes.headers.get('x-content-type-options'), 'nosniff');

  // rag-chat rejects multibyte body > 8192 UTF-8 bytes even when string length < 8192.
  const ragEnv = (k) => ({ GEMINI_API_KEY: 'g', SUPABASE_SERVICE_ROLE_KEY: 's', VITE_SUPABASE_URL: 'https://proj.supabase.co' })[k] || '';
  const bigUtf8 = 'ع'.repeat(4500);
  assert.ok(bigUtf8.length < 8192);
  assert.ok(new TextEncoder().encode(bigUtf8).length > 8192);
  const ragRes = await createHandler({ fetchImpl: async () => Response.json({}), env: ragEnv })(
    new Request('https://moatazz.site/.netlify/functions/rag-chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://moatazz.site' },
      body: JSON.stringify({ question: bigUtf8 }),
    }),
    { ip: '6.6.6.1' },
  );
  assert.equal(ragRes.status, 413);

  // rag-chat stops retries/model fallbacks when request deadline is exhausted.
  let clock = 1_000_000;
  let genCalls = 0;
  const budgetHandler = createHandler({
    env: ragEnv,
    now: () => clock,
    sleep: async () => { clock += 5000; },
    fetchImpl: async (url) => {
      if (url.includes('reserve_rag_question')) return Response.json(1);
      if (url.includes('embedContent')) return Response.json({ embedding: { values: Array(768).fill(0.1) } });
      if (url.includes('match_rag_chunks')) return Response.json([{ source: 'project', source_id: '1', title: 'Blog', url: '/projects/1', lang: 'en', content: 'A blog', similarity: 0.9 }]);
      if (url.includes('generateContent')) {
        genCalls += 1;
        clock += 9000;
        return new Response('{}', { status: 503 });
      }
      return Response.json([]);
    },
  });
  const timeoutRes = await budgetHandler(new Request('https://moatazz.site/.netlify/functions/rag-chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://moatazz.site' },
    body: JSON.stringify({ question: 'What projects?' }),
  }), { ip: '6.6.6.2' });
  assert.equal(timeoutRes.status, 200);
  const timeoutBody = await timeoutRes.json();
  assert.equal(timeoutBody.answered, false);
  assert.equal(genCalls, 1, 'stops retrying once deadline is exhausted');

  // rag-reindex enforces pre-auth per-IP limit.
  const reindexAuthHits = new Map();
  let reindexAuthCalls = 0;
  const reindexHandler = createReindexHandler({
    env: (k) => ({ VITE_SUPABASE_URL: 'https://proj.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', GEMINI_API_KEY: 'g' })[k] || '',
    fetchImpl: async (u) => {
      if (String(u).includes('/auth/v1/user')) { reindexAuthCalls += 1; return new Response('{}', { status: 401 }); }
      return Response.json([]);
    },
    authHits: reindexAuthHits,
  });
  for (let i = 0; i < 20; i += 1) {
    assert.equal((await reindexHandler(new Request('https://moatazz.site/.netlify/functions/rag-reindex', { headers: { Authorization: `Bearer bad-${i}` } }), { ip: '7.7.7.9' })).status, 401);
  }
  assert.equal((await reindexHandler(new Request('https://moatazz.site/.netlify/functions/rag-reindex', { headers: { Authorization: 'Bearer bad-999' } }), { ip: '7.7.7.9' })).status, 429);
  assert.equal(reindexAuthCalls, 20);
});

test('the body limit stops chunked requests and preserves split UTF-8 text', async () => {
  const { readJson } = await import('../../netlify/lib/readJson.mjs');
  const bytes = new TextEncoder().encode(JSON.stringify('\u0645\u0631\u062d\u0628\u0627'));
  let cancelled = false;
  function request() {
    let offset = 0;
    return new Request('https://example.com', {
      method: 'POST', duplex: 'half',
      body: new ReadableStream({
        pull(controller) {
          if (offset === bytes.length) return controller.close();
          controller.enqueue(bytes.slice(offset, ++offset));
        },
        cancel() { cancelled = true; },
      }),
    });
  }
  assert.deepEqual(await readJson(request(), bytes.length), { data: '\u0645\u0631\u062d\u0628\u0627' });
  assert.deepEqual(await readJson(request(), 3), { status: 413 });
  assert.equal(cancelled, true);
});
