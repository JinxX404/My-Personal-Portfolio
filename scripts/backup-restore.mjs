#!/usr/bin/env node
// Restore an app-data backup into a freshly migrated Supabase project.
// Dry-run is the default. Writes require both --apply and a matching
// --confirm-project-ref value. Auth users and Storage files are not restored.

import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { BACKUP_TABLES, fetchTable } from './backup-export.mjs';

export const RESTORE_TABLES = BACKUP_TABLES.filter((table) => table !== 'admin_users');
export const RESTORE_BATCH_SIZE = 100;
const PAGE_SIZE = 1000;
const REQUEST_TIMEOUT_MS = 30000;
const ID_COLUMN = 'id';
const RESTORE_HEADERS = { 'x-portfolio-restore': '1' };

function idColumn(table) {
  return table === 'admin_users' ? 'user_id' : ID_COLUMN;
}

export function validateBackup(backup) {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup) ||
      !backup.tables || typeof backup.tables !== 'object' || Array.isArray(backup.tables)) {
    throw new Error('backup must contain a tables object');
  }
  if (Array.isArray(backup.skipped) && backup.skipped.length) {
    throw new Error('backup is incomplete because it skipped one or more tables');
  }

  for (const table of BACKUP_TABLES) {
    const rows = backup.tables[table];
    if (!Array.isArray(rows)) throw new Error(`${table}: backup table is missing or invalid`);
    const ids = new Set();
    for (const row of rows) {
      const id = row && typeof row === 'object' && !Array.isArray(row) ? row[idColumn(table)] : null;
      if (id === null || id === undefined || id === '') throw new Error(`${table}: a row has no ${idColumn(table)}`);
      const key = String(id);
      if (ids.has(key)) throw new Error(`${table}: backup contains duplicate ${idColumn(table)} values`);
      ids.add(key);
    }
  }
  return backup;
}

async function readExistingIds(fetchImpl, base, key, table, timeoutMs) {
  const column = idColumn(table);
  const rows = await fetchTable(fetchImpl, base, key, table, PAGE_SIZE, { timeoutMs, select: column });
  return rows.map(row => {
    if (row?.[column] == null) throw new Error(`${table}: preflight response is missing ${column}`);
    return String(row[column]);
  });
}

async function preflightTarget({ fetchImpl, base, key, backup, timeoutMs }) {
  // Verify the migration and the header before any row can be rewritten.
  const ready = await fetchImpl(`${base}/rest/v1/rpc/is_backup_restore`, {
    redirect: 'error', headers: { ...RESTORE_HEADERS, apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!ready.ok || await ready.json() !== true) {
    throw new Error(`Restore preflight failed (HTTP ${ready.status}). Verify migration 028 and the target service role.`);
  }
  for (const table of BACKUP_TABLES) {
    const expectedIds = new Set(backup.tables[table].map((row) => String(row[idColumn(table)])));
    const existingIds = await readExistingIds(fetchImpl, base, key, table, timeoutMs);
    if (existingIds.some((id) => !expectedIds.has(id))) {
      throw new Error(`${table}: target contains rows absent from the backup; restore into an empty target`);
    }
  }
}

/**
 * Preflight all tables before writing. A rerun is safe after a partial
 * restore because existing row IDs must be a subset of the backup IDs and
 * writes use PostgREST upsert by primary key.
 */
export async function restoreBackup({
  fetchImpl = fetch,
  base,
  key,
  backup: rawBackup,
  apply = false,
  timeoutMs = REQUEST_TIMEOUT_MS,
  batchSize = RESTORE_BATCH_SIZE,
}) {
  if (!base || !key) throw new Error('Supabase URL and service role key are required');
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500) {
    throw new Error('batch size must be between 1 and 500');
  }
  const backup = validateBackup(rawBackup);
  const normalizedBase = base.replace(/\/+$/, '');
  targetConfirmationValue(normalizedBase);
  await preflightTarget({ fetchImpl, base: normalizedBase, key, backup, timeoutMs });

  if (apply) {
    for (const table of RESTORE_TABLES) {
      const rows = backup.tables[table];
      for (let offset = 0; offset < rows.length; offset += batchSize) {
        const batch = rows.slice(offset, offset + batchSize);
        const response = await fetchImpl(
          `${normalizedBase}/rest/v1/${encodeURIComponent(table)}?on_conflict=${ID_COLUMN}`,
          {
            method: 'POST', redirect: 'error',
            headers: {
              ...RESTORE_HEADERS,
              apikey: key,
              Authorization: `Bearer ${key}`,
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates,return=minimal',
            },
            body: JSON.stringify(batch),
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
        if (!response.ok) throw new Error(`${table}: restore HTTP ${response.status}`);
      }
    }
    const sequenceResponse = await fetchImpl(
      `${normalizedBase}/rest/v1/rpc/reset_backup_restore_identity_sequences`,
      {
        method: 'POST', redirect: 'error',
        headers: {
          ...RESTORE_HEADERS,
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: '{}',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!sequenceResponse.ok) throw new Error(`identity sequence reset: HTTP ${sequenceResponse.status}`);
  }

  return {
    mode: apply ? 'applied' : 'dry-run',
    counts: Object.fromEntries(RESTORE_TABLES.map((table) => [table, backup.tables[table].length])),
    adminUsersToRecreate: backup.tables.admin_users.length,
  };
}

export function targetConfirmationValue(base) {
  let url;
  try {
    url = new URL(base);
  } catch {
    throw new Error('SUPABASE_URL is invalid');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error('SUPABASE_URL must use HTTPS, except for local development');
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('SUPABASE_URL must not contain credentials, a path, a query, or a fragment');
  }
  const hostname = url.hostname.toLowerCase();
  return hostname.endsWith('.supabase.co')
    ? hostname.slice(0, -'.supabase.co'.length)
    : `${hostname}${url.port ? `:${url.port}` : ''}`;
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((arg) => !arg.startsWith('--'));
  const apply = args.includes('--apply');
  const confirmationIndex = args.indexOf('--confirm-project-ref');
  const confirmation = confirmationIndex >= 0 ? args[confirmationIndex + 1] : '';
  if (!file || args.some((arg) => arg.startsWith('--') && !['--apply', '--confirm-project-ref'].includes(arg))) {
    throw new Error('Usage: node scripts/backup-restore.mjs <backup.json> [--apply --confirm-project-ref <project-ref>]');
  }

  const base = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!base || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment');
  const targetRef = targetConfirmationValue(base);
  if (apply && confirmation !== targetRef) {
    throw new Error(`--confirm-project-ref must match the target value: ${targetRef}`);
  }
  if (!apply && confirmation) throw new Error('--confirm-project-ref is only used with --apply');

  let backup;
  try {
    backup = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('backup file is not valid JSON');
    throw error;
  }
  const result = await restoreBackup({ fetchImpl: fetch, base, key, backup, apply });
  console.log(`Target project: ${targetRef}`);
  console.log(`${result.mode === 'dry-run' ? 'Dry run' : 'Restored'} ${Object.values(result.counts).reduce((a, b) => a + b, 0)} rows across ${RESTORE_TABLES.length} tables.`);
  console.log(`admin_users rows left for manual recreation: ${result.adminUsersToRecreate}`);
  if (!apply) console.log('No rows written. Add --apply and the matching --confirm-project-ref to restore.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'restore failed');
    process.exitCode = 1;
  });
}
