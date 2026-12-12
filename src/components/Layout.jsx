import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import PublicChrome from "components/style-d/PublicChrome";
import ConsentBanner from "components/style-d/ConsentBanner";
import { readConsent, shouldLoadAnalytics, storeConsent } from 'lib/privacy.mjs';
import { ContactProvider } from 'components/style-d/ContactPanel';
import LoadError from 'components/ui/LoadError';
import { usePageMetaOverride } from 'components/PageMeta';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { stripLanguage } from 'i18n/paths.mjs';
import {
  absoluteHttpsUrl,
  alternateUrls,
  canonicalUrl,
  defaultShareImage,
  formatPageTitle,
  personJsonLd,
  isAnalyticsExcludedPath,
  resolveRouteMeta,
} from 'lib/pageMeta';
import { pick } from 'i18n/content.mjs';
import { createPageViewTracker } from 'lib/analytics.js';
import { collectPageView, startCollector } from 'lib/collector.js';

const GA_ID_PATTERN = /^(G|GT|AW)-[A-Z0-9]{4,}$/i;

const Layout = ({ children }) => {
  const location = useLocation();
  const { siteSettings, seoSettings, profile, socialLinks, error: settingsError, loadSettings, isReady: settingsReady, hasCachedSettings } = usePortfolioSettings();
  const pageMeta = usePageMetaOverride();
  const { t, lang } = useI18n();
  const routeMeta = resolveRouteMeta(location.pathname);
  const pageName = pageMeta?.override?.page || (routeMeta.isHome ? null : t(routeMeta.page));
  const pageDescription = pageMeta?.override?.description || t(routeMeta.description);

  // Google Analytics: load gtag once per ID. Page views are split between
  // GA enhanced measurement and this layout: enhanced measurement's
  // "Page loads" view (always on, cannot be disabled) owns every full page
  // load, and the manual effect below owns SPA route changes only. Sending
  // a manual view for the initial route as well counted every full load
  // twice (verified in Realtime 2026-12-12: +2 per load, +1 per SPA nav).
  // Login and admin never load the script and never send a hit, including
  // when the visitor arrives there from a public page. Config does not send
  // page views. When the owner requires consent (SEO settings), gtag loads
  // only after the visitor accepts the banner; until then no analytics
  // request is made, and the enhanced-measurement view fires when the tag
  // finally loads, so the initial route is still covered exactly once.
  const gaId = GA_ID_PATTERN.test(seoSettings?.google_analytics_id || '') ? seoSettings.google_analytics_id : '';
  const analyticsOff = isAnalyticsExcludedPath(location.pathname);
  const consentRequired = seoSettings?.analytics_consent_required === true;
  const [consent, setConsent] = useState(() => readConsent());
  // Manual page_view tracker, anchored to the initial document route
  // (first render), which enhanced measurement covers. Anchoring to the
  // route current at gtag init instead lost SPA views when settings/tag
  // arrived after an early navigation. See createPageViewTracker.
  const pageViewTrackerRef = useRef(null);
  if (pageViewTrackerRef.current === null) {
    pageViewTrackerRef.current = createPageViewTracker(
      location.pathname + location.search,
      { startedExcluded: analyticsOff },
    );
  }
  const seoTitle = pick(seoSettings, 'meta_title', lang);
  const siteName = profile?.full_name || pick(siteSettings, 'site_title', lang);
  const siteTitle = routeMeta.isHome && seoTitle
    ? seoTitle
    : formatPageTitle(pageName, { ...profile, full_name: siteName }, { name: t('site.defaultName'), role: t('site.defaultRole') });
  const onConsentChoice = (choice) => {
    storeConsent(choice);
    setConsent(choice);
  };
  useEffect(() => {
    if (!gaId || analyticsOff || window.__portfolioGaId === gaId) return;
    if (!shouldLoadAnalytics({ consentRequired, consent })) return;
    window.__portfolioGaId = gaId;
    // Queue commands in the stub immediately (page views and click events
    // below/in analytics.js are not lost), but download the tag itself at
    // idle time: it is ~170 KiB of mostly-unused JS and must not compete
    // with first paint. gtag.js drains the queue when it arrives.
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    // The initial page view comes from enhanced measurement, not config,
    // and SPA views come from the effect below, not gtag's history listener.
    window.gtag('config', gaId, { send_page_view: false });
    const loadTag = () => {
      const script = document.createElement('script');
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${gaId}`;
      document.head.appendChild(script);
    };
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(loadTag, { timeout: 3000 });
    } else {
      window.setTimeout(loadTag, 1500);
    }
  }, [gaId, analyticsOff, consentRequired, consent]);

  useEffect(() => {
    if (!gaId || analyticsOff || typeof window.gtag !== 'function') return;
    const route = location.pathname + location.search;
    if (!pageViewTrackerRef.current.shouldSend(route)) return;
    window.gtag('event', 'page_view', {
      page_path: route,
      page_location: window.location.href,
      // Explicit title for this route: document.title can still hold the
      // previous page's title when this effect runs after SPA navigation,
      // which misattributes the view in GA's pages report.
      page_title: siteTitle,
    });
    // siteTitle is read from the route-change render; it is not a dep, or
    // a settings load changing the title would re-send the same view.
  }, [gaId, analyticsOff, location.pathname, location.search]);

  // Own collector (issue #91): every page view + click to Supabase for the
  // admin dashboard, under exactly the GA gates — excluded admin/login
  // paths never record, and when the owner requires consent nothing is
  // collected until the visitor accepts. Waits for settings so the
  // consent switch is known before the first event.
  const collectedRef = useRef('');
  useEffect(() => {
    // Settings failed with no cache to fall back on: the consent
    // switch is unknown (defaults say off), so collect nothing rather
    // than guess. GA is naturally off then too (no Measurement ID in
    // defaults). With cached settings the switch is known; collect.
    if (!settingsReady || (settingsError && !hasCachedSettings) || analyticsOff) return;
    if (!shouldLoadAnalytics({ consentRequired, consent })) return;
    startCollector(isAnalyticsExcludedPath);
    const route = location.pathname + location.search;
    // Key on route only: a consent change must not re-count the same
    // view. When consent was required and missing, this effect returned
    // above without setting the ref, so accepting still collects once.
    if (collectedRef.current === route) return;
    collectedRef.current = route;
    collectPageView(route, siteTitle);
  }, [settingsReady, settingsError, hasCachedSettings, analyticsOff, consentRequired, consent, location.pathname, location.search]);
    // siteTitle read from the route-change render, not a dep (see GA effect).

  // List of routes where Header and Footer should be hidden
  const hideLayoutRoutes = [
    '/admin',
    '/login',
    '/forgot-password',
    '/admin-dashboard',
    '/project-manager',
    '/skills-manager',
    '/projects-manager',
    '/settings-manager',
    '/messages-manager',
    '/services-manager'
  ];

  const shouldHide = hideLayoutRoutes.some(route => location.pathname.startsWith(route));

  const seoDescription = pick(seoSettings, 'meta_description', lang);
  const siteDescriptionSetting = pick(siteSettings, 'site_description', lang);
  const siteDescription = (routeMeta.isHome ? (seoDescription || siteDescriptionSetting || pageDescription) : (pageDescription || seoDescription || siteDescriptionSetting))
    || t('meta.fallbackDescription');
  const ogImage = absoluteHttpsUrl(pageMeta?.override?.image || seoSettings?.og_image, defaultShareImage(lang));
  const pageUrl = canonicalUrl(location.pathname);
  const twitterHandle = seoSettings?.twitter_handle || '';
  const googleVerification = seoSettings?.google_site_verification || '';
  const noindex = Boolean(routeMeta.noindex || pageMeta?.override?.noindex);
  const alternates = noindex ? [] : alternateUrls(location.pathname);
  const isHome = stripLanguage(location.pathname) === '/';
  const structuredData = pageMeta?.override?.jsonLd
    || (isHome ? JSON.stringify(personJsonLd(profile, socialLinks)) : '');

  return (
    <>
      <Helmet>
        <title>{siteTitle}</title>
        <meta name="description" content={siteDescription} />
        <meta property="og:title" content={siteTitle} />
        <meta property="og:description" content={siteDescription} />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={pageUrl} />
        <meta property="og:locale" content={lang === 'ar' ? 'ar_EG' : 'en_US'} />
        {alternates.length > 0 && (
          <meta property="og:locale:alternate" content={lang === 'ar' ? 'en_US' : 'ar_EG'} />
        )}
        <meta property="og:image" content={ogImage} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={siteTitle} />
        <meta name="twitter:description" content={siteDescription} />
        <meta name="twitter:image" content={ogImage} />
        {twitterHandle && <meta name="twitter:creator" content={twitterHandle} />}
        {googleVerification && <meta name="google-site-verification" content={googleVerification} />}
        {noindex ? <meta name="robots" content="noindex, nofollow" /> : <link rel="canonical" href={pageUrl} />}
        {alternates.map((alt) => (
          <link key={alt.hrefLang} rel="alternate" hrefLang={alt.hrefLang} href={alt.href} />
        ))}
        {!noindex && structuredData && structuredData !== 'null' && (
          <script type="application/ld+json">{structuredData}</script>
        )}
      </Helmet>

      {shouldHide ? children : (
        <div className="d-site">
          <ContactProvider>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-[100] focus:px-4 focus:py-2 focus:bg-[var(--ink)] focus:text-[var(--bg)]"
          >
            {t('layout.skip')}
          </a>
          <PublicChrome />
          {settingsError && (
            <div className="d-wrap">
              <LoadError
                title={t('layout.settingsError')}
                message={settingsError}
                onRetry={loadSettings}
              />
            </div>
          )}
          <main id="main-content" tabIndex={-1} className="outline-none">
            {children}
          </main>
          {consentRequired && !analyticsOff && consent === null && (
            <ConsentBanner onChoice={onConsentChoice} />
          )}
          </ContactProvider>
        </div>
      )}
    </>
  );
};

export default Layout;
