(function () {
  document.documentElement.classList.add('js');
  try {
    var storageKey = 'portfolio-theme-preference';
    var stored = localStorage.getItem(storageKey);
    var systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var theme = stored === 'light' || stored === 'dark' ? stored : (systemDark ? 'dark' : 'light');
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    var color = theme === 'dark' ? '#0F0F0E' : '#EDEBE5';
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
      meta.setAttribute('content', color);
    });
  } catch (err) {
    console.warn('Theme initialisation failed', err);
  }
})();

// Letter reveals and scroll motion. Reduced motion stays on the final frame.
(function () {
  try {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.documentElement.classList.add('anim');
    }
  } catch (err) {
    console.warn('Motion initialisation failed', err);
  }
})();

// Language and direction before the first paint (React keeps them in sync
// afterwards). English lives at the plain URLs, Arabic under /ar. A visitor who
// picked Arabic before is sent to the Arabic copy of a public page, without a
// reload, before the app reads the URL. Keep the page list in step with
// src/i18n/paths.mjs.
(function () {
  try {
    var path = location.pathname;
    var isArabic = path === '/ar' || path.indexOf('/ar/') === 0;
    var localized = /^\/($|projects(\/[^/]+)?\/?$|about-story\/?$|privacy\/?$)/;
    if (!isArabic && localized.test(path) && localStorage.getItem('portfolio-language') === 'ar') {
      history.replaceState(history.state, '', (path === '/' ? '/ar' : '/ar' + path) + location.search + location.hash);
      isArabic = true;
    }
    document.documentElement.lang = isArabic ? 'ar' : 'en';
    document.documentElement.dir = isArabic ? 'rtl' : 'ltr';
    if (isArabic) {
      // Arabic pages paint in Alexandria; start those two files now
      // instead of waiting for React to render Arabic text. English pages
      // preload Archivo + JetBrains Mono statically in index.html.
      ['/fonts/alexandria-arabic.woff2', '/fonts/alexandria-latin.woff2'].forEach(function (href) {
        var link = document.createElement('link');
        link.rel = 'preload';
        link.as = 'font';
        link.type = 'font/woff2';
        link.crossOrigin = 'anonymous';
        link.href = href;
        document.head.appendChild(link);
      });
    }
  } catch (err) {
    console.warn('Language initialisation failed', err);
  }
})();

// Non-critical fonts (Inter, IBM Plex Sans Arabic, JetBrains Mono 400):
// they serve the admin, toasts, error pages and share-image generation,
// not the public first paint, so they load at idle time instead of
// blocking it. The critical families are declared inline in index.html.
// Injected from here rather than an inline onload handler because the
// Content-Security-Policy allows no inline scripts.
(function () {
  try {
    var load = function () {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/fonts-deferred.css';
      document.head.appendChild(link);
    };
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(load, { timeout: 2500 });
    } else {
      window.setTimeout(load, 1200);
    }
  } catch (err) {
    console.warn('Deferred font loading failed', err);
  }
})();
