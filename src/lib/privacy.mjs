// Analytics consent (issue #39). Plain module (no React) so node tests can
// use it. The visitor's choice lives in localStorage; nothing is sent
// anywhere. When consent is not required, analytics loads as before.
//
// Revocation semantics: a stored 'denied' only stops analytics while the
// owner requires consent (analytics_consent_required). When the owner
// switch is off, analytics is always on and a stored choice — including
// one revoked in another tab — is ignored until the owner turns the
// requirement on. Layout.jsx listens for cross-tab changes to the key
// below and re-runs its gate, so granting/revoking in one tab takes
// effect in the others without a reload.

export const ANALYTICS_CONSENT_KEY = 'portfolio-consent:analytics';

// Bump when the privacy inventory materially changes; the stored record
// carries the version + timestamp of the choice so the Privacy page can
// show what was agreed to and when (#147). Legacy plain 'granted'/'denied'
// values (pre-versioning) read back as version 0 with no timestamp and
// stay valid — re-asking everyone on deploy would punish a choice the
// visitor already made; a future bump can decide otherwise explicitly.
export const CONSENT_VERSION = 1;

// Same-tab change signal: the `storage` event only fires in OTHER tabs,
// so withdrawing consent on the Privacy page would not stop analytics in
// that tab until reload. storeConsent/clearConsent dispatch this on
// window; Layout listens and re-runs its gate immediately.
export const CONSENT_CHANGE_EVENT = 'portfolio-consent-change';

// The choice is also mirrored to a first-party cookie so the server-side
// /cv function can honour it: localStorage is invisible to the server, and
// without this /cv counted downloads (own row + GA ping) even for visitors
// who declined when the owner requires consent (#134).
export const ANALYTICS_CONSENT_COOKIE = 'portfolio-consent-analytics';

/** Cookie string for a choice (or an expired cookie for no choice). Pure. */
export function consentCookieString(choice) {
  const normalized = parseConsentValue(choice);
  if (!normalized) {
    return `${ANALYTICS_CONSENT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  }
  return `${ANALYTICS_CONSENT_COOKIE}=${normalized}; Path=/; Max-Age=${365 * 24 * 60 * 60}; SameSite=Lax`;
}

/** Read the mirrored choice from a Cookie header. Pure. */
export function parseConsentCookie(cookieHeader) {
  const header = typeof cookieHeader === 'string' ? cookieHeader : '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === ANALYTICS_CONSENT_COOKIE) return parseConsentValue(rest.join('=').trim());
  }
  return null;
}

/** Write the cookie mirror (browser only; no-op elsewhere). */
export function syncConsentCookie(choice, doc) {
  try {
    const target = doc || (typeof document !== 'undefined' ? document : null);
    if (target) target.cookie = consentCookieString(choice);
  } catch {
    // Cookies blocked: /cv then treats the visitor as not chosen.
  }
}

/** Normalise a stored value: 'granted', 'denied', or null (not chosen). */
export function parseConsentValue(value) {
  return value === 'granted' || value === 'denied' ? value : null;
}

/**
 * Parse a stored consent value into { choice, version, at } or null.
 * Accepts the current JSON record and the legacy plain string.
 */
export function parseConsentRecord(value) {
  const legacy = parseConsentValue(value);
  if (legacy) return { choice: legacy, version: 0, at: null };
  if (typeof value !== 'string' || !value) return null;
  try {
    const parsed = JSON.parse(value);
    const choice = parseConsentValue(parsed?.choice);
    if (!choice) return null;
    return {
      choice,
      version: Number.isInteger(parsed.version) ? parsed.version : 0,
      at: typeof parsed.at === 'string' && !Number.isNaN(Date.parse(parsed.at)) ? parsed.at : null,
    };
  } catch {
    return null;
  }
}

/** Stored record { choice, version, at }, or null when not chosen yet. */
export function readConsentRecord(storage) {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    return parseConsentRecord(store?.getItem(ANALYTICS_CONSENT_KEY));
  } catch {
    return null;
  }
}

/** 'granted', 'denied', or null when the visitor has not chosen yet. */
export function readConsent(storage) {
  return readConsentRecord(storage)?.choice ?? null;
}

function announceConsentChange(choice) {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
      && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(CONSENT_CHANGE_EVENT, { detail: { choice } }));
    }
  } catch {
    // No window/CustomEvent (tests, SSR): cross-tab storage still works.
  }
}

/**
 * Store an explicit choice with the consent version and timestamp.
 * Anything other than 'granted'/'denied' is ignored (returns null) rather
 * than silently recording a denial the visitor never made. Returns the
 * stored choice. `now` is injectable for tests.
 */
export function storeConsent(choice, storage, now = new Date()) {
  const normalized = parseConsentValue(choice);
  if (!normalized) return null;
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    store?.setItem(ANALYTICS_CONSENT_KEY, JSON.stringify({
      choice: normalized,
      version: CONSENT_VERSION,
      at: now.toISOString(),
    }));
    syncConsentCookie(normalized);
  } catch {
    // Storage blocked: the banner just asks again next visit.
  }
  announceConsentChange(normalized);
  return normalized;
}

/**
 * Withdraw a stored choice entirely ("not chosen" again): removes the
 * record and expires the cookie mirror. The banner asks again on the
 * next visit when the owner requires consent; until then the gate in
 * Layout treats null like denied while consent is required.
 */
export function clearConsent(storage) {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    store?.removeItem(ANALYTICS_CONSENT_KEY);
    syncConsentCookie(null);
  } catch {
    // Storage blocked: nothing was stored anyway.
  }
  announceConsentChange(null);
  return null;
}

/**
 * Interpret a `storage` event (fired in OTHER tabs when localStorage
 * changes). Returns { changed: true, consent } when the event concerns
 * the consent key — including clear() (key === null) and removal of the
 * key, both of which mean "not chosen" again — and { changed: false }
 * for unrelated keys.
 */
export function consentFromStorageEvent(event) {
  if (!event || (event.key !== null && event.key !== ANALYTICS_CONSENT_KEY)) {
    return { changed: false, consent: null };
  }
  return { changed: true, consent: parseConsentRecord(event.newValue)?.choice ?? null };
}

/**
 * Whether the analytics script may load. Consent only gates it when the
 * owner turned consent on in the SEO settings; otherwise it loads as
 * before, whatever choice happens to be stored.
 */
export function shouldLoadAnalytics({ consentRequired = false, consent = null } = {}) {
  if (!consentRequired) return true;
  return consent === 'granted';
}
