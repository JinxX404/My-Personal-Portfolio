// How a gallery image is presented on a project page.
//
// Screenshots already live in the projects.screenshots JSONB array, as either
// a URL string or an object. A new column is unnecessary: an optional `layout`
// on that object ("scroll" | "phone" | "tile") overrides auto-detection, and
// existing URL strings keep working unchanged.

export const LONG_PAGE_RATIO = 1.8;
export const PHONE_RATIO = 1.15;
// Retina phone screenshots land around 1170 to 1290px wide. Wider than that, a
// tall image is a desktop page capture rather than a phone screen.
export const PHONE_MAX_WIDTH = 1300;
export const LONG_PAGE_MIN_WIDTH = 1000;
// A desktop capture that is only about as wide as a large phone still counts
// as a full page when it is much taller than a single screen.
export const EXTREME_PAGE_RATIO = 2.8;

export const SCROLL_SPEED = {
  desktop: 150,
  mobile: 52,
};

/**
 * The browser frame may move only after the screenshot bitmap is decoded
 * and the reveal has finished. A non-zero layout height is not enough:
 * JPEG metadata (and `onload` with `decoding="async"`) can size the
 * element while the pixels are still blank, which is what made the empty
 * frame scroll.
 *
 * `reduced` and `paused` keep the existing manual-scroll and lightbox
 * behavior: auto-scroll stays off in both cases.
 */
export function frameScrollAllowed({
  ready = false,
  reduced = false,
  paused = false,
  distance = 0,
} = {}) {
  if (!ready || reduced || paused) return false;
  const pixels = Number(distance);
  return Number.isFinite(pixels) && pixels > 1;
}

/**
 * Full-page captures are served from the original Storage object.
 *
 * `/storage/v1/render/image/` is not enabled for this project (the endpoint
 * answers `FeatureNotEnabled`). Even where transforms are on, width and
 * height are clamped near 2500px, which would shrink a 1440×10000 page
 * capture until the text is soft. Callers preload this URL unchanged.
 */
export function scrollFrameUrl(src) {
  return typeof src === 'string' ? src : '';
}

// Per-project cap. The editor and the save validation both use this.
// supabase/migrations/007_limit_project_screenshots.sql checks the same
// number. Older rows are still read in full.
export const MAX_SCREENSHOTS = 15;

export function screenshotLimitMessage() {
  return `A project can include at most ${MAX_SCREENSHOTS} screenshots.`;
}

/**
 * True when this value can be stored. Non-arrays (null, or a legacy shape)
 * are not a list that can exceed the cap, so they stay valid.
 */
export function screenshotsWithinLimit(screenshots) {
  if (!Array.isArray(screenshots)) return true;
  return screenshots.length <= MAX_SCREENSHOTS;
}

const LAYOUT_ALIASES = {
  scroll: 'scroll',
  long: 'scroll',
  full: 'scroll',
  fullpage: 'scroll',
  'full-page': 'scroll',
  'full page': 'scroll',
  'fullpage scroll': 'scroll',
  'full-page scroll': 'scroll',
  'full page scroll': 'scroll',
  browser: 'scroll',
  phone: 'phone',
  mobile: 'phone',
  tile: 'tile',
  standard: 'tile',
  auto: null,
};

export function explicitLayout(item) {
  if (!item || typeof item !== 'object') return null;

  const raw = item.layout ?? item.presentation ?? item.kind;
  if (typeof raw === 'string') {
    const key = raw.trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(LAYOUT_ALIASES, key)) {
      return LAYOUT_ALIASES[key];
    }
  }

  if (item.fullPage === true || item.full_page === true) return 'scroll';
  if (item.device === 'phone' || item.device === 'mobile') return 'phone';
  return null;
}

/**
 * Classify one gallery image.
 * Returns "scroll" (browser frame), "phone", "tile", or "unknown" when the
 * size has not been measured and no explicit layout was stored.
 */
export function classifyScreenshot({ width, height, layout } = {}) {
  if (layout === 'scroll' || layout === 'phone' || layout === 'tile') return layout;

  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return 'unknown';

  const ratio = h / w;
  const tall = ratio >= LONG_PAGE_RATIO;
  const portrait = ratio >= PHONE_RATIO;

  if (tall && w > PHONE_MAX_WIDTH) return 'scroll';
  if (tall && w >= LONG_PAGE_MIN_WIDTH && ratio >= EXTREME_PAGE_RATIO) return 'scroll';
  if (tall || (portrait && w <= PHONE_MAX_WIDTH)) return 'phone';
  return 'tile';
}

/**
 * Kind for one stored screenshot. An explicit full-page layout wins even
 * when the file failed to load or its pixels say otherwise. `measurement`
 * is `{ width, height }` from the loaded image, or `{ failed: true }`.
 */
export function resolveScreenshotKind(item, measurement) {
  const layout = explicitLayout(item);
  if (measurement?.failed && !layout) return 'tile';

  const width = measurement?.width ?? item?.width;
  const height = measurement?.height ?? item?.height;
  return classifyScreenshot({ width, height, layout });
}

/**
 * Full-page shots (explicit or measured) come first, in their stored
 * relative order. Everything else keeps stored order for the bento.
 * A precomputed `kind` is trusted so "unknown" stays put while images load.
 */
export function splitGallery(items) {
  const fullPage = [];
  const rest = [];
  if (!Array.isArray(items)) return { fullPage, rest };

  for (const item of items) {
    const kind = typeof item?.kind === 'string' ? item.kind : resolveScreenshotKind(item);
    if (kind === 'scroll') fullPage.push(item);
    else rest.push(item);
  }

  return { fullPage, rest };
}

/** Duration grows with the distance the image has to travel. */
export function scrollDurationMs(distancePx, pixelsPerSecond) {
  const distance = Math.max(0, Number(distancePx) || 0);
  const speed = Math.max(1, Number(pixelsPerSecond) || 1);
  return Math.round((distance / speed) * 1000);
}

/**
 * Visual order and tile spans for the bento. Lightbox order stays the
 * original index carried on each item.
 */
export function arrangeBento(items) {
  const tiles = [];
  const phones = [];
  items.forEach((item, index) => {
    const entry = { ...item, index: item.index ?? index };
    if (item.kind === 'phone') phones.push(entry);
    else tiles.push(entry);
  });

  if (tiles.length === 0) {
    return phones.map((item) => ({ ...item, span: 'phone' }));
  }

  if (tiles.length === 1 && phones.length === 0) {
    return [{ ...tiles[0], span: 'hero' }];
  }

  const ordered = [{ ...tiles[0], span: 'large' }];
  const rest = tiles.slice(1);

  if (phones.length > 0) {
    ordered.push({ ...phones[0], span: 'phone' });
    rest.splice(0, 2).forEach((tile) => ordered.push({ ...tile, span: 'small' }));
  }

  rest.forEach((tile, position) => {
    ordered.push({ ...tile, span: position % 3 === 0 ? 'wide' : 'small' });
  });

  phones.slice(1).forEach((item) => ordered.push({ ...item, span: 'phone' }));
  return ordered;
}

/**
 * Persist a screenshot the way the CMS already stores them.
 * A bare URL stays a string. Layout (and an existing caption/alt) are kept
 * on an object so older readers that only understand strings still work
 * when the editor leaves the display on Auto. Caption and alt text are
 * optional in English and Arabic (`caption`, `caption_ar`, `alt`,
 * `alt_ar`); blank values are dropped.
 */
export function toStoredScreenshot(url, meta) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('blob:')) return null;

  const layout = explicitLayout(meta);
  const textField = (field) =>
    meta && typeof meta[field] === 'string' && meta[field].trim()
      ? meta[field].trim()
      : '';
  const caption = textField('caption');
  const captionAr = textField('caption_ar');
  const alt = textField('alt');
  const altAr = textField('alt_ar');

  if (!layout && !caption && !captionAr && !alt && !altAr) return trimmed;

  const stored = { url: trimmed };
  if (layout) stored.layout = layout;
  if (caption) stored.caption = caption;
  if (captionAr) stored.caption_ar = captionAr;
  if (alt) stored.alt = alt;
  if (altAr) stored.alt_ar = altAr;
  return stored;
}

/** Caption for a stored screenshot in the page language, '' when unset. */
export function screenshotCaption(item, lang) {
  if (!item || typeof item !== 'object') return '';
  if (lang === 'ar') {
    const ar = typeof item.caption_ar === 'string' ? item.caption_ar.trim() : '';
    if (ar) return ar;
  }
  return typeof item.caption === 'string' ? item.caption.trim() : '';
}

/**
 * Alt text for a stored screenshot in the page language: the explicit alt
 * first, then the caption, preferring the page language at each step, ''
 * when neither is set (callers fall back to the generic "Screenshot N"
 * label).
 */
export function screenshotAlt(item, lang) {
  if (!item || typeof item !== 'object') return '';
  const text = (field) => (typeof item[field] === 'string' ? item[field].trim() : '');
  if (lang === 'ar') {
    return text('alt_ar') || text('caption_ar') || text('alt') || text('caption');
  }
  return text('alt') || text('caption');
}
