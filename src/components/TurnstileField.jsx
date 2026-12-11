import React, { useEffect, useRef } from 'react';
import { useI18n } from 'i18n/I18nContext';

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
  const { lang } = useI18n();
  const containerRef = useRef(null);
  const widgetIdRef = useRef(undefined);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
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
        theme: 'auto',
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

    const timer = window.setInterval(() => {
      if (window.turnstile) {
        window.clearInterval(timer);
        renderWidget();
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
  }, [siteKey, lang]);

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

  return <div ref={containerRef} className="min-h-[65px]" />;
};

export default TurnstileField;
