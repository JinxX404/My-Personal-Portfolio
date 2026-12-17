import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => readFile(join(root, path), 'utf8');

test('migration 025 makes analytics inserts service-role only', async () => {
  const sql = (await read('supabase/migrations/025_analytics_service_role_only.sql')).replace(/^--.*$/gm, '');
  assert.match(sql, /drop policy if exists "Analytics events are insertable by visitors"/i);
  assert.match(sql, /drop policy if exists "Anyone can insert analytics events"/i);
  assert.match(sql, /revoke insert on table public\.analytics_events from anon, authenticated/i);
  assert.match(sql, /revoke select, update, delete on table public\.analytics_events from anon/i);
  assert.match(sql, /grant select, delete on table public\.analytics_events to authenticated/i);
  assert.doesNotMatch(sql, /create policy[^;]*for insert/i);
  assert.doesNotMatch(sql, /grant insert/i);
});

test('track and cv insert with the service key only, no anon fallback', async () => {
  for (const file of ['netlify/functions/track.mjs', 'netlify/functions/cv.mjs']) {
    const src = await read(file);
    assert.match(src, /const insertKey = readEnv\('SUPABASE_SERVICE_ROLE_KEY'\)/, file);
    assert.doesNotMatch(src, /insertKey =[^;]*ANON/, file);
  }
});

test('browser code never inserts into analytics_events directly', async () => {
  const collector = await read('src/lib/collector.js');
  assert.doesNotMatch(collector, /from\('analytics_events'\)/);
  assert.doesNotMatch(collector, /\/rest\/v1\/analytics_events/);
});
