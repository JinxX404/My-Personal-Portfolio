import React, { useState } from 'react';
import { getSupabase } from 'lib/supabase';
import { rebuildAiIndex } from 'lib/ragAdmin.mjs';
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

  const handleRebuild = async () => {
    if (busy) return;
    setBusy(true);
    setResult(null);
    const outcome = await rebuildAiIndex({
      getToken: async () => {
        const supabase = await getSupabase();
        const { data } = await supabase.auth.getSession();
        return data?.session?.access_token || '';
      },
    });
    setResult(outcome);
    if (outcome.ok) toast.success(outcome.message);
    else toast.error(outcome.message);
    setBusy(false);
  };

  return (
    <div className="a-panel">
      <h3 style={{ marginTop: 0 }}>AI chat index</h3>
      <p>
        The “Ask about Moataz” chat answers from an index built from your projects,
        skills, profile and timeline. Rebuild it after editing content so the chat
        uses the latest version. It takes under a minute.
      </p>
      <button
        type="button"
        onClick={handleRebuild}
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
