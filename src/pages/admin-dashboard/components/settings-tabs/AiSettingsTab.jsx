import React, { useCallback, useEffect, useState } from 'react';
import { getSupabase } from 'lib/supabase';
import { rebuildAiIndex, fetchAiIndexStatus } from 'lib/ragAdmin.mjs';
import { runBackupExport } from 'lib/backupAdmin.mjs';
import { useToast } from 'context/ToastContext';

/**
 * AI chat index: rebuilds the RAG chunks from current projects, skills,
 * profile and timeline. Server-side (rag-reindex) so keys never reach the
 * browser; this tab only sends the admin session token. Also provides the
 * AAL2-gated manual backup export trigger.
 */
const AiSettingsTab = () => {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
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

  const handleBackup = async () => {
    if (backingUp) return;
    setBackingUp(true);
    setResult(null);
    try {
      const exported = await runBackupExport({ accessToken: await getToken() });
      const message = `Backup exported: ${exported.object} (${exported.size_bytes} bytes).`;
      setResult({ ok: true, message });
      toast.success(message);
    } catch (error) {
      const message = error?.message || 'Backup export failed.';
      setResult({ ok: false, message });
      toast.error(message);
    } finally {
      setBackingUp(false);
    }
  };

  const handleRebuild = async () => {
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
        The "Ask about Moataz" chat answers from an index built from your projects,
        skills, profile and timeline. Rebuild it after editing content so the chat
        uses the latest version. It takes under a minute.
      </p>
      <p>
        The chat provider, model, keys and daily limit are configured in Netlify. This tab only rebuilds the content index.
      </p>
      <p role="status" style={{ color: freshness?.stale ? 'var(--a-warn, inherit)' : 'inherit' }}>
        {freshness ? freshness.message : 'Checking when the index was last rebuilt...'}
      </p>
      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={handleRebuild}
          disabled={busy}
          aria-busy={busy}
          className="a-btn a-btn-primary"
        >
          {busy ? 'Rebuilding...' : 'Rebuild AI index'}
        </button>
        <button
          type="button"
          onClick={handleBackup}
          disabled={backingUp}
          aria-busy={backingUp}
          className="a-btn"
        >
          {backingUp ? 'Exporting backup...' : 'Export backup now'}
        </button>
      </div>
      {result && (
        <p role="status" style={{ color: result.ok ? 'var(--a-ok, inherit)' : 'var(--a-warn, inherit)' }}>
          {result.message}
        </p>
      )}
    </div>
  );
};

export default AiSettingsTab;
