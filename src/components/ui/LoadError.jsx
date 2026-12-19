import React from 'react';
import { useI18n } from 'i18n/I18nContext';

const LoadError = ({ title, message, onRetry }) => {
  const { t, lang } = useI18n();
  const heading = title ?? t('loadError.title');
  const body = message === undefined ? t('loadError.message') : message;

  return (
    <div
      role="alert"
      className="px-6 py-8 text-center border"
      style={{
        background: 'var(--card, #F6F5F1)',
        color: 'var(--ink, #141414)',
        borderColor: 'var(--acc, #E4471B)',
      }}
    >
      <p
        className="font-mono text-xs uppercase tracking-widest mb-2"
        style={{ color: 'var(--acc-text, #BE3510)' }}
      >
        {lang === 'ar' ? 'خطأ' : 'Error'}
      </p>
      <p className="text-lg font-semibold mb-2">{heading}</p>
      {body && (
        <p dir="auto" className="text-sm mb-5" style={{ color: 'var(--mute, #5F5D58)' }}>
          {body}
        </p>
      )}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center px-5 py-2.5 text-xs uppercase tracking-wider font-mono cursor-pointer"
          style={{ background: 'var(--acc, #E4471B)', color: '#141414', borderRadius: '10px', border: 0, minHeight: '44px' }}
        >
          {t('loadError.retry')}
        </button>
      )}
    </div>
  );
};

export default LoadError;
