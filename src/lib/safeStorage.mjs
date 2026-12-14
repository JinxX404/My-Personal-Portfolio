/**
 * Throw-safe localStorage access + shape validation for cached data (#130).
 *
 * Accessing localStorage itself throws in sandboxed iframes and
 * blocked-cookie contexts, and a corrupt cached value (truncated write,
 * another tool using the same generic key) used to throw during first
 * render in providers that sit outside the ErrorBoundary -- a permanent
 * white screen, because the code that would overwrite the bad value
 * never mounted.
 */

function defaultStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Stored string for `key`, or null when absent/unreadable. Never throws. */
export function safeGetItem(key, storage = defaultStorage()) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Best-effort write. Returns false when storage is unavailable/full. */
export function safeSetItem(key, value, storage = defaultStorage()) {
  try {
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Best-effort removal. Never throws. */
export function safeRemoveItem(key, storage = defaultStorage()) {
  try {
    storage?.removeItem(key);
  } catch {
    /* ignore */
  }
}

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Parse the cached skillCategories value into a shape consumers can rely
 * on: a plain object whose values are plain objects with a `skills`
 * array of plain objects. Anything else (bad JSON, null, string, array,
 * `{"a":null}`, `{"a":{"skills":"no"}}`) drops to {} or has the invalid
 * entries/skills removed, instead of crashing later in Object.values /
 * category.skills.map.
 */
export function parseSkillCategories(raw) {
  if (typeof raw !== 'string' || !raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!isPlainObject(parsed)) return {};
  const categories = {};
  for (const [key, category] of Object.entries(parsed)) {
    if (!isPlainObject(category)) continue;
    categories[key] = {
      ...category,
      skills: Array.isArray(category.skills)
        ? category.skills.filter(isPlainObject)
        : [],
    };
  }
  return categories;
}

/**
 * Decode a URL hash to an element id. Malformed percent-encoding
 * (`#%E0%A4%A` from a chat app or shortener) makes decodeURIComponent
 * throw URIError; fall back to the raw text, which simply matches no
 * element, instead of replacing the page with the error screen.
 */
export function decodeHashId(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
