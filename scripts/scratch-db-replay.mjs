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
// or point PG_BIN at a pgvector-enabled Postgres bin directory
// (pg is still needed). Never run against the live project: this
// creates and destroys a throwaway database in the operating-system temp dir.

import { spawnSync, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, mkdirSync, rmSync, chownSync, cpSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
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

// Server binaries: PG_BIN, else the embedded-postgres package for this
// platform. The bundled package currently provides Linux x64 binaries;
// other platforms can point PG_BIN to a local pgvector build.
let bin = process.env.PG_BIN;
if (!bin) {
  const nativeSrc = join(repoRoot, 'node_modules', `@embedded-postgres/${process.platform}-${process.arch}/native`);
  if (!existsSync(join(nativeSrc, 'bin/initdb'))) {
    console.error('Postgres binaries not found. Set PG_BIN to a pgvector-enabled Postgres bin directory.');
    process.exit(2);
  }
  const stagedRoot = join(tmpdir(), 'pg-native');
  if (!existsSync(join(stagedRoot, 'bin', 'initdb'))) {
    cpSync(nativeSrc, stagedRoot, { recursive: true });
    if (process.platform !== 'win32') execFileSync('chmod', ['-R', 'a+rX', stagedRoot]);
  }
  bin = join(stagedRoot, 'bin');
}
const dataDir = mkdtempSync(join(tmpdir(), 'pg-scratch-replay-'));
const NOBODY = 65534;
const asPostgresUser = process.platform !== 'win32' && process.getuid && process.getuid() === 0
  ? { uid: NOBODY, gid: NOBODY }
  : {};
const binary = (name) => join(bin, process.platform === 'win32' ? `${name}.exe` : name);
let scratchPort;

const lines = [];
const log = (s = '') => { lines.push(s); console.log(s); };
const results = { pass1: [], smoke: null, upgrade: null, pass2: [] };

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
    host: '127.0.0.1', port: scratchPort, user: 'postgres', database,
  });
  await client.connect();
  return client;
}

async function findAvailablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function main() {
  let serverStarted = false;
  try {
    scratchPort = await findAvailablePort();
    log('# Scratch Postgres replay');
    log(`migrations: ${migrationsDir}`);
    log(execFileSync(binary('postgres'), ['--version'], { encoding: 'utf8' }).trim());

    mkdirSync(dataDir, { recursive: true });
    if (asPostgresUser.uid) chownSync(dataDir, NOBODY, NOBODY);
    runAsNobody(binary('initdb'), [
      '-D', dataDir, '-U', 'postgres', '--auth=trust',
      '-E', 'UTF8', '--no-locale',
    ]);
    runAsNobody(binary('pg_ctl'), [
      '-D', dataDir, '-l', join(dataDir, 'server.log'), '-w', 'start',
      '-o', `-p ${scratchPort} -c listen_addresses=127.0.0.1 -c fsync=off`,
    ]);
    serverStarted = true;

    let client = await freshClient('postgres');
    await client.query('create database scratch');
    await client.query('alter database scratch set search_path = public, extensions');
    await client.end();
    client = await freshClient('scratch');
    const version = await client.query('select version() as v');
    log(version.rows[0].v);

    const stub = readFileSync(join(scratchDir, 'supabase-stub.sql'), 'utf8');
    const stubResult = await runFile(client, 'supabase-stub.sql', stub);
    log(`stub: ${stubResult.ok ? 'OK' : 'FAIL ' + stubResult.error}`);
    results.stub = stubResult;
    if (!stubResult.ok) {
      await client.end().catch(() => {});
      throw new Error(`supabase-stub.sql failed: ${stubResult.error}`);
    }

    const extensionResult = await runFile(
      client,
      'pgvector-extension.sql',
      'create extension if not exists vector with schema extensions;',
    );
    log(`pgvector in extensions: ${extensionResult.ok ? 'OK' : 'FAIL ' + extensionResult.error}`);
    results.extension = extensionResult;
    if (!extensionResult.ok) {
      await client.end().catch(() => {});
      throw new Error('pgvector is required. Use a Postgres build with pgvector installed and set PG_BIN to its bin directory.');
    }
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

    const latestMigration = files.at(-1);
    if (latestMigration && Number(latestMigration.slice(0, 3)) >= 28) {
      log(`\n## Forward migration idempotency (${latestMigration})`);
      const sql = readFileSync(join(migrationsDir, latestMigration), 'utf8');
      const c = await freshClient('scratch');
      results.upgrade = await runFile(c, latestMigration, sql);
      await c.end().catch(() => {});
      log(`${results.upgrade.ok ? 'OK  ' : 'FAIL'} ${latestMigration}` +
        (results.upgrade.ok ? '' : ` -- line ${results.upgrade.line}: ${results.upgrade.error}`));
    }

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
    if (serverStarted) {
      spawnSync(binary('pg_ctl'), ['-D', dataDir, '-m', 'immediate', 'stop'],
        { ...asPostgresUser, encoding: 'utf8' });
    }
    rmSync(dataDir, { recursive: true, force: true });
    if (results.pass1.some((r) => !r.ok) || !results.smoke?.ok || results.upgrade?.ok === false) {
      process.exitCode = 1;
    }
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
