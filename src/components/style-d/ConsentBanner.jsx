import React from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from 'i18n/I18nContext';

/**
 * Shown only when analytics consent is required (SEO settings) and the
 * visitor has not chosen yet. Accept loads Google Analytics; decline
 * browses without it. The choice is stored locally by the parent.
 */
const ConsentBanner = ({ onChoice }) => {
  const { t, lp } = useI18n();
  return (
    <div
      role="dialog"
      aria-label={t('consent.privacyLink')}
      style={{
        position: 'fixed',
        insetInline: 0,
        bottom: 0,
        zIndex: 90,
        background: 'var(--bg)',
        color: 'var(--ink)',
        borderTop: '1px solid var(--line)',
        padding: '12px 16px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '8px 16px',
      }}
    >
      <p className="d-body" style={{ margin: 0, flex: '1 1 260px' }}>{t('consent.text')}</p>
      <Link to={lp('/privacy')} data-mag>{t('consent.privacyLink')}</Link>
      <button type="button" className="go" onClick={() => onChoice('granted')}>{t('consent.accept')}</button>
      <button type="button" onClick={() => onChoice('denied')}>{t('consent.decline')}</button>
    </div>
  );
};

export default ConsentBanner;
