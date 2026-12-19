import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import 'styles/admin-d.css';
import Icon from 'components/AppIcon';
import { useAuth } from 'context/AuthContext';
import { useI18n } from 'i18n/I18nContext';
import { useTheme } from 'context/ThemeContext';
import { useToast } from 'context/ToastContext';
import { loginSchema, validate } from 'lib/validation';
import { SectionHeader } from 'components/admin/AdminPrimitives';
import { normalizeTotpInput } from 'lib/mfa.mjs';

export function resolveRedirectTarget(fromLocation) {
  if (!fromLocation) return '/admin';
  if (typeof fromLocation === 'string') {
    return fromLocation.startsWith('/') && !fromLocation.startsWith('//') ? fromLocation : '/admin';
  }
  const pathname = typeof fromLocation.pathname === 'string' ? fromLocation.pathname : '';
  if (!pathname.startsWith('/') || pathname.startsWith('//')) return '/admin';
  const search = typeof fromLocation.search === 'string' ? fromLocation.search : '';
  const hash = typeof fromLocation.hash === 'string' ? fromLocation.hash : '';
  return `${pathname}${search}${hash}`;
}

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [selectedFactor, setSelectedFactor] = useState('');

  const { signIn, verifyMfaCode, mfaPending, authError, signOut, isAuthenticated, isAdmin, loading: authLoading, isConfigured } = useAuth();
  const { t } = useI18n();
  const { isDark, toggleTheme } = useTheme();
  const toast = useToast();
  const { success: toastSuccess, error: toastError } = toast;
  const pendingSignInToastRef = useRef('');
  const navigate = useNavigate();
  const location = useLocation();

  const from = resolveRedirectTarget(location.state?.from);

  useEffect(() => {
    if (!authLoading && isAdmin) {
      if (pendingSignInToastRef.current) {
        toastSuccess(pendingSignInToastRef.current);
        pendingSignInToastRef.current = '';
      }
      navigate(from, { replace: true });
    }
  }, [authLoading, isAdmin, navigate, from, toastSuccess]);

  useEffect(() => {
    if (!mfaPending || (selectedFactor && !(mfaPending.factors || []).some((f) => f.id === selectedFactor))) {
      setSelectedFactor('');
    }
  }, [mfaPending, selectedFactor]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});

    const validation = validate(loginSchema, { email, password });
    if (!validation.success) {
      setErrors(validation.errors);
      const firstError = Object.values(validation.errors)[0];
      toastError(firstError);
      return;
    }

    setSelectedFactor('');
    pendingSignInToastRef.current = 'Signed in.';
    setIsLoading(true);
    const result = await signIn(email, password);
    if (result.success) {
      if (result.mfaRequired) {
        // Password is right; the code step shows (mfaPending is set).
        pendingSignInToastRef.current = '';
        setSelectedFactor('');
        setCode('');
        setCodeError('');
      } else if (result.isAdmin === false) {
        pendingSignInToastRef.current = '';
      }
    } else {
      pendingSignInToastRef.current = '';
      toastError(result.error || 'Invalid credentials');
    }
    setIsLoading(false);
  };

  const handleCodeSubmit = async (e) => {
    e.preventDefault();
    const clean = code.trim();
    if (!/^\d{6}$/.test(clean)) {
      setCodeError(t('mfa.invalid'));
      return;
    }
    setCodeError('');
    pendingSignInToastRef.current = t('mfa.verified');
    setVerifying(true);
    const result = await verifyMfaCode(selectedFactor || mfaPending.factorId, clean);
    if (result.success) {
      if (result.isAdmin === false) {
        pendingSignInToastRef.current = '';
      }
    } else if (result.error === 'invalid_code') {
      pendingSignInToastRef.current = '';
      setCodeError(t('mfa.invalid'));
    } else {
      pendingSignInToastRef.current = '';
      setCodeError(t('mfa.wrong'));
    }
    setVerifying(false);
  };

  const handleDifferentAccount = async () => {
    // Local on purpose: this abandons a half-finished (AAL1, code still
    // owed) sign-in on this browser only. It must not revoke the
    // account's fully signed-in sessions on other devices.
    await signOut({ scope: 'local' });
    pendingSignInToastRef.current = '';
    setSelectedFactor('');
    setCode('');
    setCodeError('');
    setEmail('');
    setPassword('');
  };

  return (
    <div className="a-site min-h-screen flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="flex items-center justify-between mb-6">
          <Link to="/" className="a-mono hover:underline" style={{ color: 'var(--mute)' }}>
            ← Portfolio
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

        <SectionHeader num="AUTH" title="Admin Sign In" />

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

        {!authLoading && isAuthenticated && !isAdmin && !mfaPending && !authError && (
          <div
            className="mb-6 p-4 border text-sm"
            style={{ borderColor: 'var(--a-bad)', color: 'var(--ink)', background: 'var(--card)' }}
            role="alert"
          >
            This account is signed in, but it does not have admin access.
          </div>
        )}

        {!authLoading && authError && !mfaPending && (
          <div
            className="mb-6 p-4 border text-sm"
            style={{ borderColor: 'var(--a-warn)', color: 'var(--ink)', background: 'var(--card)' }}
            role="alert"
          >
            {authError}
          </div>
        )}

        <div className="a-panel">
          {mfaPending ? (
          <form onSubmit={handleCodeSubmit} className="space-y-5">
            <div>
              <p className="a-mono mb-2">{t('mfa.title')}</p>
              <p className="text-sm" style={{ color: 'var(--mute)' }}>{t('mfa.hint')}</p>
            </div>

            {(mfaPending.factors?.length || 0) > 1 && (
              <div>
                <label htmlFor="mfa-factor" className="a-label">{t('mfa.factorLabel')}</label>
                <select id="mfa-factor" value={selectedFactor || mfaPending.factorId} onChange={(e) => setSelectedFactor(e.target.value)}>
                  {mfaPending.factors.map((factor) => (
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
                onChange={(e) => setCode(normalizeTotpInput(e.target.value))}
                placeholder="123456"
                disabled={verifying || !isConfigured}
              />
              {codeError && (
                <p className="text-xs mt-1" style={{ color: 'var(--a-bad)' }}>{codeError}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={verifying || !isConfigured}
              className="a-btn a-btn-primary w-full"
            >
              {verifying ? 'Verifying…' : t('mfa.verify')}
            </button>

            <button
              type="button"
              onClick={handleDifferentAccount}
              className="a-btn a-btn-ghost w-full"
            >
              {t('mfa.differentAccount')}
            </button>
          </form>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="email" className="a-label">Email Address</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@example.com"
                disabled={isLoading || !isConfigured}
                autoComplete="email"
              />
              {errors.email && (
                <p className="text-xs mt-1" style={{ color: 'var(--a-bad)' }}>{errors.email}</p>
              )}
            </div>

            <div>
              <label htmlFor="password" className="a-label">Password</label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="!pr-11"
                  disabled={isLoading || !isConfigured}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 a-btn a-btn-ghost !p-1"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  <Icon name={showPassword ? 'EyeOff' : 'Eye'} size={16} />
                </button>
              </div>
              {errors.password && (
                <p className="text-xs mt-1" style={{ color: 'var(--a-bad)' }}>{errors.password}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isLoading || !isConfigured}
              className="a-btn a-btn-primary w-full"
            >
              {isLoading ? 'Signing in…' : 'Sign In'}
            </button>
          </form>
          )}

          <div className="mt-5 pt-4 border-t flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
            <Link to="/forgot-password" className="a-mono hover:underline" style={{ color: 'var(--acc)' }}>
              Forgot password?
            </Link>
            <span className="a-mono">Portfolio CMS</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
