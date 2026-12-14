import React, { useLayoutEffect, useRef } from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { pick } from 'i18n/content.mjs';
import AboutExcerpt from './AboutExcerpt';
import CtaPair from './CtaPair';
import {
  heroBio,
  heroFacts,
  heroLineCap,
  heroLineFontSize,
  jobTitle,
  mobileFactLine,
  nameGlyphs,
  splitDisplayName,
} from 'lib/styleD.mjs';

const hasArabic = (value) => /[\u0600-\u06FF]/.test(value || '');

/** Text width of one name line. The line is stretched, so scrollWidth has to be read while it shrink-wraps. */
function measureHeroLine(line) {
  const box = line.clientWidth;
  const fontSize = Number.parseFloat(getComputedStyle(line).fontSize);
  const previous = {
    width: line.style.width,
    maxWidth: line.style.maxWidth,
    overflow: line.style.overflow,
  };
  line.style.overflow = 'visible';
  line.style.maxWidth = 'none';
  line.style.width = 'max-content';
  const scrollWidth = line.scrollWidth;
  line.style.width = previous.width;
  line.style.maxWidth = previous.maxWidth;
  line.style.overflow = previous.overflow;
  return { box, fontSize, scrollWidth };
}

function fitHeroName(wrap) {
  const lines = [...wrap.querySelectorAll('.d-big .w')];
  if (!lines.length) return;
  const cap = heroLineCap(wrap.clientWidth, window.innerHeight);
  lines.forEach((line) => {
    for (let pass = 0; pass < 2; pass += 1) {
      const { box, fontSize, scrollWidth } = measureHeroLine(line);
      const next = heroLineFontSize(fontSize, scrollWidth, box, cap);
      if (!(next > 0) || Math.abs(next - fontSize) < 0.05) break;
      line.style.fontSize = `${next}px`;
    }
  });
}

function useFitHeroName(wrapRef, signature) {
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return undefined;
    const fit = () => fitHeroName(wrap);
    fit();
    let cancel = false;
    if (document.fonts && document.fonts.status !== 'loaded') {
      document.fonts.ready.then(() => {
        if (!cancel) fit();
      });
    }
    let width = Math.round(wrap.clientWidth);
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[0].contentRect.width);
      if (next === width) return;
      width = next;
      fit();
    });
    observer.observe(wrap);
    return () => {
      cancel = true;
      observer.disconnect();
    };
  }, [signature]);
}

const HeroBlock = () => {
  const { settings } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const profile = settings?.profile || {};
  const name = String(pick(profile, 'full_name', lang) || '').trim() || t('site.defaultName');
  const { first, rest } = splitDisplayName(name, t('site.defaultName'));
  const firstGlyphs = nameGlyphs(first, 0);
  const restGlyphs = nameGlyphs(rest, firstGlyphs.length);
  const role = jobTitle(profile, lang);
  const facts = heroFacts(profile, lang, {
    role: t('d.role'),
    experience: t('d.experience'),
    basedIn: t('d.basedIn'),
  });
  const bio = heroBio(profile, lang);
  const mobileLine = mobileFactLine(profile, lang);
  const wrapRef = useRef(null);
  useFitHeroName(wrapRef, `${lang}:${name}`);

  return (
    <section className="d-hero hero-11">
      <div className="stage">
        <div className="d-bigwrap bigwrap" ref={wrapRef}>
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
        {bio && (
          <div className="bio-block">
            <AboutExcerpt text={bio} className="bio" lang={lang} />
          </div>
        )}
      </div>
      <CtaPair location="hero" className="d-hero-cta" />
      <div className="d-hero-row hero-row">
        <span className="role" style={{ '--i': 0 }}><bdi>{role}</bdi></span>
        {mobileLine && <span className="mono" style={{ '--i': 1 }}>{mobileLine}</span>}
        <span className="d-hint hint mono" style={{ '--i': 2 }} aria-hidden="true"><i />{t('d.scroll')}</span>
      </div>
    </section>
  );
};

export default HeroBlock;
