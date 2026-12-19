import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import 'styles/admin-d.css';
import { getSupabase } from 'lib/supabase';
import { mfaStatus, normalizeTotpInput, verifyTotpCode } from 'lib/mfa.mjs';
import { captureResetHash, isRecoveryEvent, matchesRecoverySession, resetMfaGate } from 'lib/passwordReset.mjs';
import { useI18n } from 'i18n/I18nContext';
import { useTheme } from 'context/ThemeContext';
import { useToast } from 'context/ToastContext';
import { SectionHeader } from 'components/admin/AdminPrimitives';

// Landing page for the password-reset email link (#129, hardened fix5).
// The form unlocks ONLY for a genuine recovery: the PASSWORD_RECOVERY
// event, or a recovery link hash captured before supabase-js consumes it
// plus the session it establishes. A normal signed-in session visiting
// this page gets the link-invalid state -- it used to unlock the form, so
// a stolen session could change the password with no recovery link.
// When a TOTP factor is enrolled and the recovery session is still AAL1,
// the 6-digit code must verify before the password changes, and a
// successful reset signs out globally so other (possibly stolen) sessions
// are revoked, not just this browser's.
const ResetPassword = () => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  // 'checking' | 'ready' | 'no-session' | 'link-error'
  const [state, setState] = useState('checking');
  const [linkError, setLinkError] = useState('');
  // 'checking' | 'required' | 'not-required' | 'error' (fail closed)
  const [mfaState, setMfaState] = useState('checking');
  const [mfaFactors, setMfaFactors] = useState([]);
  const [selectedFactor, setSelectedFactor] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [mfaVerified, setMfaVerified] = useState(false);
  const { t } = useI18n();
  const { isDark, toggleTheme } = useTheme();
  const { success, error: showError } = useToast();
  const navigate = useNavigate();

  // Capture the hash and query string on first render, before the effect
  // loads the supabase client and supabase-js consumes/clears them. This
  // also covers the race where PASSWORD_RECOVERY fires before our listener
  // attaches: matching the exact recovery token against the session
  // getSession() returns still proves recovery without trusting a
  // pre-existing session preserved after a failed URL token.
  const [captured] = useState(() => captureResetHash(window.location.hash, window.location.search));

  useEffect(() => {
    let subscription = null;
    let cancelled = false;

    // An expired/used link comes back with #error=...&error_description=...
    if (captured.linkError) {
      setLinkError(captured.linkError);
      setState('link-error');
      return undefined;
    }

    getSupabase().then(async (supabase) => {
      if (cancelled) return;
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (cancelled) return;
        // Only the recovery event unlocks the form. Ordinary sign-in /
        // initial-session events fire for a normal session too and are
        // deliberately ignored here.
        if (isRecoveryEvent(event, session)) {
          setState('ready');
        }
      });
      subscription = data.subscription;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (cancelled) return;
        // getSession() alone never unlocks: it must match the exact
        // implicit recovery token captured from the hash. PKCE links
        // unlock strictly through PASSWORD_RECOVERY. A signed-in session
        // preserved after a forged/failed URL stays on the link-invalid state.
        setState((prev) => (prev === 'ready' || matchesRecoverySession(captured, session) ? 'ready' : 'no-session'));
      } catch {
        if (!cancelled) setState((prev) => (prev === 'ready' ? prev : 'no-session'));
      }
    }).catch(() => {
      if (!cancelled) setState('no-session');
    });

    return () => {
      cancelled = true;
      subscription?.unsubscribe();
    };
  }, [captured]);

  const checkMfa = useCallback(async () => {
    setMfaState('checking');
    try {
      const status = await mfaStatus(await getSupabase());
      const gate = resetMfaGate(status);
      if (gate === 'required') {
        setMfaFactors(status.factors?.length ? status.factors : [status.factor]);
        setSelectedFactor(status.factor.id);
      }
      setMfaState(gate);
    } catch {
      // Unreadable MFA state fails closed: no password change on a guess.
      setMfaState('error');
    }
  }, []);

  useEffect(() => {
    if (state === 'ready') checkMfa();
  }, [state, checkMfa]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setCodeError('');

    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    // The form only renders once the MFA gate is resolved, but never let
    // a submit slip through while it is checking or failed closed.
    if (mfaState === 'checking' || mfaState === 'error') return;

    setIsSubmitting(true);
    try {
      const supabase = await getSupabase();

      // Enrolled factor + AAL1 recovery session: the code verifies BEFORE
      // the password changes. Once verified the session is AAL2, so a
      // retry after a rejected password does not re-verify the same code.
      if (mfaState === 'required' && !mfaVerified) {
        const clean = code.trim();
        if (!/^\d{6}$/.test(clean)) {
          setCodeError(t('mfa.invalid'));
          return;
        }
        const result = await verifyTotpCode(supabase, selectedFactor || mfaFactors[0]?.id, clean);
        if (!result.success) {
          setCodeError(result.error === 'invalid_code' ? t('mfa.invalid') : t('mfa.wrong'));
          return;
        }
        setMfaVerified(true);
      }

      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        showError(updateError.message);
        return;
      }
      // Revoke every session, not just this browser's: a reset is exactly
      // when a stolen session elsewhere must die. If the global call
      // fails, at least end this browser's recovery session locally.
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'global' })
        .catch((err) => ({ error: err }));
      if (signOutError) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }
      success('Password updated. Sign in with your new password.');
      navigate('/login', { replace: true });
    } catch {
      setError('An unexpected error occurred. Please try again.');
      showError('Could not update the password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="a-site min-h-screen flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="flex items-center justify-between mb-6">
          <Link to="/login" className="a-mono hover:underline" style={{ color: 'var(--mute)' }}>
            ← Back to Sign In
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            className="a-btn a-btn-ghost !px-2 !py-1"
            aria-pressed={isDark}
          >
            {isDark ? 'Light' : 'Dark'}
          </button>
        </div>

        <SectionHeader num="AUTH" title="Set New Password" />

        {(state === 'checking' || (state === 'ready' && mfaState === 'checking')) && (
          <div className="a-panel" role="status">
            <p className="a-mono">CHECKING RESET LINK…</p>
          </div>
        )}

        {(state === 'link-error' || state === 'no-session') && (
          <div className="a-panel space-y-4" role="alert">
            <p className="a-mono" style={{ color: 'var(--a-bad)' }}>LINK NOT VALID</p>
            <p className="text-sm" style={{ color: 'var(--ink)' }}>
              {state === 'link-error'
                ? linkError
                : 'This page needs the reset link from your email. The link may have expired or already been used.'}
            </p>
            <Link to="/forgot-password" className="a-btn a-btn-primary">
              Request a new reset link
            </Link>
          </div>
        )}

        {state === 'ready' && mfaState === 'error' && (
          <div className="a-panel space-y-4" role="alert">
            <p className="a-mono" style={{ color: 'var(--a-bad)' }}>CHECK FAILED</p>
            <p className="text-sm" style={{ color: 'var(--ink)' }}>
              Could not verify whether this account needs an authenticator code,
              so the password cannot be changed yet. Check your connection and try again.
            </p>
            <button type="button" onClick={checkMfa} className="a-btn a-btn-primary">
              Try again
            </button>
          </div>
        )}

        {state === 'ready' && (mfaState === 'required' || mfaState === 'not-required') && (
          <form onSubmit={handleSubmit} className="a-panel space-y-5">
            <p className="text-sm">Choose a new password for the admin account.</p>
            <div>
              <label htmlFor="new-password" className="a-label">New Password</label>
              <input
                type="password"
                id="new-password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                autoComplete="new-password"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="confirm-password" className="a-label">Confirm New Password</label>
              <input
                type="password"
                id="confirm-password"
                value={confirm}
                onChange={(e) => { setConfirm(e.target.value); setError(''); }}
                autoComplete="new-password"
              />
              {error && (
                <p className="text-xs mt-1" style={{ color: 'var(--a-bad)' }} role="alert">
                  {error}
                </p>
              )}
            </div>

            {mfaState === 'required' && !mfaVerified && (
              <div className="space-y-3">
                <div>
                  <p className="a-mono mb-2">{t('mfa.title')}</p>
                  <p className="text-sm" style={{ color: 'var(--mute)' }}>{t('mfa.hint')}</p>
                </div>
                {mfaFactors.length > 1 && (
                  <div>
                    <label htmlFor="mfa-factor" className="a-label">{t('mfa.factorLabel')}</label>
                    <select id="mfa-factor" value={selectedFactor || mfaFactors[0]?.id} onChange={(e) => setSelectedFactor(e.target.value)}>
                      {mfaFactors.map((factor) => (
                        <option key={factor.id} value={factor.id}>{factor.friendly_name || t('mfa.title')}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label htmlFor="mfa-code" className="a-label">{t('mfa.codeLabel')}</label>
                  <input
                    id="mfa-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => { setCode(normalizeTotpInput(e.target.value)); setCodeError(''); }}
                    placeholder="123456"
                    disabled={isSubmitting}
                  />
                  {codeError && (
                    <p className="text-xs mt-1" style={{ color: 'var(--a-bad)' }} role="alert">
                      {codeError}
                    </p>
                  )}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="a-btn a-btn-primary w-full"
            >
              {isSubmitting ? 'Updating…' : 'Update Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default ResetPassword;
