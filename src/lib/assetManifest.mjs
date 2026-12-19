export const EMPTY_ASSET_MANIFEST = Object.freeze({ images: Object.freeze({}) });
export const IMAGE_VARIANTS_MANIFEST = '/image-variants.json';
export const SCREENSHOT_SLICES_MANIFEST = '/screenshot-slices.json';

function validManifest(value) {
  return value
    && typeof value === 'object'
    && value.images
    && typeof value.images === 'object'
    && !Array.isArray(value.images)
    ? value
    : EMPTY_ASSET_MANIFEST;
}

export function createAssetManifestLoader(fetchImpl) {
  const cache = new Map();
  return (url) => {
    if (!cache.has(url)) {
      const pending = Promise.resolve()
        .then(() => {
          if (typeof fetchImpl !== 'function') throw new TypeError('fetch is unavailable');
          return fetchImpl(url, { headers: { Accept: 'application/json' } });
        })
        .then(async (response) => {
          if (!response?.ok) return EMPTY_ASSET_MANIFEST;
          return validManifest(await response.json());
        })
        .catch(() => EMPTY_ASSET_MANIFEST);
      cache.set(url, pending);
    }
    return cache.get(url);
  };
}

const loadManifest = createAssetManifestLoader((...args) => globalThis.fetch(...args));

export function loadAssetManifest(url) {
  return loadManifest(url);
}
