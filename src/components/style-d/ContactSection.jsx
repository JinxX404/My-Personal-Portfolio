import React from 'react';
import { Link } from 'react-router-dom';
import { FileText, Github, Linkedin, Mail, MessageCircle, Phone } from 'lucide-react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { pick } from 'i18n/content.mjs';
import { contactRows } from 'lib/styleD.mjs';
import { trackContactRow } from 'lib/analytics.js';
import BidiText from './BidiText';
import CtaPair from './CtaPair';

const ROW_ICONS = {
  email: Mail,
  cv: FileText,
  linkedin: Linkedin,
  github: Github,
  phone: Phone,
  whatsapp: MessageCircle,
};

const AVAILABILITY_KEYS = {
  available: 'availability.open',
  busy: 'availability.busy',
  unavailable: 'availability.closed',
};

const ContactSection = ({ numbered = true, num = '06' }) => {
  const { settings, socialLinks } = usePortfolioSettings();
  const { t, lang, lp } = useI18n();
  const profile = settings?.profile || {};
  const headline = String(pick(profile, 'contact_headline', lang) || '').trim() || t('d.emailLead');
  const availability = profile?.availability && AVAILABILITY_KEYS[profile.availability] ? profile.availability : null;
  const rows = contactRows(profile, socialLinks || {}, {
    email: t('d.email'),
    phone: t('d.phone'),
    cv: t('d.cv'),
  }, lang).filter((row) => row.key !== 'whatsapp');

  return (
    <section className={`d-sec d-ct${numbered ? '' : ' d-page'}`} id={numbered ? 'contact' : undefined}>
      {numbered && (
        <div className="d-sh">
          <h2 className="cond"><span className="num">{num}</span>{t('nav.contact')}</h2>
        </div>
      )}
      <div className="body">
        <div>
          {availability && (
            <p className="d-avail mono" data-state={availability}>
              <i aria-hidden="true" />
              <span>{t(AVAILABILITY_KEYS[availability])}</span>
            </p>
          )}
          <h3 className="lead">{lang === 'ar' ? <BidiText text={headline} /> : headline}</h3>
          {/* CTA before the contact rows on mobile; left half of the
              desktop split (design 7), rows on the right. */}
          <CtaPair location="contact" className="d-contact-cta" />
        </div>
        {rows.length > 0 && (
          <ul className="d-clinks">
            {rows.map((row) => {
              const Icon = ROW_ICONS[row.key];
              return (
                <li key={row.key}>
                  <a
                    data-mag
                    href={row.href}
                    onClick={() => trackContactRow(row.key, { location: 'contact', language: lang, href: row.href })}
                    onAuxClick={(event) => { if (event.button === 1) trackContactRow(row.key, { location: 'contact', language: lang, href: row.href }); }}
                    {...((row.href.startsWith('http') || row.key === 'cv') ? { target: '_blank', rel: 'noreferrer' } : {})}
                  >
                    <span className="clabel">
                      {Icon && <Icon size={17} strokeWidth={1.75} className="cicon" aria-hidden="true" />}
                      <span>{row.label}{(row.href.startsWith('http') || row.key === 'cv') && <span className="sr-only"> {t('common.newTab')}</span>}</span>
                    </span>
                    {row.value && <bdi className="cnum" dir="ltr">{row.value}</bdi>}
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p style={{ marginTop: 24 }}>
        <Link
          to={lp('/privacy')}
          className="mono"
          style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, textDecoration: 'underline', textUnderlineOffset: '0.32em' }}
        >
          {t('nav.privacy')}
        </Link>
      </p>
    </section>
  );
};

export default ContactSection;
