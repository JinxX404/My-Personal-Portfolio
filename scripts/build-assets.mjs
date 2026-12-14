// Netlify build step: generate every binary asset from text sources so no
// binaries need to live in git (snapshot pushes are text-only).
// Icons come from public/favicon.svg; image variants/slices are downloaded
// from Supabase public URLs and encoded with sharp. If Supabase is
// unreachable, fall back to an empty variant manifest: ResponsiveImage
// then serves original URLs and the deploy still succeeds.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (script) => execFileSync(process.execPath, [join(root, 'scripts', script)], { stdio: 'inherit' });

run('build-icons.mjs');
try {
  run('build-screenshot-slices.mjs');
} catch (error) {
  console.warn(`Image variant generation failed (${error.message}); serving originals.`);
  writeFileSync(join(root, 'src/data/image-variants.json'),
    `${JSON.stringify({ widths: [480, 880], heroWidths: [480, 880, 1280], images: {} })}\n`);
}
