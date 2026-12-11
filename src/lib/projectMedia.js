import { explicitLayout } from './screenshotLayout.mjs';

// Shared helpers for reading project images stored as strings or {url|src|image} objects.
export const FALLBACK_PROJECT_IMAGE = '/assets/images/no_image.png';

export const imageUrl = (value) => {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object') {
    const candidate = value.url || value.src || value.image;
    return typeof candidate === 'string' ? candidate.trim() : '';
  }
  return '';
};

export const firstImageUrl = (items) => {
  if (!Array.isArray(items)) return '';
  for (const item of items) {
    const url = imageUrl(item);
    if (url) return url;
  }
  return '';
};

/** Hero first, then the first screenshot. Empty string when the project has neither. */
export const projectCover = (project) =>
  firstImageUrl(project?.hero_images) || firstImageUrl(project?.screenshots);

/** Same as projectCover, falling back to the stock placeholder. */
export const coverForProject = (project) => projectCover(project) || FALLBACK_PROJECT_IMAGE;

/** Share image for the page language, falling back to the other language. */
export function projectShareImage(project, lang) {
  const ar = typeof project?.share_image_ar === 'string' ? project.share_image_ar.trim() : '';
  const en = typeof project?.share_image === 'string' ? project.share_image.trim() : '';
  return lang === 'ar' ? ar || en : en || ar;
}

/** Normalize stored screenshots for the lightweight gallery grid. */
export function normalizeGalleryImages(screenshots, labelFor = (n) => `Screenshot ${n}`) {
  if (!Array.isArray(screenshots)) return [];

  return screenshots
    .map((item, index) => {
      const src = typeof item === 'string' ? item : item?.url || item?.image;
      if (!src || typeof src !== 'string') return null;
      const title =
        typeof item === 'string'
          ? labelFor(index + 1)
          : item?.caption || item?.title || labelFor(index + 1);
      const textField = (field) =>
        item && typeof item === 'object' && typeof item[field] === 'string'
          ? item[field].trim()
          : '';
      const width = Number(item?.width);
      const height = Number(item?.height);
      return {
        src,
        title,
        caption: textField('caption'),
        caption_ar: textField('caption_ar'),
        alt: textField('alt'),
        alt_ar: textField('alt_ar'),
        id: `${index}-${src}`,
        layout: explicitLayout(item),
        width: Number.isFinite(width) && width > 0 ? width : null,
        height: Number.isFinite(height) && height > 0 ? height : null,
      };
    })
    .filter(Boolean);
}
