import React from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { sideIntro } from 'lib/styleD.mjs';
import { CareerBlocks } from 'components/style-d/InfoBlocks';
import { PageMeta } from 'components/PageMeta';

const AboutStory = () => {
  const { settings } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const profile = settings?.profile || {};
  const intro = sideIntro(profile, lang);
  const philosophy = settings?.career_data?.philosophy;
  const shownPhilosophy = lang === 'ar'
    ? (settings?.career_data?.philosophy_ar || philosophy)
    : philosophy;

  return (
    <div className="d-wrap d-page">
      <PageMeta />
      <h1 className="cond" style={{ fontSize: 'clamp(40px, 6vw, 72px)' }}>{t('nav.about')}</h1>
      {intro && <p className="d-tagline">{intro}</p>}
      {shownPhilosophy && shownPhilosophy !== intro && <p className="d-note" style={{ maxWidth: '40rem' }}>{shownPhilosophy}</p>}
      <CareerBlocks />
    </div>
  );
};

export default AboutStory;
