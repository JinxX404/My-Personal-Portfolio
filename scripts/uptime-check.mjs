#!/usr/bin/env node
// Uptime smoke check (docs/RUNBOOK.md): the public surface that must
// always answer 200. Deliberately does NOT hit /cv (it counts a download)
// or rag-chat (it spends Gemini quota).
// Usage: node scripts/uptime-check.mjs [--base https://moatazz.site]
import { pathToFileURL } from 'node:url';

export const UPTIME_PATHS = ['/', '/ar', '/sitemap.xml', '/llms.txt'];

export async function checkUptime({ fetchImpl = fetch, base = 'https://moatazz.site', paths = UPTIME_PATHS }) {
  const results = [];
  for (const path of paths) {
    try {
      const res = await fetchImpl(`${base.replace(/\/+$/, '')}${path}`, {
        headers: { 'user-agent': 'moatazz-uptime-check' },
        signal: AbortSignal.timeout(15000),
      });
      results.push({ path, status: res.status, ok: res.status === 200 });
    } catch (err) {
      results.push({ path, status: 0, ok: false, error: err.message });
    }
  }
  return { ok: results.every((r) => r.ok), results };
}

async function main() {
  const args = process.argv.slice(2);
  const baseIdx = args.indexOf('--base');
  const base = baseIdx >= 0 && args[baseIdx + 1] ? args[baseIdx + 1] : 'https://moatazz.site';
  const { ok, results } = await checkUptime({ base });
  for (const r of results) console.log(`${r.ok ? 'OK ' : 'FAIL'} ${r.path} ${r.status || r.error}`);
  process.exit(ok ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
