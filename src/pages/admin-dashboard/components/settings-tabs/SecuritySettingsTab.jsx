import React, { useCallback, useEffect, useState } from 'react';
import { getSupabase } from 'lib/supabase';
import {
  enrollmentState,
  enrollTotp,
  listTotpFactors,
  normalizeTotpInput,
  qrCodeSrc,
  unenrollTotp,
  verifyTotpCode,
} from 'lib/mfa.mjs';
import { useI18n } from 'i18n/I18nContext';
import { useToast } from 'context/ToastContext';
import { ConfirmSheet, StatusMark } from 'components/admin/AdminPrimitives';

export function nextTotpFriendlyName(factors) {
  const taken = new Set(
    (Array.isArray(factors) ? factors : [])
      .map((factor) => String(factor?.friendly_name || '').trim().toLowerCase())
      .filter(Boolean),
  );
  if (!taken.has('authenticator app')) return 'Authenticator app';
  for (let n = 2; ; n += 1) {
    const candidate = `Authenticator app ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export function formatMfaError(fallback, detail) {
  const clean = typeof detail === 'string' ? detail.trim() : '';
  if (!clean || clean === fallback) return fallback;
  return `${fallback} (${clean})`;
}

/**
 * Two-step verification (TOTP) enrollment for the signed-in admin (#80).
 * The login page already asks for the code when a verified factor exists;
 * this tab is where that factor is created, confirmed, and removed.
 * Nothing here is saved through Settings — every action talks straight to
 * Supabase Auth, so the tab has no Save button.
 */
const SecuritySettingsTab = () => {
  const { t, formatDate } = useI18n();
  const toast = useToast();

  const [factors, setFactors] = useState(null); // null = not read yet
  const [loadError, setLoadError] = useState('');
  const [enrollment, setEnrollment] = useState(null); // { factorId, qrCode, secret }
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [busy, setBusy] = useState(''); // '', 'enroll', 'verify', 'discard', 'remove'
  const [confirmRemove, setConfirmRemove] = useState(null); // verified factor to remove

  const load = useCallback(async () => {
    const result = await listTotpFactors(await getSupabase());
    if (result.success) {
      setFactors(result.factors);
      setLoadError('');
    } else {
      setFactors([]);
      setLoadError(result.error || t('mfa.enroll.loadFailed'));
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const state = enrollmentState(factors || []);
  const verifiedFactors = (factors || []).filter((factor) => factor.status === 'verified');
  const unverifiedFactors = (factors || []).filter((factor) => factor.status !== 'verified');

  // Start (or restart) setup. An unverified factor left over from an earlier
  // attempt cannot be resumed — Supabase will not show its QR code again,
  // and its friendly name would block a new enrollment — so it is discarded
  // first. It never protected sign-in, so discarding it changes nothing.
  const handleStart = async () => {
    setBusy('enroll');
    try {
      for (const stale of unverifiedFactors) {
        const discarded = await unenrollTotp(await getSupabase(), stale.id);
        if (!discarded.success) {
          toast.error(formatMfaError(t('mfa.enroll.failed'), discarded.error));
          await load();
          return;
        }
      }
      const friendlyName = nextTotpFriendlyName(factors || []);
      const result = await enrollTotp(await getSupabase(), friendlyName);
      if (!result.success) {
        toast.error(formatMfaError(t('mfa.enroll.failed'), result.error));
        await load();
        return;
      }
      setEnrollment(result);
      setCode('');
      setCodeError('');
    } catch (err) {
      toast.error(formatMfaError(t('mfa.enroll.failed'), err?.message));
      await load();
    } finally {
      setBusy('');
    }
  };

  const handleVerify = async (event) => {
    event.preventDefault();
    const clean = code.trim();
    if (!/^\d{6}$/.test(clean)) {
      setCodeError(t('mfa.invalid'));
      return;
    }
    setCodeError('');
    setBusy('verify');
    try {
      const result = await verifyTotpCode(await getSupabase(), enrollment.factorId, clean);
      if (result.success) {
        setEnrollment(null);
        setCode('');
        toast.success(t('mfa.enroll.done'), 8000);
        await load();
      } else if (result.error === 'invalid_code') {
        setCodeError(t('mfa.invalid'));
      } else {
        setCodeError(formatMfaError(t('mfa.wrong'), result.error));
      }
    } catch (err) {
      setCodeError(formatMfaError(t('mfa.wrong'), err?.message));
    } finally {
      setBusy('');
    }
  };

  // Abandon the setup on screen: remove the unverified factor so no
  // half-finished enrollment is left behind.
  const handleCancel = async () => {
    setBusy('discard');
    try {
      const result = await unenrollTotp(await getSupabase(), enrollment.factorId);
      if (!result.success) {
        toast.error(formatMfaError(t('mfa.enroll.failed'), result.error));
      }
      setEnrollment(null);
      setCode('');
      setCodeError('');
      await load();
    } catch (err) {
      toast.error(formatMfaError(t('mfa.enroll.failed'), err?.message));
      setEnrollment(null);
      setCode('');
      setCodeError('');
      await load();
    } finally {
      setBusy('');
    }
  };

  const handleDiscardUnfinished = async () => {
    setBusy('discard');
    try {
      for (const stale of unverifiedFactors) {
        const result = await unenrollTotp(await getSupabase(), stale.id);
        if (!result.success) {
          toast.error(formatMfaError(t('mfa.enroll.failed'), result.error));
          await load();
          return;
        }
      }
      toast.success(t('mfa.enroll.discarded'));
      await load();
    } catch (err) {
      toast.error(formatMfaError(t('mfa.enroll.failed'), err?.message));
      await load();
    } finally {
      setBusy('');
    }
  };

  const handleRemove = async () => {
    if (!confirmRemove) return;
    setBusy('remove');
    try {
      const result = await unenrollTotp(await getSupabase(), confirmRemove.id);
      if (result.success) {
        toast.success(t('mfa.enroll.removed'));
      } else {
        toast.error(formatMfaError(t('mfa.enroll.failed'), result.error));
      }
      setConfirmRemove(null);
      await load();
    } catch (err) {
      toast.error(formatMfaError(t('mfa.enroll.failed'), err?.message));
      setConfirmRemove(null);
      await load();
    } finally {
      setBusy('');
    }
  };

  const handleCopySecret = async () => {
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      toast.success(t('mfa.enroll.copied'));
    } catch {
      toast.error(t('mfa.enroll.copyFailed'));
    }
  };

  return (
    <div className="a-panel">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <h2 className="a-cond text-lg">{t('mfa.enroll.heading')}</h2>
        <span className="a-mono">ADMIN SIGN-IN</span>
      </div>

      <p className="text-sm leading-relaxed max-w-2xl" style={{ color: 'var(--mute)' }}>
        {t('mfa.enroll.intro')}
      </p>

      {factors === null ? (
        <p className="a-mono mt-6">{t('mfa.enroll.loading')}</p>
      ) : loadError ? (
        <div className="mt-6">
          <p className="text-sm" style={{ color: 'var(--a-bad)' }} role="alert">
            {formatMfaError(t('mfa.enroll.loadFailed'), loadError)}
          </p>
          <button type="button" onClick={load} className="a-btn a-btn-secondary mt-4">
            {t('loadError.retry')}
          </button>
        </div>
      ) : enrollment ? (
        <form onSubmit={handleVerify} className="mt-6 space-y-6 max-w-2xl">
          <p className="text-sm leading-relaxed">{t('mfa.enroll.scanHint')}</p>

          <div className="flex flex-wrap gap-6 items-start">
            {/* White backing in both themes, or the QR code will not scan. */}
            <div className="p-3" style={{ background: '#ffffff', border: '1px solid var(--line)' }}>
              <img
                src={qrCodeSrc(enrollment.qrCode)}
                alt={t('mfa.enroll.qrAlt')}
                width={192}
                height={192}
                style={{ display: 'block' }}
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="a-label">{t('mfa.enroll.secretLabel')}</p>
              <p
                dir="ltr"
                className="text-sm break-all select-all"
                style={{ fontFamily: "'JetBrains Mono', monospace" }}
              >
                {enrollment.secret}
              </p>
              <button
                type="button"
                onClick={handleCopySecret}
                className="a-btn a-btn-secondary mt-3"
              >
                {t('mfa.enroll.copySecret')}
              </button>
            </div>
          </div>

          <div className="max-w-xs">
            <label htmlFor="mfa-enroll-code" className="a-label">{t('mfa.codeLabel')}</label>
            <input
              id="mfa-enroll-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(normalizeTotpInput(event.target.value))}
              placeholder="123456"
              disabled={busy !== ''}
            />
            {codeError && (
              <p className="text-xs mt-1" style={{ color: 'var(--a-bad)' }}>{codeError}</p>
            )}
          </div>

          <p className="text-xs" style={{ color: 'var(--mute)' }}>
            {t('mfa.enroll.otherSessions')}
          </p>

          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy !== ''} className="a-btn a-btn-primary">
              {busy === 'verify' ? '…' : t('mfa.verify')}
            </button>
            <button
              type="button"
              onClick={handleCancel}
              disabled={busy !== ''}
              className="a-btn a-btn-secondary"
            >
              {t('mfa.enroll.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-6 space-y-6">
          {state === 'verified' && (
            <>
              <StatusMark tone="live" label={t('mfa.enroll.statusOn')} />
              <div className="a-list max-w-2xl">
                {verifiedFactors.map((factor) => (
                  <div key={factor.id} className="a-row" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
                    <div className="min-w-0">
                      <p className="text-sm">{factor.friendly_name || t('mfa.title')}</p>
                      {factor.created_at && (
                        <p className="a-mono mt-1">
                          {t('mfa.enroll.addedOn', { date: formatDate(factor.created_at) })}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmRemove(factor)}
                      disabled={busy !== ''}
                      className="a-btn a-btn-danger"
                    >
                      {t('mfa.enroll.remove')}
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" onClick={() => handleStart()} disabled={busy !== ''} className="a-btn a-btn-secondary">
                {t('mfa.enroll.addBackup')}
              </button>
            </>
          )}

          {state === 'unverified' && (
            <>
              <StatusMark tone="warn" label={t('mfa.enroll.statusUnfinished')} />
              <p className="text-sm leading-relaxed max-w-2xl" style={{ color: 'var(--mute)' }}>
                {t('mfa.enroll.unfinishedBody')}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleStart()}
                  disabled={busy !== ''}
                  className="a-btn a-btn-primary"
                >
                  {t('mfa.enroll.restart')}
                </button>
                <button
                  type="button"
                  onClick={handleDiscardUnfinished}
                  disabled={busy !== ''}
                  className="a-btn a-btn-secondary"
                >
                  {t('mfa.enroll.discard')}
                </button>
              </div>
            </>
          )}

          {state === 'none' && (
            <>
              <StatusMark tone="warn" label={t('mfa.enroll.statusOff')} />
              <div>
                <button
                  type="button"
                  onClick={() => handleStart()}
                  disabled={busy !== ''}
                  className="a-btn a-btn-primary"
                >
                  {t('mfa.enroll.setUp')}
                </button>
              </div>
            </>
          )}

          {state === 'verified' && unverifiedFactors.length > 0 && (
            <div>
              <StatusMark tone="warn" label={t('mfa.enroll.statusUnfinished')} />
              <p className="text-sm leading-relaxed max-w-2xl mt-3" style={{ color: 'var(--mute)' }}>
                {t('mfa.enroll.unfinishedBody')}
              </p>
              <button
                type="button"
                onClick={handleDiscardUnfinished}
                disabled={busy !== ''}
                className="a-btn a-btn-secondary mt-4"
              >
                {t('mfa.enroll.discard')}
              </button>
            </div>
          )}
        </div>
      )}

      <ConfirmSheet
        isOpen={Boolean(confirmRemove)}
        onClose={() => { if (busy !== 'remove') setConfirmRemove(null); }}
        onConfirm={handleRemove}
        title={t('mfa.enroll.removeTitle')}
        description={t('mfa.enroll.removeBody')}
        confirmLabel={t('mfa.enroll.remove')}
        busy={busy === 'remove'}
      />
    </div>
  );
};

export default SecuritySettingsTab;
