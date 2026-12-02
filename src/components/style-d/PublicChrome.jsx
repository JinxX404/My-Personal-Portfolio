import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTheme } from 'context/ThemeContext';
import { rememberLanguage, useI18n } from 'i18n/I18nContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useStyleMotion } from './useStyleMotion';
import { useSiteCopy } from 'hooks/useSiteCopy';
import { useContactPanel } from './ContactPanel';

const LANG = {
  en: { lang: 'ar', label: 'العربية', short: 'ع' },
  ar: { lang: 'en', label: 'English', short: 'EN' },
};

const PublicChrome = () => {
  const { pathname } = useLocation();
  const { t, lang, lp, switchPath } = useI18n();
  const { toggleTheme, theme } = useTheme();
  const { profile } = usePortfolioSettings();
  const openContact = useContactPanel();
  const copy = useSiteCopy();
  useStyleMotion(pathname);
  const other = LANG[lang] || LANG.en;
  const name = profile?.full_name?.trim() || t('site.defaultName');

  const onTheme = (event) => {
    const go = () => toggleTheme();
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof document.startViewTransition !== 'function') {
      go();
      return;
    }
    const x = event.clientX || window.innerWidth / 2;
    const y = event.clientY || 40;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const transition = document.startViewTransition(go);
    transition.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'cubic-bezier(.2,.75,.1,1)', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => {});
  };

  return (
    <>
      <div className="d-prog" aria-hidden="true" />
      <header className="d-top">
        <Link to={lp('/')} data-mag>{name}</Link>
        <div className="r">
          <Link to={lp('/#work')} data-mag>{copy('work')}</Link>
          <button type="button" data-mag onClick={openContact}>{copy('contact')}</button>
          <Link
            to={switchPath(other.lang)}
            hrefLang={other.lang}
            data-mag
            onClick={() => rememberLanguage(other.lang)}
            aria-label={t('language.switchTo', { language: other.label })}
          >
            <span className="lang-full" lang={other.lang}>{other.label}</span>
            <span className="lang-short" lang={other.lang}>{other.short}</span>
          </Link>
          <button type="button" data-mag onClick={onTheme} aria-label={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}>
            {t('d.theme')}
          </button>
        </div>
      </header>
      <img className="d-follow" alt="" aria-hidden="true" />
      <div className="d-cur" aria-hidden="true" />
    </>
  );
};

export default PublicChrome;
