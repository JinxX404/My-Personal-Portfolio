// Storage audit (issue #44): list files in the public buckets that no
// project or settings row references, so the owner can approve deleting
// them. Dry run by default; nothing is deleted unless both --delete and
// --yes are passed.
//
// Usage:
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=<service role key> \
//   node scripts/storage-audit.mjs [--delete --yes]
//
// The service role key is required: the anon key can no longer list bucket
// contents (migration 014 drops the public SELECT policies), and only the
// service role can delete. Never commit the key; pass it in the environment.
// References are matched conservatively: a file counts as used when any
// stored row mentions its bucket-relative path OR its bare file name, so a
// file shared under two names is never listed as unreferenced.

import { pathToFileURL } from 'node:url';

const BUCKETS = ['project-images', 'portfolio-assets'];

/**
 * Files no stored row mentions, by path or by bare file name. `files` are
 * { bucket, path, name, size }; `texts` are the stored rows stringified.
 * Matching is conservative on purpose: when in doubt, the file is kept.
 */
export function findUnreferenced(files, texts) {
  const haystacks = (texts || []).filter((text) => typeof text === 'string');
  return (files || []).filter((file) => {
    if (!file?.path) return false;
    const variants = new Set();
    const addVariants = (value) => {
      if (!value) return;
      let decoded = value;
      try { decoded = decodeURIComponent(value); } catch { /* Keep malformed escapes verbatim. */ }
      variants.add(value);
      variants.add(decoded);
      variants.add(decoded.split('/').map(encodeURIComponent).join('/'));
    };
    addVariants(file.path);
    addVariants(file.name);
    return !haystacks.some((text) => [...variants].some((variant) => text.includes(variant)));
  });
}

const env = (name) => String(process.env[name] || '').trim();

const PAGE_SIZE = 1000;

async function listBucket(base, key, bucket, prefix = '') {
  // Page with offset until a short page: stopping at the first 1000 entries
  // could list live files as unreferenced (and --delete would remove them).
  const entries = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const response = await fetch(`${base}/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' } }),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`list ${bucket}/${prefix || ''}: HTTP ${response.status}`);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error(`list ${bucket}: unexpected response`);
    entries.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  const files = [];
  for (const entry of entries) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.id === null || entry.id === undefined) {
      files.push(...(await listBucket(base, key, bucket, path)));
    } else {
      files.push({ bucket, path, name: entry.name, size: entry.metadata?.size || 0 });
    }
  }
  return files;
}

async function loadRows(base, key, table) {
  // Range-page past PostgREST's 1000-row cap: a truncated reference set is
  // exactly how live files get listed (and deleted) as unreferenced.
  const rows = [];
  for (;;) {
    const from = rows.length;
    // order=id: Range paging without a stable order can repeat or skip
    // rows between pages, truncating the reference set.
    const response = await fetch(`${base}/rest/v1/${table}?select=*&order=id`, {
      headers: {
        apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json',
        Range: `${from}-${from + PAGE_SIZE - 1}`, Prefer: 'count=exact',
      },
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`load ${table}: HTTP ${response.status}`);
    const page = await response.json();
    const range = /^(?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(response.headers.get('content-range') || '');
    if (!Array.isArray(page) || !range || (page.length && Number(range[1]) !== from)) {
      throw new Error(`load ${table}: incomplete reference data`);
    }
    rows.push(...page);
    if (rows.length === Number(range[3])) break;
    if (!page.length || rows.length > Number(range[3])) throw new Error(`load ${table}: inconsistent row count`);
  }
  return rows;
}

export async function deleteFiles(
  base,
  key,
  bucket,
  paths,
  { fetchImpl = fetch, batchSize = 100, timeoutMs = 30000 } = {},
) {
  if (!Array.isArray(paths) || !Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
    throw new Error('delete paths must be an array and batch size must be between 1 and 100');
  }
  const results = [];
  for (let offset = 0; offset < paths.length; offset += batchSize) {
    const batch = paths.slice(offset, offset + batchSize);
    const response = await fetchImpl(`${base}/storage/v1/object/${bucket}`, {
      method: 'DELETE',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: batch }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`delete from ${bucket}: HTTP ${response.status}`);
    results.push(await response.json());
  }
  return results;
}

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

async function main() {
  const base = (env('SUPABASE_URL') || env('VITE_SUPABASE_URL')).replace(/\/+$/, '');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!base || !key) {
    console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.');
    process.exitCode = 2;
    return;
  }
  const doDelete = process.argv.includes('--delete') && process.argv.includes('--yes');
  const files = (await Promise.all(BUCKETS.map((bucket) => listBucket(base, key, bucket)))).flat();
  const rows = [
    ...(await loadRows(base, key, 'projects')),
    ...(await loadRows(base, key, 'portfolio_settings')),
  ];
  const texts = rows.map((row) => JSON.stringify(row));
  const unreferenced = findUnreferenced(files, texts);
  const totalBytes = files.reduce((sum, file) => sum + (file.size || 0), 0);
  const deadBytes = unreferenced.reduce((sum, file) => sum + (file.size || 0), 0);
  console.log(`${files.length} files, ${mb(totalBytes)} in ${BUCKETS.join(', ')}.`);
  console.log(`${unreferenced.length} unreferenced files, ${mb(deadBytes)}:`);
  for (const file of unreferenced) console.log(`  ${file.bucket}/${file.path} (${mb(file.size)})`);
  if (!unreferenced.length) return;
  if (!doDelete) {
    console.log('Dry run: nothing deleted. Re-run with --delete --yes to delete the files above.');
    return;
  }
  for (const bucket of BUCKETS) {
    const paths = unreferenced.filter((file) => file.bucket === bucket).map((file) => file.path);
    if (paths.length) await deleteFiles(base, key, bucket, paths);
  }
  console.log(`Deleted ${unreferenced.length} files.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
