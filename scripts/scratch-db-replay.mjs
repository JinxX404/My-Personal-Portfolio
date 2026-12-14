// scratch-db-replay.mjs -- scratch-Postgres proof for the migrations
// (#142/#146). Boots a real Postgres server (embedded binaries, not
// pg-mem: RLS, roles, security-definer functions and triggers all
// behave as in production), applies supabase/scratch/supabase-stub.sql
// (the auth/storage schemas, roles and default privileges a Supabase
// project provides before any user migration), replays
// supabase/migrations in order recording per-file pass/fail, runs
// supabase/scratch/smoke-tests.sql (RLS/trigger behaviour), then
// replays a second time to catalog which migrations are not
// re-runnable as a full sequence (catalog only; pass 1 + smoke decide
// the exit code).
//
// Dev-only, not an app dependency:
//   npm install --no-save embedded-postgres pg
//   node scripts/scratch-db-replay.mjs [max-migration-number]
// or point PG_BIN at a directory containing initdb/pg_ctl/postgres
// (pg is still needed). Never run against the live project: this
// creates and destroys a throwaway database under /tmp.

import { spawnSync, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, mkdirSync, rmSync, chownSync, cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
let pg;
try {
  pg = (await import('pg')).default;
} catch {
  console.error('Missing dev dependency: npm install --no-save embedded-postgres pg');
  process.exit(2);
}

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = join(repoRoot, 'supabase/migrations');
const scratchDir = join(repoRoot, 'supabase/scratch');
const maxMigration = Number(process.argv[2] || 999);

// Server binaries: PG_BIN, else the embedded-postgres package staged
// under /tmp (some mounts are not executable by the uid postgres must
// run as; postgres refuses to run as root).
let bin = process.env.PG_BIN;
if (!bin) {
  const nativeSrc = join(
    repoRoot, 'node_modules/@embedded-postgres/linux-x64/native');
  if (!existsSync(join(nativeSrc, 'bin/initdb'))) {
    console.error('Missing dev dependency: npm install --no-save embedded-postgres pg');
    process.exit(2);
  }
  if (!existsSync('/tmp/pg-native/bin/initdb')) {
    cpSync(nativeSrc, '/tmp/pg-native', { recursive: true });
    execFileSync('chmod', ['-R', 'a+rX', '/tmp/pg-native']);
  }
  bin = '/tmp/pg-native/bin';
}
const dataDir = '/tmp/pg-scratch-replay';
const port = 55432;
const NOBODY = 65534;
const asPostgresUser = process.getuid && process.getuid() === 0
  ? { uid: NOBODY, gid: NOBODY }
  : {};

const lines = [];
const log = (s = '') => { lines.push(s); console.log(s); };
const results = { pass1: [], smoke: null, pass2: [] };

const runAsNobody = (cmd, args) => {
  const r = spawnSync(cmd, args, { ...asPostgresUser, encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed: ${r.error || ''}\n${r.stdout}\n${r.stderr}`);
  }
  return r.stdout;
};

const lineOf = (sql, position) => {
  if (!position) return null;
  return sql.slice(0, Number(position) - 1).split('\n').length;
};

async function runFile(client, name, sql) {
  try {
    await client.query(sql);
    return { name, ok: true };
  } catch (err) {
    return {
      name,
      ok: false,
      error: err.message,
      code: err.code,
      line: lineOf(sql, err.position),
      detail: err.detail || null,
      hint: err.hint || null,
    };
  }
}

async function freshClient(database) {
  const client = new pg.Client({
    host: '/tmp', port, user: 'postgres', database,
  });
  await client.connect();
  return client;
}

async function main() {
  log('# Scratch Postgres replay');
  log(`migrations: ${migrationsDir}`);
  log(execFileSync(join(bin, 'postgres'), ['--version'], { encoding: 'utf8' }).trim());

  rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(dataDir, { recursive: true });
  if (asPostgresUser.uid) chownSync(dataDir, NOBODY, NOBODY);
  runAsNobody(join(bin, 'initdb'), [
    '-D', dataDir, '-U', 'postgres', '--auth=trust',
    '-E', 'UTF8', '--no-locale',
  ]);
  runAsNobody(join(bin, 'pg_ctl'), [
    '-D', dataDir, '-l', `${dataDir}/server.log`, '-w', 'start',
    '-o', `-k /tmp -p ${port} -c listen_addresses= -c fsync=off`,
  ]);

  try {
    let client = await freshClient('postgres');
    await client.query('create database scratch');
    await client.end();
    client = await freshClient('scratch');
    const version = await client.query('select version() as v');
    log(version.rows[0].v);

    const stub = readFileSync(join(scratchDir, 'supabase-stub.sql'), 'utf8');
    const stubResult = await runFile(client, 'supabase-stub.sql', stub);
    log(`stub: ${stubResult.ok ? 'OK' : 'FAIL ' + stubResult.error}`);
    results.stub = stubResult;
    await client.end();

    const files = readdirSync(migrationsDir)
      .filter((f) => /^\d{3}_.*\.sql$/.test(f) && Number(f.slice(0, 3)) <= maxMigration)
      .sort();
    log(`\n## Pass 1: fresh replay (${files.length} files)`);
    for (const name of files) {
      const sql = readFileSync(join(migrationsDir, name), 'utf8');
      const c = await freshClient('scratch');
      const r = await runFile(c, name, sql);
      await c.end().catch(() => {});
      results.pass1.push(r);
      log(`${r.ok ? 'OK  ' : 'FAIL'} ${name}` +
        (r.ok ? '' : ` -- line ${r.line}: ${r.error}`));
    }
    const failed1 = results.pass1.filter((r) => !r.ok);
    log(`pass1: ${results.pass1.length - failed1.length}/${results.pass1.length} ok`);

    log('\n## Smoke tests (RLS / triggers / end state)');
    const smokeSql = readFileSync(join(scratchDir, 'smoke-tests.sql'), 'utf8');
    const sc = await freshClient('scratch');
    // pg returns an array of results for multi-statement queries; collect
    // the single-column text outputs for the inventory lines.
    try {
      const res = await sc.query(smokeSql);
      const out = (Array.isArray(res) ? res : [res])
        .flatMap((r) => r.rows || [])
        .map((row) => Object.values(row)[0])
        .filter((v) => typeof v === 'string');
      results.smoke = { ok: true, output: out };
      out.forEach((o) => log(o));
    } catch (err) {
      results.smoke = {
        ok: false, error: err.message, code: err.code,
        line: lineOf(smokeSql, err.position),
      };
      log(`SMOKE FAIL line ${results.smoke.line}: ${err.message}`);
    }
    await sc.end().catch(() => {});

    log('\n## Pass 2: re-run same migrations (idempotency catalog)');
    for (const name of files) {
      const sql = readFileSync(join(migrationsDir, name), 'utf8');
      const c = await freshClient('scratch');
      const r = await runFile(c, name, sql);
      await c.end().catch(() => {});
      results.pass2.push(r);
      log(`${r.ok ? 'OK  ' : 'FAIL'} ${name}` +
        (r.ok ? '' : ` -- line ${r.line}: ${r.error}`));
    }
    const failed2 = results.pass2.filter((r) => !r.ok);
    log(`pass2: ${results.pass2.length - failed2.length}/${results.pass2.length} ok`);
  } finally {
    spawnSync(join(bin, 'pg_ctl'), ['-D', dataDir, '-m', 'immediate', 'stop'],
      { ...asPostgresUser, encoding: 'utf8' });
    if (results.pass1.some((r) => !r.ok) || !results.smoke?.ok) {
      process.exitCode = 1;
    }
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
