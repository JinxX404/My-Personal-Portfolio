// The real supabase-js client. Only ever reached through getSupabase() in
// lib/supabase.js (a dynamic import), so the library — auth, realtime,
// storage, functions — stays out of the bundle a public visitor downloads.
// Public reads use plain REST fetch instead (lib/restRead.mjs).
import { createClient } from '@supabase/supabase-js';
import { createTimeoutFetch } from './fetchTimeout.mjs';

const configuredUrl = import.meta.env.VITE_SUPABASE_URL;
const configuredKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// createClient throws without a URL. Keep a non-routable placeholder so the
// site can render, and treat it as "not configured" in lib/supabase.js.
const supabaseUrl = configuredUrl || 'https://dummy.supabase.co';
const supabaseAnonKey = configuredKey || 'dummy-anon-key';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
  db: {
    schema: 'public',
  },
  global: {
    // Every auth/REST/storage call gets a deadline (#141): 30s, or
    // 120s for storage uploads. See lib/fetchTimeout.mjs.
    fetch: createTimeoutFetch((...args) => fetch(...args)),
    headers: {
      'x-application-name': 'portfolio-pro',
    },
  },
});
