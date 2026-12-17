import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFile(join(root, p), 'utf8');

test('026 repairs live trigger functions referencing retired new.read', async () => {
  const sql = await read('supabase/migrations/026_contact_trigger_read_repair.sql');
  assert.match(sql, /pg_trigger/);
  assert.match(sql, /contact_submissions/);
  assert.match(sql, /new\\\.read/);
  assert.match(sql, /new\.status := ''new''/);
  assert.match(sql, /new\.status := ''read''/);
  assert.match(sql, /pg_get_functiondef/);
});

test('contact insert payload sends no read/is_read field', async () => {
  const fn = await read('netlify/functions/contact-submit.mjs');
  assert.doesNotMatch(fn, /\bread\s*:/);
  assert.doesNotMatch(fn, /is_read/);
});
