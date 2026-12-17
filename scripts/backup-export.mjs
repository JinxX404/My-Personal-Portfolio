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

export const BACKUP_TABLES = [
  'portfolio_settings',
  'projects',
  'skills',
  'skill_categories',
  'tech_stack',
  'services',
  'faqs',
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
    if (!res.ok) throw new Error(`${table}: HTTP ${res.status}`);
    const page = await res.json();
    if (!Array.isArray(page)) throw new Error(`${table}: unexpected response`);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export async function exportBackup({ fetchImpl = fetch, base, key, tables = BACKUP_TABLES }) {
  const out = { exported_at: new Date().toISOString(), tables: {} };
  for (const table of tables) {
    out.tables[table] = await fetchTable(fetchImpl, base, key, table);
  }
  return out;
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
  const path = join(outDir, backupFilename());
  await writeFile(path, JSON.stringify(backup, null, 2));
  const counts = Object.entries(backup.tables).map(([t, r]) => `${t}=${r.length}`).join(' ');
  console.log(`Wrote ${path}\n${counts}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
