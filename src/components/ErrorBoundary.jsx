import React from 'react';
import { translate } from 'i18n/I18nContext';
import { languageFromPath } from 'i18n/paths.mjs';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    error.__ErrorBoundary = true;
    window.__COMPONENT_ERROR__?.(error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      const lang = languageFromPath(window.location.pathname);
      const t = (key) => translate(lang, key);
      return (
        <div
          className="d-site min-h-screen flex items-center justify-center p-6"
          style={{ background: 'var(--bg)', color: 'var(--ink)' }}
        >
          <div
            className="max-w-md w-full p-8 border text-center"
            style={{ background: 'var(--card)', borderColor: 'var(--line)' }}
          >
            <p className="mono mb-2" style={{ color: 'var(--acc)' }}>ERROR</p>
            <h1 className="cond text-2xl mb-2">{t('errorBoundary.title')}</h1>
            <p className="text-sm mb-6" style={{ color: 'var(--mute)' }}>
              {t('errorBoundary.body')}
            </p>
            <button
              type="button"
              onClick={() => {
                window.location.href = lang === 'ar' ? '/ar' : '/';
              }}
              className="inline-flex items-center px-5 py-2.5 text-xs font-mono uppercase tracking-wider text-white cursor-pointer"
              style={{ background: 'var(--acc)', borderRadius: '10px', border: 0 }}
            >
              {t('errorBoundary.back')}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
