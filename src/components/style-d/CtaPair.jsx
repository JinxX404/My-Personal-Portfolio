import React from 'react';
import { MessageCircle } from 'lucide-react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { whatsappCtaHref } from 'lib/cta.mjs';
import { trackContactRow } from 'lib/analytics.js';
import { useContactPanel } from './ContactPanel';

/**
 * One primary, one quiet secondary — never a row of equal buttons.
 * Primary: WhatsApp one-tap with a prefilled opener (contextual per
 * project). Secondary: the existing send-a-message form. When no
 * WhatsApp number is saved, the form becomes the primary so the
 * hierarchy never points at a dead action.
 */
const CtaPair = ({ location = 'hero', projectTitle = '', className = '' }) => {
  const { settings } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const openContact = useContactPanel();
  const profile = settings?.profile || {};
  const href = whatsappCtaHref(profile, lang, projectTitle);
  const track = () => trackContactRow('whatsapp', { location, language: lang, href });

  if (!href) {
    return (
      <div className={`d-cta ${className}`.trim()}>
        <button type="button" className="d-cta-primary" onClick={openContact}>
          {t('d.sendMessage')}
        </button>
      </div>
    );
  }

  return (
    <div className={`d-cta ${className}`.trim()}>
      <a
        className="d-cta-primary"
        href={href}
        target="_blank"
        rel="noreferrer"
        onClick={track}
        onAuxClick={(event) => { if (event.button === 1) track(); }}
      >
        <MessageCircle size={18} strokeWidth={2} aria-hidden="true" />
        <span>{t('d.whatsappCta')}<span className="sr-only"> {t('common.newTab')}</span></span>
      </a>
      <button type="button" className="d-cta-secondary" onClick={openContact}>
        {t('d.preferForm')}
      </button>
    </div>
  );
};

export default CtaPair;
