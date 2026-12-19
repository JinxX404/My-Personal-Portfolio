// Daily read against Supabase so the free-tier project is not paused for inactivity.
// The schedule lives on this function (export const config below).
// Failures also email the owner through the existing Resend alert
// configuration when it is set (#141) — console.error alone meant a
// paused project was only noticed when the site broke.
import { sendOpsAlert } from '../lib/contactAlert.mjs';

const SETTINGS_PATH = '/rest/v1/portfolio_settings?select=id&order=updated_at.desc&limit=1';

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') {
    return '';
  }

  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...SECURITY_HEADERS,
    },
  });
}

export function createKeepaliveHandler({
  fetchImpl = fetch,
  env = readEnv,
  alert = (failure) => sendOpsAlert({
    subject: `Supabase keepalive failed: ${failure}`,
    text: `The daily Supabase keepalive failed (${failure}). `
      + 'If this repeats, the free-tier project may pause for inactivity. '
      + 'Check the Netlify function logs for supabase-keepalive.',
  }, env),
} = {}) {
  return async () => {
  const fail = async (failure, body, status) => {
    await alert(failure).catch(() => {});
    return json(body, status);
  };
  const supabaseUrl = (env('VITE_SUPABASE_URL') || env('SUPABASE_URL')).replace(/\/+$/, '');
  const anonKey = env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');

  if (!supabaseUrl || !anonKey) {
    console.error(
      'Supabase keepalive failed: missing Supabase URL or anon key. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY for the Functions scope, or SUPABASE_URL and SUPABASE_ANON_KEY.'
    );
    return fail('missing Supabase env vars', { ok: false, error: 'missing_supabase_env' }, 500);
  }

  let response;
  try {
    response = await fetchImpl(`${supabaseUrl}${SETTINGS_PATH}`, {
      method: 'GET',
      signal: AbortSignal.timeout(8500),
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        Accept: 'application/json',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'request_failed';
    console.error(`Supabase keepalive failed: network error (${message})`);
    return fail(`network error (${message})`, { ok: false, error: 'network_error' }, 500);
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
    console.error(`Supabase keepalive failed: HTTP ${response.status}${detail ? ` ${detail}` : ''}`);
    return fail(`HTTP ${response.status}`, { ok: false, status: response.status }, 502);
  }

  const rows = await response.json().catch(() => null);
  if (!Array.isArray(rows) || rows.length === 0) {
    console.error('Supabase keepalive failed: settings row missing');
    return fail('settings row missing', { ok: false, error: 'settings_missing' }, 502);
  }
  console.log(`Supabase keepalive succeeded: HTTP ${response.status}`);
  return json({ ok: true, status: response.status }, 200);
  };
}

export default createKeepaliveHandler();

export const config = {
  schedule: '@daily',
};
