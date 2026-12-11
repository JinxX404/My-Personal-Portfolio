// Analytics consent (issue #39). Plain module (no React) so node tests can
// use it. The visitor's choice lives in localStorage; nothing is sent
// anywhere. When consent is not required, analytics loads as before.

export const ANALYTICS_CONSENT_KEY = 'portfolio-consent:analytics';

/** 'granted', 'denied', or null when the visitor has not chosen yet. */
export function readConsent(storage) {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    const value = store?.getItem(ANALYTICS_CONSENT_KEY);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch {
    return null;
  }
}

export function storeConsent(choice, storage) {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    store?.setItem(ANALYTICS_CONSENT_KEY, choice === 'granted' ? 'granted' : 'denied');
  } catch {
    // Storage blocked: the banner just asks again next visit.
  }
}

/**
 * Whether the analytics script may load. Consent only gates it when the
 * owner turned consent on in the SEO settings; otherwise it loads as before.
 */
export function shouldLoadAnalytics({ consentRequired = false, consent = null } = {}) {
  if (!consentRequired) return true;
  return consent === 'granted';
}
