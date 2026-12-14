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

/** 'granted', 'denied', or null when the visitor has not chosen yet. */
export function readConsent(storage) {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    return parseConsentValue(store?.getItem(ANALYTICS_CONSENT_KEY));
  } catch {
    return null;
  }
}

/**
 * Store an explicit choice. Anything other than 'granted'/'denied' is
 * ignored (returns null) rather than silently recording a denial the
 * visitor never made. Returns the stored choice.
 */
export function storeConsent(choice, storage) {
  const normalized = parseConsentValue(choice);
  if (!normalized) return null;
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    store?.setItem(ANALYTICS_CONSENT_KEY, normalized);
    syncConsentCookie(normalized);
  } catch {
    // Storage blocked: the banner just asks again next visit.
  }
  return normalized;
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
  return { changed: true, consent: parseConsentValue(event.newValue) };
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
