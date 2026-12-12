// src/lib/supabase.js
//
// Light entry point, safe to import from any public page: it does not pull
// supabase-js into the main bundle. Public table reads go over plain REST
// fetch (readRows); the real client loads on demand via getSupabase() for
// auth, writes, storage and admin work.
import { createRestReader, storedAccessToken } from './restRead.mjs';

const configuredUrl = import.meta.env.VITE_SUPABASE_URL;
const configuredKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!configuredUrl || !configuredKey) {
  console.error('Missing Supabase environment variables. Please check your .env file.');
}

// Helper function to check if Supabase is configured
export const isSupabaseConfigured = () => {
  return Boolean(configuredUrl && configuredKey &&
    configuredUrl !== 'https://dummy.supabase.co' &&
    !configuredKey.includes('dummy'));
};

let clientPromise = null;

/** The supabase-js client, downloaded the first time something needs it. */
export const getSupabase = () => {
  if (!clientPromise) {
    clientPromise = import('./supabaseClient.js').then((module) => module.supabase);
  }
  return clientPromise;
};

const reader = createRestReader({
  url: configuredUrl || 'https://dummy.supabase.co',
  anonKey: configuredKey || 'dummy-anon-key',
  fetchImpl: (...args) => fetch(...args),
  getStoredToken: () => storedAccessToken(
    typeof window === 'undefined' ? null : window.localStorage,
  ),
  // Only reached when a stored session token has expired: loading the real
  // client lets it refresh the session, then the read retries with the
  // fresh token. Visitors never take this path.
  refreshToken: async () => {
    const supabase = await getSupabase();
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || '';
  },
});

/**
 * Read table rows without supabase-js. Resolves to { data, error, count }
 * in the supabase-js shape. See lib/restRead.mjs for the RLS/token rules.
 */
export const readRows = (table, params, options) => reader.readRows(table, params, options);

// The first data fetch happens right after mount; warming the connection
// while React renders saves the DNS/TLS round trip on that fetch.
if (typeof document !== 'undefined' && isSupabaseConfigured()) {
  try {
    const preconnect = document.createElement('link');
    preconnect.rel = 'preconnect';
    preconnect.href = new URL(configuredUrl).origin;
    preconnect.crossOrigin = 'anonymous';
    document.head.appendChild(preconnect);
  } catch {
    // A malformed URL is reported by the reads themselves.
  }
}

// Helper function to handle Supabase errors
const handleSupabaseError = (error, context = '') => {
  console.error(`Supabase Error ${context}:`, error);
  return {
    success: false,
    error: error.message || 'An unexpected error occurred',
    details: error,
  };
};

// Helper function to format Supabase response
export const formatSupabaseResponse = (data, error) => {
  if (error) {
    return handleSupabaseError(error);
  }
  return {
    success: true,
    data,
  };
};
