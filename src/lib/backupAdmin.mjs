export async function runBackupExport({ accessToken, fetchImpl = fetch } = {}) {
  if (!accessToken) throw new Error('Missing admin session. Sign in again.');
  const response = await fetchImpl('/.netlify/functions/backup-export', {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}` },
  });
  let payload = {};
  try { payload = await response.json(); } catch { payload = {}; }
  if (!response.ok || payload.ok !== true) {
    throw new Error(payload.error || `Backup export failed (${response.status}).`);
  }
  return payload;
}
