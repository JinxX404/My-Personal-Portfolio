import { verifyAdmin } from './ga-history.mjs';
const TABLES = ['projects', 'services', 'skills', 'skill_categories', 'portfolio_settings', 'contact_submissions', 'analytics_events', 'admin_users', 'rag_chunks', 'rag_questions', 'contact_replies'];
const buckets = new Map();
function json(status, body) { return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }); }
function originOk(request) { const o = request.headers.get('origin'); if (!o) return true; try { return new URL(o).host === new URL(request.url).host; } catch { return false; } }
async function fetchTable(base, key, table) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(base + '/rest/v1/' + table + '?select=*', { headers: { apikey: key, Authorization: 'Bearer ' + key, Range: from + '-' + (from + 999), 'Range-Unit': 'items' } });
    if (!res.ok) throw new Error('export ' + table + ' failed: ' + res.status);
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
export default async function backupExport(request, context) {
  if (!originOk(request)) return json(403, { error: 'Forbidden origin.' });
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return json(500, { error: 'Backup export is not configured.' });
  const gate = await verifyAdmin({ request, supabaseUrl, serviceKey });
  if (!gate.ok) return json(gate.status, { error: gate.error });
  const ip = context?.ip || request.headers.get('x-nf-client-connection-ip') || 'unknown';
  const now = Date.now();
  const hits = (buckets.get(ip) || []).filter((t) => now - t < 3600000);
  if (hits.length >= 6) return json(429, { error: 'Too many backup exports. Try again later.' });
  hits.push(now); buckets.set(ip, hits);
  const base = supabaseUrl.replace(/\/$/, '');
  try {
    const tables = {};
    const counts = {};
    for (const table of TABLES) { tables[table] = await fetchTable(base, serviceKey, table); counts[table] = tables[table].length; }
    const exportedAt = new Date().toISOString();
    const body = JSON.stringify({ exported_at: exportedAt, tables }, null, 2);
    const name = 'backup-' + exportedAt.replace(/[:.]/g, '-') + '.json';
    const up = await fetch(base + '/storage/v1/object/backups/' + name, { method: 'POST', headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json', 'x-upsert': 'false' }, body });
    if (!up.ok) throw new Error('backup upload failed: ' + up.status);
    return json(200, { ok: true, object: name, exported_at: exportedAt, size_bytes: Buffer.byteLength(body), counts });
  } catch (error) {
    console.error('backup-export failed', error);
    return json(500, { error: 'Backup export failed. Try again.' });
  }
}
export const config = { path: '/api/backup-export' };
