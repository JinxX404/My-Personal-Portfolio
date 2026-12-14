/**
 * TOTP MFA for the admin login (#80).
 *
 * TOTP is enabled by default in the Supabase project, but the app never asked
 * for a code: AuthContext only checked that a session exists and the user is
 * an admin. These helpers keep that password-only flow for accounts with no
 * enrolled factor, and require the 6-digit authenticator code when a verified
 * TOTP factor exists. Admin access is granted only at AAL2.
 *
 * Enrollment lives in the admin Settings "Security" tab: enrollTotp starts a
 * factor (QR code + secret), verifyTotpCode confirms it, unenrollTotp removes
 * it. Supabase enrollment is in-app only — there is no dashboard button that
 * enrolls a factor for an app user.
 *
 * Everything here takes the client as a parameter (supabase-js shape) so the
 * flow is testable with a fake client; nothing here reads a real session.
 */

/** All verified TOTP factors (backup authenticators included, #150). */
export function verifiedTotpFactors(factors) {
  const list = Array.isArray(factors?.totp) ? factors.totp : [];
  return list.filter((factor) => factor?.status === 'verified');
}
/** The verified TOTP factor in mfa.listFactors() data, or null. */
export function verifiedTotpFactor(factors) {
  return verifiedTotpFactors(factors)[0] || null;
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
 * { factor, currentLevel, nextLevel, error } -- factor is the verified
 * TOTP factor or null, levels are 'aal1'/'aal2' or null when they cannot
 * be read, and error is non-null when the state could not be read at all.
 * Never throws, but callers must fail closed on error (#129): an
 * unreadable factor list used to read as "no factor", granting the admin
 * UI at AAL1 on a transient listFactors failure.
 */
export async function mfaStatus(client) {
  let factor;
  let verifiedFactors = [];
  try {
    const { data: factors, error } = await client.auth.mfa.listFactors();
    if (error) {
      return { factor: null, factors: [], currentLevel: null, nextLevel: null, error: error.message || 'could not read MFA factors' };
    }
    factor = verifiedTotpFactor(factors);
    verifiedFactors = verifiedTotpFactors(factors);
  } catch (error) {
    return { factor: null, factors: [], currentLevel: null, nextLevel: null, error: error?.message || 'could not read MFA factors' };
  }
  try {
    const { data: aal, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) {
      return { factor, factors: verifiedFactors, currentLevel: null, nextLevel: null, error: error.message || 'could not read assurance level' };
    }
    return {
      factor,
      factors: verifiedFactors,
      currentLevel: aal?.currentLevel ?? null,
      nextLevel: aal?.nextLevel ?? null,
      error: null,
    };
  } catch (error) {
    return { factor, factors: verifiedFactors, currentLevel: null, nextLevel: null, error: error?.message || 'could not read assurance level' };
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

/** Every TOTP factor in mfa.listFactors() data (verified and unverified). */
export function totpFactors(factors) {
  return Array.isArray(factors?.totp) ? factors.totp : [];
}

/**
 * Where enrollment stands for a factor list: 'verified' when a usable factor
 * exists, 'unverified' when a setup was started but never confirmed (its QR
 * code and secret cannot be shown again — it can only be discarded and
 * restarted), 'none' otherwise.
 */
export function enrollmentState(factors) {
  const list = Array.isArray(factors) ? factors : totpFactors(factors);
  if (list.some((factor) => factor?.status === 'verified')) return 'verified';
  if (list.length > 0) return 'unverified';
  return 'none';
}

/**
 * List the account's TOTP factors for the enrollment screen. Unlike
 * mfaStatus this surfaces failures, so the screen can say the state could
 * not be read instead of wrongly offering setup. Returns
 * { success: true, factors, currentLevel } or { success: false, error }.
 */
export async function listTotpFactors(client) {
  try {
    const { data, error } = await client.auth.mfa.listFactors();
    if (error) return { success: false, error: error.message };
    const { data: aal } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    return {
      success: true,
      factors: totpFactors(data),
      currentLevel: aal?.currentLevel ?? null,
    };
  } catch (error) {
    return { success: false, error: error?.message || 'could not read MFA factors' };
  }
}

/**
 * Start TOTP enrollment. Returns { success: true, factorId, qrCode, secret,
 * uri } — show the QR code (or the secret for manual entry), then confirm
 * with verifyTotpCode. The factor stays unverified, and unusable for
 * sign-in, until that code checks out.
 */
export async function enrollTotp(client, friendlyName = 'Authenticator app') {
  try {
    const { data, error } = await client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName,
    });
    if (error) return { success: false, error: error.message };
    return {
      success: true,
      factorId: data.id,
      qrCode: data.totp?.qr_code || '',
      secret: data.totp?.secret || '',
      uri: data.totp?.uri || '',
    };
  } catch (error) {
    return { success: false, error: error?.message || 'enrollment failed' };
  }
}

/**
 * Remove a factor, verified or not. Supabase only allows removing a verified
 * factor from an AAL2 session, which the admin panel already requires once a
 * factor exists. Returns { success: true } or { success: false, error }.
 */
export async function unenrollTotp(client, factorId) {
  if (!factorId) return { success: false, error: 'missing factor' };
  try {
    const { error } = await client.auth.mfa.unenroll({ factorId });
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (error) {
    return { success: false, error: error?.message || 'could not remove the factor' };
  }
}

/**
 * An <img> src for the enroll QR code. Supabase returns the QR code as raw
 * SVG markup that needs a data-URI prefix; a value that already is a data
 * URI passes through unchanged.
 */
export function qrCodeSrc(qrCode) {
  const value = String(qrCode || '').trim();
  if (!value) return '';
  if (value.startsWith('data:')) return value;
  return `data:image/svg+xml;utf-8,${encodeURIComponent(value)}`;
}

/**
 * Normalize a typed TOTP code: Arabic-Indic (٠-٩) and Eastern Arabic
 * (۰-۹) digits become Latin digits instead of being stripped, then
 * everything else non-numeric is dropped and the result capped at 6.
 */
export function normalizeTotpInput(value) {
  return String(value || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '')
    .slice(0, 6);
}
