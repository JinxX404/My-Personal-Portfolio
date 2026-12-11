// Stable CV link (issue #42): /cv redirects to the CV file the owner set in
// the dashboard (profile.cv_url, or the older resume_url). The target is
// resolved on every request, so replacing the file keeps /cv working with no
// code change. A 302 plus no-store keeps browsers and CDNs from caching a
// stale target after a replacement. Without a CV set, it answers 404.

function readEnv(name) {
  if (typeof Netlify === 'undefined' || typeof Netlify.env?.get !== 'function') {
    return '';
  }
  const value = Netlify.env.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** The CV URL from a portfolio_settings profile row, or '' when there is none. */
export function cvTargetFromProfile(profile) {
  const raw = profile?.cv_url || profile?.resume_url;
  const url = typeof raw === 'string' ? raw.trim() : '';
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

async function loadCvTarget() {
  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const anonKey = readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return '';
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/portfolio_settings?select=profile&limit=1`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
    });
    if (!response.ok) {
      console.error(`cv: Supabase HTTP ${response.status}`);
      return '';
    }
    const rows = await response.json();
    return cvTargetFromProfile(Array.isArray(rows) ? rows[0]?.profile : null);
  } catch (error) {
    console.error(`cv: ${error instanceof Error ? error.message : 'request failed'}`);
    return '';
  }
}

export default async () => {
  const target = await loadCvTarget();
  if (!target) {
    return new Response('CV not available', { status: 404, headers: { 'content-type': 'text/plain' } });
  }
  return new Response(null, {
    status: 302,
    headers: { Location: target, 'Cache-Control': 'no-store' },
  });
};
