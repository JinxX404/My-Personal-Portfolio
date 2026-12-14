import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import 'styles/admin-d.css';
import { getSupabase } from 'lib/supabase';
import { useTheme } from 'context/ThemeContext';
import { useToast } from 'context/ToastContext';
import { SectionHeader } from 'components/admin/AdminPrimitives';

// Landing page for the password-reset email link (#129). The link used to
// point at /login, where the recovery session just signed the admin in
// with the old password unchanged. Here the recovery session (established
// by supabase-js from the URL hash, PASSWORD_RECOVERY event) can set a
// new password via updateUser, then signs out locally so the next sign-in
// uses the new password (and the MFA code, when enrolled).
const ResetPassword = () => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  // 'checking' | 'ready' | 'no-session' | 'link-error'
  const [state, setState] = useState('checking');
  const [linkError, setLinkError] = useState('');
  const { isDark, toggleTheme } = useTheme();
  const { success, error: showError } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    let subscription = null;
    let cancelled = false;

    // An expired/used link comes back with #error=...&error_description=...
    // Capture it before supabase-js consumes the hash.
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (hash.get('error')) {
      setLinkError(hash.get('error_description') || 'This reset link is invalid or has expired.');
      setState('link-error');
      return undefined;
    }

    getSupabase().then(async (supabase) => {
      if (cancelled) return;
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (cancelled) return;
        if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') && session) {
          setState('ready');
        }
      });
      subscription = data.subscription;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (cancelled) return;
        setState((prev) => (prev === 'ready' || session ? 'ready' : 'no-session'));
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
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = await getSupabase();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        showError(updateError.message);
        return;
      }
      // End the recovery session (this browser only) so the new password
      // is what signs in next, through the normal MFA step when enrolled.
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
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

        {state === 'checking' && (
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

        {state === 'ready' && (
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
