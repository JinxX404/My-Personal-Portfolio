import React, { useMemo } from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { usePublicServices } from 'hooks/usePublicServices';
import { pick } from 'i18n/content.mjs';
import { prepareServices } from 'lib/services.mjs';
import { timelineKind } from 'lib/styleD.mjs';
import BidiText from './BidiText';

export const ServicesBlock = () => {
  const { services } = usePublicServices();
  const { lang, t } = useI18n();
  const rows = useMemo(() => prepareServices(services, lang), [services, lang]);
  return (
    <section className="d-sec" id="services">
      <div className="d-sh">
        <h2 className="cond"><span className="num">02</span>{t('d.services')}</h2>
      </div>
      {rows.length > 0 && (
        <div className="d-srv">
          {rows.map((service, index) => (
            <div key={service.id || index}>
              <div className="k cond">{String(index + 1).padStart(2, '0')}</div>
              <h3>{service.title}</h3>
              {service.description && <p>{lang === 'ar' ? <BidiText text={service.description} /> : service.description}</p>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

const Row = ({ when, title, org, body, english }) => (
  <div className="d-erow">
    <div className="mono">{when}</div>
    <div>
      <h3>{english ? <bdi>{title}</bdi> : title}</h3>
      {org && <div className="org">{english ? <bdi>{org}</bdi> : org}</div>}
      {body && <p><BidiText text={body} /></p>}
    </div>
  </div>
);

export const CareerBlocks = () => {
  const { settings } = usePortfolioSettings();
  const { lang, t } = useI18n();
  const items = settings?.career_data?.timeline || [];
  const experience = [];
  const education = [];
  items.forEach((raw, index) => {
    const kind = timelineKind(raw);
    const when = String(pick(raw, 'year', lang) || '').trim();
    const body = String(pick(raw, 'description', lang) || '').trim();
    const row = {
      key: raw.id || index,
      when,
      title: kind === 'education' ? String(raw.title || '').trim() : String(pick(raw, 'title', lang) || '').trim(),
      org: kind === 'education' ? String(raw.company || '').trim() : String(pick(raw, 'company', lang) || '').trim(),
      body,
      english: kind === 'education',
    };
    if (!row.title && !row.body) return;
    (kind === 'education' ? education : experience).push(row);
  });

  return (
    <>
      <section className="d-sec" id="experience">
        <div className="d-sh">
          <h2 className="cond"><span className="num">03</span>{t('d.experience')}</h2>
        </div>
        {experience.map((row) => <Row key={row.key} {...row} />)}
      </section>
      <section className="d-sec" id="education">
        <div className="d-sh">
          <h2 className="cond"><span className="num">04</span>{t('d.education')}</h2>
        </div>
        {education.map((row) => <Row key={row.key} {...row} />)}
      </section>
    </>
  );
};
