import React from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from 'i18n/I18nContext';

const NotFound = () => {
  const { t, lp } = useI18n();
  return (
    <div className="d-wrap d-page">
      <p className="mono">404</p>
      <h1 className="cond" style={{ fontSize: 'clamp(48px, 8vw, 96px)', marginTop: 12 }}>{t('notFound.title')}</h1>
      <p className="d-tagline">{t('d.notFound')}</p>
      <p className="d-note">
        <Link className="d-back" to={lp('/')}>{t('d.home')}</Link>
        {' · '}
        <Link className="d-back" to={lp('/projects')}>{t('d.work')}</Link>
      </p>
    </div>
  );
};

export default NotFound;
