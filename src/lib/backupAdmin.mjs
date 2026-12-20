// Admin "Export backup now" helper: POST backup-export with the signed-in
// admin's session Bearer token (AAL2 enforced server-side).
export async function runBackupExport({ accessToken, fetchImpl = fetch } = {}) {
  if (!accessToken) throw new Error('Missing admin session. Sign in again.');
  let response;
  try {
    response = await fetchImpl('/.netlify/functions/backup-export', {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(25_000)
        : undefined,
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error('Backup export timed out. Check Storage before retrying.');
    }
    throw new Error('Could not reach the server. Check your connection and retry.');
  }
  let payload = {};
  try { payload = await response.json(); } catch { payload = {}; }
  if (!response.ok || payload.ok !== true) {
    if ((response.status === 403 || response.status === 429) && payload.error) {
      throw new Error(payload.error);
    }
    const plain = {
      401: 'Your session expired. Sign in again, then retry.',
      403: 'This needs the authenticator code. Sign in again with your code, then retry.',
      409: 'A backup export is already running. Wait a moment and retry.',
      429: 'Backup export limit reached for this hour. Try again later.',
      503: 'Backup export is not configured on the server yet.',
      504: 'Backup export timed out on the server. Try again shortly.',
    }[response.status];
    throw new Error(plain || payload.error || `Backup export failed (${response.status}).`);
  }
  return payload;
}
