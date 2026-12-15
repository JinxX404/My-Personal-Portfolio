import React, { useMemo } from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { sideIntro, sideLinks, sideSlogan, splitTimeline, visibleHomeSections } from 'lib/styleD.mjs';
import { trackContactRow } from 'lib/analytics.js';
import AboutExcerpt from 'components/style-d/AboutExcerpt';
import BidiText from 'components/style-d/BidiText';
import HeroBlock from 'components/style-d/HeroBlock';
import WorkBlock from 'components/style-d/WorkBlock';
import SkillsBlock, { SkillTicker } from 'components/style-d/SkillsBlock';
import { CareerBlocks, ServicesBlock } from 'components/style-d/InfoBlocks';
import ContactSection from 'components/style-d/ContactSection';
import { RagSectionTeaser } from 'components/style-d/RagChat';

const Homepage = () => {
  const { settings, socialLinks } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const profile = settings?.profile || {};
  const intro = sideIntro(profile, lang);
  const slogan = sideSlogan(profile, lang);
  const links = sideLinks(profile, socialLinks || {}, { email: t('d.email'), cv: t('d.cv') });
  const sections = useMemo(() => {
    const { experience } = splitTimeline(settings?.career_data?.timeline, lang);
    return visibleHomeSections(experience.length > 0);
  }, [settings, lang]);
  const numOf = (id) => sections.find((section) => section.id === id)?.num;

  return (
    <div className="d-home">
      <HeroBlock />
      <SkillTicker />
      <nav className="d-mbar" aria-label={t('d.sections')}>
        {sections.map(({ id, key }) => (
          <a key={id} href={`#${id}`}>{t(key)}</a>
        ))}
      </nav>
      <div className="d-layout">
        <aside className="d-side">
          <AboutExcerpt text={intro} lang={lang} full />
          <nav className="d-toc" aria-label={t('d.sections')}>
            <span className="ind" aria-hidden="true" />
            {sections.map(({ id, key, num }) => (
              <a key={id} href={`#${id}`}>
                <i>{num}</i>
                {t(key)}
              </a>
            ))}
          </nav>
          {(slogan || links.length > 0) && (
            <div className="d-side-foot">
              {slogan && (
                <p className="d-side-slogan">{lang === 'ar' ? <BidiText text={slogan} /> : slogan}</p>
              )}
              {links.length > 0 && (
                <ul className="lk">
                  {links.map((link) => (
                    <li key={link.key}>
                      <a href={link.href} onClick={() => trackContactRow(link.key, { location: 'sidebar', language: lang, href: link.href })} onAuxClick={(event) => { if (event.button === 1) trackContactRow(link.key, { location: 'sidebar', language: lang, href: link.href }); }} {...(link.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}>{link.label}</a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </aside>
        <div className="d-main">
          <WorkBlock num={numOf('work')} />
          <ServicesBlock num={numOf('services')} />
          <CareerBlocks experienceNum={numOf('experience')} educationNum={numOf('education')} />
          <SkillsBlock num={numOf('skills')} />
          <RagSectionTeaser />
          <ContactSection num={numOf('contact')} />
        </div>
      </div>
    </div>
  );
};

export default Homepage;
