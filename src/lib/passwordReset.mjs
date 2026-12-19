/**
 * Password-reset hardening (fix5).
 *
 * The reset page used to become "ready" for ANY session (a SIGNED_IN event
 * or the getSession() fallback), so a stolen/normal signed-in session could
 * set a new password with no recovery link and no second factor, and the
 * local-only sign-out afterwards left every other (possibly stolen) session
 * alive. These pure helpers encode the stricter rules so they are unit
 * testable without a browser or a real Supabase session:
 *
 * - Ready only for a genuine recovery: the PASSWORD_RECOVERY auth event, or
 *   a recovery link hash captured before supabase-js consumes it, plus a
 *   session. A normal signed-in session is never enough.
 * - When a verified TOTP factor is enrolled and the recovery session is
 *   still AAL1, the 6-digit code must verify before the password changes.
 *   If the MFA status cannot be read, the gate fails closed.
 */
import { needsMfaChallenge } from './mfa.mjs';

/**
 * Parse the URL hash and query string of a reset landing, captured
 * synchronously on first render -- before getSupabase() loads the client
 * and supabase-js consumes (and clears) the hash/query while establishing
 * the recovery session.
 *
 * Returns { linkError, isRecoveryLink, recoveryToken, pkceCode }:
 * - linkError: message for an expired/used link (`#error=...` or
 *   `?error=...`), else null.
 * - isRecoveryLink: true for an implicit recovery link (`type=recovery`
 *   with a non-empty `access_token`) or a PKCE recovery query (`?code=...`).
 * - recoveryToken: raw implicit recovery `access_token` or null.
 * - pkceCode: raw PKCE query `code` or null.
 */
export function captureResetHash(hash, search = '') {
  const hashParams = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const searchParams = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const error = hashParams.get('error') || searchParams.get('error');
  const errorCode = hashParams.get('error_code') || searchParams.get('error_code');
  const errorDescription = hashParams.get('error_description') || searchParams.get('error_description');
  if (error || errorCode || errorDescription) {
    return {
      linkError: errorDescription || 'This reset link is invalid or has expired.',
      isRecoveryLink: false,
      recoveryToken: null,
      pkceCode: null,
    };
  }
  const rawToken = hashParams.get('type') === 'recovery' ? (hashParams.get('access_token') || '').trim() : '';
  const recoveryToken = rawToken || null;
  const rawCode = (searchParams.get('code') || '').trim();
  const pkceCode = rawCode || null;
  return {
    linkError: null,
    isRecoveryLink: Boolean(recoveryToken || pkceCode),
    recoveryToken,
    pkceCode,
  };
}

/**
 * True only when the session returned by getSession() carries the exact
 * non-empty implicit recovery access_token captured from the URL hash.
 * Stops a forged `#type=recovery&access_token=fake` (or PKCE `?code=fake`)
 * from unlocking the reset form on a pre-existing signed-in session that
 * GoTrue intentionally keeps after URL login failure.
 */
export function matchesRecoverySession(captured, session) {
  const expected = typeof captured?.recoveryToken === 'string' ? captured.recoveryToken : '';
  const actual = typeof session?.access_token === 'string' ? session.access_token : '';
  return expected.length > 0 && actual === expected;
}

/**
 * True only for the recovery auth event with its session. Deliberately
 * false for SIGNED_IN / INITIAL_SESSION / TOKEN_REFRESHED: those fire for
 * an ordinary signed-in session too, which must not unlock a password
 * change.
 */
export function isRecoveryEvent(event, session) {
  return event === 'PASSWORD_RECOVERY' && Boolean(session);
}

/**
 * What the reset form must do about MFA, from an mfaStatus() result:
 * - 'error': status unreadable -- fail closed, no password change.
 * - 'required': verified factor enrolled and session below AAL2 -- the
 *   6-digit code must verify before updateUser.
 * - 'not-required': no factor, or session already AAL2 -- unchanged flow.
 */
export function resetMfaGate(status) {
  if (!status || status.error) return 'error';
  return needsMfaChallenge(status.factor, { currentLevel: status.currentLevel })
    ? 'required'
    : 'not-required';
}
