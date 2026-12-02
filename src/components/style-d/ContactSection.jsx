import React from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { pick } from 'i18n/content.mjs';
import { contactRows } from 'lib/styleD.mjs';
import BidiText from './BidiText';
import { useContactPanel } from './ContactPanel';
import { useSiteCopy } from 'hooks/useSiteCopy';

const ContactSection = ({ numbered = true, num = '06' }) => {
  const { settings, socialLinks } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const openContact = useContactPanel();
  const copy = useSiteCopy();
  const profile = settings?.profile || {};
  const headline = String(pick(profile, 'contact_headline', lang) || '').trim() || t('d.emailLead');
  const rows = contactRows(profile, socialLinks || {}, {
    email: t('d.email'),
    phone: t('d.phone'),
    cv: t('d.cv'),
  });

  return (
    <section className={`d-sec d-ct${numbered ? '' : ' d-page'}`} id={numbered ? 'contact' : undefined}>
      {numbered && (
        <div className="d-sh">
          <h2 className="cond"><span className="num">{num}</span>{copy('contact')}</h2>
        </div>
      )}
      <div className="body">
        <h3 className="lead">{lang === 'ar' ? <BidiText text={headline} /> : headline}</h3>
        {rows.length > 0 && (
          <ul className="d-clinks">
            {rows.map((row) => (
              <li key={row.key}>
                <a
                  data-mag
                  href={row.href}
                  {...(row.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}
                >
                  <span>{row.label}</span>
                  {row.value && <bdi className="cnum" dir="ltr">{row.value}</bdi>}
                </a>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="d-send" onClick={openContact}>{t('d.sendMessage')}</button>
      </div>
    </section>
  );
};

export default ContactSection;
