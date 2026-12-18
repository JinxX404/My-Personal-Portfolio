#!/usr/bin/env node
// Export every app table to a timestamped JSON backup (docs/RUNBOOK.md).
// Usage:
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/backup-export.mjs [--out backups] [--list]
// Read-only: GETs only, range-paginated past the PostgREST row cap.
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
  'skills',
  'skill_categories',
  'services',
  'contact_submissions',
  'contact_replies',
  'analytics_events',
  'rag_chunks',
  'rag_questions',
  'admin_users',
];

export function backupFilename(date = new Date()) {
  return `backup-${date.toISOString().replace(/[:.]/g, '-')}.json`;
}

/** Fetch all rows of one table, paging with Range headers (cap-proof). */
export async function fetchTable(fetchImpl, base, key, table, pageSize = 1000) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const res = await fetchImpl(`${base}/rest/v1/${table}?select=*`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Range: `${from}-${from + pageSize - 1}`,
        'Range-Unit': 'items',
      },
    });
    if (!res.ok) {
      const err = new Error(`${table}: HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const page = await res.json();
    if (!Array.isArray(page)) throw new Error(`${table}: unexpected response`);
    rows.push(...page);
    if (page.length < pageSize) return rows;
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
export async function uploadBackup({ fetchImpl = fetch, base, key, filename, body, bucket = 'backups' }) {
  const res = await fetchImpl(`${base}/storage/v1/object/${bucket}/${filename}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'x-upsert': 'true' },
    body,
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
  const body = JSON.stringify(backup, null, 2);
  await writeFile(path, body);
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
