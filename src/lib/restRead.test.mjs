import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accessTokenFromStoredSession,
  contentRangeTotal,
  createRestReader,
  storedAccessToken,
} from './restRead.mjs';

const fakeStorage = (entries) => ({
  length: Object.keys(entries).length,
  key: (i) => Object.keys(entries)[i] ?? null,
  getItem: (key) => entries[key] ?? null,
});

const jsonResponse = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
});

test('stored session token is read from the supabase-js storage shape', () => {
  assert.equal(accessTokenFromStoredSession(JSON.stringify({ access_token: 'tok' })), 'tok');
  assert.equal(
    accessTokenFromStoredSession(JSON.stringify({ currentSession: { access_token: 'old' } })),
    'old',
  );
  assert.equal(accessTokenFromStoredSession('not json'), '');
  assert.equal(accessTokenFromStoredSession(null), '');
  assert.equal(accessTokenFromStoredSession(JSON.stringify({ user: {} })), '');
});

test('storedAccessToken only looks at sb-*-auth-token keys', () => {
  const storage = fakeStorage({
    'portfolio-theme-preference': 'dark',
    'sb-projref-auth-token': JSON.stringify({ access_token: 'owner-token' }),
  });
  assert.equal(storedAccessToken(storage), 'owner-token');
  assert.equal(storedAccessToken(fakeStorage({ other: 'x' })), '');
  assert.equal(storedAccessToken(null), '');
});

test('contentRangeTotal parses the PostgREST total', () => {
  assert.equal(contentRangeTotal('0-9/42'), 42);
  assert.equal(contentRangeTotal('*/0'), 0);
  assert.equal(contentRangeTotal('0-9/*'), null);
  assert.equal(contentRangeTotal(null), null);
});

test('visitor read sends the anon key and returns rows', async () => {
  const calls = [];
  const { readRows } = createRestReader({
    url: 'https://proj.supabase.co/',
    anonKey: 'anon-key',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse(200, [{ id: 1 }]);
    },
    getStoredToken: () => '',
  });
  const result = await readRows('projects', { select: '*', order: 'created_at.desc' });
  assert.deepEqual(result, { data: [{ id: 1 }], error: null, count: null });
  assert.equal(calls[0].url, 'https://proj.supabase.co/rest/v1/projects?select=*&order=created_at.desc');
  assert.equal(calls[0].init.headers.apikey, 'anon-key');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer anon-key');
});

test('signed-in read sends the stored access token so RLS still sees drafts', async () => {
  const calls = [];
  const { readRows } = createRestReader({
    url: 'https://proj.supabase.co',
    anonKey: 'anon-key',
    fetchImpl: async (url, init) => {
      calls.push(init.headers.Authorization);
      return jsonResponse(200, []);
    },
    getStoredToken: () => 'owner-token',
  });
  await readRows('projects', { select: '*' });
  assert.deepEqual(calls, ['Bearer owner-token']);
});

test('an expired stored token retries once with a refreshed token', async () => {
  const authorizations = [];
  const { readRows } = createRestReader({
    url: 'https://proj.supabase.co',
    anonKey: 'anon-key',
    fetchImpl: async (url, init) => {
      authorizations.push(init.headers.Authorization);
      if (authorizations.length === 1) {
        return jsonResponse(401, { code: 'PGRST301', message: 'JWT expired' });
      }
      return jsonResponse(200, [{ id: 2 }]);
    },
    getStoredToken: () => 'stale-token',
    refreshToken: async () => 'fresh-token',
  });
  const result = await readRows('projects', { select: '*' });
  assert.deepEqual(authorizations, ['Bearer stale-token', 'Bearer fresh-token']);
  assert.deepEqual(result.data, [{ id: 2 }]);
  assert.equal(result.error, null);
});

test('a dead stored session degrades to the public view instead of erroring', async () => {
  const authorizations = [];
  const { readRows } = createRestReader({
    url: 'https://proj.supabase.co',
    anonKey: 'anon-key',
    fetchImpl: async (url, init) => {
      authorizations.push(init.headers.Authorization);
      if (init.headers.Authorization === 'Bearer anon-key') {
        return jsonResponse(200, [{ id: 3 }]);
      }
      return jsonResponse(401, { code: 'PGRST301', message: 'JWT expired' });
    },
    getStoredToken: () => 'dead-token',
    refreshToken: async () => '',
  });
  const result = await readRows('projects', { select: '*' });
  assert.deepEqual(authorizations, ['Bearer dead-token', 'Bearer anon-key']);
  assert.deepEqual(result.data, [{ id: 3 }]);
  assert.equal(result.error, null);
});

test('a visitor 401 is returned as an error, never refreshed', async () => {
  let refreshes = 0;
  const { readRows } = createRestReader({
    url: 'https://proj.supabase.co',
    anonKey: 'anon-key',
    fetchImpl: async () => jsonResponse(401, { code: '42501', message: 'permission denied' }),
    getStoredToken: () => '',
    refreshToken: async () => { refreshes += 1; return 'fresh'; },
  });
  const result = await readRows('projects', { select: '*' });
  assert.equal(refreshes, 0);
  assert.equal(result.data, null);
  assert.equal(result.error.code, '42501');
  assert.equal(result.error.message, 'permission denied');
});

test('count and range map to Prefer and Range headers', async () => {
  const calls = [];
  const { readRows } = createRestReader({
    url: 'https://proj.supabase.co',
    anonKey: 'anon-key',
    fetchImpl: async (url, init) => {
      calls.push(init.headers);
      return jsonResponse(200, [{ id: 1 }], { 'content-range': '0-0/11' });
    },
    getStoredToken: () => '',
  });
  const result = await readRows(
    'projects',
    { select: '*', publishing_status: 'in.(published,in_progress)' },
    { count: true, range: { from: 0, to: 0 } },
  );
  assert.equal(calls[0].Prefer, 'count=exact');
  assert.equal(calls[0].Range, '0-0');
  assert.equal(result.count, 11);
});

test('missing-table errors keep their PostgREST code and message', async () => {
  const { readRows } = createRestReader({
    url: 'https://proj.supabase.co',
    anonKey: 'anon-key',
    fetchImpl: async () => jsonResponse(404, {
      code: 'PGRST205',
      message: "Could not find the table 'public.services' in the schema cache",
    }),
    getStoredToken: () => '',
  });
  const result = await readRows('services', { select: '*' });
  assert.equal(result.error.code, 'PGRST205');
  assert.match(result.error.message, /services/);
});

test('reads carry an abort signal so a hung connection times out', async () => {
  let seenSignal = null;
  const { readRows } = createRestReader({
    url: 'https://proj.supabase.co',
    anonKey: 'anon-key',
    fetchImpl: async (url, init) => {
      seenSignal = init.signal;
      return jsonResponse(200, []);
    },
    getStoredToken: () => '',
  });
  await readRows('projects', { select: 'id' });
  assert.ok(seenSignal instanceof AbortSignal);
});

test('transient timeout retries silently with backoff instead of erroring', async () => {
  let calls = 0;
  const reader = createRestReader({
    url: 'https://x.supabase.co', anonKey: 'anon',
    fetchImpl: async () => {
      calls += 1;
      if (calls < 3) throw new Error('signal timed out');
      return { ok: true, status: 200, json: async () => [{ id: 1 }], headers: { get: () => null } };
    },
    getStoredToken: () => '', refreshToken: async () => '',
    retryDelayMs: 1, sleep: async () => {},
  });
  const { data, error } = await reader.readRows('projects', { select: '*' });
  assert.equal(calls, 3);
  assert.equal(error, null);
  assert.equal(data.length, 1);
});
