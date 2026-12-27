import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Github } from 'lucide-react';
import { PageMeta } from 'components/PageMeta';
import LoadError from 'components/ui/LoadError';
import { useI18n } from 'i18n/I18nContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { safeHref } from 'lib/safeUrl';
import { trackEvent } from 'lib/analytics.js';
import { SITE_ORIGIN, absoluteHttpsUrl, defaultShareImage, projectJsonLd } from 'lib/pageMeta';
import { localizePath } from 'i18n/paths.mjs';
import { activeTocSection, caseStudySectionKind, caseStudySectionTitle, chapterBlocks, orderProjects, projectTitle, tocScrollTop } from 'lib/styleD.mjs';
import BidiText from 'components/style-d/BidiText';
import CtaPair from 'components/style-d/CtaPair';
import { normalizeGalleryImages } from 'lib/projectMedia';
import { screenshotAlt, screenshotCaption } from 'lib/screenshotLayout.mjs';
import { framePartsFor, NARROW_MEDIA } from 'lib/screenshotSlices.mjs';
import { originalSourceAfterDerivativeError } from 'lib/imageVariants.mjs';
import { SCREENSHOT_SLICES_MANIFEST } from 'lib/assetManifest.mjs';
import { useAssetManifest } from 'lib/useAssetManifest';
import ResponsiveImage from 'components/ResponsiveImage';
import { projectPath } from 'lib/projectSlug.mjs';

// Gallery screenshot: tall originals that have pre-sliced derivatives render
// as stacked <picture> slices (AVIF/WebP, srcset + sizes, narrow file capped
// on small screens) instead of downloading the full-size original. Screenshots
// without derivatives (newer CMS uploads) keep the original URL. The lightbox
// deliberately keeps the original: opening it is an explicit zoom request.
const GalleryImage = ({ image, alt, wide }) => {
  // Real rendered widths: .d-wrap is max 1120px with 32px padding
  // (18px <=900px); gallery is 2 columns with a 16px gap above 900px.
  const sizes = wide
    ? '(max-width: 900px) calc(100vw - 36px), (max-width: 1120px) calc(100vw - 64px), 1056px'
    : '(max-width: 900px) calc(100vw - 36px), (max-width: 1120px) calc((100vw - 80px) / 2), 520px';
  const sliceManifest = useAssetManifest(SCREENSHOT_SLICES_MANIFEST);
  const [failedSlicesFor, setFailedSlicesFor] = useState(null);
  const sliceFailed = failedSlicesFor === image.src;
  const parts = sliceFailed ? null : framePartsFor(image.src, sliceManifest);
  if (!parts?.length) {
    // Non-tall screenshot: responsive AVIF/WebP derivatives (#137), or the
    // original when this upload has none yet.
    return (
      <ResponsiveImage
        src={image.src}
        alt={alt}
        sizes={sizes}
        loading="lazy"
        width={image.width || undefined}
        height={image.height || undefined}
        useVariants={!sliceFailed}
      />
    );
  }
  return (
    <span style={{ display: 'block' }}>
      {parts.map((part, partIndex) => (
        <picture key={part.src} style={{ display: 'block' }}>
          {part.narrowAvif && <source media={NARROW_MEDIA} type="image/avif" srcSet={part.narrowAvif} />}
          {part.narrowSrc && <source media={NARROW_MEDIA} type="image/webp" srcSet={part.narrowSrc} />}
          {part.avifSrcSet && <source type="image/avif" srcSet={part.avifSrcSet} sizes={sizes} />}
          {part.srcSet && <source type="image/webp" srcSet={part.srcSet} sizes={sizes} />}
          <img
            src={part.src}
            alt={partIndex === 0 ? alt : ''}
            aria-hidden={partIndex === 0 ? undefined : 'true'}
            loading="lazy"
            decoding="async"
            width={part.width}
            height={part.height}
            style={{ display: 'block' }}
            onError={() => {
              if (originalSourceAfterDerivativeError(image.src, part.src)) setFailedSlicesFor(image.src);
            }}
          />
        </picture>
      ))}
    </span>
  );
};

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
  const { t, lp, lang, dir } = useI18n();
  const { profile, siteSettings } = usePortfolioSettings();
  const [openIndex, setOpenIndex] = useState(null);
  const thumbRefs = useRef([]);
  const dialogRef = useRef(null);
  const wasLightboxOpenRef = useRef(false);

  const gallery = useMemo(
    () => (caseStudy ? normalizeGalleryImages(caseStudy.screenshots, (n) => t('gallery.screenshot', { n })) : []),
    [caseStudy, t],
  );
  const open = openIndex === null ? null : gallery[openIndex] || null;
  const isLightboxOpen = Boolean(open);
  // The caption for the screenshot open in the lightbox, if one is filled
  // in (#40). Empty when the screenshot has no caption, like the gallery.
  const openCaption = open ? screenshotCaption(open, lang) : '';

  // Close the lightbox and return focus to the thumbnail that opened it.
  const closeLightbox = useCallback(() => {
    const index = openIndex;
    setOpenIndex(null);
    if (index !== null) {
      setTimeout(() => thumbRefs.current[index]?.focus(), 0);
    }
  }, [openIndex]);

  const stepLightbox = useCallback((delta) => {
    setOpenIndex((index) => (
      index === null ? index : (index + delta + gallery.length) % gallery.length
    ));
  }, [gallery.length]);

  // Move focus into the dialog only when it transitions closed -> open so
  // Prev/Next keyboard navigation keeps focus on the active button.
  useEffect(() => {
    if (isLightboxOpen && !wasLightboxOpenRef.current) {
      dialogRef.current?.focus();
    }
    wasLightboxOpenRef.current = isLightboxOpen;
  }, [isLightboxOpen]);

  // Lock page scrolling while the lightbox modal is open.
  useEffect(() => {
    if (!isLightboxOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [isLightboxOpen]);

  // Keyboard support while the lightbox is open: Escape closes, arrows move
  // between screenshots (arrow direction follows the page direction).
  useEffect(() => {
    if (!isLightboxOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Tab') {
        // aria-modal lightbox: keep Tab among its own controls.
        const items = [...(dialogRef.current?.querySelectorAll('button:not([disabled])') || [])];
        if (!items.length) { event.preventDefault(); return; }
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeLightbox();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepLightbox(dir === 'rtl' ? -1 : 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepLightbox(dir === 'rtl' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLightboxOpen, dir, closeLightbox, stepLightbox]);

  const chapters = useMemo(() => {
    if (!caseStudy) return [];
    const items = [];
    (caseStudy.content_sections || []).forEach((section, index) => {
      const body = section?.content || '';
      // A named section (Problem, My part, Result, Learned) gets its fixed
      // translated heading and renders only when its body is filled in.
      if (caseStudySectionKind(section)) {
        if (!body.trim()) return;
        items.push({
          id: `section-${section.id || index}`,
          title: caseStudySectionTitle(section, t),
          body,
        });
        return;
      }
      // Body-less custom sections (empty placeholder, title-only draft, or
      // Arabic-only on the English page) do not show.
      if (!body.trim()) return;
      items.push({
        id: `section-${section.id || index}`,
        title: section.title || t('caseStudy.section', { n: index + 1 }),
        body,
      });
    });
    if (!items.length && caseStudy.description) {
      items.push({ id: 'overview', title: t('d.overview'), body: caseStudy.description });
    }
    return items;
  }, [caseStudy, t]);

  useEffect(() => {
    const bar = document.querySelector('.d-case-toc');
    if (!bar) return undefined;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let activeId = '';
    const sync = () => {
      const links = [...bar.querySelectorAll('a')];
      const barHeight = bar.offsetHeight || 0;
      document.documentElement.style.setProperty('--case-toc-h', `${barHeight}px`);
      const sections = links.map((link) => {
        const id = link.getAttribute('href')?.slice(1);
        const section = id && document.getElementById(id);
        return section ? { id, top: section.getBoundingClientRect().top } : null;
      }).filter(Boolean);
      const nextId = activeTocSection(sections, barHeight);
      const current = links.find((link) => link.getAttribute('href') === `#${nextId}`) || links[0];
      links.forEach((link) => link.classList.toggle('on', link === current));
      const indicator = bar.querySelector('.ind');
      if (current && indicator) {
        const barRect = bar.getBoundingClientRect();
        const linkRect = current.getBoundingClientRect();
        const x = linkRect.left - barRect.left + bar.scrollLeft;
        indicator.style.width = `${linkRect.width}px`;
        indicator.style.transform = `translateX(${x}px)`;
      }
      if (current && nextId !== activeId) {
        activeId = nextId;
        current.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
      }
    };
    const observer = new IntersectionObserver(() => sync(), {
      rootMargin: '-15% 0px -70% 0px',
      threshold: [0, 0.2, 0.5, 1],
    });
    bar.querySelectorAll('a').forEach((link) => {
      const id = link.getAttribute('href')?.slice(1);
      const section = id && document.getElementById(id);
      if (section) observer.observe(section);
    });
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, [chapters, gallery.length]);

  const onTocClick = (event) => {
    const link = event.target.closest('a');
    const id = link?.getAttribute('href')?.slice(1);
    const target = id && document.getElementById(id);
    if (!link || !target) return;
    event.preventDefault();
    const bar = link.closest('.d-case-toc');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = tocScrollTop(target.getBoundingClientRect().top, window.scrollY, bar?.offsetHeight || 0);
    window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
  };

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

  const title = rawTitle || projectTitle(caseStudy, lang) || t('project.untitled');
  const openAlt = open ? (screenshotAlt(open, lang) || open.title || title) : '';
  const neighbors = orderProjects(projects, siteSettings?.work_layout);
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
        canonicalPath={caseStudy.slugPath || undefined}
        page={caseStudy.metaTitle || title}
        description={caseStudy.metaDescription || caseStudy.description}
        image={caseStudy.shareImage || caseStudy.heroImage}
        imageAlt={caseStudy.metaTitle || title}
        imageIsShare={Boolean(caseStudy.shareImage)}
        type="article"
        jsonLd={projectJsonLd({
          name: caseStudy.metaTitle || title,
          description: caseStudy.metaDescription || caseStudy.description || '',
          url: `${SITE_ORIGIN}${localizePath(caseStudy.slugPath || `/projects/${caseStudy.id}`, lang)}`,
          image: absoluteHttpsUrl(caseStudy.shareImage || caseStudy.heroImage, defaultShareImage(lang)),
          datePublished: caseStudy.publishedAt || '',
          dateCreated: caseStudy.createdAt || '',
          dateModified: caseStudy.updatedAt || '',
          keywords: (caseStudy.keywords || caseStudy.tags || []).join(', '),
          authorName: profile?.full_name?.trim() || t('site.defaultName'),
          repositoryUrl: caseStudy.repositoryUrl || '',
          inLanguage: lang,
          homeLabel: t('d.home'),
          workLabel: t('d.work'),
          homeUrl: `${SITE_ORIGIN}${lang === 'ar' ? '/ar' : '/'}`,
          workUrl: `${SITE_ORIGIN}${lang === 'ar' ? '/ar/projects' : '/projects'}`,
        })}
      />
      <div className="d-case-head">
        <Link className="d-back" to={lp('/projects')}>{lang === 'ar' ? '→' : '←'} {t('d.back')}</Link>
        <h1><bdi>{title}</bdi></h1>
        {caseStudy.subtitle && <p className="d-tagline">{lang === 'ar' ? <BidiText text={caseStudy.subtitle} /> : caseStudy.subtitle}</p>}
        {facts.length > 0 && (
          <dl className="d-summary">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {value ? (lang === 'ar' ? <BidiText text={value} /> : value) : (
                    <span className="d-summary-links">
                      {repo && (
                        <a href={repo} target="_blank" rel="noopener noreferrer" onClick={() => trackEvent('project_link_click', { project_id: caseStudy.id, link_type: 'repo', language: lang, location: 'case_study' })} onAuxClick={(event) => { if (event.button === 1) trackEvent('project_link_click', { project_id: caseStudy.id, link_type: 'repo', language: lang, location: 'case_study' }); }}>
                          <Github size={15} strokeWidth={2} aria-hidden="true" />
                          <span>{t('caseStudy.viewCode')}<span className="sr-only"> {t('common.newTab')}</span></span>
                        </a>
                      )}
                      {demo && (
                        <a href={demo} target="_blank" rel="noopener noreferrer" onClick={() => trackEvent('project_link_click', { project_id: caseStudy.id, link_type: 'demo', language: lang, location: 'case_study' })} onAuxClick={(event) => { if (event.button === 1) trackEvent('project_link_click', { project_id: caseStudy.id, link_type: 'demo', language: lang, location: 'case_study' }); }}>
                          <ExternalLink size={15} strokeWidth={2} aria-hidden="true" />
                          <span>{t('project.liveDemo')}<span className="sr-only"> {t('common.newTab')}</span></span>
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
        {caseStudy.topics?.length > 0 && (
          <div className="d-case-stack">
            <span className="d-case-stack-label">{t('project.tags')}</span>
            <ul className="d-stack-chips">
              {caseStudy.topics.map((tag, index) => (
                <li key={`${tag}-${index}`} dir={lang === 'ar' ? 'auto' : 'ltr'}>{tag}</li>
              ))}
            </ul>
          </div>
        )}
        {caseStudy.heroImage && (
          <div className="d-case-hero">
            <ResponsiveImage
              src={caseStudy.heroImage}
              alt={title}
              sizes="(max-width: 900px) calc(100vw - 36px), (max-width: 1120px) calc(100vw - 64px), 1056px"
              width="1200"
              height="675"
              fetchpriority="high"
            />
          </div>
        )}
      </div>
      <div className="d-case-body">
        {toc.length > 0 && (
          <nav className="d-case-toc" aria-label={t('d.sections')} onClick={onTocClick}>
            <span className="ind" aria-hidden="true" />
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
            <Chapter id="gallery" num={String(chapters.length + 1).padStart(2, '0')} title={`${t('d.gallery')} (${gallery.length})`}>
              <div className="d-gallery">
                {gallery.map((image, index) => {
                  const alt = screenshotAlt(image, lang) || image.title || title;
                  const caption = screenshotCaption(image, lang);
                  return (
                    <figure key={image.id || index} className={index === 0 ? 'wide' : undefined}>
                      <button
                        type="button"
                        ref={(el) => { thumbRefs.current[index] = el; }}
                        onClick={() => setOpenIndex(index)}
                        style={{ display: 'block', width: '100%', padding: 0, border: 0, background: 'none', cursor: 'zoom-in' }}
                      >
                        <GalleryImage image={image} alt={alt} wide={index === 0} />
                      </button>
                      {caption ? (
                        <figcaption className="d-gallery-caption">
                          {lang === 'ar' ? <BidiText text={caption} /> : caption}
                        </figcaption>
                      ) : null}
                    </figure>
                  );
                })}
              </div>
            </Chapter>
          )}
        </div>
      </div>
      <div className="d-project-cta">
        <h2>{t('d.projectCtaLead')}</h2>
        <CtaPair location="project" projectTitle={title} />
      </div>
      {(previous || next) && (
        <div className="d-pn">
          {previous ? (
            <Link to={lp(projectPath(previous, neighbors))}>
              <small>{t('d.prev')}</small>
              <b><bdi>{projectTitle(previous, lang)}</bdi></b>
            </Link>
          ) : <span />}
          {next && (
            <Link to={lp(projectPath(next, neighbors))}>
              <small>{t('d.next')}</small>
              <b><bdi>{projectTitle(next, lang)}</bdi></b>
            </Link>
          )}
        </div>
      )}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={openAlt ? `${t('d.gallery')}: ${openAlt}` : t('d.gallery')}
          ref={dialogRef}
          tabIndex={-1}
          onClick={() => closeLightbox()}
          style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(0,0,0,.88)', border: 0, cursor: 'zoom-out', display: 'grid', placeItems: 'center', padding: 24 }}
        >
          <img
            src={open.src}
            alt={openAlt}
            decoding="async"
            style={{ maxWidth: '100%', maxHeight: '92vh', width: 'auto' }}
            onClick={(event) => event.stopPropagation()}
          />
          <p
            style={{ margin: 0, maxWidth: '80vw', color: '#fff', fontSize: 14, lineHeight: 1.5, textAlign: 'center' }}
            onClick={(event) => event.stopPropagation()}
          >
            {openCaption ? (lang === 'ar' ? <BidiText text={openCaption} /> : openCaption) : null}
            <span dir="ltr" style={{ display: 'block', opacity: 0.75, fontSize: 12.5, marginTop: openCaption ? 4 : 0 }}>
              {openIndex + 1} / {gallery.length}
            </span>
          </p>
          <button
            type="button"
            aria-label={t('d.closeImage')}
            onClick={(event) => { event.stopPropagation(); closeLightbox(); }}
            style={{ position: 'absolute', top: 16, insetInlineEnd: 16, width: 44, height: 44, borderRadius: '50%', border: '1px solid rgba(255,255,255,.4)', background: 'rgba(0,0,0,.5)', color: '#fff', fontSize: 26, lineHeight: 1, cursor: 'pointer' }}
          >
            <span aria-hidden="true">×</span>
          </button>
          {gallery.length > 1 && (
            <>
              <button
                type="button"
                aria-label={t('d.prevImage')}
                onClick={(event) => { event.stopPropagation(); stepLightbox(-1); }}
                style={{ position: 'absolute', top: '50%', insetInlineStart: 16, transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: '50%', border: '1px solid rgba(255,255,255,.4)', background: 'rgba(0,0,0,.5)', color: '#fff', fontSize: 26, lineHeight: 1, cursor: 'pointer' }}
              >
                <span aria-hidden="true">{dir === 'rtl' ? '→' : '←'}</span>
              </button>
              <button
                type="button"
                aria-label={t('d.nextImage')}
                onClick={(event) => { event.stopPropagation(); stepLightbox(1); }}
                style={{ position: 'absolute', top: '50%', insetInlineEnd: 16, transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: '50%', border: '1px solid rgba(255,255,255,.4)', background: 'rgba(0,0,0,.5)', color: '#fff', fontSize: 26, lineHeight: 1, cursor: 'pointer' }}
              >
                <span aria-hidden="true">{dir === 'rtl' ? '←' : '→'}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default CaseStudyView;
