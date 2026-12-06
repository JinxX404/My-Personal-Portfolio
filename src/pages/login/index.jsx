import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import 'styles/admin-d.css';
import Icon from 'components/AppIcon';
import { useAuth } from 'context/AuthContext';
import { useTheme } from 'context/ThemeContext';
import { useToast } from 'context/ToastContext';
import { loginSchema, validate } from 'lib/validation';
import { SectionHeader } from 'components/admin/AdminPrimitives';

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});

  const { signIn, isAuthenticated, isAdmin, loading: authLoading, isConfigured } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from?.pathname || '/admin';

  useEffect(() => {
    if (!authLoading && isAdmin) {
      navigate(from, { replace: true });
    }
  }, [authLoading, isAdmin, navigate, from]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});

    const validation = validate(loginSchema, { email, password });
    if (!validation.success) {
      setErrors(validation.errors);
      const firstError = Object.values(validation.errors)[0];
      toast.error(firstError);
      return;
    }

    setIsLoading(true);
    const result = await signIn(email, password);
    if (result.success) {
      toast.success('Signed in.');
      navigate(from, { replace: true });
    } else {
      toast.error(result.error || 'Invalid credentials');
    }
    setIsLoading(false);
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

        {!authLoading && isAuthenticated && !isAdmin && (
          <div
            className="mb-6 p-4 border text-sm"
            style={{ borderColor: 'var(--a-bad)', color: 'var(--ink)', background: 'var(--card)' }}
            role="alert"
          >
            This account is signed in, but it does not have admin access.
          </div>
        )}

        <div className="a-panel">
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
                  tabIndex={-1}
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

          <div className="mt-5 pt-4 border-t flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
            <Link to="/forgot-password" className="a-mono hover:underline" style={{ color: 'var(--acc)' }}>
              Forgot password?
            </Link>
            <span className="a-mono">CMS / STYLE D</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
