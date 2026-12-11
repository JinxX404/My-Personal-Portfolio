/**
 * TOTP MFA for the admin login (#80).
 *
 * TOTP is enabled by default in the Supabase project, but the app never asked
 * for a code: AuthContext only checked that a session exists and the user is
 * an admin. These helpers keep that password-only flow for accounts with no
 * enrolled factor, and require the 6-digit authenticator code when a verified
 * TOTP factor exists. Admin access is granted only at AAL2.
 *
 * Everything here takes the client as a parameter (supabase-js shape) so the
 * flow is testable with a fake client; nothing here reads a real session.
 */

/** The verified TOTP factor in mfa.listFactors() data, or null. */
export function verifiedTotpFactor(factors) {
  const list = Array.isArray(factors?.totp) ? factors.totp : [];
  return list.find((factor) => factor?.status === 'verified') || null;
}

/**
 * True when the session still needs the code: a verified factor exists and
 * the session is not already at AAL2. `aal` is the
 * getAuthenticatorAssuranceLevel() result { currentLevel, nextLevel }.
 */
export function needsMfaChallenge(factor, aal) {
  if (!factor) return false;
  return aal?.currentLevel !== 'aal2';
}

/**
 * Read the MFA state for the current session. Returns
 * { factor, currentLevel, nextLevel } — factor is the verified TOTP factor or
 * null, levels are 'aal1'/'aal2' or null when they cannot be read. Never
 * throws: unreadable state means "no factor", i.e. the password-only flow.
 */
export async function mfaStatus(client) {
  try {
    const { data: factors } = await client.auth.mfa.listFactors();
    const factor = verifiedTotpFactor(factors);
    const { data: aal } = client.auth.mfa.getAuthenticatorAssuranceLevel();
    return {
      factor,
      currentLevel: aal?.currentLevel ?? null,
      nextLevel: aal?.nextLevel ?? null,
    };
  } catch {
    return { factor: null, currentLevel: null, nextLevel: null };
  }
}

/**
 * Challenge then verify a 6-digit TOTP code. Returns { success: true } or
 * { success: false, error }. A wrong code is a plain failure, never a
 * throw, so the login page can show it and let the user retry.
 */
export async function verifyTotpCode(client, factorId, code) {
  const clean = String(code || '').trim();
  if (!/^\d{6}$/.test(clean)) return { success: false, error: 'invalid_code' };
  try {
    const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({ factorId });
    if (challengeError) return { success: false, error: challengeError.message };
    const { error } = await client.auth.mfa.verify({
      factorId,
      challengeId: challenge.id,
      code: clean,
    });
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (error) {
    return { success: false, error: error?.message || 'verification failed' };
  }
}
