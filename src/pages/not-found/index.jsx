import React from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from 'i18n/I18nContext';
import { useSiteCopy } from 'hooks/useSiteCopy';

const NotFound = () => {
  const { t, lp } = useI18n();
  const copy = useSiteCopy();
  return (
    <div className="d-wrap d-page">
      <p className="mono">404</p>
      <h1 className="cond" style={{ fontSize: 'clamp(48px, 8vw, 96px)', marginTop: 12 }}>{copy('notFoundTitle')}</h1>
      <p className="d-tagline">{copy('notFound')}</p>
      <p className="d-note">
        <Link className="d-back" to={lp('/')}>{t('d.home')}</Link>
        {' · '}
        <Link className="d-back" to={lp('/projects')}>{copy('work')}</Link>
      </p>
    </div>
  );
};

export default NotFound;
