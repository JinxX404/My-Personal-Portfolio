import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BACKUP_TABLES, exportBackup } from '../../scripts/backup-export.mjs';
import { checkRateLimit } from '../../netlify/lib/rateLimit.mjs';
import { parseDailyCap, createHandler } from '../../netlify/functions/rag-chat.mjs';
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
  const fetchImpl = async (url) => {
    if (url.includes('rag_questions?select=id')) {
      return new Response('[]', { status: 200, headers: { 'content-range': '0-0/500' } });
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
