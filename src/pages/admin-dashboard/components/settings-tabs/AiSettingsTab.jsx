import React, { useCallback, useEffect, useState } from 'react';
import { getSupabase } from 'lib/supabase';
import { rebuildAiIndex, fetchAiIndexStatus } from 'lib/ragAdmin.mjs'; import { runBackupExport } from 'lib/backupAdmin.mjs';
import { useToast } from 'context/ToastContext';

/**
 * AI chat index: rebuilds the RAG chunks from current projects, skills,
 * profile and timeline. Server-side (rag-reindex) so keys never reach the
 * browser; this tab only sends the admin session token. No Save button —
 * the button is the action.
 */
const AiSettingsTab = () => {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { ok, message }
  const [freshness, setFreshness] = useState(null); // { ok, stale, message }

  const getToken = useCallback(async () => {
    const supabase = await getSupabase();
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || '';
  }, []);

  const loadFreshness = useCallback(async () => {
    setFreshness(await fetchAiIndexStatus({ getToken }));
  }, [getToken]);

  useEffect(() => { loadFreshness(); }, [loadFreshness]);

  const [backingUp, setBackingUp] = useState(false);   const handleBackup = async () => {     if (backingUp) return;     setBackingUp(true);     try {       const result = await runBackupExport({ accessToken: await getToken() });       const message = `Backup exported: ${result.object} (${result.size_bytes} bytes).`;       setResult({ ok: true, message });       toast.success(message);     } catch (error) {       const message = error?.message || 'Backup export failed.';       setResult({ ok: false, message });       toast.error(message);     } finally { setBackingUp(false); }   };   const handleRebuild = async () => {
    if (busy) return;
    setBusy(true);
    setResult(null);
    const outcome = await rebuildAiIndex({ getToken });
    setResult(outcome);
    if (outcome.ok) toast.success(outcome.message);
    else toast.error(outcome.message);
    setBusy(false);
    if (outcome.ok) loadFreshness();
  };

  return (
    <div className="a-panel">
      <h3 style={{ marginTop: 0 }}>AI chat index</h3>
      <p>
        The “Ask about Moataz” chat answers from an index built from your projects,
        skills, profile and timeline. Rebuild it after editing content so the chat
        uses the latest version. It takes under a minute.
      </p>
      <p>
        The chat provider, model, keys and daily limit are configured in Netlify. This tab only rebuilds the content index.
      </p>
      <p role="status" style={{ color: freshness?.stale ? 'var(--a-warn, inherit)' : 'inherit' }}>
        {freshness ? freshness.message : 'Checking when the index was last rebuilt…'}
      </p>
      <button
        type="button"
        onClick={handleBackup} disabled={backingUp} aria-busy={backingUp}>{backingUp ? 'Exporting backup…' : 'Export backup now'}</button><button type="button" onClick={handleRebuild}
        disabled={busy}
        aria-busy={busy}
        className="a-btn a-btn-primary"
      >
        {busy ? 'Rebuilding…' : 'Rebuild AI index'}
      </button>
      {result && (
        <p role="status" style={{ color: result.ok ? 'var(--a-ok, inherit)' : 'var(--a-warn, inherit)' }}>
          {result.message}
        </p>
      )}
    </div>
  );
};

export default AiSettingsTab;
