import React from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { sideIntro, sideLinks } from 'lib/styleD.mjs';
import HeroBlock from 'components/style-d/HeroBlock';
import WorkBlock from 'components/style-d/WorkBlock';
import SkillsBlock, { SkillTicker } from 'components/style-d/SkillsBlock';

const SECTIONS = [
  ['work', 'd.work'],
  ['services', 'd.services'],
  ['experience', 'd.experience'],
  ['education', 'd.education'],
  ['skills', 'd.skills'],
  ['contact', 'nav.contact'],
];

const BEFORE_SKILLS = ['services', 'experience', 'education'];

const Homepage = () => {
  const { settings, socialLinks } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const profile = settings?.profile || {};
  const intro = sideIntro(profile, lang);
  const links = sideLinks(profile, socialLinks || {}, { email: t('d.email'), cv: t('d.cv') });

  return (
    <>
      <HeroBlock />
      <SkillTicker />
      <nav className="d-mbar" aria-label={t('d.sections')}>
        {SECTIONS.map(([id, key]) => (
          <a key={id} href={`#${id}`}>{t(key)}</a>
        ))}
      </nav>
      <div className="d-layout">
        <aside className="d-side">
          {intro && <p>{intro}</p>}
          <nav className="d-toc" aria-label={t('d.sections')}>
            <span className="ind" aria-hidden="true" />
            {SECTIONS.map(([id, key], index) => (
              <a key={id} href={`#${id}`}>
                <i>{String(index + 1).padStart(2, '0')}</i>
                {t(key)}
              </a>
            ))}
          </nav>
          {links.length > 0 && (
            <ul className="lk">
              {links.map((link) => (
                <li key={link.key}>
                  <a href={link.href} {...(link.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}>{link.label}</a>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <div className="d-main">
          <WorkBlock />
          {BEFORE_SKILLS.map((id) => {
            const index = SECTIONS.findIndex((section) => section[0] === id);
            return (
              <section className="d-sec" id={id} key={id}>
                <div className="d-sh">
                  <h2 className="cond"><span className="num">{String(index + 1).padStart(2, '0')}</span>{t(SECTIONS[index][1])}</h2>
                </div>
              </section>
            );
          })}
          <SkillsBlock />
          <section className="d-sec" id="contact">
            <div className="d-sh">
              <h2 className="cond"><span className="num">06</span>{t('nav.contact')}</h2>
            </div>
          </section>
        </div>
      </div>
    </>
  );
};

export default Homepage;
