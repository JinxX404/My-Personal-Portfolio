import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import TurnstileField, { turnstileSiteKey } from 'components/TurnstileField';
import { useI18n } from 'i18n/I18nContext';
import { contactPayload } from 'lib/styleD.mjs';
import { submitContactForm } from 'services/contactService';
import { trackEvent } from 'lib/analytics.js';
import { analyticsIds } from 'lib/collector.js';

const ContactContext = createContext(() => {});

export function useContactPanel() {
  return useContext(ContactContext);
}

function formatContactError(rawError, lang, t) {
  const detail = typeof rawError === 'string' ? rawError.trim() : '';
  if (!detail) return t('contact.form.sendFailed');
  if (lang !== 'ar') return detail;
  if (/too many requests/i.test(detail)) return 'طلبات كثيرة جدًا. حاول مرة أخرى بعد قليل.';
  if (/captcha/i.test(detail)) return t('contact.form.errCaptcha');
  if (/network error/i.test(detail)) return t('loadError.message');
  if (/failed to send|could not send/i.test(detail)) return t('contact.form.sendFailed');
  return detail;
}

const ContactPanel = ({ open, onClose }) => {
  const { t, lang, lp } = useI18n();
  const dialogRef = useRef(null);
  const sentRef = useRef(null);
  const openerRef = useRef(null);
  const wasOpenRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const closedSessionRef = useRef(!open);
  const sessionIdRef = useRef(0);
  const titleId = useId();
  const [fields, setFields] = useState({ name: '', email: '', subject: '', message: '', turnstileToken: '' });
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState('idle');
  const [errorText, setErrorText] = useState('');
  // Bumped after a failed send so TurnstileField resets the widget for a fresh token.
  const [captchaReset, setCaptchaReset] = useState(0);
  const sendingRef = useRef(false);
  const captchaRequired = Boolean(turnstileSiteKey());
  // Contact funnel (#104): form_start on first interaction, one
  // form_field_interaction per field, submit attempt / validation /
  // failure alongside the existing generate_lead on confirmed send.
  // Field names only — never values or message content.
  const funnelRef = useRef({ started: false, fields: new Set() });
  const noteField = (name) => {
    if (!['name', 'email', 'subject', 'message'].includes(name)) return;
    if (!funnelRef.current.started) {
      funnelRef.current.started = true;
      trackEvent('form_start', { method: 'contact_form', language: lang, location: 'contact_form', field: name });
    }
    if (!funnelRef.current.fields.has(name)) {
      funnelRef.current.fields.add(name);
      trackEvent('form_field_interaction', { method: 'contact_form', language: lang, location: 'contact_form', field: name });
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (open) {
      if (!wasOpenRef.current) {
        openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        sessionIdRef.current += 1;
        closedSessionRef.current = false;
        if (!sendingRef.current) setStatus('idle');
      }
      if (!dialog.open) dialog.showModal();
      dialog.querySelector('input[name="name"]')?.focus();
    } else {
      if (dialog.open) dialog.close();
      if (wasOpenRef.current) {
        const opener = openerRef.current;
        openerRef.current = null;
        if (opener?.isConnected) opener.focus();
      }
    }
    wasOpenRef.current = open;
    return undefined;
  }, [open]);

  useEffect(() => {
    if (open && status === 'sent') sentRef.current?.focus();
  }, [open, status]);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  const close = () => {
    if (closedSessionRef.current) return;
    closedSessionRef.current = true;
    funnelRef.current = { started: false, fields: new Set() };
    // Closing mid-send must not allow reopening to show a stale sent state
    // or double-send while the first request is still in flight.
    if (!sendingRef.current) setStatus('idle');
    setErrors({});
    setErrorText('');
    // A Turnstile token is single use: never carry one across a close/reopen.
    setFields((current) => ({ ...current, turnstileToken: '' }));
    onClose();
  };

  const onChange = (event) => {
    const { name, value } = event.target;
    noteField(name);
    setFields((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: '' }));
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    // The button disables while sending, but Enter in a field can still
    // resubmit the form: a second send would count a second lead.
    if (status === 'sending' || sendingRef.current) return;
    trackEvent('form_submit_attempt', { method: 'contact_form', language: lang, location: 'contact_form' });
    const draft = contactPayload(fields, { subjectFallback: t('d.subjectFallback'), captchaRequired });
    setErrors(draft.errors);
    if (!draft.ok) {
      const first = ['name', 'email', 'subject', 'message'].find((key) => draft.errors[key]);
      if (first) dialogRef.current?.querySelector(`[name="${first}"]`)?.focus();
      trackEvent('form_validation_failed', {
        method: 'contact_form', language: lang, location: 'contact_form',
        field: Object.keys(draft.errors).find((key) => draft.errors[key]) || 'unknown',
      });
      return;
    }
    const submitSession = sessionIdRef.current;
    setStatus('sending');
    sendingRef.current = true;
    setErrorText('');
    // Analytics ids join the server-verified generate_lead row (written
    // by contact-submit after the save) to this session's funnel.
    const result = await submitContactForm({
      ...draft.payload, ...analyticsIds(), lang,
      path: typeof window !== 'undefined' ? window.location.pathname : '/',
    });
    sendingRef.current = false;
    if (result.success) {
      setStatus(openRef.current && sessionIdRef.current === submitSession ? 'sent' : 'idle');
      setFields({ name: '', email: '', subject: '', message: '', turnstileToken: '' });
      // Only after the server confirms the message was saved: a failed
      // Turnstile check or send error must not count as a lead.
      trackEvent('generate_lead', { method: 'contact_form', language: lang, location: 'contact_form' });
      return;
    }
    trackEvent('form_submit_failed', { method: 'contact_form', language: lang, location: 'contact_form', outcome: 'send_failed' });
    setStatus('idle');
    // The token just sent is single use and already spent: drop it and reset
    // the widget so the retry gets a fresh token without reloading the page.
    setFields((current) => ({ ...current, turnstileToken: '' }));
    setCaptchaReset((count) => count + 1);
    if (openRef.current && sessionIdRef.current === submitSession) {
      if (result.code === 'validation_failed' && result.field) {
        const keyByField = {
          name: fields.name.trim().length < 2 ? 'contact.form.errNameShort' : 'contact.form.errNameLong',
          email: fields.email.trim().length > 254 ? 'contact.form.errEmailLong' : 'contact.form.errEmailInvalid',
          subject: 'contact.form.errSubjectLong',
          message: fields.message.trim().length < 10 ? 'contact.form.errMessageShort' : 'contact.form.errMessageLong',
          phone: 'contact.form.errPhoneLong',
        };
        const key = keyByField[result.field];
        if (key) {
          setErrors((current) => ({ ...current, [result.field]: key }));
          dialogRef.current?.querySelector(`[name="${result.field}"]`)?.focus();
        } else setErrorText(formatContactError(result.error, lang, t));
      } else {
        setErrorText(formatContactError(result.error, lang, t));
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="d-sheet"
      aria-modal="true"
      aria-labelledby={titleId}
      onClose={close}
      onMouseDown={(event) => { if (event.target === dialogRef.current) close(); }}
    >
      <div className="panel">
        <div className="d-sheet-h">
          <h2 id={titleId}>{t('d.sendMessage')}</h2>
          <button type="button" onClick={close}>{t('d.contactClose')}</button>
        </div>
        {status === 'sent' ? (
          <p className="d-sheet-note" role="status" tabIndex={-1} ref={sentRef}>{t('d.sent')}</p>
        ) : (
          <form onSubmit={onSubmit} noValidate>
            <label>
              {t('contact.form.name')}
              <input name="name" onFocus={() => noteField('name')} value={fields.name} onChange={onChange} autoComplete="name" required aria-invalid={errors.name ? 'true' : 'false'} aria-describedby={errors.name ? `${titleId}-name-err` : undefined} />
              {errors.name && <span className="err" id={`${titleId}-name-err`} role="alert">{t(errors.name)}</span>}
            </label>
            <label>
              {t('contact.form.email')}
              <input name="email" onFocus={() => noteField('email')} type="email" value={fields.email} onChange={onChange} autoComplete="email" dir="ltr" required aria-invalid={errors.email ? 'true' : 'false'} aria-describedby={errors.email ? `${titleId}-email-err` : undefined} />
              {errors.email && <span className="err" id={`${titleId}-email-err`} role="alert">{t(errors.email)}</span>}
            </label>
            <label>
              {t('contact.form.subject')} ({t('d.optional')})
              <input name="subject" onFocus={() => noteField('subject')} value={fields.subject} onChange={onChange} aria-invalid={errors.subject ? 'true' : 'false'} aria-describedby={errors.subject ? 'contact-subject-error' : undefined} />
              {errors.subject && <span className="err" id="contact-subject-error" role="alert">{t(errors.subject)}</span>}
            </label>
            <label>
              {t('contact.form.message')}
              <textarea name="message" onFocus={() => noteField('message')} rows={6} value={fields.message} onChange={onChange} required aria-invalid={errors.message ? 'true' : 'false'} aria-describedby={errors.message ? `${titleId}-message-err` : undefined} />
              {errors.message && <span className="err" id={`${titleId}-message-err`} role="alert">{t(errors.message)}</span>}
            </label>
            {captchaRequired && open && (
              <div>
                <TurnstileField
                  resetSignal={captchaReset}
                  onToken={(token) => {
                    setFields((current) => ({ ...current, turnstileToken: token }));
                    if (token) setErrors((current) => ({ ...current, captcha: '' }));
                  }}
                  onCaptchaInvalid={() => setErrors((current) => ({ ...current, captcha: 'contact.form.errCaptcha' }))}
                />
                {errors.captcha && <span className="err" role="alert">{t(errors.captcha)}</span>}
              </div>
            )}
            {errorText && <p className="err" role="alert">{errorText}</p>}
            <button type="submit" className="go" disabled={status === 'sending'}>
              {status === 'sending' ? t('contact.form.sending') : t('contact.form.send')}
            </button>
          </form>
        )}
        <p style={{ marginTop: 12, fontSize: 13, color: 'var(--mute)' }}>
          <Link
            to={lp('/privacy')}
            onClick={close}
            style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, textDecoration: 'underline', textUnderlineOffset: '0.32em' }}
          >
            {t('nav.privacy')}
          </Link>
        </p>
      </div>
    </dialog>
  );
};

export function ContactProvider({ children }) {
  const [open, setOpen] = useState(false);
  const openPanel = useCallback(() => setOpen(true), []);
  const closePanel = useCallback(() => setOpen(false), []);
  return (
    <ContactContext.Provider value={openPanel}>
      {children}
      <ContactPanel open={open} onClose={closePanel} />
    </ContactContext.Provider>
  );
}
