import React from 'react';
import { useI18n } from 'i18n/I18nContext';
import { PageMeta } from 'components/PageMeta';
import BidiText from 'components/style-d/BidiText';

const PrivacyPage = () => {
  const { t, lang } = useI18n();
  const text = (value) => (lang === 'ar' ? <BidiText text={value} /> : value);
  const sections = [
    ['privacy.contactHeading', 'privacy.contact'],
    ['privacy.analyticsHeading', 'privacy.analytics'],
    ['privacy.retentionHeading', 'privacy.retention'],
    ['privacy.errorsHeading', 'privacy.errors'],
    ['privacy.assistantHeading', 'privacy.assistant'],
    ['privacy.hostingHeading', 'privacy.hosting'],
    ['privacy.deletionHeading', 'privacy.deletion'],
    ['privacy.accountsHeading', 'privacy.accounts'],
  ];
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
    </div>
  );
};

export default PrivacyPage;
