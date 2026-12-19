import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rebuildAiIndex, fetchAiIndexStatus } from './ragAdmin.mjs';

const res = (status, body) => ({ ok: status < 300, status, json: async () => body });

test('sends session Bearer and reports chunk count plainly', async () => {
  let seen;
  const out = await rebuildAiIndex({
    getToken: async () => 'tok123',
    fetchImpl: async (url, opts) => { seen = { url, opts }; return res(200, { ok: true, chunks: 42, byLang: { en: 21, ar: 21 } }); },
  });
  assert.equal(seen.url, '/.netlify/functions/rag-reindex');
  assert.equal(seen.opts.method, 'POST');
  assert.equal(seen.opts.headers.authorization, 'Bearer tok123');
  assert.equal(out.ok, true);
  assert.match(out.message, /42 chunks \(21 English, 21 Arabic\)/);
});

test('no token: plain sign-in message, no fetch', async () => {
  let called = false;
  const out = await rebuildAiIndex({ getToken: async () => '', fetchImpl: async () => { called = true; } });
  assert.equal(called, false);
  assert.match(out.message, /not signed in/);
});

test('error statuses map to plain messages, no token leak', async () => {
  for (const [status, pattern] of [[401, /session expired/], [403, /authenticator/], [409, /already running/], [429, /limit/], [503, /not configured/]]) {
    const out = await rebuildAiIndex({ getToken: async () => 'secret-token', fetchImpl: async () => res(status, { error: 'raw upstream' }) });
    assert.equal(out.ok, false);
    assert.match(out.message, pattern);
    assert.doesNotMatch(out.message, /secret-token|raw upstream/);
  }
});

test('network failure and bad JSON are plain', async () => {
  const a = await rebuildAiIndex({ getToken: async () => 't', fetchImpl: async () => { throw new Error('down'); } });
  assert.match(a.message, /Could not reach/);
  const b = await rebuildAiIndex({ getToken: async () => 't', fetchImpl: async () => ({ ok: false, status: 502, json: async () => { throw new Error('no'); } }) });
  assert.match(b.message, /Rebuild failed/);
});

test('Settings wires AI tab with button, busy and status', () => {
  const mgr = readFileSync(new URL('../pages/admin-dashboard/components/SettingsManager.jsx', import.meta.url), 'utf8');
  const tab = readFileSync(new URL('../pages/admin-dashboard/components/settings-tabs/AiSettingsTab.jsx', import.meta.url), 'utf8');
  assert.match(mgr, /AiSettingsTab/);
  assert.match(mgr, /id: 'ai', label: 'AI Chat'/);
  assert.match(tab, /Rebuild AI index/);
  assert.match(tab, /aria-busy/);
  assert.match(tab, /role="status"/);
  assert.match(tab, /getSession/);
});

test('AUD-048 rebuildAiIndex and fetchAiIndexStatus attach AbortSignal and handle timeout', async () => {
  let seenPost;
  const postOut = await rebuildAiIndex({
    getToken: async () => 'tok',
    fetchImpl: async (url, opts) => { seenPost = opts; return res(200, { ok: true, chunks: 1, byLang: { en: 1, ar: 0 } }); },
  });
  assert.equal(postOut.ok, true);
  assert.ok(seenPost.signal instanceof AbortSignal);

  const timeoutOut = await rebuildAiIndex({
    getToken: async () => 'tok',
    fetchImpl: async () => {
      const err = new Error('timed out');
      err.name = 'TimeoutError';
      throw err;
    },
  });
  assert.equal(timeoutOut.ok, false);
  assert.match(timeoutOut.message, /timed out/i);

  let seenGet;
  const getOut = await fetchAiIndexStatus({
    getToken: async () => 'tok',
    fetchImpl: async (url, opts) => { seenGet = opts; return res(200, { ok: true, chunks: 5, lastRebuiltAt: new Date().toISOString() }); },
  });
  assert.equal(getOut.ok, true);
  assert.ok(seenGet.signal instanceof AbortSignal);
});
