import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from 'components/AppIcon';
import { useProjects } from 'context/ProjectsContext';
import { useToast } from 'context/ToastContext';
import { projectCover } from 'lib/projectMedia';
import { arabicProjectGaps, isListedProject } from 'lib/styleD.mjs';
import {
  AdminEmpty,
  ConfirmSheet,
  PlacementLink,
  SectionHeader,
  StatusMark,
} from 'components/admin/AdminPrimitives';
import HomeOrderEditor from './HomeOrderEditor';

const STATUS_META = {
  published: { tone: 'live', label: 'Published' },
  in_progress: { tone: 'acc', label: 'In Progress' },
  draft: { tone: 'warn', label: 'Draft' },
};

const ProjectsManager = () => {
  const {
    projects,
    loading,
    loadProjects,
    removeProject,
    togglePublish,
    toggleFeatured,
  } = useProjects();
  const toast = useToast();

  const [view, setView] = useState('list'); // 'list' | 'placement'
  const [filter, setFilter] = useState('all'); // 'all' | 'published' | 'in_progress' | 'draft'
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    loadProjects();
  }, []);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (projects || []).filter((project) => {
      const matchesFilter = filter === 'all' || project.publishing_status === filter;
      const matchesSearch =
        !q ||
        project.title?.toLowerCase().includes(q) ||
        project.description?.toLowerCase().includes(q) ||
        project.category?.toLowerCase().includes(q);
      return matchesFilter && matchesSearch;
    });
  }, [projects, filter, searchQuery]);

  const counts = useMemo(() => ({
    all: projects.length,
    published: projects.filter((p) => p.publishing_status === 'published').length,
    in_progress: projects.filter((p) => p.publishing_status === 'in_progress').length,
    draft: projects.filter((p) => p.publishing_status === 'draft').length,
  }), [projects]);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const result = await removeProject(deleteTarget.id);
    setDeleting(false);
    if (result.success) {
      toast.success(`Deleted "${deleteTarget.title}".`);
      setDeleteTarget(null);
      loadProjects();
    } else {
      toast.error(result.error || 'Failed to delete project.');
    }
  };

  const handleTogglePublish = async (project) => {
    const nextPublish = project.publishing_status !== 'published';
    const result = await togglePublish(project.id, nextPublish);
    if (result.success) {
      toast.success(nextPublish ? `Published "${project.title}".` : `Moved "${project.title}" to drafts.`);
      loadProjects();
    } else {
      toast.error(result.error || 'Failed to update publishing status.');
    }
  };

  const handleToggleFeatured = async (project) => {
    const result = await toggleFeatured(project.id, !project.featured);
    if (result.success) {
      toast.success(!project.featured ? `"${project.title}" marked featured.` : `Unfeatured "${project.title}".`);
      loadProjects();
    } else {
      toast.error(result.error || 'Failed to update featured flag.');
    }
  };

  if (loading) {
    return (
      <div className="py-20 text-center">
        <p className="a-mono">Loading projects…</p>
      </div>
    );
  }

  return (
    <div>
      <SectionHeader
        title="Projects"
        placement="/projects"
        placementLabel="PROJECTS DIRECTORY"
        right={
          <Link to="/admin/projects/new" className="a-btn a-btn-primary">
            <Icon name="Plus" size={14} />
            <span>New Project</span>
          </Link>
        }
      />

      {/* Primary View Tabs */}
      <div className="a-tabs" role="group">
        <button
          type="button"
          data-leave-guard={view === 'placement' ? 'true' : undefined}
          aria-pressed={view === 'list'}
          onClick={() => setView('list')}
          className={`a-tab ${view === 'list' ? 'is-active' : ''}`}
        >
          <span>All Projects</span>
          <span className="a-mono">({counts.all})</span>
        </button>
        <button
          type="button"
          aria-pressed={view === 'placement'}
          onClick={() => setView('placement')}
          className={`a-tab ${view === 'placement' ? 'is-active' : ''}`}
        >
          <span>Home Placement</span>
        </button>
      </div>

      {view === 'placement' ? (
        <HomeOrderEditor />
      ) : (
        <>
          {/* Filter + Search */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div className="a-seg self-start" role="group" aria-label="Filter projects by status">
              {[
                { key: 'all', label: `All (${counts.all})` },
                { key: 'published', label: `Published (${counts.published})` },
                { key: 'in_progress', label: `In Progress (${counts.in_progress})` },
                { key: 'draft', label: `Drafts (${counts.draft})` },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFilter(opt.key)}
                  aria-pressed={filter === opt.key}
                  className={filter === opt.key ? 'is-active' : ''}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="w-full md:w-72">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, category, description…"
                aria-label="Search projects"
              />
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <AdminEmpty
              title="NO MATCHING PROJECTS"
              description={searchQuery ? `No projects matched "${searchQuery}".` : 'Create your first case study to populate the portfolio.'}
              actionLabel={searchQuery ? undefined : 'New Project'}
              to={searchQuery ? undefined : '/admin/projects/new'}
            />
          ) : (
            <div className="a-list">
              {filteredProjects.map((project, index) => {
                const statusInfo = STATUS_META[project.publishing_status] || {
                  tone: 'muted',
                  label: project.publishing_status || 'Draft',
                };
                const cover = projectCover(project);
                const isLive = isListedProject(project);
                const arGaps = arabicProjectGaps(project);

                return (
                  <div key={project.id} className="a-row">
                    <span className="a-row-idx">{String(index + 1).padStart(2, '0')}</span>

                    <div className="flex items-start gap-4 min-w-0">
                      {cover && (
                        <img
                          src={cover}
                          alt=""
                          className="w-14 h-10 object-cover shrink-0 border"
                          style={{ borderColor: 'var(--line)' }}
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <Link
                            to={`/admin/projects/${project.id}`}
                            dir="auto"
                            className="font-semibold text-base hover:underline"
                            style={{ color: 'var(--ink)' }}
                          >
                            {project.title || 'Untitled Project'}
                          </Link>
                          <StatusMark tone={statusInfo.tone} label={statusInfo.label} />
                          {project.featured && (
                            <span className="a-mono" style={{ color: 'var(--acc)' }}>
                              ★ Featured
                            </span>
                          )}
                          {isLive && (
                            <PlacementLink to={`/projects/${project.id}`} label="LIVE PAGE" />
                          )}
                        </div>
                        {project.description && (
                          <p dir="auto" className="text-xs mt-1 line-clamp-1">
                            {project.description}
                          </p>
                        )}
                        <div className="a-mono mt-1 flex flex-wrap gap-x-3">
                          {project.category && <span>{project.category}</span>}
                          {project.home_placement && (
                            <span>HOME · {project.home_placement === 'list' ? 'LIST' : 'STRIP'}</span>
                          )}
                          {arGaps.length > 0 && (
                            <span style={{ color: 'var(--a-warn)' }}>MISSING AR ({arGaps.length})</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="a-row-actions flex flex-wrap items-center gap-1">
                      <Link
                        to={`/admin/projects/${project.id}`}
                        className="a-btn a-btn-secondary !px-3 !py-1.5"
                      >
                        Edit
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleTogglePublish(project)}
                        className="a-btn a-btn-ghost"
                        title={project.publishing_status === 'published' ? 'Move to drafts' : 'Publish'}
                      >
                        {project.publishing_status === 'published' ? 'Unpublish' : 'Publish'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleFeatured(project)}
                        className="a-btn a-btn-ghost"
                        title={project.featured ? 'Remove featured flag' : 'Mark as featured'}
                      >
                        {project.featured ? 'Unfeature' : 'Feature'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(project)}
                        className="a-btn a-btn-danger !px-3 !py-1.5"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <ConfirmSheet
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Project"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.title}" and all attached project metadata? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Project"
        busy={deleting}
      />
    </div>
  );
};

export default ProjectsManager;
