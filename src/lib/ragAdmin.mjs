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
    });
  } catch {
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
