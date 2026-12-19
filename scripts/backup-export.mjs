#!/usr/bin/env node
// Export every app table to a timestamped JSON backup (docs/RUNBOOK.md).
// Usage:
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/backup-export.mjs [--out backups] [--list] [--no-upload]
// Reads tables and uploads the export to private Storage unless --no-upload is set.
// Never prints the service key. Auth users, Storage files and secrets are
// NOT included — see the runbook restore notes.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Live tables only: tech_stack/faqs were dropped (migrations 012/013,
// restated 019) and listing them made the whole export throw with no
// file written. A table that disappears later is skipped with a
// warning instead (see exportBackup), never silently.
export const BACKUP_TABLES = [
  'portfolio_settings',
  'projects',
  'skill_categories',
  'skills',
  'services',
  'contact_submissions',
  'contact_replies',
  'analytics_events',
  'rag_chunks',
  'rag_questions',
  'admin_users',
];

export const BACKUP_ORDER_BY = Object.fromEntries(
  BACKUP_TABLES.map((table) => [table, table === 'admin_users' ? 'user_id.asc' : 'id.asc']),
);

export function backupFilename(date = new Date()) {
  return `backup-${date.toISOString().replace(/[:.]/g, '-')}.json`;
}

/** Fetch all rows of one table, with stable paging beyond PostgREST's cap. */
export async function fetchTable(
  fetchImpl,
  base,
  key,
  table,
  pageSize = 1000,
  { timeoutMs = 30000, retryDelayMs = 100, select = '*' } = {},
) {
  const rows = [];
  let total;
  for (;;) {
    const from = rows.length;
    let res;
    for (let attempt = 0; ; attempt += 1) {
      const order = BACKUP_ORDER_BY[table] || 'id.asc';
      res = await fetchImpl(`${base}/rest/v1/${encodeURIComponent(table)}?select=${select}&order=${order}`, {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Range: `${from}-${from + pageSize - 1}`,
          'Range-Unit': 'items',
          Prefer: 'count=exact',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status >= 500 && res.status <= 599 && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
        continue;
      }
      break;
    }
    // PostgREST returns PGRST103 / 416 after the last full page when the
    // row count is an exact multiple of pageSize. A first-page 416 is real.
    if (res.status === 416 && from > 0 && total == null) return rows;
    if (!res.ok) {
      const err = new Error(`${table}: HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const page = await res.json();
    if (!Array.isArray(page)) throw new Error(`${table}: unexpected response`);
    const range = res.headers?.get('content-range');
    if (range || total != null || res.status === 206) {
      const match = /^(?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(range || '');
      if (!match) throw new Error(`${table}: missing row count`);
      total ??= Number(match[3]);
      if (Number(match[3]) !== total || (page.length && Number(match[1]) !== from)
        || from + page.length > total || (!page.length && from < total)) {
        throw new Error(`${table}: inconsistent export range`);
      }
    }
    rows.push(...page);
    if (total != null ? rows.length === total : page.length < pageSize) return rows;
  }
}

export async function exportBackup({ fetchImpl = fetch, base, key, tables = BACKUP_TABLES, warn = console.warn }) {
  const out = { exported_at: new Date().toISOString(), tables: {}, skipped: [] };
  for (const table of tables) {
    try {
      out.tables[table] = await fetchTable(fetchImpl, base, key, table);
    } catch (err) {
      // 404 = table gone from the live schema (dropped/renamed): record
      // and warn, but still write the rest of the backup. Any other
      // failure (auth, 5xx) aborts loudly — a partial backup that
      // looks complete is worse than none.
      if (err?.status !== 404) throw err;
      out.skipped.push({ table, status: 404 });
      warn(`backup: skipping missing table ${table} (HTTP 404)`);
    }
  }
  return out;
}

/** Upload backup JSON to private Supabase Storage bucket `backups`. */
export async function uploadBackup({ fetchImpl = fetch, base, key, filename, body, bucket = 'backups', timeoutMs = 30000 }) {
  const info = await fetchImpl(`${base}/storage/v1/bucket/${bucket}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
  });
  const target = info.ok ? await info.json() : null;
  if (target?.id !== bucket || target?.public !== false) throw new Error('Cannot verify a private backup bucket');
  const res = await fetchImpl(`${base}/storage/v1/object/${bucket}/${filename}`, {
    method: 'POST',
    redirect: 'error',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'x-upsert': 'true' },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`storage upload: HTTP ${res.status}`);
  return `${bucket}/${filename}`;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list')) {
    console.log(BACKUP_TABLES.join('\n'));
    return;
  }
  const base = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!base || !key) {
    console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (see docs/RUNBOOK.md).');
    process.exit(2);
  }
  const outIdx = args.indexOf('--out');
  const outDir = outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : 'backups';
  const backup = await exportBackup({ base, key });
  await mkdir(outDir, { recursive: true });
  const filename = backupFilename();
  const path = join(outDir, filename);
  // Embeddings make pretty-printed exports needlessly large and harder to
  // keep within Supabase Storage's per-file limit.
  const body = `${JSON.stringify(backup)}\n`;
  await writeFile(path, body, { mode: 0o600, flag: 'wx' });
  console.log(`Wrote local backup to ${path}`);
  if (!args.includes('--no-upload')) {
    const uploaded = await uploadBackup({ base, key, filename, body });
    console.log(`Uploaded ${uploaded} (private bucket)`);
  }
  const counts = Object.entries(backup.tables).map(([t, r]) => `${t}=${r.length}`).join(' ');
  console.log(`Wrote ${path}\n${counts}`);
  if (backup.skipped.length) {
    console.warn(`WARNING: skipped missing tables: ${backup.skipped.map((x) => x.table).join(', ')}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
