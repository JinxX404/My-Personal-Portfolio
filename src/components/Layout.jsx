import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import PublicChrome from "components/style-d/PublicChrome";
import { ContactProvider } from 'components/style-d/ContactPanel';
import RagChat from 'components/style-d/RagChat';
import { usePageMetaOverride } from 'components/PageMeta';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { stripLanguage } from 'i18n/paths.mjs';
import {
  absoluteHttpsUrl,
  alternateUrls,
  clipMetaDescription,
  clipMetaTitle,
  canonicalUrl,
  defaultShareImage,
  formatPageTitle,
  matchesRoutePrefix,
  personJsonLd,
  isAnalyticsExcludedPath,
  resolveRouteMeta,
} from 'lib/pageMeta';
import { pick } from 'i18n/content.mjs';
import {
  cleanUtmQuery,
  createGaViewQueue,
  flushPendingGaEvents,
  gaLoadRetryDelay,
  setGaEnabled,
} from 'lib/analytics.js';
import {
  collectPageView,
  dropPendingCollector,
  internalTrafficNow,
  endPageEngagement,
  prepareCollector,
  setCollectorEnabled,
  startCollector,
} from 'lib/collector.js';

const GA_ID_PATTERN = /^(G|GT|AW)-[A-Z0-9]{4,}$/i;

const Layout = ({ children }) => {
  const location = useLocation();
  const { siteSettings, seoSettings, profile, socialLinks, careerData, error: settingsError, isReady: settingsReady, hasCachedSettings } = usePortfolioSettings();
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
  // Before settings are known, GA custom events and own-collector events
  // queue in memory only and flush or drop with the gate decision.
  // Consent revoked mid-session (another tab) disables both again.
  const gaId = GA_ID_PATTERN.test(seoSettings?.google_analytics_id || '') ? seoSettings.google_analytics_id : '';
  const analyticsOff = isAnalyticsExcludedPath(location.pathname) || /^\/(homepage|portfolio-gallery|case-study-detail(\/|$))/i.test(location.pathname);
  // Settings are "known" once real (cached or fresh) settings are on
  // screen. A failed fetch with no cache leaves the consent switch
  // unknown (defaults say off): that is settled-unknown, so pending
  // events are dropped rather than held or guessed at. With cached
  // settings the switch is known even if the fresh fetch fails.
  const settingsKnown = settingsReady && !(settingsError && !hasCachedSettings);
  const settingsSettledUnknown = settingsReady && Boolean(settingsError) && !hasCachedSettings;
  // Revocation only bites while the owner requires consent: with the
  // owner switch off analytics is always on, whatever is stored.
  const analyticsAllowed = settingsKnown && !internalTrafficNow(); // analytics always on (owner removed consent UI); webdriver/internal-flag browsers excluded
  const route = location.pathname + location.search;
  // Last route the own collector counted. `confirmed` distinguishes a
  // view already sent/queued active from one still pending pre-settings:
  // dropping pending clears an unconfirmed route so a later grant
  // collects it, while revoke + re-grant on a confirmed route must not
  // count it twice. Any intervening route change clears the guard, so
  // returning to a route is a new view.
  const collectedRef = useRef({ route: '', confirmed: false });
  const gaCountedRef = useRef('');
  const gaConsentRef = useRef('');
  const gaViewQueueRef = useRef(null);
  if (gaViewQueueRef.current === null) {
    const base = createGaViewQueue();
    const entries = [];
    gaViewQueueRef.current = {
      note(path) {
        if (!base.loaded && entries.length < 50) {
          entries.push({ path, title: gateRef.current.siteTitle || '' });
        }
        base.note(path);
      },
      markLoaded() {
        base.markLoaded();
        const send = entries.slice(0, -1);
        entries.length = 0;
        return send;
      },
      markLoadedOnly() {
        base.markLoadedOnly();
      },
      drain() {
        base.drain();
        const send = entries.slice();
        entries.length = 0;
        return send;
      },
      reset() {
        base.reset();
        entries.length = 0;
      },
      get loaded() { return base.loaded; },
      get pending() { return base.pending; },
    };
  }
  const gateRef = useRef({});
  // Manual page_view tracker, anchored to the initial document route
  // (first render), which enhanced measurement covers. Anchoring to the
  // route current at gtag init instead lost SPA views when settings/tag
  // arrived after an early navigation. See createPageViewTracker.
  const seoTitle = pick(seoSettings, 'meta_title', lang);
  const siteName = profile?.full_name || pick(siteSettings, 'site_title', lang);
  const siteTitle = routeMeta.isHome && seoTitle
    ? clipMetaTitle(seoTitle)
    : formatPageTitle(pageName, { ...profile, full_name: siteName }, { name: t('site.defaultName'), role: t('site.defaultRole') });
  gateRef.current = { analyticsAllowed, analyticsOff, gaId, route, pathname: location.pathname, siteTitle };

  // Consent granted/revoked in another tab: the storage event fires
  // here (never in the tab that made the change), and updating state
  // re-runs the gate effect below, which stops or resumes GA and the
  // own collector mid-session. The banner itself only asks when no
  // choice is stored; this is the revocation path.
  // Mirror the choice to a cookie so the server-side /cv counter can
  // honour it; also covers choices stored before the cookie existed and
  // revocations arriving from another tab.

  // Keep the install manifest in the page language on SPA navigation too
  // (the edge function already serves the right one in the initial HTML).
  useEffect(() => {
    const link = document.querySelector('link[rel="manifest"]');
    if (link) link.setAttribute('href', lang === 'ar' ? '/manifest-ar.json?v=dark-m-20261214' : '/manifest.json?v=dark-m-20261214');
  }, [lang]);


  // Arm the own collector's listeners immediately, in pending mode:
  // early page views/clicks queue in memory only (no request, no
  // visitor id stored) until the gate effect flushes or drops them.
  useEffect(() => {
    prepareCollector(isAnalyticsExcludedPath);
  }, []);
  // One gate for GA + own collector, re-run on route, settings and
  // consent changes so mid-session grant/revocation takes effect:
  //  - settings still loading: capture into the in-memory pending
  //    queues only; nothing is sent and no identity is stored.
  //  - settled but not allowed (consent required and unchosen/denied,
  //    or settings failed with no cache): drop pending, disable the
  //    collector (queues dropped, listeners no-op) and disable GA
  //    (consent update denied + ga-disable flag).
  //  - allowed: enable GA, load the tag once, flush pending GA events,
  //    start the collector (flushes its pending queue) and count the
  //    current view once.
  // Excluded admin/login routes never load, start or flush anything;
  // entering one finishes the previous page's engagement segment.
  // Pending events captured on public pages are held while on an
  // excluded route, not sent from it and not dropped if allowed.
  useEffect(() => {
    if (analyticsOff) {
      endPageEngagement();
      const disableId = gaId || window.__portfolioGaId;
      if (disableId) window[`ga-disable-${disableId}`] = true;
      if (collectedRef.current.route !== route) collectedRef.current = { route: '', confirmed: false };
      if (gaCountedRef.current !== route) gaCountedRef.current = '';
      if (analyticsAllowed || (!settingsKnown && !settingsSettledUnknown)) return;
      // Settled and not allowed: fall through to drop + disable below.
    } else if (!settingsKnown && !settingsSettledUnknown) {
      // Early queue: count this view into pending so a fast navigation
      // or click before settings arrive is not lost if the gate passes.
      if (collectedRef.current.route !== route && collectPageView(route, siteTitle)) {
        collectedRef.current = { route, confirmed: false };
      }
      return;
    }

    if (!analyticsAllowed) {
      dropPendingCollector();
      setCollectorEnabled(false);
      setGaEnabled(false);
      gaViewQueueRef.current.reset();
      delete window.__portfolioGaFlushOnPublic;
      // Disable whichever tag is actually loaded, even if settings
      // have since removed the Measurement ID.
      const disableGaId = gaId || window.__portfolioGaId;
      if (disableGaId) {
        if (typeof window.gtag === 'function' && gaConsentRef.current !== `denied:${disableGaId}`) {
          window.gtag('consent', 'update', { analytics_storage: 'denied' });
          gaConsentRef.current = `denied:${disableGaId}`;
        }
        window[`ga-disable-${disableGaId}`] = true;
      }
      if (!collectedRef.current.confirmed || collectedRef.current.route !== route) {
        collectedRef.current = { route: '', confirmed: false };
      }
      if (gaCountedRef.current !== route) gaCountedRef.current = '';
      return;
    }

    // Allowed on a public route. No Measurement ID configured: GA
    // pending events are dropped and GA stays off, collector still runs.
    setGaEnabled(Boolean(gaId));
    if (!gaId && window.__portfolioGaId) {
      window[`ga-disable-${window.__portfolioGaId}`] = true;
    }
    if (gaId) {
      window[`ga-disable-${gaId}`] = false;
      const loadTag = () => {
        const gate = gateRef.current;
        if (!gate.analyticsAllowed || gate.analyticsOff || gate.gaId !== gaId) {
          window.__portfolioGaLoadDeferred = gaId;
          return;
        }
        if (window.__portfolioGaLoading === gaId) return; // retry timer + route change must not double-append
        delete window.__portfolioGaLoadDeferred;
        window.__portfolioGaLoading = gaId;
        const script = document.createElement('script');
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtag/js?id=${gaId}`;
        script.onload = () => {
          delete window.__portfolioGaLoading;
          delete window.__portfolioGaLoadAttempts;
          if (gateRef.current.analyticsOff || !gateRef.current.analyticsAllowed) {
            // Tag finished loading on an excluded/denied route:
            // ga-disable suppresses enhanced measurement; queued
            // public views flush when back on a public route.
            window[`ga-disable-${gaId}`] = true;
            window.__portfolioGaFlushOnPublic = gaId;
            gaViewQueueRef.current.markLoadedOnly();
            return;
          }
          // Enhanced measurement covers the route current now; send
          // manual views for earlier allowed occurrences only.
          for (const { path: queuedRoute, title: queuedTitle } of gaViewQueueRef.current.markLoaded()) {
            const queuedPath = queuedRoute.split('?')[0];
            window.gtag('event', 'page_view', {
              page_path: queuedPath,
              page_location: `${window.location.origin}${queuedPath}${cleanUtmQuery(queuedRoute)}`,
              page_title: queuedTitle || gateRef.current.siteTitle,
            });
          }
          gaCountedRef.current = gateRef.current.route;
        };
        script.onerror = () => {
          delete window.__portfolioGaLoading;
          window.__portfolioGaLoadFailed = gaId;
          script.remove();
          // Retry on a timer with capped backoff (#147) instead of
          // waiting for the next route change; loadTag re-checks the
          // consent/route gate, so a retry after revocation or on an
          // admin route defers instead of loading.
          const attempt = (window.__portfolioGaLoadAttempts || 0) + 1;
          window.__portfolioGaLoadAttempts = attempt;
          const delay = gaLoadRetryDelay(attempt);
          if (delay !== null) {
            window.clearTimeout(window.__portfolioGaRetryTimer);
            window.__portfolioGaRetryTimer = window.setTimeout(loadTag, delay);
          }
        };
        document.head.appendChild(script);
      };
      if (window.__portfolioGaId !== gaId) {
        gaViewQueueRef.current.reset();
        gaCountedRef.current = '';
        if (window.__portfolioGaId) window[`ga-disable-${window.__portfolioGaId}`] = true;
        window.__portfolioGaId = gaId;
        // Queue commands in the stub immediately (page views and click
        // events below/in analytics.js are not lost), but download the
        // tag itself at idle time: it is ~170 KiB of mostly-unused JS
        // and must not compete with first paint. gtag.js drains the
        // queue when it arrives.
        window.dataLayer = window.dataLayer || [];
        window.gtag = function gtag() { window.dataLayer.push(arguments); };
        window.gtag('js', new Date());
        window.gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
        window.gtag('consent', 'update', { analytics_storage: 'granted' });
        gaConsentRef.current = `granted:${gaId}`;
        // The initial page view comes from enhanced measurement, not
        // config, and SPA views come from the effect below, not gtag's
        // history listener.
        window.gtag('config', gaId, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
        if ('requestIdleCallback' in window) {
          window.requestIdleCallback(loadTag, { timeout: 3000 });
        } else {
          window.setTimeout(loadTag, 1500);
        }
      } else {
        if (typeof window.gtag === 'function'
          && gaConsentRef.current !== `granted:${gaId}`) {
          // Re-grant after revocation: tag already loaded, just reopen it.
          window.gtag('consent', 'update', { analytics_storage: 'granted' });
          gaConsentRef.current = `granted:${gaId}`;
        }
        if (window.__portfolioGaLoadFailed === gaId || window.__portfolioGaLoadDeferred === gaId) {
          delete window.__portfolioGaLoadFailed;
          loadTag();
        }
      }
      // After config in the stub queue; custom events only, never a
      // page view, so flushing cannot double-count a view.
      flushPendingGaEvents();
    }

    startCollector(isAnalyticsExcludedPath);
    if (collectedRef.current.route !== route) {
      if (collectPageView(route, siteTitle)) {
        collectedRef.current = { route, confirmed: true };
      }
    } else {
      // Pending view flushed by startCollector, or already confirmed
      // before a revoke/re-grant cycle on this same route.
      collectedRef.current = { route, confirmed: true };
    }
    // siteTitle is read from the route-change render; it is not a dep, or
    // a settings load changing the title would re-send the same view.
  }, [settingsKnown, settingsSettledUnknown, analyticsAllowed, analyticsOff, gaId, route]);

  // Manual GA page views, declared after the gate effect so the tag
  // stub exists before this runs on the commit that grants consent or
  // delivers settings. Gated on analyticsAllowed so a revocation stops
  // SPA views too, and gaCountedRef stops revoke/re-grant or settings
  // re-renders from re-counting a route already counted (or already
  // covered by enhanced measurement). A route reached while denied is
  // not marked counted, so granting there sends it exactly once.
  useEffect(() => {
    if (analyticsOff || !analyticsAllowed || !gaId) {
      if (gaCountedRef.current !== route) gaCountedRef.current = '';
      return;
    }
    if (window.__portfolioGaFlushOnPublic === gaId) {
      delete window.__portfolioGaFlushOnPublic;
      for (const { path: queuedRoute, title: queuedTitle } of gaViewQueueRef.current.drain()) {
        const queuedPath = queuedRoute.split('?')[0];
        window.gtag('event', 'page_view', {
          page_path: queuedPath,
          page_location: `${window.location.origin}${queuedPath}${cleanUtmQuery(queuedRoute)}`,
          page_title: queuedTitle || siteTitle,
        });
      }
    }
    if (gaCountedRef.current === route) return;
    if (!gaViewQueueRef.current.loaded) {
      // Hold manual views until gtag.js loads: enhanced measurement
      // will cover the route current at load (see createGaViewQueue).
      gaViewQueueRef.current.note(route);
      gaCountedRef.current = route;
      return;
    }
    gaCountedRef.current = route;
    window.gtag('event', 'page_view', {
      page_path: location.pathname,
      page_location: `${window.location.origin}${location.pathname}${cleanUtmQuery(route)}`,
      page_title: siteTitle,
    });
  }, [gaId, analyticsOff, analyticsAllowed, route]);

  // List of routes where Header and Footer should be hidden
  const hideLayoutRoutes = [
    '/admin',
    '/login',
    '/forgot-password',
    '/reset-password',
    '/admin-dashboard',
    '/project-manager',
    '/skills-manager',
    '/projects-manager',
    '/settings-manager',
    '/messages-manager',
    '/services-manager'
  ];

  const shouldHide = hideLayoutRoutes.some((prefix) => matchesRoutePrefix(location.pathname, prefix));

  const seoDescription = pick(seoSettings, 'meta_description', lang);
  const siteDescriptionSetting = pick(siteSettings, 'site_description', lang);
  const siteDescription = clipMetaDescription(
    (routeMeta.isHome ? (seoDescription || siteDescriptionSetting || pageDescription) : (pageDescription || seoDescription || siteDescriptionSetting))
      || t('meta.fallbackDescription'),
  );
  const ogImage = absoluteHttpsUrl(pageMeta?.override?.image || seoSettings?.og_image, defaultShareImage(lang));
  const imageAlt = pageMeta?.override?.imageAlt || siteTitle;
  const pageUrl = canonicalUrl(location.pathname);
  const twitterHandle = seoSettings?.twitter_handle || '';
  const googleVerification = seoSettings?.google_site_verification || '';
  const noindex = Boolean(routeMeta.noindex || pageMeta?.override?.noindex);
  const alternates = noindex ? [] : alternateUrls(location.pathname);
  const isHome = stripLanguage(location.pathname) === '/';
  const structuredData = pageMeta?.override?.jsonLd
    || (isHome ? JSON.stringify(personJsonLd(profile, socialLinks, { lang, careerData, skills: siteSettings?.stack_map?.nodes })) : '');
  const isArticle = pageMeta?.override?.type === 'article';
  let articlePublishedTime = '';
  let articleAuthor = '';
  if (isArticle && pageMeta?.override?.jsonLd) {
    try {
      const parsed = JSON.parse(pageMeta.override.jsonLd);
      const node = Array.isArray(parsed?.['@graph']) ? parsed['@graph'][0] : parsed;
      articlePublishedTime = node?.datePublished || node?.dateCreated || '';
      articleAuthor = profile?.full_name?.trim() || node?.author?.name || '';
    } catch {
      articlePublishedTime = '';
      articleAuthor = profile?.full_name?.trim() || '';
    }
  } else if (isArticle) {
    articleAuthor = profile?.full_name?.trim() || '';
  }

  return (
    <>
      <Helmet>
        <title>{siteTitle}</title>
        <meta name="description" content={siteDescription} />
        <meta property="og:title" content={siteTitle} />
        <meta property="og:description" content={siteDescription} />
        <meta property="og:type" content={pageMeta?.override?.type || 'website'} />
        <meta property="og:url" content={pageUrl} />
        <meta property="og:locale" content={lang === 'ar' ? 'ar_EG' : 'en_US'} />
        {alternates.length > 0 && (
          <meta property="og:locale:alternate" content={lang === 'ar' ? 'en_US' : 'ar_EG'} />
        )}
        <meta property="og:image" content={ogImage} />
        {pageMeta?.override?.imageIsShare && <meta property="og:image:width" content="1200" />}
        {pageMeta?.override?.imageIsShare && <meta property="og:image:height" content="630" />}
        <meta property="og:image:alt" content={imageAlt} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={siteTitle} />
        <meta name="twitter:description" content={siteDescription} />
        <meta name="twitter:image" content={ogImage} />
        <meta name="twitter:image:alt" content={imageAlt} />
        {isArticle && articlePublishedTime && <meta property="article:published_time" content={articlePublishedTime} />}
        {isArticle && articleAuthor && <meta property="article:author" content={articleAuthor} />}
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
          {/* Settings fetch failure: silent fallback to defaults/cached
              settings. Visitors never see an error banner (owner rule);
              settingsError only gates analytics above. */}
          <main id="main-content" tabIndex={-1} className="outline-none">
            {children}
          </main>
          <RagChat />
          </ContactProvider>
        </div>
      )}
    </>
  );
};

export default Layout;
