import React from 'react';
import { translate } from 'i18n/I18nContext';
import { languageFromPath } from 'i18n/paths.mjs';
import { collectClientError } from 'lib/collector.js';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error, errorInfo) {
    if (error && typeof error === 'object') error.__ErrorBoundary = true;
    window.__COMPONENT_ERROR__?.(error, errorInfo);
    collectClientError({
      kind: 'error',
      message: error?.message || String(error || 'Component render error'),
      stack: [error?.stack, errorInfo?.componentStack].filter(Boolean).join('\n'),
      source: 'ErrorBoundary',
      path: typeof window !== 'undefined' ? window.location?.pathname : '/',
    });
  }

  render() {
    if (this.state.hasError) {
      const lang = languageFromPath(window.location.pathname);
      const t = (key) => translate(lang, key);
      return (
        <div
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
          className="d-site min-h-screen flex items-center justify-center p-6"
          style={{ background: 'var(--bg)', color: 'var(--ink)' }}
        >
          <div
            className="max-w-md w-full p-8 border text-center"
            style={{ background: 'var(--card)', borderColor: 'var(--line)' }}
          >
            <p className="mono mb-2" style={{ color: 'var(--acc-text, #BE3510)' }}>{lang === 'ar' ? 'خطأ' : 'ERROR'}</p>
            <h1 className="cond text-2xl mb-2">{t('errorBoundary.title')}</h1>
            <p className="text-sm mb-6" style={{ color: 'var(--mute)' }}>
              {t('errorBoundary.body')}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  window.location.href = lang === 'ar' ? '/ar' : '/';
                }}
                className="inline-flex items-center px-5 py-2.5 text-xs font-mono uppercase tracking-wider cursor-pointer"
                style={{ background: 'var(--acc)', color: '#141414', borderRadius: '10px', border: 0, minHeight: '44px' }}
              >
                {t('d.home')}
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="d-retry"
                style={{ marginTop: 0 }}
              >
                {t('loadError.retry')}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
