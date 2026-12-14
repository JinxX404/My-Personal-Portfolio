// Regenerate every raster icon from public/favicon.svg (the Style D mark),
// so favicon.ico/png, the touch icon and the PWA icons can never drift back
// to the old artwork (#144). Also writes the padded maskable icon (#139):
// artwork inside the 80% safe zone on the mark's own black background.
// Run: node scripts/build-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'public/favicon.svg'));
// Render the 64px viewBox at high density so large sizes stay crisp.
const render = (size) => sharp(svg, { density: Math.ceil((size / 64) * 96) })
  .resize(size, size)
  .png()
  .toBuffer();

const pngs = {};
for (const [file, size] of [
  ['favicon-32.png', 32],
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
]) {
  pngs[size] = await render(size);
  writeFileSync(join(root, 'public', file), pngs[size]);
  console.log(file, size, pngs[size].length);
}

// Maskable: safe zone is the centred circle of 80% diameter; scaling the
// full-bleed artwork to 80% keeps every stroke inside it on any mask shape.
const maskableSize = 512;
const inner = Math.round(maskableSize * 0.8);
const offset = Math.round((maskableSize - inner) / 2);
const maskable = await sharp({
  create: { width: maskableSize, height: maskableSize, channels: 4, background: '#0F0F0E' },
})
  .composite([{ input: await render(inner), left: offset, top: offset }])
  .png()
  .toBuffer();
writeFileSync(join(root, 'public/icon-maskable-512.png'), maskable);
console.log('icon-maskable-512.png', maskableSize, maskable.length);

// favicon.ico: PNG-in-ICO container (supported by every modern browser)
// with 16/32/48 entries.
const icoSizes = [16, 32, 48];
const icoPngs = [];
for (const size of icoSizes) icoPngs.push(pngs[size] || (await render(size)));
const header = Buffer.alloc(6 + icoSizes.length * 16);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(icoSizes.length, 4);
let offsetBytes = header.length;
icoSizes.forEach((size, i) => {
  const entry = 6 + i * 16;
  header.writeUInt8(size >= 256 ? 0 : size, entry);
  header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
  header.writeUInt16LE(1, entry + 4); // colour planes
  header.writeUInt16LE(32, entry + 6); // bits per pixel
  header.writeUInt32LE(icoPngs[i].length, entry + 8);
  header.writeUInt32LE(offsetBytes, entry + 12);
  offsetBytes += icoPngs[i].length;
});
const ico = Buffer.concat([header, ...icoPngs]);
writeFileSync(join(root, 'public/favicon.ico'), ico);
console.log('favicon.ico', icoSizes.join('/'), ico.length);

// Fallback project image (AppImage onError): paper card with the mark.
import { mkdirSync } from 'node:fs';
mkdirSync(join(root, 'public/assets/images'), { recursive: true });
const fallback = await sharp({
  create: { width: 800, height: 600, channels: 4, background: '#F6F5F1' },
}).composite([{ input: await render(240), left: 280, top: 180 }]).png().toBuffer();
writeFileSync(join(root, 'public/assets/images/no_image.png'), fallback);
console.log('no_image.png', fallback.length);
