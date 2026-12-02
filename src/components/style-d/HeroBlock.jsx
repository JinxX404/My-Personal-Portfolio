import React from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { pick } from 'i18n/content.mjs';
import BidiText from './BidiText';
import {
  experienceLabel,
  heroBio,
  jobTitle,
  locationLabel,
  mobileFactLine,
  nameGlyphs,
  splitDisplayName,
  trainingLabel,
} from 'lib/styleD.mjs';

const hasArabic = (value) => /[\u0600-\u06FF]/.test(value || '');

const HeroBlock = () => {
  const { settings } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const profile = settings?.profile || {};
  const name = String(pick(profile, 'full_name', lang) || '').trim() || t('site.defaultName');
  const { first, rest } = splitDisplayName(name, t('site.defaultName'));
  const firstGlyphs = nameGlyphs(first, 0);
  const restGlyphs = nameGlyphs(rest, firstGlyphs.length);
  const role = jobTitle(profile, lang);
  const facts = [
    [t('d.role'), role, true],
    [t('d.experience'), experienceLabel(profile, lang), false],
    [t('d.basedIn'), locationLabel(profile, lang), false],
    [t('d.training'), trainingLabel(profile), true],
  ].filter(([, value]) => value);
  const bio = heroBio(profile, lang);
  const mobileLine = mobileFactLine(profile, lang);

  return (
    <section className="d-hero hero-11">
      <div className="stage">
        <div className="d-bigwrap bigwrap">
          <h1 className="d-big big cond" aria-label={name}>
            <span aria-hidden="true">
              <span className="w w1" dir={hasArabic(first) ? undefined : 'ltr'}>
                {firstGlyphs.map((glyph) => (
                  <span className="ch" style={{ '--i': glyph.i }} key={`a${glyph.i}`}>{glyph.ch}</span>
                ))}
              </span>
              {rest && (
                <span className="w w2" dir={hasArabic(rest) ? undefined : 'ltr'}>
                  {restGlyphs.map((glyph) => (
                    <span className="ch" style={{ '--i': glyph.i }} key={`b${glyph.i}`}>{glyph.ch}</span>
                  ))}
                </span>
              )}
            </span>
          </h1>
        </div>
        <div className="h11-hint d-hint hint mono" aria-hidden="true"><i /><span>{t('d.scroll')}</span></div>
      </div>
      <div className="desk">
        {facts.length > 0 && (
          <ol className="tl">
            {facts.map(([label, value, isolate], index) => (
              <li key={label} style={{ '--d': index }}>
                <b className="mono">{label}</b>
                <span>{isolate ? <bdi>{value}</bdi> : value}</span>
              </li>
            ))}
          </ol>
        )}
        {bio && <p className="bio">{lang === 'ar' ? <BidiText text={bio} /> : bio}</p>}
      </div>
      <div className="d-hero-row hero-row">
        <span className="role" style={{ '--i': 0 }}><bdi>{role}</bdi></span>
        {mobileLine && <span className="mono" style={{ '--i': 1 }}>{mobileLine}</span>}
        <span className="d-hint hint mono" style={{ '--i': 2 }} aria-hidden="true"><i />{t('d.scroll')}</span>
      </div>
    </section>
  );
};

export default HeroBlock;
