import React, { useMemo } from 'react';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { usePublicServices } from 'hooks/usePublicServices';
import { prepareServices } from 'lib/services.mjs';
import { splitTimeline, yearPieces } from 'lib/styleD.mjs';
import BidiText from './BidiText';

export const ServicesBlock = ({ num = '02' }) => {
  const { services } = usePublicServices();
  const { lang, t } = useI18n();
  const rows = useMemo(() => prepareServices(services, lang), [services, lang]);
  return (
    <section className="d-sec" id="services">
      <div className="d-sh">
        <h2 className="cond"><span className="num">{num}</span>{t('d.services')}</h2>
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

const YearText = ({ text, arabic }) => {
  if (!text) return null;
  return yearPieces(text).map((part, index) => {
    const body = arabic ? <BidiText text={part.text} /> : part.text;
    return part.pair
      ? <span className="d-ym" key={index}>{body}</span>
      : <span key={index}>{body}</span>;
  });
};

const Row = ({ when, title, org, body, english, arabic }) => (
  <div className="d-erow">
    <div className="mono"><YearText text={when} arabic={arabic} /></div>
    <div>
      <h3>{english ? <bdi>{title}</bdi> : title}</h3>
      {org && <div className="org">{english ? <bdi>{org}</bdi> : org}</div>}
      {body && <p>{arabic ? <BidiText text={body} /> : body}</p>}
    </div>
  </div>
);

export const CareerBlocks = ({ experienceNum = '03', educationNum = '04' }) => {
  const { settings } = usePortfolioSettings();
  const { lang, t } = useI18n();
  const { experience, education } = useMemo(
    () => splitTimeline(settings?.career_data?.timeline, lang),
    [settings, lang],
  );

  return (
    <>
      {experience.length > 0 && (
        <section className="d-sec" id="experience">
          <div className="d-sh">
            <h2 className="cond"><span className="num">{experienceNum}</span>{t('d.experience')}</h2>
          </div>
          {experience.map(({ key, ...row }) => <Row key={key} {...row} arabic={lang === 'ar'} />)}
        </section>
      )}
      <section className="d-sec" id="education">
        <div className="d-sh">
          <h2 className="cond"><span className="num">{educationNum}</span>{t('d.education')}</h2>
        </div>
        {education.map(({ key, ...row }) => <Row key={key} {...row} arabic={lang === 'ar'} />)}
      </section>
    </>
  );
};
