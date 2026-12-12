// The real supabase-js client. Only ever reached through getSupabase() in
// lib/supabase.js (a dynamic import), so the library — auth, realtime,
// storage, functions — stays out of the bundle a public visitor downloads.
// Public reads use plain REST fetch instead (lib/restRead.mjs).
import { createClient } from '@supabase/supabase-js';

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
    headers: {
      'x-application-name': 'portfolio-pro',
    },
  },
});
