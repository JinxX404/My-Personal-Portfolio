import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import Icon from 'components/AppIcon';

export const SectionHeader = ({ num, title, placement, placementLabel, right, as = 'h1' }) => {
  const Heading = as === 'h2' ? 'h2' : as === 'h3' ? 'h3' : 'h1';
  return (
    <div className="a-sh">
      <div className="flex flex-wrap items-baseline gap-3">
        <Heading className="a-sh-title a-cond">
          {num && <span className="a-sh-num">{num}</span>}
          <span>{title}</span>
        </Heading>
        {placement && (
          <PlacementLink to={placement} label={placementLabel || placement} />
        )}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
};

export const PlacementLink = ({ to, label }) => {
  if (!to) return null;
  const external = to.startsWith('http');
  return (
    <a
      href={to}
      target="_blank"
      rel="noreferrer"
      className="a-place"
      title={`Opens ${to} in a new tab`}
    >
      <span>→ {label}</span>
      {external ? null : <span aria-hidden="true">↗</span>}
    </a>
  );
};

export const StatusMark = ({ tone = 'muted', label }) => {
  const toneClass = {
    live: 'is-live',
    warn: 'is-warn',
    err: 'is-err',
    acc: 'is-acc',
    muted: '',
  }[tone] || '';

  return (
    <span className={`a-status ${toneClass}`}>
      <span className="a-status-dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

export const Sheet = ({ isOpen, onClose, title, subtitle, children, footer, wide = false, closeDisabled = false }) => {
  const sheetRef = useRef(null);
  // Callers pass inline onClose arrows (new identity every render). Keep the
  // latest in a ref so the focus-trap effect below depends only on isOpen:
  // depending on onClose re-ran it on every keystroke in a Sheet form,
  // stealing focus back to the Close button (#138 regression).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeDisabledRef = useRef(closeDisabled);
  closeDisabledRef.current = closeDisabled;
  useEffect(() => {
    if (!isOpen) return undefined;
    const previouslyFocused = document.activeElement;
    const focusables = () => [...(sheetRef.current?.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) || [])].filter((el) => el.offsetParent !== null || el === document.activeElement);
    // Move focus inside the modal, keep Tab inside it, restore on close.
    (focusables()[0] || sheetRef.current)?.focus();
    const onKey = (event) => {
      if (event.key === 'Escape') {
        if (!closeDisabledRef.current) onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) { event.preventDefault(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !sheetRef.current?.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !sheetRef.current?.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
      if (previouslyFocused?.isConnected) previouslyFocused.focus?.();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="a-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !closeDisabled) onClose?.();
      }}
    >
      <div ref={sheetRef} tabIndex={-1} className={`a-sheet ${wide ? 'a-sheet-wide' : ''}`}>
        <div className="a-sheet-head">
          <div className="min-w-0">
            <h2 className="a-cond text-xl">{title}</h2>
            {subtitle && <p className="a-mono mt-1">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={closeDisabled} className="a-btn a-btn-ghost" aria-label="Close">
            <Icon name="X" size={16} />
          </button>
        </div>
        <div className="a-sheet-body">{children}</div>
        {footer && <div className="a-sheet-foot">{footer}</div>}
      </div>
    </div>
  );
};

export const ConfirmSheet = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Delete',
  danger = true,
  busy = false,
}) => (
  <Sheet
    isOpen={isOpen}
    onClose={() => { if (!busy) onClose?.(); }}
    closeDisabled={busy}
    title={title}
    footer={
      <>
        <button type="button" onClick={onClose} className="a-btn a-btn-secondary" disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={`a-btn ${danger ? 'a-btn-danger' : 'a-btn-primary'}`}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </>
    }
  >
    <p className="text-sm leading-relaxed" style={{ color: 'var(--ink)' }}>
      {description}
    </p>
  </Sheet>
);

export const AdminEmpty = ({ title, description, actionLabel, onAction, to }) => (
  <div className="a-panel text-center py-10">
    <p className="a-mono">{title}</p>
    {description && <p className="text-sm mt-2 max-w-md mx-auto">{description}</p>}
    {actionLabel && (to ? (
      <Link to={to} className="a-btn a-btn-primary mt-5">{actionLabel}</Link>
    ) : onAction ? (
      <button type="button" onClick={onAction} className="a-btn a-btn-primary mt-5">{actionLabel}</button>
    ) : null)}
  </div>
);
