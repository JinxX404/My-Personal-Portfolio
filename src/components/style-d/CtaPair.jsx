import React from 'react';
import { ArrowUpLeft, ArrowUpRight } from 'lucide-react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { whatsappCtaHref } from 'lib/cta.mjs';
import { trackContactRow } from 'lib/analytics.js';
import { useContactPanel } from './ContactPanel';

/**
 * One primary, one quiet secondary — never a row of equal buttons.
 * Design 3 (mobile): paper outline bar, label at the start, orange
 * arrow circle at the end. Design 7 (desktop): ink pill with a plain
 * arrow, secondary link beside it. Primary is WhatsApp one-tap with
 * a prefilled opener (contextual per project); secondary is the
 * existing send-a-message form. When no WhatsApp number is saved,
 * the form becomes the primary so the hierarchy never points at a
 * dead action.
 */
const CtaPair = ({ location = 'hero', projectTitle = '', className = '' }) => {
  const { settings } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const openContact = useContactPanel();
  const profile = settings?.profile || {};
  const href = whatsappCtaHref(profile, lang, projectTitle);
  const track = () => trackContactRow('whatsapp', { location, language: lang, href });
  const Arrow = lang === 'ar' ? ArrowUpLeft : ArrowUpRight;

  const label = (mobileKey, desktopKey) => (
    <>
      <span className="d-cta-label-mobile">{t(mobileKey)}</span>
      <span className="d-cta-label-desktop">{t(desktopKey)}</span>
    </>
  );

  if (!href) {
    return (
      <div className={`d-cta ${className}`.trim()}>
        <button type="button" className="d-cta-primary" onClick={openContact}>
          <span>{t('d.sendMessage')}</span>
          <span className="d-cta-arrow" aria-hidden="true"><Arrow size={18} strokeWidth={2.25} /></span>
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
        <span>{label('d.whatsappCta', 'd.whatsappCtaDesktop')}<span className="sr-only"> {t('common.newTab')}</span></span>
        <span className="d-cta-arrow" aria-hidden="true"><Arrow size={18} strokeWidth={2.25} /></span>
      </a>
      <button type="button" className="d-cta-secondary" onClick={openContact}>
        {label('d.preferForm', 'd.preferFormDesktop')}
      </button>
    </div>
  );
};

export default CtaPair;
