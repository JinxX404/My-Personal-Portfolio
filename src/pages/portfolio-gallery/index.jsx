import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useProjects } from 'context/ProjectsContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { pick } from 'i18n/content.mjs';
import {
  filterProjectsByType,
  orderProjects,
  projectFilterOptions,
  projectKindLabel,
  projectMetaLine,
  projectTitle,
} from 'lib/styleD.mjs';
import { PageMeta } from 'components/PageMeta';
import BidiText from 'components/style-d/BidiText';
import LoadError from 'components/ui/LoadError';
import { projectPath } from 'lib/projectSlug.mjs';

const PortfolioGallery = () => {
  const { projects, loading, error, loadProjects } = useProjects();
  const { siteSettings } = usePortfolioSettings();
  const { t, lang, lp } = useI18n();
  const [filter, setFilter] = useState('all');
  // Same order as the home page Work list, so the strongest projects come
  // first on /projects and /ar/projects too.
  const list = useMemo(
    () => orderProjects(projects, siteSettings?.work_layout),
    [projects, siteSettings],
  );
  const options = useMemo(() => projectFilterOptions(list), [list]);
  // A type that disappeared from the data falls back to the unfiltered list.
  const activeFilter = options.some((option) => option.type === filter) ? filter : 'all';
  const visible = useMemo(
    () => filterProjectsByType(list, activeFilter),
    [list, activeFilter],
  );

  return (
    <div className="d-wrap d-page">
      <PageMeta />
      <div className="d-sh">
        <h1 className="cond" style={{ fontSize: 'clamp(40px, 6vw, 72px)' }}>{t('d.work')}</h1>
      </div>
      {loading && list.length === 0 && <p className="d-note mono">{t('common.loading')}</p>}
      {error && list.length === 0 && !loading && (
        <LoadError onRetry={() => loadProjects()} />
      )}
      {options.length > 1 && (
        <div className="d-filter" role="group" aria-label={t('d.filterLabel')}>
          <button
            type="button"
            className={activeFilter === 'all' ? 'on' : ''}
            aria-pressed={activeFilter === 'all'}
            onClick={() => setFilter('all')}
          >
            {t('d.filterAll')} <span>({list.length})</span>
          </button>
          {options.map((option) => (
            <button
              key={option.type}
              type="button"
              className={activeFilter === option.type ? 'on' : ''}
              aria-pressed={activeFilter === option.type}
              onClick={() => setFilter(option.type)}
            >
              {projectKindLabel({ project_type: option.type }, lang)} <span>({option.count})</span>
            </button>
          ))}
        </div>
      )}
      {visible.length === 0 && !loading && !error && <p className="d-note">{t('d.filterEmpty')}</p>}
      <div className="d-pl keep">
        {visible.map((project, index) => {
          const title = projectTitle(project, lang) || t('project.untitled');
          const meta = projectMetaLine(project, lang);
          const summary = pick(project, 'description', lang);
          return (
            <Link key={project.id} to={lp(projectPath(project, list))}>
              <span className="n">{String(index + 1).padStart(2, '0')}</span>
              <h2><bdi>{title}</bdi></h2>
              <div className="m">{meta && <b>{meta}</b>}{lang === 'ar' ? <BidiText text={summary} /> : summary}</div>
            </Link>
          );
        })}
      </div>
    </div>
  );
};

export default PortfolioGallery;
