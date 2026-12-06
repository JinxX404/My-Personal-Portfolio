import React, { useId } from 'react';

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

/** Subtle square + mono label shown when English exists without Arabic. */
export const ArabicMissingBadge = ({ className = '' }) => (
  <span
    className={`a-status is-warn ${className}`}
    title="The Arabic site shows the English text here until you add the Arabic."
  >
    <span className="a-status-dot" aria-hidden="true" />
    <span>AR missing</span>
  </span>
);

/**
 * Bilingual EN/AR input.
 * - `mode="both"` (default): clean side-by-side grid on desktop with header labels.
 * - `mode="en"`: full-width English input only.
 * - `mode="ar"`: full-width Arabic input with read-only English reference above.
 */
const BilingualField = ({
  label,
  hint,
  required = false,
  value,
  valueAr,
  onChange,
  onChangeAr,
  multiline = false,
  rows = 3,
  placeholder = '',
  placeholderAr = '',
  maxLength,
  error,
  className = '',
  inputClassName = '',
  flagMissing = true,
  mode = 'both',
}) => {
  const id = useId();
  const missing = flagMissing && hasText(value) && !hasText(valueAr);
  const Field = multiline ? 'textarea' : 'input';
  const common = {
    className: `${multiline ? 'a-textarea resize-y' : 'a-input'} ${inputClassName}`.trim(),
    ...(multiline ? { rows } : { type: 'text' }),
    ...(maxLength ? { maxLength } : {}),
  };

  const renderEn = () => (
    <div>
      {mode === 'both' && (
        <div className="flex items-center justify-between mb-1">
          <span className="a-mono text-[10px]">EN</span>
          {maxLength ? (
            <span className="a-mono text-[10px]">{(value || '').length}/{maxLength}</span>
          ) : null}
        </div>
      )}
      <Field
        id={`${id}-en`}
        dir="ltr"
        lang="en"
        value={value || ''}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-invalid={error ? 'true' : undefined}
        {...common}
      />
      {mode === 'en' && maxLength ? (
        <span className="mt-1 block text-end a-mono text-[10px]">
          {(value || '').length}/{maxLength}
        </span>
      ) : null}
    </div>
  );

  const renderAr = () => (
    <div>
      {mode === 'both' && (
        <div className="flex items-center justify-between mb-1">
          <span className="a-mono text-[10px]">AR</span>
          {maxLength ? (
            <span className="a-mono text-[10px]">{(valueAr || '').length}/{maxLength}</span>
          ) : null}
        </div>
      )}
      {mode === 'ar' && hasText(value) && (
        <p className="mb-2 text-xs px-3 py-2 border-s-2" style={{ borderColor: 'var(--line)', color: 'var(--mute)' }} dir="ltr">
          <span className="a-mono me-2">EN:</span>
          {value}
        </p>
      )}
      <Field
        id={`${id}-ar`}
        dir="rtl"
        lang="ar"
        value={valueAr || ''}
        onChange={(event) => onChangeAr(event.target.value)}
        placeholder={placeholderAr || 'بالعربية (اختياري)'}
        aria-label={`${label} (Arabic)`}
        {...common}
      />
      {mode === 'ar' && maxLength ? (
        <span className="mt-1 block text-end a-mono text-[10px]">
          {(valueAr || '').length}/{maxLength}
        </span>
      ) : null}
    </div>
  );

  return (
    <div className={className} data-bilingual-field>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={mode === 'ar' ? `${id}-ar` : `${id}-en`} className="a-label !mb-0">
          {label}
          {required && ' *'}
          {hint && <span className="ms-1 normal-case tracking-normal font-normal">{hint}</span>}
        </label>
        {missing && <ArabicMissingBadge />}
      </div>
      {mode === 'en' && renderEn()}
      {mode === 'ar' && renderAr()}
      {mode === 'both' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {renderEn()}
          {renderAr()}
        </div>
      )}
      {error && <p className="mt-1 text-xs" style={{ color: 'var(--a-bad)' }}>{error}</p>}
    </div>
  );
};

export default BilingualField;
