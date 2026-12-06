import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import Icon from 'components/AppIcon';
import { projectCover } from 'lib/projectMedia';
import { StatusMark } from 'components/admin/AdminPrimitives';

const hasText = (value, min = 1) => typeof value === 'string' && value.trim().length >= min;
const hasItems = (value) => Array.isArray(value) && value.length > 0;

/** Gaps a visitor would notice, in the order they would notice them. */
export const projectGaps = (project) => {
  const gaps = [];
  if (!projectCover(project)) gaps.push('cover image');
  if (!hasText(project.description, 40)) gaps.push('short description');
  if (!hasItems(project.technologies)) gaps.push('tech stack');
  if (project.enable_case_study !== false && (!hasText(project.problem) || !hasText(project.solution))) {
    gaps.push('problem and solution');
  }
  if (!hasItems(project.screenshots)) gaps.push('screenshots');
  return gaps;
};

export const profileGaps = (profile, careerData) => {
  const gaps = [];
  if (!hasText(profile?.avatar)) gaps.push({ label: 'Profile photo', tab: 'profile' });
  if (!hasText(profile?.bio, 40)) gaps.push({ label: 'Bio', tab: 'profile' });
  if (!hasText(profile?.cv_url) && !hasText(profile?.resume_url)) gaps.push({ label: 'CV link', tab: 'profile' });
  if (!hasItems(careerData?.timeline)) gaps.push({ label: 'Career timeline', tab: 'career' });
  return gaps;
};

const ContentChecklist = ({ projects, profile, careerData }) => {
  const projectItems = useMemo(
    () =>
      projects
        .filter((p) => p.publishing_status !== 'draft')
        .map((p) => ({ project: p, gaps: projectGaps(p) }))
        .filter((item) => item.gaps.length > 0),
    [projects]
  );
  const profileItems = useMemo(() => profileGaps(profile, careerData), [profile, careerData]);
  const total = projectItems.length + profileItems.length;

  return (
    <section className="a-panel h-full" aria-labelledby="content-checklist-title">
      <div className="flex items-baseline justify-between gap-4 pb-3 border-b" style={{ borderColor: 'var(--line)' }}>
        <div>
          <h3 id="content-checklist-title" className="a-cond text-lg">
            Content completeness
          </h3>
          <p className="text-xs mt-1">
            Required details missing on live pages.
          </p>
        </div>
        <StatusMark
          tone={total === 0 ? 'live' : 'warn'}
          label={total === 0 ? 'All set' : `${total} to review`}
        />
      </div>

      {total === 0 ? (
        <p className="text-sm pt-4" style={{ color: 'var(--a-ok)' }}>
          Every published project has a cover, description, tech stack, and case study.
        </p>
      ) : (
        <ul>
          {profileItems.map((gap) => (
            <li key={gap.label} className="border-b" style={{ borderColor: 'var(--line)' }}>
              <Link
                to="/admin/settings"
                state={{ tab: gap.tab }}
                className="flex items-center justify-between gap-3 py-3 text-sm hover:opacity-80 transition-opacity"
              >
                <span className="min-w-0">
                  <span className="a-mono me-2">PROFILE</span>
                  <span style={{ color: 'var(--ink)' }}>
                    <strong>{gap.label}</strong> is empty
                  </span>
                </span>
                <Icon name="ArrowUpRight" size={14} style={{ color: 'var(--mute)' }} />
              </Link>
            </li>
          ))}
          {projectItems.slice(0, 6).map(({ project, gaps }) => (
            <li key={project.id} className="border-b" style={{ borderColor: 'var(--line)' }}>
              <Link
                to={`/admin/projects/${project.id}`}
                className="flex items-center justify-between gap-3 py-3 text-sm hover:opacity-80 transition-opacity"
              >
                <span className="min-w-0">
                  <span dir="auto" className="block font-semibold truncate" style={{ color: 'var(--ink)' }}>
                    {project.title || 'Untitled project'}
                  </span>
                  <span className="block text-xs mt-0.5 truncate">
                    Missing {gaps.join(', ')}
                  </span>
                </span>
                <Icon name="ArrowUpRight" size={14} style={{ color: 'var(--mute)' }} />
              </Link>
            </li>
          ))}
          {projectItems.length > 6 && (
            <li className="a-mono pt-3">
              +{projectItems.length - 6} more published projects need attention.
            </li>
          )}
        </ul>
      )}
    </section>
  );
};

export default ContentChecklist;
