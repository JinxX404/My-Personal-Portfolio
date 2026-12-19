// Netlify ignore command: exit 0 = SKIP build, exit 1 = build.
// Skip only when every changed file is docs/tests/non-deployed, so bulk
// doc/test/migration commits burn zero build minutes. Fail-safe: any
// doubt (no refs, git error, empty diff, first build) builds.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const IGNORABLE = [
  /^[^/]+\.md$/i,
  /^docs\//,
  /^\.github\//,
  /(^|\/)__tests__\//,
  /\.test\.[cm]?[jt]sx?$/,
  /\.spec\.[cm]?[jt]sx?$/,
  /^supabase\//, // migrations apply via dashboard, not Netlify
  /^scripts\/(backup-export|uptime-check|rag-ingest|rag-eval|storage-audit|migration-replay-audit|scratch-db-replay)\.mjs$/,
  /^(LICENSE|CHANGELOG|\.gitignore|\.editorconfig)$/i,
];

export function isIgnorable(file) {
  return IGNORABLE.some((re) => re.test(file));
}
export function shouldSkip(files) {
  return files.length > 0 && files.every(isIgnorable);
}

function main() {
  const cached = process.env.CACHED_COMMIT_REF;
  const current = process.env.COMMIT_REF;
  if (!cached || !current || cached === current) {
    console.log('netlify-ignore: no cached ref, building.');
    process.exit(1);
  }
  let files;
  try {
    files = execFileSync('git', ['diff', '--name-only', cached, current], { encoding: 'utf8' })
      .split('\n').map((s) => s.trim()).filter(Boolean);
  } catch (error) {
    console.log(`netlify-ignore: git diff failed (${error.message}), building.`);
    process.exit(1);
  }
  if (shouldSkip(files)) {
    console.log(`netlify-ignore: skipping build, only docs/tests/non-deployed changed (${files.length} files).`);
    process.exit(0);
  }
  console.log(`netlify-ignore: building, ${files.length} changed files include deployed code.`);
  process.exit(1);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
