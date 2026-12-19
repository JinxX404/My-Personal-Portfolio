import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import 'styles/admin-d.css';
import { getSupabase, isSupabaseConfigured } from 'lib/supabase';
import { useTheme } from 'context/ThemeContext';
import { useToast } from 'context/ToastContext';
import { SectionHeader } from 'components/admin/AdminPrimitives';

const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [error, setError] = useState('');
  const { isDark, toggleTheme } = useTheme();
  const { success, error: showError } = useToast();
  const isConfigured = isSupabaseConfigured();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!isSupabaseConfigured()) {
      const msg = 'Authentication is not configured for this environment.';
      setError(msg);
      showError(msg);
      return;
    }

    if (!email.trim()) {
      setError('Email is required');
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = await getSupabase();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });

      if (resetError) {
        setError(resetError.message);
        showError(resetError.message);
      } else {
        setIsSubmitted(true);
        success('Password reset link sent.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
      showError('Failed to send reset email.');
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

        <SectionHeader num="AUTH" title="Reset Password" />

        {!isConfigured && (
          <div
            className="mb-6 p-4 border text-sm"
            style={{ borderColor: 'var(--a-warn)', color: 'var(--a-warn)', background: 'var(--card)' }}
            role="status"
          >
            <p className="a-mono mb-1" style={{ color: 'var(--a-warn)' }}>SUPABASE NOT CONFIGURED</p>
            <p className="text-xs">Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.</p>
          </div>
        )}

        {isSubmitted ? (
          <div className="a-panel space-y-4">
            <p className="a-mono" style={{ color: 'var(--a-ok)' }}>LINK SENT</p>
            <p className="text-sm" style={{ color: 'var(--ink)' }}>
              A password reset link has been sent to <strong>{email}</strong>.
            </p>
            <button
              type="button"
              onClick={() => { setIsSubmitted(false); setEmail(''); }}
              className="a-btn a-btn-secondary"
            >
              Send again
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="a-panel space-y-5">
            <p className="text-sm">
              Enter your admin email address and we will send a reset link.
            </p>
            <div>
              <label htmlFor="email" className="a-label">Email Address</label>
              <input
                type="email"
                id="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(''); }}
                placeholder="admin@example.com"
                disabled={isSubmitting || !isConfigured}
                autoFocus
              />
              {error && (
                <p className="text-xs mt-1" style={{ color: 'var(--a-bad)' }} role="alert">
                  {error}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !isConfigured}
              className="a-btn a-btn-primary w-full"
            >
              {isSubmitting ? 'Sending…' : 'Send Reset Link'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default ForgotPassword;
