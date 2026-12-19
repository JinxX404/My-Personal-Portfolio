// Responsive derivatives for non-tall screenshots and covers (#137).
// Supabase image transforms are not enabled on this project, so
// scripts/build-screenshot-slices.mjs pre-encodes AVIF/WebP widths into
// public/image-variants/ and records them in public/image-variants.json,
// keyed by the original Storage URL. Images without derivatives (newer CMS
// uploads) keep the original URL.

export const VARIANT_WIDTHS = [480, 880];
export const HERO_VARIANT_WIDTHS = [480, 880, 1280];

/** Widths to encode for an original of `originalWidth` (never upscale). */
export function variantWidthsFor(originalWidth, widths = VARIANT_WIDTHS) {
  const original = Math.round(Number(originalWidth) || 0);
  if (original <= 0) return [];
  const chosen = widths.filter((width) => width < original);
  // Always offer the largest useful size: the original width itself when it
  // is below the top variant width, so small originals still get AVIF/WebP.
  if (!chosen.length || chosen.at(-1) < Math.min(original, widths.at(-1))) {
    chosen.push(Math.min(original, widths.at(-1)));
  }
  return [...new Set(chosen)].sort((a, b) => a - b);
}

/**
 * Picture parts for `src`, or null when it has no derivatives.
 * Returns { src, srcSet, avifSrcSet, width, height } where src is the
 * widest WebP (the <img> fallback for browsers without <picture> support
 * still gets a derivative, not the multi-hundred-KB original).
 */
export function variantPartsFor(src, manifest) {
  const entry = manifest?.images?.[src];
  if (!entry?.sources?.length) return null;
  const sources = entry.sources.filter((source) => source?.src && source.width > 0);
  const byWidth = (list) => [...list].sort((a, b) => a.width - b.width);
  const webp = byWidth(sources.filter((source) => (source.type || 'image/webp') === 'image/webp'));
  const avif = byWidth(sources.filter((source) => source.type === 'image/avif'));
  const widest = (webp.length ? webp : avif).at(-1);
  if (!widest) return null;
  const srcSet = (list) => list.map((source) => `${source.src} ${source.width}w`).join(', ');
  return {
    src: widest.src,
    srcSet: srcSet(webp.length ? webp : [widest]),
    avifSrcSet: srcSet(avif),
    width: entry.width || widest.width,
    height: entry.height || widest.height,
  };
}

/** Smallest derivative at least `minWidth` wide (hover previews), else ''. */
export function variantUrlFor(src, manifest, minWidth = 480) {
  const entry = manifest?.images?.[src];
  if (!entry?.sources?.length) return '';
  const webp = entry.sources
    .filter((source) => (source.type || 'image/webp') === 'image/webp' && source.src)
    .sort((a, b) => a.width - b.width);
  return (webp.find((source) => source.width >= minWidth) || webp.at(-1))?.src || '';
}

export function originalSourceAfterDerivativeError(originalSrc, derivativeSrc) {
  return derivativeSrc && derivativeSrc !== originalSrc ? originalSrc : null;
}
