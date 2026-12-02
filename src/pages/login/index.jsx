// src/pages/login/index.jsx
import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from 'context/AuthContext';
import { useToast } from 'context/ToastContext';
import { loginSchema, validate } from 'lib/validation';

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});

  const { signIn, isAuthenticated, isAdmin, loading: authLoading, isConfigured } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  // Redirect if already authenticated
  const from = location.state?.from?.pathname || '/admin-dashboard';
  
  useEffect(() => {
    if (!authLoading && isAdmin) {
      navigate(from, { replace: true });
    }
  }, [authLoading, isAdmin, navigate, from]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    
    // Validate with Zod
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
    <div className="admin-shell min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6">
          <h1 className="text-xl">Sign in</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--adm-mute)' }}>Portfolio admin</p>
        </div>

        {/* Not Configured Warning */}
        {!isConfigured && (
          <div className="bg-warning-50 border border-warning-200 rounded-lg p-4 mb-6 dark:bg-warning-900/40 dark:border-warning-800">
            <div>
                <h3 className="font-semibold text-warning-800 text-sm dark:text-warning">Supabase is not configured</h3>
                <p className="text-warning-700 text-xs mt-1 dark:text-warning">
                  Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.
                </p>
            </div>
          </div>
        )}

        {!authLoading && isAuthenticated && !isAdmin && (
          <div className="bg-error/10 border border-error/30 rounded-lg p-4 mb-6" role="alert">
            <p className="text-sm text-text-primary">
              This account is signed in, but it does not have admin access.
            </p>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="grid gap-4">
            <label className="grid gap-1 text-sm" htmlFor="email">
              Email
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="admin-field"
                disabled={isLoading || !isConfigured}
                autoComplete="email"
              />
            </label>
            <label className="grid gap-1 text-sm" htmlFor="password">
              Password
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="admin-field"
                disabled={isLoading || !isConfigured}
                autoComplete="current-password"
              />
            </label>
            <button type="button" className="text-sm text-left" onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? 'Hide password' : 'Show password'}
            </button>
            <button type="submit" className="admin-btn" disabled={isLoading || !isConfigured}>
              {isLoading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
          <p className="mt-4 text-sm">
            <Link to="/forgot-password">Forgot password</Link>
          </p>
          <p className="mt-2 text-sm">
            <Link to="/">Back to the site</Link>
          </p>
      </div>
    </div>
  );
};

export default Login;
