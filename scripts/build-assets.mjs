// Netlify build step: generate local icons, then optional Supabase image
// derivatives. If the project API or a download is unavailable, publish
// empty manifests and serve the original image URLs.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const emptySliceManifest = {
  sliceHeight: 2000,
  desktopWidth: 1440,
  narrowWidth: 800,
  webpQuality: 88,
  avifQuality: 60,
  images: {},
};
const emptyVariantManifest = {
  widths: [480, 880],
  heroWidths: [480, 880, 1280],
  webpQuality: 88,
  avifQuality: 60,
  images: {},
};

function runScript(script, projectRoot) {
  execFileSync(process.execPath, [join(projectRoot, 'scripts', script)], { stdio: 'inherit' });
}

function writeManifest(file, manifest) {
  writeFileSync(file, `${JSON.stringify(manifest)}\n`);
}

export function runAssetsBuild({
  projectRoot = root,
  run = runScript,
  warn = (message) => console.warn(message),
} = {}) {
  run('build-icons.mjs', projectRoot);
  try {
    run('build-screenshot-slices.mjs', projectRoot);
  } catch (error) {
    warn(`Image variant generation failed (${error.message}); serving originals.`);
    const publicDir = join(projectRoot, 'public');
    mkdirSync(publicDir, { recursive: true });
    rmSync(join(publicDir, 'image-variants'), { recursive: true, force: true });
    rmSync(join(publicDir, 'screenshot-slices'), { recursive: true, force: true });
    writeManifest(join(publicDir, 'image-variants.json'), emptyVariantManifest);
    writeManifest(join(publicDir, 'screenshot-slices.json'), emptySliceManifest);
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  runAssetsBuild();
}
