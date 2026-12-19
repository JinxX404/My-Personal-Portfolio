import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTheme } from 'context/ThemeContext';
import { rememberLanguage, useI18n } from 'i18n/I18nContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useStyleMotion } from './useStyleMotion';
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
        <nav className="r" aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Primary'}>
          <Link to={lp('/#work')} data-mag>{t('d.work')}</Link>
          <button type="button" data-mag onClick={openContact}>{t('nav.contact')}</button>
          <Link
            to={switchPath(other.lang)}
            hrefLang={other.lang}
            data-mag
            onClick={() => rememberLanguage(other.lang)}
          >
            <span className="lang-full" lang={other.lang}>{other.label}</span>
            <span className="lang-short" lang={other.lang} aria-hidden="true">{other.short}</span>
          </Link>
          <button type="button" data-mag onClick={onTheme}>
            <span aria-hidden="true">{t('d.theme')}</span>
            <span className="sr-only">{theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}</span>
          </button>
        </nav>
      </header>
      <img className="d-follow" alt="" aria-hidden="true" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" />
      <div className="d-cur" aria-hidden="true" />
    </>
  );
};

export default PublicChrome;
