import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function discoverTests(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...discoverTests(path));
    else if (entry.isFile() && entry.name.endsWith('.test.mjs')) files.push(resolve(path));
  }
  return files;
}

const testFiles = [...discoverTests(join(root, 'src')), ...discoverTests(join(root, 'scripts'))].sort();
if (!testFiles.length) throw new Error('No *.test.mjs files found under src or scripts.');

const result = spawnSync(process.execPath, ['--test', ...testFiles], {
  cwd: root,
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
