import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useProjects } from 'context/ProjectsContext';
import { useI18n } from 'i18n/I18nContext';
import { useSiteCopy } from 'hooks/useSiteCopy';
import { pick } from 'i18n/content.mjs';
import { isListedProject, projectMetaLine, projectTitle } from 'lib/styleD.mjs';
import { PageMeta } from 'components/PageMeta';

const PortfolioGallery = () => {
  const { projects, loading, error } = useProjects();
  const { t, lang, lp } = useI18n();
  const copy = useSiteCopy();
  const list = useMemo(
    () => (projects || []).filter(isListedProject),
    [projects],
  );

  return (
    <div className="d-wrap d-page">
      <PageMeta />
      <div className="d-sh">
        <h1 className="cond" style={{ fontSize: 'clamp(40px, 6vw, 72px)' }}>{copy('work')}</h1>
      </div>
      {loading && list.length === 0 && <p className="d-note mono">{t('common.loading')}</p>}
      {error && <p className="d-note">{error}</p>}
      <div className="d-pl keep">
        {list.map((project, index) => {
          const title = projectTitle(project) || t('project.untitled');
          const meta = projectMetaLine(project, lang);
          const summary = pick(project, 'description', lang);
          return (
            <Link key={project.id} to={lp(`/projects/${project.id}`)}>
              <span className="n">{String(index + 1).padStart(2, '0')}</span>
              <h3><bdi>{title}</bdi></h3>
              <div className="m">{meta && <b>{meta}</b>}{summary}</div>
            </Link>
          );
        })}
      </div>
    </div>
  );
};

export default PortfolioGallery;
