import React, { useMemo } from 'react';
import { useI18n } from 'i18n/I18nContext';
import { usePublicServices } from 'hooks/usePublicServices';
import { prepareFaqs } from 'lib/services.mjs';
import { ServicesBlock } from 'components/style-d/InfoBlocks';
import { PageMeta } from 'components/PageMeta';
import { useSiteCopy } from 'hooks/useSiteCopy';

const ServicesPage = () => {
  const { t, lang } = useI18n();
  const copy = useSiteCopy();
  const { faqs: rawFaqs, loaded } = usePublicServices();
  const faqs = useMemo(() => prepareFaqs(rawFaqs, lang), [rawFaqs, lang]);

  return (
    <div className="d-wrap d-page">
      <PageMeta />
      {!loaded ? <p className="mono">{t('common.loading')}</p> : <ServicesBlock />}
      {faqs.length > 0 && (
        <section className="d-sec" aria-labelledby="faq-title">
          <div className="d-sh">
            <h2 id="faq-title" className="cond">{copy('faq')}</h2>
          </div>
          <div>
            {faqs.map((faq) => (
              <details key={faq.id} className="d-erow" style={{ display: 'block' }}>
                <summary className="font-bold" style={{ cursor: 'pointer' }}>{faq.question}</summary>
                <p>{faq.answer}</p>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default ServicesPage;
