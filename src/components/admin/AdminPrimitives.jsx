import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import Icon from 'components/AppIcon';

export const SectionHeader = ({ num, title, placement, placementLabel, right }) => (
  <div className="a-sh">
    <div className="flex flex-wrap items-baseline gap-3">
      <h2 className="a-sh-title a-cond">
        {num && <span className="a-sh-num">{num}</span>}
        <span>{title}</span>
      </h2>
      {placement && (
        <PlacementLink to={placement} label={placementLabel || placement} />
      )}
    </div>
    {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
  </div>
);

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

export const Sheet = ({ isOpen, onClose, title, subtitle, children, footer, wide = false }) => {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="a-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div className={`a-sheet ${wide ? 'a-sheet-wide' : ''}`}>
        <div className="a-sheet-head">
          <div className="min-w-0">
            <h2 className="a-cond text-xl">{title}</h2>
            {subtitle && <p className="a-mono mt-1">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="a-btn a-btn-ghost" aria-label="Close">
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
    onClose={onClose}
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

export const AdminSwitch = ({ checked, onChange, label, description }) => (
  <label
    className="flex items-center justify-between gap-4 py-4 cursor-pointer"
    style={{ borderBottom: '1px solid var(--line)' }}
  >
    <div className="min-w-0">
      <div className="font-semibold text-sm" style={{ color: 'var(--ink)' }}>{label}</div>
      {description && <p className="text-xs mt-0.5">{description}</p>}
    </div>
    <span className="relative inline-flex shrink-0 items-center">
      <input
        type="checkbox"
        checked={Boolean(checked)}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span
        className="w-11 h-6 rounded-full border transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2"
        style={{
          background: checked ? 'var(--acc)' : 'var(--bg)',
          borderColor: checked ? 'var(--acc)' : 'var(--line)',
        }}
      />
      <span
        className={`absolute top-1 left-1 w-4 h-4 rounded-full transition-transform ${
          checked ? 'translate-x-5 bg-white' : 'bg-[var(--ink)]'
        }`}
      />
    </span>
  </label>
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
