// Early JS error queue (issue #141). Loaded in <head> before the app
// bundle so a crash during startup is not lost: errors are held in
// memory only (never sent, never stored) until the analytics
// collector (src/lib/collector.js) drains this queue through its
// normal consent/exclusion/rate-limit gates — or drops it untouched
// when consent is denied. Once the collector installs its own
// listeners it sets __portfolioErrorCollectorActive and this script
// goes dormant, so no error is captured twice. Sanitising (emails,
// phones, URL queries, secrets) happens in the collector and again
// server-side; the caps here only bound memory.
(function () {
  try {
    if (window.__portfolioEarlyErrors) return;
    var queue = [];
    window.__portfolioEarlyErrors = queue;
    var cap = function (value, max) {
      return typeof value === 'string' ? value.slice(0, max) : '';
    };
    var push = function (entry) {
      if (window.__portfolioErrorCollectorActive) return;
      if (queue.length >= 5) return;
      entry.path = location.pathname;
      entry.ts = Date.now();
      queue.push(entry);
    };
    window.addEventListener('error', function (event) {
      // Resource-load errors (img/script) target the element and are
      // not JS errors.
      if (event.target && event.target !== window) return;
      push({
        kind: 'error',
        message: cap(event.message || (event.error && event.error.message), 500),
        stack: cap(event.error && event.error.stack, 2000),
        source: cap(event.filename, 500),
        line: event.lineno || 0,
        col: event.colno || 0,
      });
    });
    window.addEventListener('unhandledrejection', function (event) {
      var reason = event.reason;
      var message = '';
      var stack = '';
      if (reason && typeof reason === 'object') {
        message = cap(reason.message, 500);
        stack = cap(reason.stack, 2000);
      } else if (typeof reason === 'string') {
        message = cap(reason, 500);
      }
      push({ kind: 'unhandledrejection', message: message, stack: stack, source: '', line: 0, col: 0 });
    });
  } catch (err) {
    // Error reporting must never break the page it watches.
  }
})();
