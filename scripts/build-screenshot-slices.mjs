// Download each published screenshot/cover and write AVIF/WebP derivatives:
// full-page (scroll) screenshots are sliced into public/screenshot-slices,
// every other screenshot and each hero/cover gets responsive widths in
// public/image-variants (#137). Manifests the gallery/home use are written
// to src/data/. Images that are not listed keep using their original URL.
//
// Requires VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (public client env).
// Image transforms are not enabled on this Supabase project, and the anon
// key cannot upload, so the files are static assets served by Netlify.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { explicitLayout } from '../src/lib/screenshotLayout.mjs';
import {
  DESKTOP_WIDTH,
  NARROW_WIDTH,
  SLICE_HEIGHT,
  planSliceSpans,
} from '../src/lib/screenshotSlices.mjs';
import {
  HERO_VARIANT_WIDTHS,
  VARIANT_WIDTHS,
  variantWidthsFor,
} from '../src/lib/imageVariants.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public/screenshot-slices');
// Build into staging and swap only on full success: a failed download used
// to leave slices deleted with the manifest pointing at missing files.
const stagingDir = join(root, 'public/.screenshot-slices-staging');
const backupDir = join(root, 'public/.screenshot-slices-backup');
const manifestPath = join(root, 'src/data/screenshot-slices.json');
const variantsDir = join(root, 'public/image-variants');
const variantsStagingDir = join(root, 'public/.image-variants-staging');
const variantsBackupDir = join(root, 'public/.image-variants-backup');
const variantsManifestPath = join(root, 'src/data/image-variants.json');
// Build-minutes cache: Netlify plugin restores .assets-cache between
// builds. Reuse only when fingerprint (project image URLs + encoder
// settings + layout constants) matches exactly; any change re-encodes.
const cacheDir = join(root, '.assets-cache');
const CACHE_VERSION = 1;
function assetsFingerprint(projects) {
  const payload = JSON.stringify({
    v: CACHE_VERSION, WEBP, AVIF, DESKTOP_WIDTH, NARROW_WIDTH, SLICE_HEIGHT,
    VARIANT_WIDTHS, HERO_VARIANT_WIDTHS,
    projects: projects.map((p) => [p.id, p.hero_images, p.screenshots]),
  });
  return createHash('sha256').update(payload).digest('hex');
}
function cacheHit(fingerprint) {
  try {
    const meta = JSON.parse(readFileSync(join(cacheDir, 'fingerprint.json'), 'utf8'));
    return meta.fingerprint === fingerprint
      && existsSync(join(cacheDir, 'image-variants'))
      && existsSync(join(cacheDir, 'screenshot-slices'))
      && existsSync(join(cacheDir, 'image-variants.json'))
      && existsSync(join(cacheDir, 'screenshot-slices.json'));
  } catch { return false; }
}
function restoreCache() {
  // Stage then swap, same atomicity rule as a fresh encode: the live
  // trees are never deleted before their replacement is ready.
  for (const [cached, staging, out, backup] of [
    ['image-variants', variantsStagingDir, variantsDir, variantsBackupDir],
    ['screenshot-slices', stagingDir, outDir, backupDir],
  ]) {
    rmSync(staging, { recursive: true, force: true });
    cpSync(join(cacheDir, cached), staging, { recursive: true });
    rmSync(backup, { recursive: true, force: true });
    if (existsSync(out)) renameSync(out, backup);
    try { renameSync(staging, out); } catch (error) {
      if (existsSync(backup)) renameSync(backup, out);
      throw error;
    }
    rmSync(backup, { recursive: true, force: true });
  }
  cpSync(join(cacheDir, 'image-variants.json'), variantsManifestPath);
  cpSync(join(cacheDir, 'screenshot-slices.json'), manifestPath);
}
function saveCache(fingerprint) {
  rmSync(cacheDir, { recursive: true, force: true });
  mkdirSync(cacheDir, { recursive: true });
  cpSync(variantsDir, join(cacheDir, 'image-variants'), { recursive: true });
  cpSync(outDir, join(cacheDir, 'screenshot-slices'), { recursive: true });
  cpSync(variantsManifestPath, join(cacheDir, 'image-variants.json'));
  cpSync(manifestPath, join(cacheDir, 'screenshot-slices.json'));
  writeFileSync(join(cacheDir, 'fingerprint.json'), JSON.stringify({ fingerprint }) + '\n');
}

const WEBP = { quality: 88, effort: 5, smartSubsample: true };
const AVIF = { quality: 60, effort: 3, chromaSubsampling: '4:4:4' };

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const rawLine of readFileSync(file, 'utf8').split('\n')) {
    const line = rawLine.replace(/\r$/, '').trim();
    const match = line.match(/^(?:export\s+)?([A-Z0-9_]+)=(.*)$/);
    if (!match || process.env[match[1]]) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

function screenshotUrl(item) {
  if (typeof item === 'string') return item;
  return item?.url || item?.image || '';
}

async function fetchProjects(url, key) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const response = await fetch(
      `${url}/rest/v1/projects?select=id,title,hero_images,screenshots&publishing_status=in.(published,in_progress)&visibility=eq.public&order=id`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}` },
        signal: AbortSignal.timeout(30000),
      }
    );
    if (!response.ok) throw new Error(`Projects request failed (${response.status})`);
    const page = await response.json();
    if (!Array.isArray(page)) break;
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

async function encodePair(input, extract, width, height) {
  const resized = sharp(input).extract(extract).resize(width, height, { fit: 'fill' });
  const [webp, avif] = await Promise.all([
    resized.clone().webp(WEBP).toBuffer(),
    resized.clone().avif(AVIF).toBuffer(),
  ]);
  return { webp, avif };
}

function writeDerivative(dir, index, width, ext, bytes) {
  const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 8);
  const name = `${index}-${width}-${hash}.${ext}`;
  writeFileSync(join(dir, name), bytes);
  return name;
}

async function buildOne(project, item) {
  const src = screenshotUrl(item);
  const response = await fetch(src, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Download failed ${response.status} ${src}`);
  const input = Buffer.from(await response.arrayBuffer());
  const meta = await sharp(input).metadata();
  const outputWidth = Math.min(meta.width, DESKTOP_WIDTH);
  const outputHeight = Math.round(meta.height * (outputWidth / meta.width));
  const spans = planSliceSpans(outputHeight, SLICE_HEIGHT);
  const dir = join(stagingDir, project.id);
  mkdirSync(dir, { recursive: true });

  const slices = [];
  const totals = { avifDesktop: 0, webpDesktop: 0, avifNarrow: 0, webpNarrow: 0 };
  for (let index = 0; index < spans.length; index += 1) {
    const span = spans[index];
    const scale = meta.width / outputWidth;
    let top = Math.round(span.y * scale);
    let bottom = Math.round((span.y + span.height) * scale);
    bottom = Math.min(meta.height, Math.max(top + 1, bottom));
    top = Math.min(top, bottom - 1);
    const extract = { left: 0, top, width: meta.width, height: bottom - top };
    const desktopHeight = span.height;
    const widths = outputWidth > NARROW_WIDTH ? [NARROW_WIDTH, outputWidth] : [outputWidth];
    const sources = [];

    for (const width of widths) {
      const height = Math.max(1, Math.round(desktopHeight * (width / outputWidth)));
      const encoded = await encodePair(input, extract, width, height);
      const webpMeta = await sharp(encoded.webp).metadata();
      const avifName = writeDerivative(dir, index, webpMeta.width, 'avif', encoded.avif);
      const webpName = writeDerivative(dir, index, webpMeta.width, 'webp', encoded.webp);
      const base = `/screenshot-slices/${project.id}`;
      sources.push({
        type: 'image/avif',
        src: `${base}/${avifName}`,
        width: webpMeta.width,
        height: webpMeta.height,
        bytes: encoded.avif.length,
      });
      sources.push({
        type: 'image/webp',
        src: `${base}/${webpName}`,
        width: webpMeta.width,
        height: webpMeta.height,
        bytes: encoded.webp.length,
      });
      if (width === outputWidth) {
        totals.avifDesktop += encoded.avif.length;
        totals.webpDesktop += encoded.webp.length;
      } else {
        totals.avifNarrow += encoded.avif.length;
        totals.webpNarrow += encoded.webp.length;
      }
    }

    const desktop = sources.find((source) => source.type === 'image/webp' && source.width === outputWidth)
      || sources.find((source) => source.type === 'image/webp');
    slices.push({
      y: span.y,
      width: desktop.width,
      height: desktop.height,
      sources,
    });
  }

  if (outputWidth <= NARROW_WIDTH) {
    totals.avifNarrow = totals.avifDesktop;
    totals.webpNarrow = totals.webpDesktop;
  }

  return {
    src,
    projectId: project.id,
    title: project.title,
    width: outputWidth,
    height: outputHeight,
    originalBytes: input.length,
    bytes: totals,
    slices,
  };
}

/** Responsive widths for one non-tall screenshot or hero/cover. */
async function buildVariant(project, src, kind) {
  const response = await fetch(src, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Download failed ${response.status} ${src}`);
  const input = Buffer.from(await response.arrayBuffer());
  const meta = await sharp(input).metadata();
  const widths = variantWidthsFor(meta.width, kind === 'hero' ? HERO_VARIANT_WIDTHS : VARIANT_WIDTHS);
  const dir = join(variantsStagingDir, project.id);
  mkdirSync(dir, { recursive: true });
  const sources = [];
  for (const width of widths) {
    const height = Math.max(1, Math.round(meta.height * (width / meta.width)));
    const resized = sharp(input).resize(width, height, { fit: 'fill' });
    const [webp, avif] = await Promise.all([
      resized.clone().webp(WEBP).toBuffer(),
      resized.clone().avif(AVIF).toBuffer(),
    ]);
    for (const [type, ext, bytes] of [['image/avif', 'avif', avif], ['image/webp', 'webp', webp]]) {
      const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 8);
      const name = `${hash}-${width}.${ext}`;
      writeFileSync(join(dir, name), bytes);
      sources.push({
        type,
        src: `/image-variants/${project.id}/${name}`,
        width,
        height,
        bytes: bytes.length,
      });
    }
  }
  return {
    src,
    entry: {
      projectId: project.id,
      kind,
      width: meta.width,
      height: meta.height,
      originalBytes: input.length,
      sources,
    },
  };
}

loadEnv(join(root, '.env.local'));
loadEnv(join(root, '.env'));

const supabaseUrl = (process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || '';
if (!supabaseUrl || !supabaseKey) {
  throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY before building slices.');
}

const projects = await fetchProjects(supabaseUrl, supabaseKey);
const fingerprint = assetsFingerprint(projects);
if (cacheHit(fingerprint)) {
  restoreCache();
  console.log('Assets cache hit: image variants/slices unchanged, skipping encode.');
  process.exit(0);
}
console.log('Assets cache miss: encoding image variants/slices.');
rmSync(stagingDir, { recursive: true, force: true });
mkdirSync(stagingDir, { recursive: true });
rmSync(variantsStagingDir, { recursive: true, force: true });
mkdirSync(variantsStagingDir, { recursive: true });
mkdirSync(dirname(manifestPath), { recursive: true });

const images = {};
const variantImages = {};
const rows = [];
try {
for (const project of projects) {
  const shots = Array.isArray(project.screenshots) ? project.screenshots : [];
  const scrolls = shots.filter((item) => explicitLayout(item) === 'scroll' && screenshotUrl(item));
  // Non-tall screenshots get responsive widths; heroes/covers get the
  // wider set. A URL already sliced (or already built) is not rebuilt.
  const variantJobs = [];
  const seen = new Set();
  // Heroes first: a cover that is also a screenshot gets the wider set.
  // A hero that is also a scroll screenshot still gets variants (the case
  // hero is a 16/9 crop, not the sliced stack).
  for (const item of Array.isArray(project.hero_images) ? project.hero_images : []) {
    const src = screenshotUrl(item);
    if (src && !seen.has(src)) { seen.add(src); variantJobs.push({ src, kind: 'hero' }); }
  }
  for (const item of shots) {
    const src = screenshotUrl(item);
    if (src && !seen.has(src) && explicitLayout(item) !== 'scroll') {
      seen.add(src);
      variantJobs.push({ src, kind: 'screenshot' });
    }
  }
  // Encode 6 at a time: sequential AVIF made Netlify builds take minutes.
  for (let i = 0; i < variantJobs.length; i += 6) {
    const built = await Promise.all(variantJobs.slice(i, i + 6).map((job) => buildVariant(project, job.src, job.kind)));
    for (const item of built) variantImages[item.src] = item.entry;
  }
  console.log(`${project.title}: ${variantJobs.length} responsive variants`);
  if (!scrolls.length) {
    console.warn(`No full-page screenshot for ${project.title}`);
    continue;
  }
  for (const item of scrolls) {
    const built = await buildOne(project, item);
    images[built.src] = {
      projectId: built.projectId,
      title: built.title,
      width: built.width,
      height: built.height,
      originalBytes: built.originalBytes,
      bytes: built.bytes,
      slices: built.slices,
    };
    rows.push(built);
    console.log(`${built.title}: ${built.slices.length} slices, original ${built.originalBytes}`);
  }
}

} catch (error) {
  rmSync(stagingDir, { recursive: true, force: true });
  rmSync(variantsStagingDir, { recursive: true, force: true });
  throw error;
}
// Swap staging into place; the old trees survive until the new ones are ready.
function swapIntoPlace(staging, out, backup) {
  rmSync(backup, { recursive: true, force: true });
  if (existsSync(out)) renameSync(out, backup);
  try {
    renameSync(staging, out);
  } catch (error) {
    if (existsSync(backup)) renameSync(backup, out);
    throw error;
  }
  rmSync(backup, { recursive: true, force: true });
}
swapIntoPlace(stagingDir, outDir, backupDir);
swapIntoPlace(variantsStagingDir, variantsDir, variantsBackupDir);

const manifest = {
  sliceHeight: SLICE_HEIGHT,
  desktopWidth: DESKTOP_WIDTH,
  narrowWidth: NARROW_WIDTH,
  webpQuality: WEBP.quality,
  avifQuality: AVIF.quality,
  images,
};
writeFileSync(`${manifestPath}.tmp`, `${JSON.stringify(manifest)}\n`);
renameSync(`${manifestPath}.tmp`, manifestPath);

const variantsManifest = {
  widths: VARIANT_WIDTHS,
  heroWidths: HERO_VARIANT_WIDTHS,
  webpQuality: WEBP.quality,
  avifQuality: AVIF.quality,
  images: variantImages,
};
writeFileSync(`${variantsManifestPath}.tmp`, `${JSON.stringify(variantsManifest)}\n`);
renameSync(`${variantsManifestPath}.tmp`, variantsManifestPath);
const variantBytes = Object.values(variantImages)
  .reduce((sum, entry) => sum + entry.sources.reduce((n, source) => n + source.bytes, 0), 0);
console.log(`Variants: ${Object.keys(variantImages).length} images, ${variantBytes} derivative bytes`);

console.log('\nProject | original | desktop AVIF | phone AVIF | first desktop | first phone');
for (const row of rows) {
  const first = row.slices[0];
  const firstDesktop = first.sources.find((source) => source.type === 'image/avif' && source.width === row.width);
  const firstPhone = first.sources.find((source) => source.type === 'image/avif' && source.width <= NARROW_WIDTH);
  console.log([
    row.title.slice(0, 28),
    row.originalBytes,
    row.bytes.avifDesktop,
    row.bytes.avifNarrow,
    firstDesktop?.bytes || 0,
    firstPhone?.bytes || 0,
  ].join(' | '));
}

saveCache(fingerprint);
console.log('Assets cache saved for next build.');
