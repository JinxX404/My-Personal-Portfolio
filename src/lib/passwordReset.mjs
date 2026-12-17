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
 * Parse the URL hash of a reset landing, captured synchronously on first
 * render -- before getSupabase() loads the client and supabase-js consumes
 * (and clears) the hash while establishing the recovery session.
 *
 * Returns { linkError, isRecoveryLink }:
 * - linkError: message for an expired/used link (`#error=...`), else null.
 * - isRecoveryLink: true only for `type=recovery` WITH the access token a
 *   real recovery email link carries. Requiring the token stops a signed-in
 *   session from becoming "recovery" by manually appending `#type=recovery`.
 */
export function captureResetHash(hash) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  if (params.get('error')) {
    return {
      linkError: params.get('error_description') || 'This reset link is invalid or has expired.',
      isRecoveryLink: false,
    };
  }
  return {
    linkError: null,
    isRecoveryLink: params.get('type') === 'recovery' && Boolean(params.get('access_token')),
  };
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
