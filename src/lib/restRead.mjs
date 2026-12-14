// Public table reads over plain fetch to the Supabase REST (PostgREST)
// endpoint, so a visitor's browser never downloads supabase-js (auth,
// realtime, storage, functions) just to read projects/settings/skills.
// Writes and auth still go through the real client, loaded on demand by
// getSupabase() in lib/supabase.js.
//
// Row-level security sees exactly what it saw before: the anon key, plus the
// signed-in user's access token when a session is stored in the browser
// (the owner browsing the public site, and every admin read, keep seeing
// drafts). If that stored token has expired, the read retries once with a
// refreshed token from the real client; if the session is dead and cannot
// be refreshed, it degrades to the public (anon) view instead of erroring
// every public read in that browser.

const TOKEN_KEY_PATTERN = /^sb-.+-auth-token$/;

/** Access token from a stored supabase-js session value, or ''. */
export function accessTokenFromStoredSession(raw) {
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    // supabase-js v2 stores the session object itself; older shapes nested
    // it under currentSession. Accept both.
    const session = parsed?.access_token ? parsed : parsed?.currentSession;
    return typeof session?.access_token === 'string' ? session.access_token : '';
  } catch {
    return '';
  }
}

/**
 * The stored session's access token, or '' for a visitor. `storage` is
 * anything with length/key/getItem (localStorage in the browser).
 */
export function storedAccessToken(storage) {
  if (!storage) return '';
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && TOKEN_KEY_PATTERN.test(key)) {
        const token = accessTokenFromStoredSession(storage.getItem(key));
        if (token) return token;
      }
    }
  } catch {
    // Storage blocked: read as a visitor.
  }
  return '';
}

/** Total row count from a PostgREST Content-Range header ("0-9/42"). */
export function contentRangeTotal(header) {
  const match = /\/(\d+)\s*$/.exec(header || '');
  return match ? Number(match[1]) : null;
}

function errorFromBody(status, body) {
  if (body && typeof body === 'object' && (body.message || body.code)) {
    return {
      message: body.message || `Request failed (${status})`,
      code: body.code || '',
      details: body.details || '',
      hint: body.hint || '',
    };
  }
  return { message: `Request failed (${status})`, code: '', details: '', hint: '' };
}

/**
 * Build a reader bound to one project. Dependencies are injected so the
 * behaviour is unit-testable without a network or a browser:
 * - fetchImpl: fetch-compatible function
 * - getStoredToken: () => access token string or ''
 * - refreshToken: async () => fresh access token or '' (loads the real
 *   supabase client; only called after a 401 with a stored token)
 */
export function createRestReader({ url, anonKey, fetchImpl, getStoredToken, refreshToken, timeoutMs = 15000, retries = 2, retryDelayMs = 800, sleep = (ms) => new Promise((res) => setTimeout(res, ms)) }) {
  const base = String(url || '').replace(/\/+$/, '');

  async function request(table, params, { count = false, range = null } = {}, token) {
    const query = new URLSearchParams(params).toString();
    const headers = {
      apikey: anonKey,
      Authorization: `Bearer ${token || anonKey}`,
      Accept: 'application/json',
      // Same tag the supabase client sends, so logs keep telling them apart
      // only by endpoint, not by app name.
      'x-application-name': 'portfolio-pro',
    };
    if (count) headers.Prefer = 'count=exact';
    if (range) headers.Range = `${range.from}-${range.to}`;
    // A captive-portal connection must fail, not hang the page forever.
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
    const response = await fetchImpl(`${base}/rest/v1/${table}?${query}`, { headers, signal });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (!response.ok) {
      return { data: null, error: errorFromBody(response.status, body), status: response.status, count: null };
    }
    return {
      data: Array.isArray(body) ? body : [],
      error: null,
      status: response.status,
      count: count ? contentRangeTotal(response.headers?.get?.('content-range')) : null,
    };
  }

  /**
   * Read rows: readRows('projects', { select: '*', order: 'created_at.desc' })
   * resolves to the supabase-js shape { data, error, count } and never
   * throws for an HTTP error (network failures still throw, as before).
   */
  async function readRows(table, params = {}, options = {}) {
    const token = getStoredToken ? getStoredToken() : '';
    // Transient failures (timeout/network/5xx — e.g. a cold Supabase or a
    // slow connection) retry silently with backoff; visitors must never
    // see a raw "signal timed out" error screen for a hiccup.
    let result;
    for (let attempt = 0; ; attempt += 1) {
      try {
        result = await request(table, params, options, token);
      } catch (err) {
        if (attempt >= retries) throw err;
        await sleep(retryDelayMs * 2 ** attempt);
        continue;
      }
      if (result.status < 500 || attempt >= retries) break;
      await sleep(retryDelayMs * 2 ** attempt);
    }
    if (result.status === 401 && token) {
      const fresh = refreshToken ? await refreshToken().catch(() => '') : '';
      if (fresh && fresh !== token) {
        result = await request(table, params, options, fresh);
      }
      if (result.status === 401) {
        // Dead stored session: fall back to the public view rather than
        // failing the read. Admin still requires a real sign-in.
        result = await request(table, params, options, '');
      }
    }
    const { status, ...rest } = result;
    return rest;
  }

  return { readRows };
}
