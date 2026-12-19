import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchPostgrestPages } from './postgrestPages.mjs';

test('PostgREST paging accepts an empty 416 after an exact page boundary', async () => {
  const rows = Array.from({ length: 1000 }, (_, id) => ({ id }));
  const requests = [];
  const result = await fetchPostgrestPages('https://example.supabase.co/rest/v1/projects?order=id', {
    fetchImpl: async (url, init) => {
      requests.push({ url: String(url), init });
      if (requests.length === 1) {
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: { 'content-range': '0-999/*' },
        });
      }
      return new Response(null, {
        status: 416,
        headers: { 'content-range': '*/1000' },
      });
    },
  });

  assert.equal(result.length, 1000);
  assert.deepEqual(requests.map(({ init }) => init.headers.Range), ['0-999', '1000-1999']);
  assert.equal(requests[0].init.headers.Prefer, 'count=exact');
  assert.ok(requests.every(({ init }) => init.signal instanceof AbortSignal));
  assert.ok(requests.every(({ url }) => url.includes('order=id')));
});

test('Content-Range total stops paging on an exact 1000-row response', async () => {
  let calls = 0;
  const rows = await fetchPostgrestPages('https://example.supabase.co/rest/v1/projects?order=id', {
    fetchImpl: async () => {
      calls += 1;
      return new Response(JSON.stringify(Array.from({ length: 1000 }, (_, id) => ({ id }))), {
        status: 200,
        headers: { 'content-range': '0-999/1000' },
      });
    },
  });
  assert.equal(rows.length, 1000);
  assert.equal(calls, 1);
});

test('PostgREST rejects an invalid 416 rather than treating it as EOF', async () => {
  await assert.rejects(
    fetchPostgrestPages('https://example.supabase.co/rest/v1/projects', {
      fetchImpl: async () => new Response(null, { status: 416 }),
    }),
    /range 0-999 failed with HTTP 416/,
  );
});

test('PostgREST retries transient 5xx responses with the same page range', async () => {
  const ranges = [];
  const rows = await fetchPostgrestPages('https://example.supabase.co/rest/v1/projects?order=id', {
    retryDelayMs: 0,
    fetchImpl: async (_url, init) => {
      ranges.push(init.headers.Range);
      if (ranges.length === 1) return new Response('temporary failure', { status: 503 });
      return new Response(JSON.stringify([{ id: 1 }]), {
        status: 200,
        headers: { 'content-range': '0-0/1' },
      });
    },
  });
  assert.deepEqual(rows, [{ id: 1 }]);
  assert.deepEqual(ranges, ['0-999', '0-999']);
});

test('PostgREST keeps paging when the server caps responses below pageSize', async () => {
  const allRows = [{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  const ranges = [];
  const rows = await fetchPostgrestPages('https://example.supabase.co/rest/v1/projects?order=id', {
    pageSize: 1000,
    fetchImpl: async (_url, init) => {
      ranges.push(init.headers.Range);
      const from = Number(init.headers.Range.split('-')[0]);
      const slice = allRows.slice(from, from + 2);
      const end = from + slice.length - 1;
      return new Response(JSON.stringify(slice), {
        status: 200,
        headers: { 'content-range': `${from}-${end}/${allRows.length}` },
      });
    },
  });
  assert.deepEqual(rows, allRows);
  assert.deepEqual(ranges, ['0-999', '2-1001', '4-1003']);
});
