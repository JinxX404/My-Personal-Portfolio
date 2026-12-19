// src/context/AuthContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getSupabase, isSupabaseConfigured } from '../lib/supabase';
import { mfaStatus, needsMfaChallenge, verifyTotpCode } from '../lib/mfa';
import { createSyncDeduper, syncKeyFor, withDeadline } from '../lib/authSync.mjs';

const AuthContext = createContext();

export async function checkUserIsAdmin(currentUser, loadClient = getSupabase) {
  if (!currentUser) return { isAdmin: false, error: null };
  if (currentUser.app_metadata?.is_admin === true) return { isAdmin: true, error: null };

  const supabase = await loadClient();
  const { data, error } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', currentUser.id)
    .maybeSingle();

  if (error) {
    return {
      isAdmin: false,
      error: error.message || 'Could not verify admin access.',
    };
  }
  return { isAdmin: Boolean(data?.user_id), error: null };
}

async function userIsAdmin(currentUser) {
  return checkUserIsAdmin(currentUser, getSupabase);
}

export function resolveAdminSyncState({ adminCheck, status, keepVerifiedGrant, userId }) {
  // Admin access needs AAL2 when a TOTP factor is enrolled. A session
  // that is still AAL1 with a verified factor has not finished signing
  // in yet, so it stays out of /admin until the code is verified.
  const pending = needsMfaChallenge(status.factor, { currentLevel: status.currentLevel });
  const mfaPayload = pending
    ? {
        factorId: status.factor.id,
        factors: (status.factors?.length ? status.factors : [status.factor]).map((x) => ({
          id: x.id,
          friendly_name: x.friendly_name || '',
        })),
      }
    : null;

  if (adminCheck?.error) {
    if (keepVerifiedGrant && pending) {
      return {
        preserveGrant: false,
        verifiedUser: { id: userId, isAdmin: false },
        isAdmin: false,
        mfaPending: mfaPayload,
        authError: null,
      };
    }
    if (!keepVerifiedGrant) {
      return {
        preserveGrant: false,
        verifiedUser: { id: null, isAdmin: false },
        isAdmin: false,
        mfaPending: null,
        authError: 'Could not verify admin access for this session. Check your connection and try again.',
      };
    }
    return { preserveGrant: true };
  }

  if (!adminCheck?.isAdmin) {
    return {
      preserveGrant: false,
      verifiedUser: { id: userId, isAdmin: false },
      isAdmin: false,
      mfaPending: null,
      authError: null,
    };
  }

  if (pending) {
    return {
      preserveGrant: false,
      verifiedUser: { id: userId, isAdmin: false },
      isAdmin: false,
      mfaPending: mfaPayload,
      authError: null,
    };
  }

  if (status.error && !keepVerifiedGrant) {
    // Factor state unknown: do not grant on a guess (#129).
    return {
      preserveGrant: false,
      verifiedUser: { id: null, isAdmin: false },
      isAdmin: false,
      mfaPending: null,
      authError: 'Could not verify the MFA status of this session. Check your connection and sign in again.',
    };
  }

  return {
    preserveGrant: false,
    verifiedUser: { id: userId, isAdmin: true },
    isAdmin: true,
    mfaPending: null,
    authError: null,
  };
}

export async function performSignOut(supabase, scope = 'global') {
  const { error } = await supabase.auth
    .signOut({ scope: scope === 'global' ? 'global' : 'local' })
    .catch((err) => ({ error: err }));

  if (error) {
    if (scope === 'global') {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      return {
        success: true,
        warning: error?.message || 'Signed out locally; server session revocation failed.',
      };
    }
    return { success: false, error: error?.message || 'Could not sign out.' };
  }

  return { success: true };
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
  // Non-null when the session/MFA state could not be verified. Admin
  // access stays closed while this is set (#129, fail closed).
  const [authError, setAuthError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isConfigured] = useState(isSupabaseConfigured());
  const adminRequest = useRef(0);
  const verifiedUserRef = useRef({ id: null, isAdmin: false });
  // Mount fires syncAdmin twice for the same session (INITIAL_SESSION
  // listener + explicit getSession); dedupe to one verification.
  const syncDeduperRef = useRef(null);
  if (syncDeduperRef.current === null) syncDeduperRef.current = createSyncDeduper();
  const sessionRef = useRef(null);

  const clearLocalAuthState = useCallback(() => {
    adminRequest.current += 1;
    verifiedUserRef.current = { id: null, isAdmin: false };
    sessionRef.current = null;
    setUser(null);
    setSession(null);
    setIsAdmin(false);
    setMfaPending(null);
    setAuthError(null);
  }, []);

  const syncAdmin = useCallback((currentUser, { silent = false, session: currentSession = null } = {}) => {
    if (!currentUser) {
      adminRequest.current += 1;
      verifiedUserRef.current = { id: null, isAdmin: false };
      setIsAdmin(false);
      setMfaPending(null);
      setAuthError(null);
      setLoading(false);
      return Promise.resolve();
    }

    // Same session already being verified (mount double-fire): join
    // that check instead of repeating admin_users + listFactors. A new
    // access token (post-MFA AAL2, token refresh) has a different key
    // and always re-verifies.
    const dedupeKey = syncKeyFor(currentUser, currentSession);
    const joined = syncDeduperRef.current.join(dedupeKey);
    if (joined) return joined;

    const requestId = ++adminRequest.current;
    const alreadyVerifiedSameUser = verifiedUserRef.current.id === currentUser.id;
    if (!silent && !alreadyVerifiedSameUser) {
      setLoading(true);
    }
    // A session already verified at AAL2 (or with no factor) keeps its
    // grant if a silent re-check (token refresh) hits a transient error;
    // a first check that cannot verify MFA state fails closed.
    const keepVerifiedGrant = alreadyVerifiedSameUser && verifiedUserRef.current.isAdmin;

    const run = (async () => {
      try {
        // admin_users and MFA status are independent reads: run them in
        // parallel under one 8s deadline instead of sequentially under
        // two 30s per-fetch timeouts. Deadline expiry fails closed
        // below; a late result is discarded by the race, never granted.
        const [adminCheck, status] = await withDeadline(Promise.all([
          userIsAdmin(currentUser),
          getSupabase().then((supabase) => mfaStatus(supabase)),
        ]));
        if (requestId !== adminRequest.current) return;
        const outcome = resolveAdminSyncState({
          adminCheck,
          status,
          keepVerifiedGrant,
          userId: currentUser.id,
        });
        if (!outcome.preserveGrant) {
          verifiedUserRef.current = outcome.verifiedUser;
          setIsAdmin(outcome.isAdmin);
          setMfaPending(outcome.mfaPending);
          setAuthError(outcome.authError);
        }
        setLoading(false);
      } catch (error) {
        // e.g. the lazy supabase chunk failed to load, or the 8s
        // deadline expired: never leave RequireAuth on
        // "Checking session..." forever, and never grant on a guess
        // (#129). RequireAuth offers a retry from this state.
        if (requestId !== adminRequest.current) return;
        if (!keepVerifiedGrant) {
          verifiedUserRef.current = { id: null, isAdmin: false };
          setIsAdmin(false);
          setMfaPending(null);
          setAuthError(error?.code === 'auth_sync_timeout'
            ? 'Checking this session took too long. Check your connection and try again.'
            : 'Could not verify this session. Check your connection and sign in again.');
        }
        setLoading(false);
      }
    })();
    return syncDeduperRef.current.track(dedupeKey, run);
  }, []);

  // Retry from RequireAuth's fail-closed panel: re-verify the current
  // session from scratch (the previous check has settled by then, so
  // dedupe cannot join it). With no session in hand there is nothing
  // to re-check locally; a reload re-runs the mount path.
  const retryAuthCheck = useCallback(() => {
    const currentSession = sessionRef.current;
    if (!currentSession?.user) {
      window.location.reload();
      return;
    }
    setAuthError(null);
    syncAdmin(currentSession.user, { session: currentSession });
  }, [syncAdmin]);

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

    const clientPromise = getSupabase();
    // The lazy client chunk itself is under the same deadline: if it
    // cannot load, fail closed with a retryable error instead of an
    // indefinite spinner. If it arrives late, the listener below still
    // registers and its sync clears the error on success.
    withDeadline(clientPromise).catch(() => {
      if (cancelled || syncDeduperRef.current.busy || verifiedUserRef.current.isAdmin) return;
      setAuthError('Checking this session took too long. Check your connection and try again.');
      setLoading(false);
    });
    clientPromise.then(async (supabase) => {
      if (cancelled) return;
      const { data } = supabase.auth.onAuthStateChange((event, currentSession) => {
        sessionRef.current = currentSession;
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        // Browser tab focus / token refresh re-emits SIGNED_IN or TOKEN_REFRESHED for
        // the same user; verify silently so AdminLayout never unmounts mid-edit.
        syncAdmin(currentSession?.user ?? null, {
          silent: event === 'TOKEN_REFRESHED' || verifiedUserRef.current.id === currentSession?.user?.id,
          session: currentSession,
        });
      });
      subscription = data.subscription;
      try {
        const { data: { session: currentSession } } = await withDeadline(supabase.auth.getSession());
        if (cancelled) return;
        sessionRef.current = currentSession;
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        // Deduped against the INITIAL_SESSION sync for this session.
        syncAdmin(currentSession?.user ?? null, { session: currentSession });
      } catch {
        // getSession timed out/failed: if the listener's sync is
        // already running it owns the outcome (and its own deadline);
        // otherwise fail closed instead of spinning.
        if (!cancelled && !syncDeduperRef.current.busy && !verifiedUserRef.current.isAdmin) {
          setAuthError('Checking this session took too long. Check your connection and try again.');
          setLoading(false);
        }
      }
    }).catch(() => {
      if (!cancelled && !syncDeduperRef.current.busy && !verifiedUserRef.current.isAdmin) {
        setAuthError('Could not verify this session. Check your connection and sign in again.');
        setLoading(false);
      }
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
      const { factor, factors, currentLevel, error: mfaError } = await mfaStatus(supabase);
      if (needsMfaChallenge(factor, { currentLevel })) {
        setMfaPending({ factorId: factor.id, factors: (factors || [factor]).map((x) => ({ id: x.id, friendly_name: x.friendly_name || '' })) });
        return { success: true, user: data.user, mfaRequired: true, factorId: factor.id };
      }
      if (mfaError) {
        // Cannot tell whether a code is owed: fail closed and drop the
        // half-signed-in session instead of granting admin at AAL1 (#129).
        // Local on purpose: this is internal cleanup of a session that
        // never finished signing in, not a user sign-out -- it must not
        // revoke the owner's sessions on other devices.
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        return { success: false, error: 'Could not verify MFA status. Check your connection and try again.' };
      }
      if (data?.session) {
        sessionRef.current = data.session;
        setSession(data.session);
      }
      if (data?.user) {
        setUser(data.user);
        await syncAdmin(data.user, { silent: true, session: data.session ?? null });
      } else {
        setMfaPending(null);
      }
      return { success: true, user: data.user, isAdmin: verifiedUserRef.current.isAdmin };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }, [isConfigured, syncAdmin]);

  // Verify the 6-digit code after the password step. On success Supabase
  // promotes the session to AAL2; wait for syncAdmin to confirm admin access
  // before clearing mfaPending so /login never flashes a non-admin warning.
  const verifyMfaCode = useCallback(async (factorId, code) => {
    if (!isConfigured) {
      return { success: false, error: 'Supabase not configured' };
    }
    const supabase = await getSupabase();
    const result = await verifyTotpCode(supabase, factorId, code);
    if (!result.success) return result;
    const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
    const activeSession = data?.session || sessionRef.current;
    if (activeSession?.user) {
      sessionRef.current = activeSession;
      setSession(activeSession);
      setUser(activeSession.user);
      if (!(verifiedUserRef.current.id === activeSession.user.id && verifiedUserRef.current.isAdmin)) {
        await syncAdmin(activeSession.user, { silent: true, session: activeSession });
      }
    } else {
      setMfaPending(null);
    }
    return { ...result, isAdmin: verifiedUserRef.current.isAdmin };
  }, [isConfigured, syncAdmin]);

  // Global scope by default (fix5): a user-initiated sign-out revokes the
  // session on every device, so a stolen session elsewhere does not
  // survive it. Local scope remains available explicitly --
  // signOut('local') / signOut({ scope: 'local' }) -- for internal cleanup
  // and error-escape paths where revoking everywhere would be wrong.
  const signOut = useCallback(async (arg = 'global') => {
    const scope = typeof arg === 'string' ? arg : (arg?.scope || 'global');
    if (!isConfigured) {
      return { success: false, error: 'Supabase not configured' };
    }

    try {
      const supabase = await getSupabase();
      const result = await performSignOut(supabase, scope);
      if (!result.success) {
        return result;
      }

      clearLocalAuthState();
      return result;
    } catch (error) {
      if (scope === 'global') {
        clearLocalAuthState();
        return {
          success: true,
          warning: error?.message || 'Signed out locally; server session revocation failed.',
        };
      }
      return { success: false, error: error.message };
    }
  }, [isConfigured, clearLocalAuthState]);

  const value = useMemo(() => ({
    user,
    session,
    loading,
    isConfigured,
    isAuthenticated: !!user,
    isAdmin,
    mfaPending,
    authError,
    signIn,
    verifyMfaCode,
    signOut,
    retryAuthCheck,
  }), [user, session, loading, isConfigured, isAdmin, mfaPending, authError, signIn, verifyMfaCode, signOut, retryAuthCheck]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
