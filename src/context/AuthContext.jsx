// src/context/AuthContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getSupabase, isSupabaseConfigured } from '../lib/supabase';
import { mfaStatus, needsMfaChallenge, verifyTotpCode } from '../lib/mfa';

const AuthContext = createContext();

async function userIsAdmin(currentUser) {
  if (!currentUser) return false;
  if (currentUser.app_metadata?.is_admin === true) return true;

  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', currentUser.id)
    .maybeSingle();

  if (error) return false;
  return Boolean(data?.user_id);
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  // { factorId } while a signed-in admin still owes the 6-digit TOTP code,
  // null otherwise. Accounts with no enrolled factor never see this.
  const [mfaPending, setMfaPending] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isConfigured] = useState(isSupabaseConfigured());
  const adminRequest = useRef(0);
  const verifiedUserRef = useRef({ id: null, isAdmin: false });

  const syncAdmin = useCallback((currentUser, { silent = false } = {}) => {
    const requestId = ++adminRequest.current;

    if (!currentUser) {
      verifiedUserRef.current = { id: null, isAdmin: false };
      setIsAdmin(false);
      setMfaPending(null);
      setLoading(false);
      return;
    }

    const alreadyVerifiedSameUser = verifiedUserRef.current.id === currentUser.id;
    if (!silent && !alreadyVerifiedSameUser) {
      setLoading(true);
    }

    userIsAdmin(currentUser).then(async (admin) => {
      if (requestId !== adminRequest.current) return;
      // Admin access needs AAL2 when a TOTP factor is enrolled. A session
      // that is still AAL1 with a verified factor has not finished signing
      // in yet, so it stays out of /admin until the code is verified.
      const { factor, currentLevel } = await mfaStatus(await getSupabase());
      if (requestId !== adminRequest.current) return;
      const pending = admin && needsMfaChallenge(factor, { currentLevel });
      verifiedUserRef.current = { id: currentUser.id, isAdmin: admin && !pending };
      setIsAdmin(admin && !pending);
      setMfaPending(pending ? { factorId: factor.id } : null);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    if (!isConfigured) {
      setLoading(false);
      return undefined;
    }

    // The client itself is a lazy chunk (public visitors never download
    // it); AuthProvider only mounts on login/admin routes, so loading it
    // here costs those pages one extra fetch and nothing else.
    let subscription = null;
    let cancelled = false;

    getSupabase().then(async (supabase) => {
      if (cancelled) return;
      const { data } = supabase.auth.onAuthStateChange((event, currentSession) => {
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        // Browser tab focus / token refresh re-emits SIGNED_IN or TOKEN_REFRESHED for
        // the same user; verify silently so AdminLayout never unmounts mid-edit.
        syncAdmin(currentSession?.user ?? null, {
          silent: event === 'TOKEN_REFRESHED' || verifiedUserRef.current.id === currentSession?.user?.id,
        });
      });
      subscription = data.subscription;
      try {
        const { data: { session: currentSession } } = await supabase.auth.getSession();
        if (cancelled) return;
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        syncAdmin(currentSession?.user ?? null);
      } catch {
        if (!cancelled) setLoading(false);
      }
    }).catch(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
      subscription?.unsubscribe();
    };
  }, [isConfigured, syncAdmin]);

  const signIn = useCallback(async (email, password) => {
    if (!isConfigured) {
      return { success: false, error: 'Supabase not configured' };
    }

    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        return { success: false, error: error.message };
      }

      // Password is right. If a TOTP factor is enrolled the session is only
      // AAL1 — admin access waits for the 6-digit code. No factor means the
      // password-only flow, unchanged.
      const { factor, currentLevel } = await mfaStatus(supabase);
      if (needsMfaChallenge(factor, { currentLevel })) {
        setMfaPending({ factorId: factor.id });
        return { success: true, user: data.user, mfaRequired: true, factorId: factor.id };
      }
      setMfaPending(null);
      return { success: true, user: data.user };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }, [isConfigured]);

  // Verify the 6-digit code after the password step. On success Supabase
  // promotes the session to AAL2 and the auth listener re-runs syncAdmin,
  // which then grants admin access.
  const verifyMfaCode = useCallback(async (factorId, code) => {
    if (!isConfigured) {
      return { success: false, error: 'Supabase not configured' };
    }
    const result = await verifyTotpCode(await getSupabase(), factorId, code);
    if (result.success) setMfaPending(null);
    return result;
  }, [isConfigured]);

  const signOut = useCallback(async () => {
    if (!isConfigured) {
      return { success: false, error: 'Supabase not configured' };
    }

    try {
      const supabase = await getSupabase();
      const { error } = await supabase.auth.signOut();

      if (error) {
        return { success: false, error: error.message };
      }

      setUser(null);
      setSession(null);
      setIsAdmin(false);
      setMfaPending(null);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }, [isConfigured]);

  const value = useMemo(() => ({
    user,
    session,
    loading,
    isConfigured,
    isAuthenticated: !!user,
    isAdmin,
    mfaPending,
    signIn,
    verifyMfaCode,
    signOut,
  }), [user, session, loading, isConfigured, isAdmin, mfaPending, signIn, verifyMfaCode, signOut]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
