#!/usr/bin/env node
// Export every app table to a timestamped JSON backup (docs/RUNBOOK.md).
// Usage:
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/backup-export.mjs [--out backups] [--list] [--no-upload]
// Reads tables and uploads the export to private Storage unless --no-upload is set.
// Never prints the service key. Auth users, Storage files and secrets are
// NOT included. See the runbook restore notes.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BACKUP_TABLES,
  BACKUP_ORDER_BY,
  backupFilename,
  fetchTable,
  exportBackup,
  uploadBackup,
} from '../netlify/lib/backupExport.mjs';

export {
  BACKUP_TABLES,
  BACKUP_ORDER_BY,
  backupFilename,
  fetchTable,
  exportBackup,
  uploadBackup,
};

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
