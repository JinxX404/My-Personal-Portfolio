// Admin-triggered backup export (issue #221). Same payload shape and
// destination as scripts/backup-export.mjs, runnable from the admin UI
// with the AAL2 session so a rerun needs no local service-role key.
import { verifyAdmin } from './ga-history.mjs'; import { readEnv } from '../../src/lib/serverEnv.mjs';
import { checkRateLimit, clientIpFrom } from '../../src/lib/rateLimit.mjs';

import { SECURITY_HEADERS, json, originOk } from '../../src/lib/httpResponses.mjs';

const TABLES = ['projects','services','skills','skill_categories','portfolio_settings','contact_submissions','analytics_events','admin_users','rag_chunks','rag_questions'];
async function fetchTable(base, key, table) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${base}/rest/v1/${table}?select=*`, { headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}`, 'Range-Unit': 'items' } });
    if (!res.ok) throw new Error(`export ${table} failed: ${res.status}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
const rateLimitBuckets = new Map();export default async function backupExport(request, context) {
  if (!originOk(request)) return json(403, { error: 'Forbidden origin.' });
  if (request.method !== 'POST') return new Response('Method not allowed.', { status: 405, headers: { ...SECURITY_HEADERS, allow: 'POST' } });
  
  const supabaseUrl = readEnv('SUPABASE_URL') || readEnv('VITE_SUPABASE_URL');
  const serviceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return json(500, { error: 'Backup export is not configured.' });
  const gate = await verifyAdmin({ request, supabaseUrl, serviceKey });
  if (!gate.ok) return json(gate.status, { error: gate.error });
  const rl = checkRateLimit(rateLimitBuckets, 'backup-export:' + clientIpFrom(request, context), { limit: 6, windowMs: 3600000 });
  if (!rl.ok) return json(429, { error: 'Too many backup exports. Try again later.' });
  const base = supabaseUrl.replace(/\/$/, '');
  try {
    const tables = {}; const counts = {};
    for (const table of TABLES) { tables[table] = await fetchTable(base, serviceKey, table); counts[table] = tables[table].length; }
    const exportedAt = new Date().toISOString();
    const body = JSON.stringify({ exported_at: exportedAt, tables }, null, 2);
    const name = `backup-${exportedAt.replace(/[:.]/g, '-')}.json`;
    const up = await fetch(`${base}/storage/v1/object/backups/${name}`, { method: 'POST', headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', 'x-upsert': 'false' }, body });
    if (!up.ok) throw new Error(`backup upload failed: ${up.status}`);
    return json(200, { ok: true, object: name, exported_at: exportedAt, size_bytes: Buffer.byteLength(body), counts });
  } catch (error) {
    console.error('backup-export failed', error);
    return json(500, { error: 'Backup export failed. Try again.' });
  }
}
export const config = { path: '/api/backup-export' };
