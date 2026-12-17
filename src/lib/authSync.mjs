// Pure helpers for the admin session gate (AuthContext). Kept separate
// so the deadline/dedupe behaviour is unit-testable without React or a
// live Supabase client.

// Overall budget for one admin verification (admin_users + MFA status).
// The per-fetch timeout is 30s, so without this a slow/cold Supabase
// left RequireAuth on "Checking session…" for 18s+ (audit 2026-12-18).
// On expiry the gate fails closed with a retryable error instead of
// spinning: a late success must never grant access after the deadline.
export const AUTH_SYNC_DEADLINE_MS = 8000;

export class AuthSyncTimeoutError extends Error {
  constructor(ms = AUTH_SYNC_DEADLINE_MS) {
    super(`Admin session check timed out after ${ms}ms`);
    this.name = 'AuthSyncTimeoutError';
    this.code = 'auth_sync_timeout';
  }
}

/**
 * Race `promise` against a deadline. Rejects with AuthSyncTimeoutError
 * when the deadline wins; the underlying work may still settle later,
 * but its result is discarded by the race (no late grant). Handlers are
 * attached to the original promise either way, so a late rejection is
 * never an unhandled rejection.
 */
export function withDeadline(promise, ms = AUTH_SYNC_DEADLINE_MS, timers = {}) {
  const setTimer = timers.setTimeout || setTimeout;
  const clearTimer = timers.clearTimeout || clearTimeout;
  let timer = null;
  const deadline = new Promise((_, reject) => {
    timer = setTimer(() => reject(new AuthSyncTimeoutError(ms)), ms);
  });
  return Promise.race([Promise.resolve(promise), deadline]).finally(() => {
    if (timer !== null) clearTimer(timer);
  });
}

/**
 * In-flight dedupe for mount-time double verification: on mount both
 * onAuthStateChange(INITIAL_SESSION) and the explicit getSession() call
 * syncAdmin for the same session, doubling the admin_users +
 * listFactors round-trips. Keyed by session identity (user + access
 * token), so a genuinely new session — e.g. the AAL2 token issued
 * after the MFA code is verified — is never deduped into a stale
 * pre-MFA check.
 */
export function createSyncDeduper() {
  let inFlight = null; // { key, promise }
  return {
    /** Returns the shared promise for `key`, or null to start fresh. */
    join(key) {
      if (!key || !inFlight || inFlight.key !== key) return null;
      return inFlight.promise;
    },
    /** Register `promise` as the in-flight check for `key`. */
    track(key, promise) {
      if (!key) return promise;
      const entry = { key, promise };
      inFlight = entry;
      const clear = () => { if (inFlight === entry) inFlight = null; };
      // Clear on settle so the next event re-verifies; both branches
      // handled, so this never creates an unhandled rejection.
      Promise.resolve(promise).then(clear, clear);
      return promise;
    },
    get busy() { return inFlight !== null; },
  };
}

/** Dedupe key for one session, or null when identity is unknown. */
export function syncKeyFor(user, session) {
  if (!user?.id || !session?.access_token) return null;
  return `${user.id}:${session.access_token}`;
}
