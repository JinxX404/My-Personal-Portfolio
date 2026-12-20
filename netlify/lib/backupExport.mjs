// Shared Supabase backup export and upload helpers used by both
// scripts/backup-export.mjs (CLI) and netlify/functions/backup-export.mjs
// (admin-triggered HTTP endpoint).

// Live tables only: tech_stack/faqs/blogs were dropped (migrations 012/013,
// restated 019) and listing them made the whole export throw with no file
// written. A table that disappears later is skipped with a warning instead
// (see exportBackup), never silently.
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

function timeoutSignal(timeoutMs, remainingMs) {
  if (typeof remainingMs === 'function') {
    const left = remainingMs();
    if (left < 250) {
      const err = new Error('timeout');
      err.name = 'TimeoutError';
      throw err;
    }
    const clamped = Math.max(1, Math.min(timeoutMs, left));
    return typeof AbortSignal !== 'undefined' && AbortSignal.timeout
      ? AbortSignal.timeout(clamped)
      : undefined;
  }
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(Math.max(1, timeoutMs))
    : undefined;
}

/** Fetch all rows of one table, with stable paging beyond PostgREST's cap. */
export async function fetchTable(
  fetchImpl,
  base,
  key,
  table,
  pageSize = 1000,
  { timeoutMs = 30000, retryDelayMs = 100, select = '*', remainingMs } = {},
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
        signal: timeoutSignal(timeoutMs, remainingMs),
      });
      if (res.status >= 500 && res.status <= 599 && attempt < 2) {
        await res.body?.cancel?.().catch?.(() => {});
        const delay = retryDelayMs * (attempt + 1);
        if (typeof remainingMs === 'function' && remainingMs() <= delay + 250) break;
        await new Promise((resolve) => setTimeout(resolve, delay));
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

export async function exportBackup({
  fetchImpl = fetch,
  base,
  key,
  tables = BACKUP_TABLES,
  warn = console.warn,
  timeoutMs = 30000,
  retryDelayMs = 100,
  remainingMs,
} = {}) {
  const out = { exported_at: new Date().toISOString(), tables: {}, skipped: [] };
  for (const table of tables) {
    try {
      out.tables[table] = await fetchTable(fetchImpl, base, key, table, 1000, {
        timeoutMs,
        retryDelayMs,
        remainingMs,
      });
    } catch (err) {
      // 404 = table gone from the live schema (dropped/renamed): record
      // and warn, but still write the rest of the backup. Any other
      // failure (auth, 5xx, timeout) aborts loudly so a partial backup
      // never looks complete.
      if (err?.status !== 404) throw err;
      out.skipped.push({ table, status: 404 });
      warn(`backup: skipping missing table ${table} (HTTP 404)`);
    }
  }
  return out;
}

/** Upload backup JSON to private Supabase Storage bucket `backups`. */
export async function uploadBackup({
  fetchImpl = fetch,
  base,
  key,
  filename,
  body,
  bucket = 'backups',
  timeoutMs = 30000,
  upsert = true,
  remainingMs,
} = {}) {
  const info = await fetchImpl(`${base}/storage/v1/bucket/${bucket}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: timeoutSignal(timeoutMs, remainingMs),
    redirect: 'error',
  });
  const target = info.ok ? await info.json() : null;
  if (target?.id !== bucket || target?.public !== false) throw new Error('Cannot verify a private backup bucket');
  const res = await fetchImpl(`${base}/storage/v1/object/${bucket}/${filename}`, {
    method: 'POST',
    redirect: 'error',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'x-upsert': upsert ? 'true' : 'false',
    },
    body,
    signal: timeoutSignal(timeoutMs, remainingMs),
  });
  if (!res.ok) throw new Error(`storage upload: HTTP ${res.status}`);
  return `${bucket}/${filename}`;
}
