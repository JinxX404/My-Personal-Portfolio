import React, { useMemo } from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { jobTitle, sideSlogan, splitTimeline } from 'lib/styleD.mjs';
import { pick } from 'i18n/content.mjs';
import { CareerBlocks } from 'components/style-d/InfoBlocks';
import { PageMeta } from 'components/PageMeta';
import BidiText from 'components/style-d/BidiText';

const AboutStory = () => {
  const { settings } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const profile = settings?.profile || {};
  // The "About Hero Line" field (hero_bio) is the short sentence under the
  // name on this page; without it the page falls back to the tagline, then
  // the job title, as before.
  const aboutLine = String(pick(profile, 'hero_bio', lang) || '').trim();
  const tagline = aboutLine || sideSlogan(profile, lang) || jobTitle(profile, lang);
  const bio = String(pick(profile, 'bio', lang) || '').trim();
  const philosophy = settings?.career_data?.philosophy;
  const shownPhilosophy = lang === 'ar'
    ? (settings?.career_data?.philosophy_ar || philosophy)
    : philosophy;
  const hasExperience = useMemo(() => {
    const { experience } = splitTimeline(settings?.career_data?.timeline, lang);
    return experience.length > 0;
  }, [settings, lang]);

  return (
    <div className="d-wrap d-page d-about-page">
      <PageMeta />
      <h1 className="cond" style={{ fontSize: 'clamp(40px, 6vw, 72px)' }}>{t('nav.about')}</h1>
      {tagline && <p className="d-tagline">{lang === 'ar' ? <BidiText text={tagline} /> : tagline}</p>}
      {bio && bio !== tagline && (
        <p className="d-body">{lang === 'ar' ? <BidiText text={bio} /> : bio}</p>
      )}
      {shownPhilosophy && shownPhilosophy !== bio && shownPhilosophy !== tagline && (
        <p className="d-note d-about-note">{lang === 'ar' ? <BidiText text={shownPhilosophy} /> : shownPhilosophy}</p>
      )}
      <CareerBlocks experienceNum="01" educationNum={hasExperience ? '02' : '01'} />
    </div>
  );
};

export default AboutStory;
