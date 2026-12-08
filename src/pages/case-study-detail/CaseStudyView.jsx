import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Github } from 'lucide-react';
import { PageMeta } from 'components/PageMeta';
import LoadError from 'components/ui/LoadError';
import { useI18n } from 'i18n/I18nContext';
import { safeHref } from 'lib/safeUrl';
import { SITE_ORIGIN, absoluteHttpsUrl } from 'lib/pageMeta';
import { localizePath } from 'i18n/paths.mjs';
import { chapterBlocks, isListedProject, projectTitle } from 'lib/styleD.mjs';
import BidiText from 'components/style-d/BidiText';
import { normalizeGalleryImages } from 'lib/projectMedia';

const Chapter = ({ id, num, title, children }) => (
  <div className="d-chapter" id={id}>
    <span className="eyebrow">{num}</span>
    <h2>{title}</h2>
    {children}
  </div>
);

const CaseStudyView = ({
  caseStudy,
  rawTitle,
  isLoading,
  loadError,
  onRetry,
  projects,
}) => {
  const { t, lp, lang } = useI18n();
  const [open, setOpen] = useState(null);

  const gallery = useMemo(
    () => (caseStudy ? normalizeGalleryImages(caseStudy.screenshots, (n) => t('gallery.screenshot', { n })) : []),
    [caseStudy, t],
  );

  const chapters = useMemo(() => {
    if (!caseStudy) return [];
    const items = [];
    (caseStudy.content_sections || []).forEach((section, index) => {
      if (!section?.content && !section?.title) return;
      items.push({
        id: `section-${section.id || index}`,
        title: section.title || t('caseStudy.section', { n: index + 1 }),
        body: section.content || '',
      });
    });
    if (caseStudy.enableCaseStudy) {
      if (caseStudy.problem) items.push({ id: 'problem', title: t('d.problem'), body: caseStudy.problem });
      if (caseStudy.solution) items.push({ id: 'solution', title: t('d.solution'), body: caseStudy.solution });
      if (caseStudy.results) items.push({ id: 'results', title: t('d.results'), body: caseStudy.results });
    }
    if (!items.length && caseStudy.description) {
      items.push({ id: 'overview', title: t('d.overview'), body: caseStudy.description });
    }
    return items;
  }, [caseStudy, t]);

  useEffect(() => {
    const links = [...document.querySelectorAll('.d-case-toc a')];
    if (!links.length) return undefined;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((link) => link.classList.toggle('on', link.getAttribute('href') === `#${entry.target.id}`));
      });
    }, { rootMargin: '-30% 0px -55% 0px' });
    chapters.forEach((chapter) => {
      const el = document.getElementById(chapter.id);
      if (el) observer.observe(el);
    });
    const galleryEl = document.getElementById('gallery');
    if (galleryEl) observer.observe(galleryEl);
    return () => observer.disconnect();
  }, [chapters, gallery.length]);

  if (isLoading) {
    return <div className="d-wrap d-page"><p className="mono">{t('common.loading')}</p></div>;
  }
  if (loadError) {
    return (
      <div className="d-wrap d-page">
        <LoadError message={loadError} onRetry={onRetry} />
        <p className="d-note"><Link className="d-back" to={lp('/projects')}>{t('d.back')}</Link></p>
      </div>
    );
  }
  if (!caseStudy) {
    return (
      <div className="d-wrap d-page">
        <PageMeta
          page={t('caseStudy.notFoundTitle')}
          description={t('caseStudy.notFoundBody')}
          noindex
        />
        <p className="mono">404</p>
        <h1 className="cond" style={{ fontSize: 'clamp(48px, 8vw, 96px)', marginTop: 12 }}>
          {t('caseStudy.notFoundTitle')}
        </h1>
        <p className="d-tagline">{t('caseStudy.notFoundBody')}</p>
        <p className="d-note">
          <Link className="d-back" to={lp('/')}>{t('d.home')}</Link>
          {' · '}
          <Link className="d-back" to={lp('/projects')}>{t('d.back')}</Link>
        </p>
      </div>
    );
  }

  const title = rawTitle || projectTitle(caseStudy) || t('project.untitled');
  const neighbors = (projects || []).filter(isListedProject);
  const index = neighbors.findIndex((project) => project.id === caseStudy.id);
  const previous = index > 0 ? neighbors[index - 1] : null;
  const next = index >= 0 && index < neighbors.length - 1 ? neighbors[index + 1] : null;
  const repo = safeHref(caseStudy.repositoryUrl);
  const demo = safeHref(caseStudy.demoUrl);
  const facts = [
    caseStudy.role && [t('d.role'), caseStudy.role],
    caseStudy.client && [t('caseStudy.client'), caseStudy.client],
    caseStudy.duration && [t('caseStudy.duration'), caseStudy.duration],
    (repo || demo) && [t('d.links'), null],
  ].filter(Boolean);

  const toc = [
    ...chapters.map((chapter) => [chapter.id, chapter.title]),
    gallery.length ? ['gallery', t('d.gallery')] : null,
  ].filter(Boolean);

  return (
    <div className="d-wrap">
      <PageMeta
        page={caseStudy.metaTitle || title}
        description={caseStudy.metaDescription || caseStudy.description}
        image={caseStudy.shareImage || caseStudy.heroImage}
        jsonLd={{
          '@context': 'https://schema.org',
          '@type': 'CreativeWork',
          name: title,
          inLanguage: lang,
          ...(caseStudy.description ? { description: caseStudy.description } : {}),
          url: `${SITE_ORIGIN}${localizePath(`/projects/${caseStudy.id}`, lang)}`,
          image: absoluteHttpsUrl(caseStudy.heroImage),
          ...(caseStudy.tags?.length ? { keywords: caseStudy.tags.join(', ') } : {}),
          author: { '@id': `${SITE_ORIGIN}/#person` },
        }}
      />
      <div className="d-case-head">
        <Link className="d-back" to={lp('/projects')}>← {t('d.back')}</Link>
        <h1><bdi>{title}</bdi></h1>
        {caseStudy.subtitle && <p className="d-tagline">{caseStudy.subtitle}</p>}
        {facts.length > 0 && (
          <dl className="d-summary">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {value || (
                    <span className="d-summary-links">
                      {repo && (
                        <a href={repo} target="_blank" rel="noopener noreferrer">
                          <Github size={15} strokeWidth={2} aria-hidden="true" />
                          <span>{t('caseStudy.viewCode')}</span>
                        </a>
                      )}
                      {demo && (
                        <a href={demo} target="_blank" rel="noopener noreferrer">
                          <ExternalLink size={15} strokeWidth={2} aria-hidden="true" />
                          <span>{t('project.liveDemo')}</span>
                        </a>
                      )}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {caseStudy.tags?.length > 0 && (
          <div className="d-case-stack">
            <span className="d-case-stack-label">{t('project.techStack')}</span>
            <ul className="d-stack-chips">
              {caseStudy.tags.map((tag, index) => (
                <li key={`${tag}-${index}`} dir="ltr">{tag}</li>
              ))}
            </ul>
          </div>
        )}
        {caseStudy.heroImage && (
          <div className="d-case-hero">
            <img src={caseStudy.heroImage} alt={title} width="1200" height="675" />
          </div>
        )}
      </div>
      <div className="d-case-body">
        {toc.length > 0 && (
          <nav className="d-case-toc" aria-label={t('d.sections')}>
            {toc.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          </nav>
        )}
        <div style={{ minWidth: 0 }}>
          {chapters.map((chapter, index) => (
            <Chapter key={chapter.id} id={chapter.id} num={String(index + 1).padStart(2, '0')} title={chapter.title}>
              {chapterBlocks(chapter.body).map((block, blockIndex) => {
                if (block.type === 'list') {
                  return (
                    <ul className="d-chapter-list" key={blockIndex}>
                      {block.items.map((item, itemIndex) => (
                        <li key={itemIndex}>{lang === 'ar' ? <BidiText text={item} /> : item}</li>
                      ))}
                    </ul>
                  );
                }
                const isLead = index === 0 && blockIndex === 0;
                return (
                  <p className={isLead ? 'lead' : undefined} key={blockIndex}>
                    {lang === 'ar' ? <BidiText text={block.text} /> : block.text}
                  </p>
                );
              })}
            </Chapter>
          ))}
          {gallery.length > 0 && (
            <Chapter id="gallery" num={String(chapters.length + 1).padStart(2, '0')} title={t('d.gallery')}>
              <div className="d-gallery">
                {gallery.map((image, index) => (
                  <figure key={image.id || index} className={index === 0 ? 'wide' : undefined}>
                    <button type="button" onClick={() => setOpen(image)} style={{ display: 'block', width: '100%', padding: 0, border: 0, background: 'none', cursor: 'zoom-in' }}>
                      <img src={image.src} alt={image.title || title} loading="lazy" />
                    </button>
                  </figure>
                ))}
              </div>
            </Chapter>
          )}
        </div>
      </div>
      {(previous || next) && (
        <div className="d-pn">
          {previous ? (
            <Link to={lp(`/projects/${previous.id}`)}>
              <small>{t('d.prev')}</small>
              <b><bdi>{projectTitle(previous)}</bdi></b>
            </Link>
          ) : <span />}
          {next && (
            <Link to={lp(`/projects/${next.id}`)}>
              <small>{t('d.next')}</small>
              <b><bdi>{projectTitle(next)}</bdi></b>
            </Link>
          )}
        </div>
      )}
      {open && (
        <button
          type="button"
          onClick={() => setOpen(null)}
          aria-label={t('d.back')}
          style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(0,0,0,.88)', border: 0, cursor: 'zoom-out', display: 'grid', placeItems: 'center', padding: 24 }}
        >
          <img src={open.src} alt={open.title || title} style={{ maxWidth: '100%', maxHeight: '92vh', width: 'auto' }} />
        </button>
      )}
    </div>
  );
};

export default CaseStudyView;
