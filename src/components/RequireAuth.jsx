import React from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from 'context/AuthContext';
import 'styles/admin-d.css';

/**
 * Protects admin routes. A signed-in user must also be an admin
 * (admin_users row or app_metadata.is_admin). Missing Supabase config
 * only bypasses this gate during local development.
 */
const RequireAuth = ({ children }) => {
  const { isAuthenticated, isAdmin, loading, isConfigured, signOut, mfaPending, authError, retryAuthCheck } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="a-site min-h-screen flex items-center justify-center p-6" role="status" aria-label="Checking session">
        <div className="a-panel max-w-sm w-full text-center">
          <p className="a-mono mb-2">ADMIN</p>
          <p className="a-cond text-xl">Checking session…</p>
        </div>
      </div>
    );
  }

  if (!isConfigured) {
    if (import.meta.env.PROD) {
      return (
        <div className="a-site min-h-screen flex items-center justify-center p-6">
          <div className="a-panel max-w-md w-full text-center" role="alert">
            <p className="a-mono mb-2" style={{ color: 'var(--a-bad)' }}>UNAVAILABLE</p>
            <h1 className="a-cond text-2xl mb-2">Admin is unavailable</h1>
            <p className="text-sm mb-6">
              Authentication is not configured for this deployment, so admin pages stay closed.
            </p>
            <Link to="/" className="a-btn a-btn-primary">Back to site</Link>
          </div>
        </div>
      );
    }

    return (
      <div className="a-site">
        <div
          className="px-6 py-3 border-b text-xs a-mono text-center"
          style={{ borderColor: 'var(--a-warn)', color: 'var(--a-warn)', background: 'var(--card)' }}
          role="status"
        >
          DEV MODE: SUPABASE AUTH BYPASSED LOCALLY (SET VITE_SUPABASE_URL &amp; VITE_SUPABASE_ANON_KEY TO ENABLE)
        </div>
        {children}
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!isAdmin && (mfaPending || authError)) {
    return (
      <div className="a-site min-h-screen flex items-center justify-center p-6">
        <div className="a-panel max-w-md w-full text-center" role="alert">
          <p className="a-mono mb-2" style={{ color: 'var(--a-warn)' }}>{mfaPending ? 'MFA CODE NEEDED' : 'SESSION CHECK FAILED'}</p>
          <h1 className="a-cond text-2xl mb-2">{mfaPending ? 'One more step' : 'Could not verify this session'}</h1>
          <p className="text-sm mb-6">
            {mfaPending
              ? 'This account is signed in with its password, but the 6-digit authenticator code is still owed before admin access.'
              : authError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {!mfaPending && (
              <button type="button" onClick={retryAuthCheck} className="a-btn a-btn-primary">
                Try again
              </button>
            )}
            <Link to="/login" className={mfaPending ? 'a-btn a-btn-primary' : 'a-btn a-btn-secondary'}>
              {mfaPending ? 'Enter code' : 'Back to sign in'}
            </Link>
            {/* Error-escape, local on purpose: this session is unverified
                or still owes its MFA code (AAL1), so leaving it must not
                revoke the owner's fully signed-in sessions elsewhere. */}
            <button type="button" onClick={() => signOut({ scope: 'local' })} className="a-btn a-btn-secondary">
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="a-site min-h-screen flex items-center justify-center p-6">
        <div className="a-panel max-w-md w-full text-center" role="alert">
          <p className="a-mono mb-2" style={{ color: 'var(--a-bad)' }}>FORBIDDEN</p>
          <h1 className="a-cond text-2xl mb-2">Admin access only</h1>
          <p className="text-sm mb-6">
            This account is signed in, but it is not on the admin allowlist.
          </p>
          <div className="flex items-center justify-center gap-3">
            <Link to="/" className="a-btn a-btn-secondary">Back to site</Link>
            {/* Fully signed-in account, user-initiated sign-out: global,
                revoking this account's sessions on every device. */}
            <button type="button" onClick={() => signOut({ scope: 'global' })} className="a-btn a-btn-primary">
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return children;
};

export default RequireAuth;
