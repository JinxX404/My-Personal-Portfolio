// Admin-only backup export endpoint (issue #221). Reuses the shared backup
// helpers from netlify/lib/backupExport.mjs and the shared verifyAdmin gate
// from ga-history.mjs (AAL2 enforced when TOTP is enrolled). Served at
// /.netlify/functions/backup-export.
import { checkRateLimit } from '../lib/rateLimit.mjs';
import { isRequestOriginAllowed } from '../lib/originGuard.mjs';
import { BACKUP_TABLES, backupFilename, exportBackup, uploadBackup } from '../lib/backupExport.mjs';
import { clientIpFrom, readEnv, verifyAdmin } from './ga-history.mjs';

const REQUEST_BUDGET_MS = 9000;
const RATE_LIMIT = 6;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

const json = (status, body, extraHeaders = {}) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  },
});

function defaultEnv(name) {
  const fromNetlify = readEnv(name);
  if (fromNetlify) return fromNetlify;
  if (typeof process !== 'undefined' && typeof process.env?.[name] === 'string') {
    return process.env[name].trim();
  }
  return '';
}

export function createHandler({
  fetchImpl = fetch,
  env = defaultEnv,
  now = () => Date.now(),
  exportFn = exportBackup,
  uploadFn = uploadBackup,
  authHits,
} = {}) {
  const hits = new Map();
  let running = false;

  return async (req, context) => {
    if (req.method !== 'POST') {
      return json(405, { error: 'Method not allowed.' }, { Allow: 'POST' });
    }
    if (!isRequestOriginAllowed(req, env)) {
      return json(403, { error: 'Forbidden origin.' });
    }

    const supabaseUrl = (env('SUPABASE_URL') || env('VITE_SUPABASE_URL') || '').replace(/\/+$/, '');
    const anonKey = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !anonKey || !serviceKey) {
      return json(503, { error: 'Backup export is not configured.' });
    }

    const deadlineMs = now() + REQUEST_BUDGET_MS;
    const remainingMs = () => deadlineMs - now();
    const ip = clientIpFrom(req, context);
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();

    const verified = await verifyAdmin({
      fetchImpl,
      supabaseUrl,
      anonKey,
      token,
      ip,
      now,
      deadlineMs,
      ...(authHits ? { authHits } : {}),
    });
    if (!verified.ok) {
      return json(
        verified.status,
        { error: verified.error },
        verified.retryAfterSeconds ? { 'Retry-After': String(verified.retryAfterSeconds) } : {},
      );
    }

    if (running) {
      return json(409, { error: 'A backup export is already running. Wait a moment and retry.' });
    }

    const rate = checkRateLimit(hits, ip, {
      limit: RATE_LIMIT,
      windowMs: RATE_WINDOW_MS,
      nowMs: now(),
    });
    if (!rate.allowed) {
      return json(
        429,
        { error: 'Too many backup exports. Try again later.' },
        { 'Retry-After': String(rate.retryAfterSeconds) },
      );
    }

    running = true;
    try {
      const startedAt = now();
      const backup = await exportFn({
        fetchImpl,
        base: supabaseUrl,
        key: serviceKey,
        tables: BACKUP_TABLES,
        timeoutMs: 4000,
        retryDelayMs: 100,
        remainingMs,
        now: () => startedAt,
        concurrency: 4,
      });
      const body = `${JSON.stringify(backup)}\n`;
      const filename = backupFilename(new Date(startedAt));
      await uploadFn({
        fetchImpl,
        base: supabaseUrl,
        key: serviceKey,
        filename,
        body,
        bucket: 'backups',
        timeoutMs: 4000,
        upsert: false,
        remainingMs,
      });
      const counts = Object.fromEntries(
        Object.entries(backup.tables).map(([table, rows]) => [table, rows.length]),
      );
      return json(200, {
        ok: true,
        object: filename,
        exported_at: backup.exported_at,
        size_bytes: Buffer.byteLength(body),
        counts,
        skipped: backup.skipped,
      });
    } catch (error) {
      const isTimeout = error?.name === 'TimeoutError'
        || error?.name === 'AbortError'
        || error?.message === 'timeout';
      console.error('backup-export failed', error?.name || 'Error');
      return json(
        isTimeout ? 504 : 502,
        { error: isTimeout ? 'Backup export timed out. Try again shortly.' : 'Backup export failed. Try again.' },
      );
    } finally {
      running = false;
    }
  };
}

export default createHandler();
