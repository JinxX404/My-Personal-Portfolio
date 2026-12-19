#!/usr/bin/env node
// Static fresh-DB replay audit (#142/#146).
//
// No local Postgres/Supabase is available in CI or on the dev VM, so this
// replays supabase/migrations/*.sql in numeric order against an in-memory
// model of tables/columns/functions/triggers/policies/buckets and fails on
// the mistakes that actually broke fresh setups before:
//   * a trigger/policy/index/alter on a table no earlier migration created
//     (or one an earlier migration dropped — faqs/tech_stack after 012/013),
//   * a trigger executing a function no earlier statement defined
//     (update_updated_at_column() before 009 defined it),
//   * duplicate table/column creation without IF NOT EXISTS, or dropping a
//     column without IF EXISTS when it is not there,
//   * gaps or duplicates in the numeric migration sequence.
// It is NOT a substitute for applying 001..N to a scratch Postgres: types,
// constraints, RLS expressions and plpgsql bodies are not executed. What it
// proves is ordering/existence, and it prints the end-state inventory that
// supabase/schema.md is generated from (`--schema-md`).
//
// Usage: node scripts/migration-replay-audit.mjs [--schema-md] [dir]

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EXTERNAL_TABLES = new Set(['storage.objects', 'storage.buckets']);
const CONSTRAINT_HEADS = new Set([
  'primary', 'foreign', 'unique', 'check', 'constraint', 'exclude', 'like',
]);

/** Strip -- line comments, respecting single-quoted strings. */
export function stripComments(sql) {
  let out = '';
  let inString = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    const dollarTag = sql.slice(i).match(/^\$[A-Za-z_0-9]*\$/)?.[0];
    if (!inString && dollarTag) {
      const end = sql.indexOf(dollarTag, i + dollarTag.length);
      const stop = end === -1 ? sql.length : end + dollarTag.length;
      out += sql.slice(i, stop);
      i = stop - 1;
    } else if (inString) {
      out += ch;
      if (ch === "'") {
        if (sql[i + 1] === "'") { out += sql[i + 1]; i += 1; } else inString = false;
      }
    } else if (ch === "'") { inString = true; out += ch; } else if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      out += '\n';
    } else out += ch;
  }
  return out;
}

/** Split into statements on ';', respecting '...' strings and $$...$$ bodies. */
export function splitStatements(sql) {
  const statements = [];
  let current = '';
  let i = 0;
  while (i < sql.length) {
    const dollarTag = sql.slice(i).match(/^\$[A-Za-z_0-9]*\$/)?.[0];
    if (dollarTag) {
      const end = sql.indexOf(dollarTag, i + dollarTag.length);
      const stop = end === -1 ? sql.length : end + dollarTag.length;
      current += sql.slice(i, stop);
      i = stop;
    } else if (sql[i] === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") { j += 2; continue; }
          j += 1; break;
        }
        j += 1;
      }
      current += sql.slice(i, j);
      i = j;
    } else if (sql[i] === ';') {
      statements.push(current);
      current = '';
      i += 1;
    } else {
      current += sql[i];
      i += 1;
    }
  }
  if (current.trim()) statements.push(current);
  return statements.map((s) => s.trim()).filter(Boolean);
}

const normTable = (raw) => {
  const name = raw.replace(/"/g, '').toLowerCase();
  return name.startsWith('public.') ? name.slice('public.'.length) : name;
};

/** Column names from a CREATE TABLE (...) body (top-level comma split). */
function tableColumns(body) {
  const columns = [];
  let depth = 0;
  let current = '';
  const parts = [];
  for (const ch of body) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { parts.push(current); current = ''; } else current += ch;
  }
  if (current.trim()) parts.push(current);
  for (const part of parts) {
    const head = part.trim().split(/\s+/)[0]?.replace(/"/g, '').toLowerCase();
    if (head && !CONSTRAINT_HEADS.has(head)) columns.push(head);
  }
  return columns;
}

/**
 * Replay [{ name, sql }] in order. Returns { errors, tables, droppedTables,
 * functions, triggers, policies, buckets, notes } where tables is a Map of
 * table -> column array (creation order), policies Map table -> name array.
 */
export function replayMigrations(files) {
  const errors = [];
  const notes = [];
  const tables = new Map();
  const droppedTables = [];
  const functions = new Set();
  const triggers = new Map(); // trigger name -> table
  const policies = new Map();
  const buckets = new Map();

  const numbers = files.map((f) => Number.parseInt(f.name.slice(0, 3), 10));
  numbers.forEach((n, idx) => {
    if (n !== idx + 1) errors.push(`sequence: expected migration ${String(idx + 1).padStart(3, '0')}, found ${files[idx].name}`);
  });

  const requireTable = (file, table, what) => {
    if (EXTERNAL_TABLES.has(table)) return true;
    if (!tables.has(table)) {
      errors.push(`${file}: ${what} references missing table "${table}"`);
      return false;
    }
    return true;
  };

  for (const { name: file, sql } of files) {
    for (const statement of splitStatements(stripComments(sql))) {
      const s = statement.replace(/\s+/g, ' ').trim();
      const lower = s.toLowerCase();
      let m;

      if ((m = lower.match(/^create table (if not exists )?([\w."]+)\s*\((.*)\)$/s))) {
        const table = normTable(m[2]);
        if (tables.has(table) && !m[1]) errors.push(`${file}: create table "${table}" without IF NOT EXISTS but it already exists`);
        if (!tables.has(table)) tables.set(table, tableColumns(m[3]));
      } else if ((m = lower.match(/^drop table (if exists )?([\w."]+)/))) {
        const table = normTable(m[2]);
        if (!tables.has(table) && !m[1]) errors.push(`${file}: drop table "${table}" without IF EXISTS but it does not exist`);
        tables.delete(table);
        // Record even when it never existed in migrations (blogs, 012):
        // the end-state claim is "must not exist", however it got there.
        droppedTables.push(table);
        for (const [trigger, on] of triggers) if (on === table) triggers.delete(trigger);
        policies.delete(table);
      } else if ((m = lower.match(/^alter table (if exists )?([\w."]+)\s+(.*)$/s))) {
        const table = normTable(m[2]);
        if (!requireTable(file, table, 'alter table')) continue;
        const rest = m[3];
        for (const add of rest.matchAll(/add column (if not exists )?(\w+)/g)) {
          const columns = tables.get(table);
          if (columns.includes(add[2]) && !add[1]) {
            errors.push(`${file}: add column "${table}.${add[2]}" without IF NOT EXISTS but it already exists`);
          }
          if (!columns.includes(add[2])) columns.push(add[2]);
        }
        for (const drop of rest.matchAll(/drop column (if exists )?(\w+)/g)) {
          const columns = tables.get(table);
          if (!columns.includes(drop[2]) && !drop[1]) {
            errors.push(`${file}: drop column "${table}.${drop[2]}" without IF EXISTS but it does not exist`);
          }
          tables.set(table, columns.filter((c) => c !== drop[2]));
        }
      } else if ((m = lower.match(/^create (?:or replace )?function ([\w."]+)\s*\(/))) {
        functions.add(normTable(m[1]));
      } else if ((m = lower.match(/^create trigger (\w+).*?\bon ([\w."]+).*?execute (?:function|procedure) ([\w."]+)\s*\(/s))) {
        if (requireTable(file, normTable(m[2]), `trigger "${m[1]}"`)) triggers.set(m[1], normTable(m[2]));
        if (!functions.has(normTable(m[3]))) {
          errors.push(`${file}: trigger "${m[1]}" executes undefined function "${normTable(m[3])}"`);
        }
      } else if ((m = lower.match(/^drop trigger (?:if exists )?(\w+) on ([\w."]+)/))) {
        triggers.delete(m[1]);
      } else if ((m = s.match(/^create policy "([^"]+)" on ([\w."]+)/i))) {
        const table = normTable(m[2]);
        if (requireTable(file, table, `policy "${m[1]}"`)) {
          const list = policies.get(table) || [];
          if (!list.includes(m[1])) list.push(m[1]);
          policies.set(table, list);
        }
      } else if ((m = s.match(/^drop policy (?:if exists )?"([^"]+)" on ([\w."]+)/i))) {
        const list = policies.get(normTable(m[2]));
        if (list) policies.set(normTable(m[2]), list.filter((p) => p !== m[1]));
      } else if ((m = lower.match(/^create (?:unique )?index (?:if not exists )?\w+ on ([\w."]+)/))) {
        requireTable(file, normTable(m[1]), 'index');
      } else if (lower.startsWith('insert into storage.buckets')) {
        const bucket = s.match(/values\s*\(\s*'([^']+)'/i)?.[1];
        const publicValue = s.match(/values\s*\(\s*'[^']+'\s*,\s*'[^']+'\s*,\s*(true|false)/i)?.[1];
        const mimes = s.match(/array\[([^\]]*)\]/i)?.[1]
          ?.split(',').map((v) => v.trim().replace(/'/g, '')).filter(Boolean) || [];
        if (bucket) buckets.set(bucket, { isPublic: publicValue?.toLowerCase() === 'true', mimes });
      } else if (/^do\s+\$[a-z_0-9]*\$/i.test(lower)) {
        // Treat a DO block as one SQL statement so semicolons inside its body
        // never leak into the outer replay. Interpret only known static forms.
        const arrayTables = s.match(/array\[([^\]]+)\]/i)?.[1]
          ?.split(',').map((v) => v.trim().replace(/'/g, '')).filter(Boolean) || [];
        if (/create trigger update_%i_updated_at/i.test(s)) {
          if (!functions.has('update_updated_at_column')) {
            errors.push(`${file}: dynamic trigger loop executes undefined function "update_updated_at_column"`);
          }
          for (const table of arrayTables) {
            if (requireTable(file, table, 'dynamic trigger loop')) {
              triggers.set(`update_${table}_updated_at`, table);
            }
          }
        }
        const guarded = s.match(/to_regclass\('public\.(\w+)'\)/i)?.[1];
        if (guarded) {
          if (tables.has(guarded)) triggers.set(`update_${guarded}_updated_at`, guarded);
          else notes.push(`${file}: guarded table "${guarded}" already dropped; trigger wiring skipped (expected)`);
        } else if (/\bexecute\b/i.test(s) && !/create trigger update_%i_updated_at/i.test(s)) {
          notes.push(`${file}: dynamic DO block retained as one statement; effects are not modeled statically`);
        }
      }
      // Everything else (grants, revokes, comments, begin/commit, RLS
      // toggles, constraint changes) does not change the tracked inventory.
    }
  }

  return { errors, notes, tables, droppedTables, functions, triggers, policies, buckets };
}

export function loadMigrations(dir) {
  return readdirSync(dir)
    .filter((name) => /^\d{3}_.*\.sql$/.test(name))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

/** End-state inventory markdown — the body of supabase/schema.md. */
export function schemaMarkdown(result, files) {
  const last = files[files.length - 1]?.name || '';
  const lines = [
    '# Supabase schema — end state after migrations',
    '',
    '> GENERATED by `node scripts/migration-replay-audit.mjs --schema-md`.',
    '> Do not run anything in this file and do not edit it by hand: the',
    '> migrations in `supabase/migrations/` are the source of truth, applied',
    '> in numeric order. This page is only the inventory a fresh database',
    `> ends with after \`001\`–\`${last.slice(0, 3)}\`, so drift between the`,
    '> repo and a live project is visible at a glance. Regenerate it after',
    '> adding a migration; `src/lib/remaindersC.test.mjs` fails if it is stale.',
    '',
    '## Tables',
    '',
  ];
  for (const [table, columns] of [...result.tables.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`### \`public.${table}\``, '', columns.map((c) => `\`${c}\``).join(', '), '');
    const tablePolicies = result.policies.get(table) || [];
    if (tablePolicies.length) {
      lines.push(`Policies: ${tablePolicies.map((p) => `"${p}"`).join(', ')}`, '');
    }
  }
  lines.push('## Dropped along the way (must not exist)', '');
  lines.push([...new Set(result.droppedTables)].sort().map((t) => `\`public.${t}\``).join(', ') || 'None.', '');
  lines.push('## Functions', '');
  lines.push([...result.functions].sort().map((f) => `\`public.${f}()\``).join(', '), '');
  lines.push('## Triggers', '');
  for (const [trigger, table] of [...result.triggers.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`- \`${trigger}\` on \`public.${table}\``);
  }
  lines.push('', '## Storage buckets', '');
  for (const [bucket, details] of [...result.buckets.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const visibility = details.isPublic ? 'public' : 'private';
    lines.push(`- \`${bucket}\` (${visibility}): ${details.mimes.map((mime) => `\`${mime}\``).join(', ')}`);
  }
  lines.push('');
  return lines.join('\n');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'))
    || join(fileURLToPath(new URL('.', import.meta.url)), '..', 'supabase', 'migrations');
  const files = loadMigrations(dir);
  const result = replayMigrations(files);
  if (args.includes('--schema-md')) {
    process.stdout.write(schemaMarkdown(result, files));
  } else {
    console.log(`replayed ${files.length} migrations (${files[0]?.name} .. ${files[files.length - 1]?.name})`);
    console.log(`tables: ${[...result.tables.keys()].sort().join(', ')}`);
    console.log(`dropped: ${[...new Set(result.droppedTables)].sort().join(', ')}`);
    for (const note of result.notes) console.log(`note: ${note}`);
  }
  if (result.errors.length) {
    for (const error of result.errors) console.error(`ERROR: ${error}`);
    process.exit(1);
  }
  if (!args.includes('--schema-md')) console.log('migration replay audit: OK');
}
