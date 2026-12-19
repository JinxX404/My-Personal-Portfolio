// Admin "Rebuild AI index" call: POST rag-reindex with the signed-in
// admin's session Bearer token (AAL2 enforced server-side). Returns plain
// { ok, message } for display; never surfaces tokens or upstream bodies.
export async function rebuildAiIndex({ fetchImpl = fetch, getToken } = {}) {
  let token = '';
  try { token = (await getToken?.()) || ''; } catch { token = ''; }
  if (!token) return { ok: false, message: 'You are not signed in. Sign in again, then retry.' };
  let res;
  try {
    res = await fetchImpl('/.netlify/functions/rag-reindex', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(60_000) : undefined,
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return { ok: false, message: 'Rebuild request timed out. Check index status in a minute before retrying.' };
    }
    return { ok: false, message: 'Could not reach the server. Check your connection and retry.' };
  }
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (res.ok && body?.ok) {
    const chunks = Number(body.chunks) || 0;
    const en = Number(body.byLang?.en) || 0;
    const ar = Number(body.byLang?.ar) || 0;
    return { ok: true, chunks, message: `AI index rebuilt: ${chunks} chunks (${en} English, ${ar} Arabic).` };
  }
  const plain = {
    401: 'Your session expired. Sign in again, then retry.',
    403: 'This needs the authenticator code. Sign in again with your code, then retry.',
    409: 'A rebuild is already running. Wait a minute, then check again.',
    429: 'Rebuild limit reached for this hour. Try again later.',
    503: 'AI chat is not configured on the server yet (missing key).',
  }[res.status];
  return { ok: false, message: plain || body?.error || 'Rebuild failed. Try again in a minute.' };
}

// Index freshness for the admin AI Chat tab: GET rag-reindex with the
// same admin Bearer token (AAL2 enforced server-side). Plain result;
// stale = last rebuild over 7 days ago, or unknown/empty.
export const INDEX_STALE_MS = 7 * 24 * 60 * 60 * 1000;

export function indexFreshness({ chunks, lastRebuiltAt } = {}, now = Date.now()) {
  const at = lastRebuiltAt ? new Date(lastRebuiltAt) : null;
  const known = at && Number.isFinite(at.getTime());
  const stale = !known || now - at.getTime() > INDEX_STALE_MS;
  const count = Number(chunks) || 0;
  if (!known) {
    return { stale: true, lastRebuiltAt: null, chunks: count,
      message: `Last rebuilt: unknown (${count} chunks). Rebuild the index so the chat uses current content.` };
  }
  const when = at.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return { stale, lastRebuiltAt: at.toISOString(), chunks: count,
    message: stale
      ? `Last rebuilt ${when} (${count} chunks) — over 7 days ago. Rebuild so the chat uses current content.`
      : `Last rebuilt ${when} (${count} chunks).` };
}

export async function fetchAiIndexStatus({ fetchImpl = fetch, getToken, now = Date.now() } = {}) {
  let token = '';
  try { token = (await getToken?.()) || ''; } catch { token = ''; }
  if (!token) return { ok: false, ...indexFreshness({}, now), message: 'Sign in again to see when the AI index was last rebuilt.' };
  let res;
  try {
    res = await fetchImpl('/.netlify/functions/rag-reindex', {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15_000) : undefined,
    });
  } catch {
    return { ok: false, ...indexFreshness({}, now) };
  }
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (res.ok && body?.ok) return { ok: true, ...indexFreshness(body, now) };
  const plain = {
    401: 'Your session expired. Sign in again, then retry.',
    403: 'This needs the authenticator code. Sign in again with your code, then retry.',
  }[res.status];
  return { ok: false, ...indexFreshness({}, now), ...(plain ? { message: plain } : {}) };
}
