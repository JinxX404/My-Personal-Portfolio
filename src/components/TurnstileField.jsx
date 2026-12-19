import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from 'i18n/I18nContext';
import { useTheme } from 'context/ThemeContext';

export function turnstileSiteKey() {
  const key = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  if (typeof key !== 'string') return '';
  const trimmed = key.trim();
  if (!trimmed || trimmed.includes('your_')) return '';
  return trimmed;
}

/**
 * Renders nothing when VITE_TURNSTILE_SITE_KEY is unset, so the contact form
 * keeps working in local and production environments that have not enabled Turnstile.
 *
 * `resetSignal`: bump it to reset the widget (fresh challenge, fresh token).
 * Turnstile tokens are single use, so the form bumps it after a failed send.
 * `onCaptchaInvalid`: fired when the widget errors or the token expires, so
 * the form can tell the visitor to complete the captcha again.
 */
const TurnstileField = ({ onToken, resetSignal = 0, onCaptchaInvalid }) => {
  const siteKey = turnstileSiteKey();
  const { lang, t } = useI18n();
  const { theme } = useTheme();
  const widgetTheme = theme === 'dark' ? 'dark' : 'light';
  const containerRef = useRef(null);
  const widgetIdRef = useRef(undefined);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const onCaptchaInvalidRef = useRef(onCaptchaInvalid);
  onCaptchaInvalidRef.current = onCaptchaInvalid;

  useEffect(() => {
    if (!siteKey || !containerRef.current) return undefined;

    let widgetId;
    let cancelled = false;

    const renderWidget = () => {
      if (cancelled || !window.turnstile || !containerRef.current) return;
      widgetId = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: widgetTheme,
        language: lang,
        callback: (token) => onTokenRef.current(token || ''),
        'expired-callback': () => {
          onTokenRef.current('');
          onCaptchaInvalidRef.current?.();
        },
        'error-callback': () => {
          onTokenRef.current('');
          onCaptchaInvalidRef.current?.();
        },
      });
      widgetIdRef.current = widgetId;
    };

    const existing = document.getElementById('cf-turnstile-script');
    if (!existing) {
      const script = document.createElement('script');
      script.id = 'cf-turnstile-script';
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    // A blocked script must not poll forever: give up after 15s, drop the
    // dead script element so a retry can load it again, and say so.
    const deadline = Date.now() + 15000;
    const timer = window.setInterval(() => {
      if (window.turnstile) {
        window.clearInterval(timer);
        renderWidget();
      } else if (Date.now() > deadline) {
        window.clearInterval(timer);
        document.getElementById('cf-turnstile-script')?.remove();
        if (!cancelled) {
          setLoadFailed(true);
          onCaptchaInvalidRef.current?.();
        }
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (widgetId !== undefined && window.turnstile) {
        window.turnstile.remove(widgetId);
      }
      widgetIdRef.current = undefined;
    };
  }, [siteKey, lang, widgetTheme, attempt]);

  // Fresh challenge after a failed send: the old token is single use and
  // already spent, so reset the widget and drop the token. The widget
  // issues a new token through its callback.
  useEffect(() => {
    if (!resetSignal) return;
    if (widgetIdRef.current !== undefined && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
      onTokenRef.current('');
    }
  }, [resetSignal]);

  if (!siteKey) return null;

  if (loadFailed) {
    return (
      <div className="min-h-[65px]">
        <p className="err" role="alert">{lang === 'ar' ? 'تعذّر تحميل التحقق.' : 'The captcha could not load.'}</p>
        <button
          type="button"
          className="d-retry"
          style={{ marginTop: 8 }}
          onClick={() => { setLoadFailed(false); setAttempt((n) => n + 1); }}
        >
          {t('loadError.retry')}
        </button>
      </div>
    );
  }
  return <div ref={containerRef} className="min-h-[65px]" />;
};

export default TurnstileField;
