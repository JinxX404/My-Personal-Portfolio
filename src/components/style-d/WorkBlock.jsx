import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useProjects } from 'context/ProjectsContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { pick } from 'i18n/content.mjs';
import { coverForProject } from 'lib/projectMedia';
import ResponsiveImage from 'components/ResponsiveImage';
import { variantUrlFor } from 'lib/imageVariants.mjs';
import { IMAGE_VARIANTS_MANIFEST } from 'lib/assetManifest.mjs';
import { useAssetManifest } from 'lib/useAssetManifest';
import { projectPath } from 'lib/projectSlug.mjs';
import { partitionWork, projectMetaLine, projectTitle, projectYear } from 'lib/styleD.mjs';
import BidiText from './BidiText';

const WorkBlock = ({ num = '01' }) => {
  const { projects, error, loading, loadProjects } = useProjects();
  const { siteSettings } = usePortfolioSettings();
  const { t, lang, lp, dir } = useI18n();
  const variantManifest = useAssetManifest(IMAGE_VARIANTS_MANIFEST);
  const prevGlyph = dir === 'rtl' ? '→' : '←';
  const nextGlyph = dir === 'rtl' ? '←' : '→';
  const { list, strip } = useMemo(
    () => partitionWork(projects, siteSettings?.work_layout),
    [projects, siteSettings],
  );
  const total = list.length + strip.length;
  const cards = [...list, ...strip];

  return (
    <section className="d-sec" id="work">
      <div className="d-sh">
        <h2 className="cond"><span className="num">{num}</span>{t('d.work')}</h2>
        {total > 0 && <Link to={lp('/projects')}>{t('d.allCount', { n: total })}</Link>}
      </div>
      {total === 0 && (loading || error) && (
        <>
          <div className="d-skeleton" aria-hidden="true"><span /><span /><span /></div>
          {error && !loading && (
            <button type="button" className="d-retry" onClick={() => loadProjects()}>
              {t('loadError.retry')}
            </button>
          )}
        </>
      )}
      <div className="d-pl pl">
        {list.map((project, index) => {
          const title = projectTitle(project, lang) || t('project.untitled');
          const meta = projectMetaLine(project, lang);
          const summary = pick(project, 'description', lang);
          return (
            <Link key={project.id} to={lp(projectPath(project, cards))} data-img={variantUrlFor(coverForProject(project), variantManifest, 880) || coverForProject(project)}>
              <span className="n">{String(index + 1).padStart(2, '0')}</span>
              <h3><bdi>{title}</bdi></h3>
              <div className="m">
                {meta && <b>{meta}</b>}
                {lang === 'ar' ? <BidiText text={summary} /> : summary}
              </div>
            </Link>
          );
        })}
      </div>
      {cards.length > 0 && (
        <div className={`d-more more${strip.length === 0 ? ' d-more-mobile-only' : ''}`}>
          <div className="d-more-h more-h">
            <span className="mono">{t('d.more')}</span>
            <div className="ctl">
              <button type="button" data-mag data-s="-1">
                <span aria-hidden="true">{prevGlyph}</span>
                <span className="sr-only">{t('d.prev')}</span>
              </button>
              <button type="button" data-mag data-s="1">
                <span aria-hidden="true">{nextGlyph}</span>
                <span className="sr-only">{t('d.next')}</span>
              </button>
            </div>
          </div>
          <div className="d-strip strip" tabIndex={0} role="region" aria-label={t('d.more')}>
            {cards.map((project, index) => {
              const title = projectTitle(project, lang) || t('project.untitled');
              const summary = pick(project, 'description', lang);
              return (
                <Link
                  key={project.id}
                  className={index < list.length ? 'sel' : undefined}
                  to={lp(projectPath(project, cards))}
                >
                  <ResponsiveImage src={coverForProject(project)} alt="" sizes="(max-width: 900px) 78vw, 300px" loading="lazy" width="640" height="400" />
                  <h3><bdi>{title}</bdi><span className="mono">{projectYear(project)}</span></h3>
                  {summary && <p>{lang === 'ar' ? <BidiText text={summary} /> : summary}</p>}
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

export default WorkBlock;
