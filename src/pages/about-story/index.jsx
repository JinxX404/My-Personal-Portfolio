import React, { useMemo } from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { sideIntro, splitTimeline, visibleHomeSections } from 'lib/styleD.mjs';
import { CareerBlocks } from 'components/style-d/InfoBlocks';
import { PageMeta } from 'components/PageMeta';
import BidiText from 'components/style-d/BidiText';
import { useSiteCopy } from 'hooks/useSiteCopy';

const AboutStory = () => {
  const { settings } = usePortfolioSettings();
  const { lang } = useI18n();
  const copy = useSiteCopy();
  const profile = settings?.profile || {};
  const intro = sideIntro(profile, lang);
  const philosophy = settings?.career_data?.philosophy;
  const shownPhilosophy = lang === 'ar'
    ? (settings?.career_data?.philosophy_ar || philosophy)
    : philosophy;
  const sections = useMemo(() => {
    const { experience } = splitTimeline(settings?.career_data?.timeline, lang);
    return visibleHomeSections(experience.length > 0);
  }, [settings, lang]);
  const numOf = (id) => sections.find((section) => section.id === id)?.num;

  return (
    <div className="d-wrap d-page">
      <PageMeta />
      <h1 className="cond" style={{ fontSize: 'clamp(40px, 6vw, 72px)' }}>{copy('about')}</h1>
      {intro && <p className="d-tagline">{lang === 'ar' ? <BidiText text={intro} /> : intro}</p>}
      {shownPhilosophy && shownPhilosophy !== intro && (
        <p className="d-note" style={{ maxWidth: '40rem' }}>{lang === 'ar' ? <BidiText text={shownPhilosophy} /> : shownPhilosophy}</p>
      )}
      <CareerBlocks experienceNum={numOf('experience')} educationNum={numOf('education')} />
    </div>
  );
};

export default AboutStory;
