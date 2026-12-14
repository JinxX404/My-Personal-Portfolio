import React, { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import TurnstileField, { turnstileSiteKey } from 'components/TurnstileField';
import { useI18n } from 'i18n/I18nContext';
import { contactPayload } from 'lib/styleD.mjs';
import { submitContactForm } from 'services/contactService';
import { trackEvent } from 'lib/analytics.js';

const ContactContext = createContext(() => {});

export function useContactPanel() {
  return useContext(ContactContext);
}

const ContactPanel = ({ open, onClose }) => {
  const { t, lang } = useI18n();
  const dialogRef = useRef(null);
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
    if (open && !dialog.open) dialog.showModal();
    if (open) dialog.querySelector('input[name="name"]')?.focus();
    if (!open && dialog.open) dialog.close();
    return undefined;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  const close = () => {
    funnelRef.current = { started: false, fields: new Set() };
    // Closing mid-send must not reset to idle: reopening and resubmitting
    // would double-send while the first request is still in flight.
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
      const first = ['name', 'email', 'message'].find((key) => draft.errors[key]);
      if (first) dialogRef.current?.querySelector(`[name="${first}"]`)?.focus();
      trackEvent('form_validation_failed', {
        method: 'contact_form', language: lang, location: 'contact_form',
        field: Object.keys(draft.errors).find((key) => draft.errors[key]) || 'unknown',
      });
      return;
    }
    setStatus('sending');
    sendingRef.current = true;
    setErrorText('');
    const result = await submitContactForm(draft.payload);
    sendingRef.current = false;
    if (result.success) {
      setStatus('sent');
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
    setErrorText(t('contact.form.sendFailed'));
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
          <p className="d-sheet-note" role="status" tabIndex={-1} ref={(el) => el?.focus()}>{t('d.sent')}</p>
        ) : (
          <form onSubmit={onSubmit} noValidate>
            <label>
              {t('contact.form.name')}
              <input name="name" onFocus={() => noteField('name')} value={fields.name} onChange={onChange} autoComplete="name" maxLength={120} required aria-invalid={errors.name ? 'true' : 'false'} aria-describedby={errors.name ? `${titleId}-name-err` : undefined} />
              {errors.name && <span className="err" id={`${titleId}-name-err`} role="alert">{t(errors.name)}</span>}
            </label>
            <label>
              {t('contact.form.email')}
              <input name="email" onFocus={() => noteField('email')} type="email" value={fields.email} onChange={onChange} autoComplete="email" dir="ltr" maxLength={254} required aria-invalid={errors.email ? 'true' : 'false'} aria-describedby={errors.email ? `${titleId}-email-err` : undefined} />
              {errors.email && <span className="err" id={`${titleId}-email-err`} role="alert">{t(errors.email)}</span>}
            </label>
            <label>
              {t('contact.form.subject')} ({t('d.optional')})
              <input name="subject" maxLength={200} onFocus={() => noteField('subject')} value={fields.subject} onChange={onChange} aria-invalid={errors.subject ? 'true' : 'false'} aria-describedby={errors.subject ? 'contact-subject-error' : undefined} />
              {errors.subject && <span className="err" id="contact-subject-error" role="alert">{t(errors.subject)}</span>}
            </label>
            <label>
              {t('contact.form.message')}
              <textarea name="message" onFocus={() => noteField('message')} rows={6} maxLength={5000} value={fields.message} onChange={onChange} required aria-invalid={errors.message ? 'true' : 'false'} aria-describedby={errors.message ? `${titleId}-message-err` : undefined} />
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
                {errors.captcha && <span className="err">{t(errors.captcha)}</span>}
              </div>
            )}
            {errorText && <p className="err" role="alert">{errorText}</p>}
            <button type="submit" className="go" disabled={status === 'sending'}>
              {status === 'sending' ? t('contact.form.sending') : t('contact.form.send')}
            </button>
          </form>
        )}
      </div>
    </dialog>
  );
};

export function ContactProvider({ children }) {
  const [open, setOpen] = useState(false);
  return (
    <ContactContext.Provider value={() => setOpen(true)}>
      {children}
      <ContactPanel open={open} onClose={() => setOpen(false)} />
    </ContactContext.Provider>
  );
}
