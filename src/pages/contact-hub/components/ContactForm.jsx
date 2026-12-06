import React, { useState, useRef, useEffect } from 'react';
import PropTypes from 'prop-types';
import Icon from 'components/AppIcon';
import TurnstileField, { turnstileSiteKey } from 'components/TurnstileField';
import { useToast } from 'context/ToastContext';
import { submitContactForm } from 'services/contactService';
import { useI18n } from 'i18n/I18nContext';
import { budgetOptions as rangesFor, CURRENCIES, currencyOfBudget, defaultCurrency } from 'lib/budget.mjs';

const INQUIRY_OPTIONS = [
  { id: 'project', label: 'contact.form.typeProject', icon: 'Briefcase' },
  { id: 'general', label: 'contact.form.typeGeneral', icon: 'MessageCircle' },
];

const ContactForm = ({ selectedInquiryType, onInquiryTypeChange, initialSubject = '' }) => {
  const { error: showError } = useToast();
  const { t, lang } = useI18n();
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    company: '',
    phone: '',
    subject: '',
    message: '',
    budget: '',
    timeline: '',
  });

  const [currency, setCurrency] = useState(() => defaultCurrency(lang));
  const subjectTouched = useRef(false);

  useEffect(() => {
    if (!initialSubject || subjectTouched.current) return;
    setFormData((prev) => (prev.subject ? prev : { ...prev, subject: initialSubject }));
  }, [initialSubject]);

  const changeCurrency = (next) => {
    setCurrency(next);
    setFormData((prev) => {
      const owner = currencyOfBudget(prev.budget);
      return owner && owner !== next ? { ...prev, budget: '' } : prev;
    });
  };

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [errors, setErrors] = useState({});
  const [turnstileToken, setTurnstileToken] = useState('');
  const captchaEnabled = Boolean(turnstileSiteKey());

  const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const validateForm = () => {
    const newErrors = {};
    if (!formData.name.trim()) newErrors.name = 'contact.form.errName';
    if (!formData.email.trim()) newErrors.email = 'contact.form.errEmail';
    else if (!isValidEmail(formData.email)) newErrors.email = 'contact.form.errEmailInvalid';
    if (!formData.subject.trim()) newErrors.subject = 'contact.form.errSubject';
    if (!formData.message.trim()) newErrors.message = 'contact.form.errMessage';

    if (selectedInquiryType === 'project') {
      if (!formData.budget) newErrors.budget = 'contact.form.errBudget';
      if (!formData.timeline) newErrors.timeline = 'contact.form.errTimeline';
    }
    if (captchaEnabled && !turnstileToken) newErrors.captcha = 'contact.form.errCaptcha';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const timeoutRef = useRef(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsSubmitting(true);
    try {
      const result = await submitContactForm({
        ...formData,
        inquiryType: selectedInquiryType,
        turnstileToken,
      });

      if (result.success) {
        setIsSubmitting(false);
        setIsSubmitted(true);
        timeoutRef.current = setTimeout(() => {
          setIsSubmitted(false);
          setFormData({
            name: '',
            email: '',
            company: '',
            phone: '',
            subject: '',
            message: '',
            budget: '',
            timeline: '',
          });
        }, 3000);
      } else {
        setIsSubmitting(false);
        showError(lang === 'en' && result.error ? result.error : t('contact.form.sendFailed'));
      }
    } catch {
      setIsSubmitting(false);
      showError(t('contact.form.unexpected'));
    }
  };

  useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === 'subject') subjectTouched.current = true;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const getFormTitle = () => {
    const titles = {
      project: t('contact.form.titleProject'),
      general: t('contact.form.titleGeneral'),
    };
    return titles[selectedInquiryType] || t('contact.form.title');
  };

  const budgetOptions = [
    { value: '', label: t('contact.form.budgetSelect') },
    ...rangesFor(currency, lang),
  ];

  const timelineOptions = [
    { value: '', label: t('contact.form.timelineSelect') },
    { value: 'asap', label: t('contact.form.timelineAsap') },
    { value: '1-month', label: t('contact.form.timeline1m') },
    { value: '2-3-months', label: t('contact.form.timeline2to3') },
    { value: '3-6-months', label: t('contact.form.timeline3to6') },
    { value: 'flexible', label: t('contact.form.timelineFlexible') },
  ];

  const inputStyle = (hasError) => ({
    background: 'var(--bg)',
    color: 'var(--ink)',
    border: `1px solid ${hasError ? 'var(--acc)' : 'var(--line)'}`,
    borderRadius: '10px',
    padding: '11px 14px',
    width: '100%',
  });

  if (isSubmitted) {
    return (
      <div
        className="p-8 text-center border"
        style={{ background: 'var(--card)', borderColor: 'var(--line)', borderRadius: '12px' }}
      >
        <p className="mono mb-2" style={{ color: 'var(--acc)' }}>SENT</p>
        <h3 className="cond text-2xl mb-3">{t('contact.form.sentTitle')}</h3>
        <p className="text-sm" style={{ color: 'var(--mute)' }}>
          {t('contact.form.sentBody')}
        </p>
      </div>
    );
  }

  return (
    <div
      className="p-7 border"
      style={{ background: 'var(--card)', borderColor: 'var(--line)', borderRadius: '12px' }}
    >
      <div className="pb-4 mb-6 border-b" style={{ borderColor: 'var(--line)' }}>
        <h2 className="cond text-2xl mb-1">{getFormTitle()}</h2>
        <p className="text-sm" style={{ color: 'var(--mute)' }}>
          {t('contact.form.intro')}
        </p>
      </div>

      {onInquiryTypeChange && (
        <fieldset className="mb-6">
          <legend className="mono block mb-2" style={{ color: 'var(--mute)' }}>
            {t('contact.form.about')}
          </legend>
          <div
            className="inline-flex flex-wrap border overflow-hidden"
            style={{ borderColor: 'var(--line)', background: 'var(--bg)', borderRadius: '10px' }}
          >
            {INQUIRY_OPTIONS.map((option) => {
              const active = selectedInquiryType === option.id;
              return (
                <label
                  key={option.id}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs mono cursor-pointer transition-colors"
                  style={
                    active
                      ? { background: 'var(--ink)', color: 'var(--bg)' }
                      : { background: 'transparent', color: 'var(--mute)' }
                  }
                >
                  <input
                    type="radio"
                    name="inquiryType"
                    value={option.id}
                    checked={active}
                    onChange={() => onInquiryTypeChange(option.id)}
                    className="sr-only"
                  />
                  <Icon name={option.icon} size={14} strokeWidth={2} />
                  <span>{t(option.label)}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label htmlFor="name" className="mono block mb-2" style={{ color: 'var(--mute)' }}>
              {t('contact.form.name')} *
            </label>
            <input
              type="text"
              id="name"
              name="name"
              value={formData.name}
              onChange={handleChange}
              style={inputStyle(errors.name)}
              placeholder={t('contact.form.namePlaceholder')}
              dir="auto"
              required
              aria-required="true"
              aria-invalid={errors.name ? 'true' : 'false'}
            />
            {errors.name && (
              <p className="mt-1 text-xs" style={{ color: 'var(--acc)' }}>{t(errors.name)}</p>
            )}
          </div>

          <div>
            <label htmlFor="email" className="mono block mb-2" style={{ color: 'var(--mute)' }}>
              {t('contact.form.email')} *
            </label>
            <input
              type="email"
              id="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              style={inputStyle(errors.email)}
              placeholder="your@email.com"
              dir="ltr"
              required
              aria-required="true"
              aria-invalid={errors.email ? 'true' : 'false'}
            />
            {errors.email && (
              <p className="mt-1 text-xs" style={{ color: 'var(--acc)' }}>{t(errors.email)}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label htmlFor="company" className="mono block mb-2" style={{ color: 'var(--mute)' }}>
              {t('contact.form.company')}
            </label>
            <input
              type="text"
              id="company"
              name="company"
              value={formData.company}
              onChange={handleChange}
              style={inputStyle(false)}
              placeholder={t('contact.form.companyPlaceholder')}
              dir="auto"
            />
          </div>

          <div>
            <label htmlFor="phone" className="mono block mb-2" style={{ color: 'var(--mute)' }}>
              {t('contact.form.phone')}
            </label>
            <input
              type="tel"
              id="phone"
              name="phone"
              value={formData.phone}
              onChange={handleChange}
              style={inputStyle(false)}
              placeholder="+20 10 0000 0000"
              dir="ltr"
            />
          </div>
        </div>

        {selectedInquiryType === 'project' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <div className="flex items-center justify-between gap-3 mb-2">
                <label htmlFor="budget" className="mono" style={{ color: 'var(--mute)' }}>
                  {t('contact.form.budget')} *
                </label>
                <div
                  role="radiogroup"
                  aria-label={t('contact.form.currency')}
                  className="inline-flex border overflow-hidden text-xs mono"
                  style={{ borderColor: 'var(--line)', borderRadius: '6px' }}
                  data-budget-currency
                >
                  {CURRENCIES.map((code) => (
                    <button
                      key={code}
                      type="button"
                      role="radio"
                      aria-checked={currency === code}
                      onClick={() => changeCurrency(code)}
                      className="px-2.5 py-1 transition-colors"
                      style={
                        currency === code
                          ? { background: 'var(--ink)', color: 'var(--bg)' }
                          : { background: 'transparent', color: 'var(--mute)' }
                      }
                    >
                      {t(code === 'EGP' ? 'contact.form.currencyEgp' : 'contact.form.currencyUsd')}
                    </button>
                  ))}
                </div>
              </div>
              <select
                id="budget"
                name="budget"
                value={formData.budget}
                onChange={handleChange}
                style={inputStyle(errors.budget)}
                required
                aria-required="true"
                aria-invalid={errors.budget ? 'true' : 'false'}
              >
                {budgetOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {errors.budget && (
                <p className="mt-1 text-xs" style={{ color: 'var(--acc)' }}>{t(errors.budget)}</p>
              )}
            </div>

            <div>
              <label htmlFor="timeline" className="mono block mb-2" style={{ color: 'var(--mute)' }}>
                {t('contact.form.timeline')} *
              </label>
              <select
                id="timeline"
                name="timeline"
                value={formData.timeline}
                onChange={handleChange}
                style={inputStyle(errors.timeline)}
                required
                aria-required="true"
                aria-invalid={errors.timeline ? 'true' : 'false'}
              >
                {timelineOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {errors.timeline && (
                <p className="mt-1 text-xs" style={{ color: 'var(--acc)' }}>{t(errors.timeline)}</p>
              )}
            </div>
          </div>
        )}

        <div>
          <label htmlFor="subject" className="mono block mb-2" style={{ color: 'var(--mute)' }}>
            {t('contact.form.subject')} *
          </label>
          <input
            type="text"
            id="subject"
            name="subject"
            value={formData.subject}
            onChange={handleChange}
            style={inputStyle(errors.subject)}
            placeholder={t('contact.form.subjectPlaceholder')}
            dir="auto"
            required
            aria-required="true"
            aria-invalid={errors.subject ? 'true' : 'false'}
          />
          {errors.subject && (
            <p className="mt-1 text-xs" style={{ color: 'var(--acc)' }}>{t(errors.subject)}</p>
          )}
        </div>

        <div>
          <label htmlFor="message" className="mono block mb-2" style={{ color: 'var(--mute)' }}>
            {t('contact.form.message')} *
          </label>
          <textarea
            id="message"
            name="message"
            rows={6}
            value={formData.message}
            onChange={handleChange}
            style={{ ...inputStyle(errors.message), resize: 'vertical' }}
            placeholder={t('contact.form.messagePlaceholder')}
            dir="auto"
            required
            aria-required="true"
            aria-invalid={errors.message ? 'true' : 'false'}
          />
          {errors.message && (
            <p className="mt-1 text-xs" style={{ color: 'var(--acc)' }}>{t(errors.message)}</p>
          )}
          <p className="mt-1.5 mono" style={{ color: 'var(--mute)' }}>
            {t('contact.form.chars', { n: formData.message.length, max: 1000 })}
          </p>
        </div>

        {captchaEnabled && (
          <div>
            <TurnstileField onToken={setTurnstileToken} />
            {errors.captcha && (
              <p className="mt-1 text-xs" style={{ color: 'var(--acc)' }}>{t(errors.captcha)}</p>
            )}
          </div>
        )}

        <div className="pt-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-3.5 px-6 text-white font-mono text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-opacity disabled:opacity-50 cursor-pointer"
            style={{ background: 'var(--acc)', borderRadius: '10px', border: 0 }}
          >
            <Icon name="Send" size={14} strokeWidth={2} />
            <span>{isSubmitting ? t('contact.form.sending') : t('contact.form.send')}</span>
          </button>
        </div>

        <p className="text-xs text-center" style={{ color: 'var(--mute)' }}>
          {t('contact.form.privacy')}
        </p>
      </form>
    </div>
  );
};

ContactForm.propTypes = {
  selectedInquiryType: PropTypes.oneOf(['project', 'general']).isRequired,
  onInquiryTypeChange: PropTypes.func,
  initialSubject: PropTypes.string,
};

export default ContactForm;
