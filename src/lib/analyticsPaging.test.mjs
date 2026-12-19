import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fetchPagedRows } from './analyticsPaging.mjs';

const fake = (total, cap = 1000) => async (from, to) => {
  const end = Math.min(to, from + cap - 1, total - 1);
  const data = from >= total ? [] : Array.from({ length: end - from + 1 }, (_, i) => ({ id: from + i }));
  return { data, error: null };
};

test('pages past a 1000-row PostgREST cap', async () => {
  const { data, error } = await fetchPagedRows(fake(2500), { maxRows: 10000 });
  assert.equal(error, null);
  assert.equal(data.length, 2500);
  assert.equal(data[2499].id, 2499);
});

test('stops just past maxRows so truncation flag can fire', async () => {
  const { data } = await fetchPagedRows(fake(50000), { maxRows: 10000 });
  assert.ok(data.length > 10000 && data.length <= 11000, data.length);
});

test('error propagates, empty table is empty', async () => {
  const bad = await fetchPagedRows(async () => ({ data: null, error: { message: 'x' } }));
  assert.equal(bad.error.message, 'x');
  const empty = await fetchPagedRows(fake(0));
  assert.deepEqual(empty.data, []);
});

test('AUD-048 AnalyticsManager adds deterministic id.desc tie-breaker', async () => {
  const src = await readFile(new URL('../pages/admin-dashboard/components/AnalyticsManager.jsx', import.meta.url), 'utf8');
  assert.match(src, /\.order\('created_at', \{ ascending: false \}\)\s*\.order\('id', \{ ascending: false \}\)/);
});
