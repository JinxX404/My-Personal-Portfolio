import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import contactSubmit from '../../netlify/functions/contact-submit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => readFile(join(root, path), 'utf8');

test('migration 018 makes contact inserts service-role only with caps', async () => {
  const sql = await read('supabase/migrations/018_contact_insert_hardening.sql');
  assert.match(sql, /drop policy if exists "Anyone can submit contact form"/i);
  assert.match(sql, /revoke insert on table public\.contact_submissions from anon, authenticated/i);
  assert.doesNotMatch(sql, /create policy[^;]*for insert/i);
  // Caps mirror contact-submit.mjs.
  for (const cap of ['between 1 and 200', 'between 3 and 320', 'char_length(phone) <= 50', 'between 1 and 5000']) {
    assert.ok(sql.includes(cap), `missing cap ${cap}`);
  }
  assert.match(sql, /status in \(''new'', ''read'', ''archived''\)/);
  // Server-forced id / created_at / status: no spoofed archived or backdated rows.
  assert.match(sql, /new\.id := gen_random_uuid\(\)/i);
  assert.match(sql, /new\.created_at := now\(\)/i);
  assert.match(sql, /new\.status := 'new'/i);
  assert.match(sql, /before insert on public\.contact_submissions/i);
});

test('the browser has no direct contact insert fallback', async () => {
  const service = await read('src/services/contactService.js');
  assert.doesNotMatch(service, /from\('contact_submissions'\)/);
  assert.doesNotMatch(service, /\.insert\(/);
  assert.match(service, /\/\.netlify\/functions\/contact-submit/);
});

test('contact-submit refuses to insert without the service role key', async () => {
  const fn = await read('netlify/functions/contact-submit.mjs');
  assert.doesNotMatch(fn, /ANON_KEY/);
  assert.match(fn, /readEnv\('SUPABASE_SERVICE_ROLE_KEY'\)/);

  // No Netlify env in this process: Turnstile fails closed first (503
  // captcha_not_configured), never an un-captcha'd or anon-key insert.
  const response = await contactSubmit(new Request('https://moatazz.site/.netlify/functions/contact-submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://moatazz.site' },
    body: JSON.stringify({ name: 'Ada', email: 'a@example.com', subject: 'Hi', message: 'Hello there, this is a test.' }),
  }), { ip: '203.0.113.1' });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, 'captcha_not_configured');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(response.headers.get('strict-transport-security'), /includeSubDomains/);
});

test('AUD-027/AUD-056: contact-submit enforces production localhost block, cross-site check, and UTF-8 body cap', async () => {
  const prevNetlify = globalThis.Netlify;
  try {
    globalThis.Netlify = {
      env: { get: (k) => ({ CONTEXT: 'production' })[k] || '' },
    };
    const localProd = await contactSubmit(new Request('https://moatazz.site/.netlify/functions/contact-submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
      body: JSON.stringify({ name: 'A', email: 'a@example.com', message: 'Hello there, this is a test.' }),
    }), { ip: '203.0.113.2' });
    assert.equal(localProd.status, 403);

    const crossSite = await contactSubmit(new Request('https://moatazz.site/.netlify/functions/contact-submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://moatazz.site', 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ name: 'A', email: 'a@example.com', message: 'Hello there, this is a test.' }),
    }), { ip: '203.0.113.3' });
    assert.equal(crossSite.status, 403);

    const bigUtf8 = await contactSubmit(new Request('https://moatazz.site/.netlify/functions/contact-submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://moatazz.site' },
      body: JSON.stringify({ name: 'A', email: 'a@example.com', message: 'ع'.repeat(17000) }),
    }), { ip: '203.0.113.4' });
    assert.equal(bigUtf8.status, 413);
  } finally {
    globalThis.Netlify = prevNetlify;
  }
});
