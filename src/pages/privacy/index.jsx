import React, { useEffect, useState } from 'react';
import { useI18n } from 'i18n/I18nContext';
import { PageMeta } from 'components/PageMeta';
import BidiText from 'components/style-d/BidiText';
import {
  CONSENT_CHANGE_EVENT,
  clearConsent,
  consentFromStorageEvent,
  readConsentRecord,
  storeConsent,
} from 'lib/privacy.mjs';

const PrivacyPage = () => {
  const { t, lang, formatDate } = useI18n();
  const text = (value) => (lang === 'ar' ? <BidiText text={value} /> : value);
  const sections = [
    ['privacy.contactHeading', 'privacy.contact'],
    ['privacy.analyticsHeading', 'privacy.analytics'],
    ['privacy.processorsHeading', 'privacy.processors'],
    ['privacy.retentionHeading', 'privacy.retention'],
    ['privacy.deletionHeading', 'privacy.deletion'],
    ['privacy.accountsHeading', 'privacy.accounts'],
  ];

  // Consent status + change/withdraw (#147). The stored record carries
  // the choice, its timestamp and the notice version; changing it here
  // announces a same-tab event Layout hears, so analytics stops or
  // resumes immediately without a reload. Other tabs arrive via the
  // `storage` event.
  const [record, setRecord] = useState(() => readConsentRecord());
  useEffect(() => {
    const refresh = () => setRecord(readConsentRecord());
    const onStorage = (event) => {
      if (consentFromStorageEvent(event).changed) refresh();
    };
    window.addEventListener(CONSENT_CHANGE_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CONSENT_CHANGE_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const statusKey = record?.choice === 'granted'
    ? 'consent.statusGranted'
    : record?.choice === 'denied'
      ? 'consent.statusDenied'
      : 'consent.statusNone';

  return (
    <div className="d-wrap d-page">
      <PageMeta />
      <h1 className="cond" style={{ fontSize: 'clamp(40px, 6vw, 72px)' }}>{t('privacy.title')}</h1>
      <p className="d-body">{text(t('privacy.intro'))}</p>
      {sections.map(([headingKey, bodyKey]) => (
        <section key={headingKey} className="d-sec">
          <h2 className="cond">{t(headingKey)}</h2>
          <p className="d-body">{text(t(bodyKey))}</p>
        </section>
      ))}
      <p className="d-body">{text(t('privacy.cookies'))}</p>
      <section className="d-sec" id="consent">
        <h2 className="cond">{t('privacy.consentHeading')}</h2>
        <p className="d-body">{text(t('privacy.consentBody'))}</p>
        <p className="d-body" role="status">
          {t(statusKey)}
          {record?.at && ` ${t('consent.recorded', { date: formatDate(record.at), version: record.version })}`}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}>
          {[
            ['granted', 'consent.accept'],
            ['denied', 'consent.decline'],
          ].map(([choice, labelKey]) => (
            <button
              key={choice}
              type="button"
              aria-pressed={record?.choice === choice}
              onClick={() => storeConsent(choice)}
              style={{
                border: '1px solid var(--line)',
                padding: '8px 16px',
                background: record?.choice === choice ? 'var(--ink)' : 'transparent',
                color: record?.choice === choice ? 'var(--bg)' : 'inherit',
              }}
            >
              {t(labelKey)}
            </button>
          ))}
          {record && (
            <button
              type="button"
              onClick={() => clearConsent()}
              style={{ border: '1px solid var(--line)', padding: '8px 16px', background: 'transparent', color: 'inherit' }}
            >
              {t('consent.withdraw')}
            </button>
          )}
        </div>
      </section>
    </div>
  );
};

export default PrivacyPage;
