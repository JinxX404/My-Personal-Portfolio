import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Icon from 'components/AppIcon';
import { useProjects } from 'context/ProjectsContext';
import { useToast } from 'context/ToastContext';
import { uploadImage } from 'services/storageService';
import { screenshotLimitMessage, screenshotsWithinLimit, toStoredScreenshot } from 'lib/screenshotLayout.mjs';
import { describeMissing, missingArabic, PROJECT_SPEC } from '../../i18n/content.mjs';
import { ArabicMissingBadge } from 'components/admin/BilingualField';
import { SectionHeader, StatusMark } from 'components/admin/AdminPrimitives';
import { resolvePublishingStatus, shouldStampPublishedAt } from 'lib/adminSave.mjs';
import { validateProjectPayload } from 'lib/validation';
import { shouldGuardNavigation, UNSAVED_LEAVE_MESSAGE } from 'lib/unsavedGuard.mjs';

import BasicInformation from './components/BasicInformation';
import VisualAssets from './components/VisualAssets';
import TechnicalDetails from './components/TechnicalDetails';
import PublishingOptions from './components/PublishingOptions';
import ShareImagePanel from './components/ShareImagePanel';
import ContentSections from './components/ContentSections';

const AR_FIELDS = [
  'title_ar', 'description_ar', 'client_ar', 'role_ar',
  'meta_title_ar', 'meta_description_ar',
];
const emptyArabic = () => Object.fromEntries(AR_FIELDS.map((key) => [key, '']));
const arabicOrNull = (value) => (typeof value === 'string' && value.trim() ? value : null);

// Which editor section holds each translatable field.
const SECTION_OF_FIELD = {
  title: 'basic', description: 'basic', client: 'basic', role: 'basic',
  content_sections: 'story',
  meta_title: 'publish', meta_description: 'publish',
};
const sectionOfPath = (path) => SECTION_OF_FIELD[path.split(/[.[]/)[0]] || 'basic';

const FORMAT_STATUS = {
  published: { label: 'Published', tone: 'live' },
  in_progress: { label: 'In Progress', tone: 'acc' },
  draft: { label: 'Draft', tone: 'warn' },
};

const ProjectManager = () => {
  const { addProject, editProject, getProjectById } = useProjects();
  const { success, warning, error: showError } = useToast();
  const navigate = useNavigate();
  const { id: routeId } = useParams();
  const [searchParams] = useSearchParams();
  const editId = (routeId && routeId !== 'new') ? routeId : searchParams.get('id');
  const isEditing = Boolean(editId);

  const [formData, setFormData] = useState({
    title: '',
    client: '',
    role: '',
    projectType: '',
    startDate: '',
    endDate: '',
    description: '',
    heroImages: [],
    screenshots: [],
    technologies: [],
    repositoryUrl: '',
    demoUrl: '',
    publishingStatus: 'draft',
    publishedAt: null,
    originalStatus: null,
    visibility: 'public',
    category: '',
    featured: false,
    homePlacement: '',
    homeOrder: '',
    tags: [],
    metaTitle: '',
    metaDescription: '',
    content_sections: [],
    shareImage: '',
    shareImageAr: '',
    ...emptyArabic(),
  });

  const [activeSection, setActiveSection] = useState('basic');
  const [langMode, setLangMode] = useState('both'); // 'both' | 'en' | 'ar'
  const [isSaving, setIsSaving] = useState(false);
  const [formErrors, setFormErrors] = useState({});
  const [isLoadingProject, setIsLoadingProject] = useState(isEditing);
  const savedSnapshotRef = useRef(null);
  const isDirty = savedSnapshotRef.current !== null
    && JSON.stringify(formData) !== savedSnapshotRef.current;
  useEffect(() => {
    if (!isDirty || isSaving) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty, isSaving]);

  // In-app navigation guard (#140): BrowserRouter has no useBlocker, so
  // intercept link clicks (sidebar, "All Projects", sign-out) in the
  // capture phase and confirm before discarding unsaved edits. A
  // same-URL history sentinel gives Back/Forward the same confirm.
  const guardPushedRef = useRef(false);
  useEffect(() => {
    if (!isDirty) { guardPushedRef.current = false; return undefined; }
    if (isSaving) return undefined;
    if (!guardPushedRef.current) {
      guardPushedRef.current = true;
      window.history.pushState(
        { ...(window.history.state || {}), unsavedGuard: true },
        '',
        window.location.href,
      );
    }
    const onClick = (event) => {
      const leaveEl = event.target.closest?.('[data-leave-guard]');
      const anchor = event.target.closest?.('a[href]');
      const leaves = leaveEl || (anchor && shouldGuardNavigation({
        href: anchor.getAttribute('href'),
        currentUrl: window.location.href,
        target: anchor.getAttribute('target') || '',
        button: event.button,
        modifierKey: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
      }));
      if (leaves && !window.confirm(UNSAVED_LEAVE_MESSAGE)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onPopState = () => {
      if (window.confirm(UNSAVED_LEAVE_MESSAGE)) {
        window.removeEventListener('popstate', onPopState);
        window.history.back();
      } else {
        window.history.pushState(
          { ...(window.history.state || {}), unsavedGuard: true },
          '',
          window.location.href,
        );
      }
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', onPopState);
    };
  }, [isDirty, isSaving]);

  useEffect(() => {
    if (!editId && savedSnapshotRef.current === null) {
      savedSnapshotRef.current = JSON.stringify(formData);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  useEffect(() => {
    const loadExisting = async () => {
      if (!editId) return;
      setIsLoadingProject(true);
      try {
        const result = await getProjectById(editId);
        if (result.success && result.data) {
          const p = result.data;
          setFormData({
            title: p.title || '',
            client: p.client || '',
            role: p.role || '',
            projectType: p.project_type || '',
            startDate: p.start_date || '',
            endDate: p.end_date || '',
            description: p.description || '',
            heroImages: p.hero_images || [],
            screenshots: p.screenshots || [],
            technologies: p.technologies || [],
            repositoryUrl: p.repository_url || '',
            demoUrl: p.demo_url || '',
            publishingStatus: p.publishing_status || 'draft',
            publishedAt: p.published_at || null,
            originalStatus: p.publishing_status || 'draft',
            visibility: p.visibility === 'private' ? 'private' : 'public',
            category: p.category || '',
            featured: p.featured || false,
            homePlacement: p.home_placement === 'list' || p.home_placement === 'strip' ? p.home_placement : '',
            homeOrder: p.home_order ?? '',
            tags: p.tags || [],
            metaTitle: p.meta_title || '',
            metaDescription: p.meta_description || '',
            content_sections: p.content_sections || [],
            shareImage: p.share_image || '',
            shareImageAr: p.share_image_ar || '',
            ...Object.fromEntries(AR_FIELDS.map((key) => [key, p[key] || ''])),
          });
          savedSnapshotRef.current = null; // re-snapshot once the loaded form renders
        } else {
          showError('Project not found. Redirecting…');
          setTimeout(() => navigate('/admin/projects'), 1500);
        }
      } catch (err) {
        showError(`Failed to load project: ${err.message}`);
        setTimeout(() => navigate('/admin/projects'), 1500);
      } finally {
        setIsLoadingProject(false);
      }
    };
    loadExisting();
  }, [editId, getProjectById, navigate, showError]);

  // First render after a load (or for a new project) is the clean state.
  useEffect(() => {
    if (!isLoadingProject && savedSnapshotRef.current === null) {
      savedSnapshotRef.current = JSON.stringify(formData);
    }
  }, [isLoadingProject, formData]);

  const sections = [
    { id: 'basic', num: '01', label: 'Identity & Stack' },
    { id: 'media', num: '02', label: 'Media' },
    { id: 'story', num: '03', label: 'Sections' },
    { id: 'publish', num: '04', label: 'Placement & SEO' },
  ];

  // English text that has no Arabic yet (Arabic is optional, but flagged).
  const missingArabicPaths = useMemo(() => missingArabic({
    title: formData.title,
    title_ar: formData.title_ar,
    description: formData.description,
    description_ar: formData.description_ar,
    client: formData.client,
    client_ar: formData.client_ar,
    meta_title: formData.metaTitle,
    meta_title_ar: formData.meta_title_ar,
    meta_description: formData.metaDescription,
    meta_description_ar: formData.meta_description_ar,
    content_sections: formData.content_sections,
  }, PROJECT_SPEC).filter((path) => !/^(title|client)(\.|$)/.test(path)), [formData]);

  const missingBySection = useMemo(() => {
    const counts = {};
    missingArabicPaths.forEach((path) => {
      const section = sectionOfPath(path);
      counts[section] = (counts[section] || 0) + 1;
    });
    return counts;
  }, [missingArabicPaths]);

  const validateForm = () => {
    const errors = {};
    if (!screenshotsWithinLimit(formData.screenshots)) {
      errors.screenshots = screenshotLimitMessage();
    }
    if (!formData.title?.trim()) errors.title = 'Project title is required';
    if (!formData.description?.trim()) errors.description = 'Short summary is required';
    if (!formData.category?.trim()) errors.category = 'Category is required (set under Placement & SEO)';
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = useCallback(async (isDraft = false) => {
    setIsSaving(true);

    if (!screenshotsWithinLimit(formData.screenshots)) {
      const message = screenshotLimitMessage();
      setFormErrors({ screenshots: message });
      setIsSaving(false);
      showError(message);
      return;
    }

    if (!isDraft && !validateForm()) {
      setIsSaving(false);
      showError('Please fill the required fields before saving.');
      return;
    }

    try {
      // Build the exact payload first and run the service-layer zod
      // validation BEFORE uploading anything (#140): a validation
      // failure used to orphan the just-uploaded files in storage and
      // a retry re-uploaded them. Files not yet uploaded stand in as
      // placeholder entries; only their count is validated.
      const pendingImages = (images) => (images || []).map((img) => (
        typeof img === 'string'
          ? toStoredScreenshot(img, null)
          : toStoredScreenshot(img?.file ? 'pending-upload' : (img?.url || img?.preview || ''), img)
      )).filter(Boolean);

      const nextStatus = resolvePublishingStatus({
        isDraft,
        isEditing,
        selected: formData.publishingStatus,
      });
      const projectData = {
        title: formData.title,
        description: formData.description,
        category: formData.category || 'Uncategorized',
        technologies: formData.technologies?.length > 0 ? formData.technologies : [],
        publishing_status: nextStatus,
        ...(shouldStampPublishedAt({
          nextStatus,
          previousStatus: formData.originalStatus,
          publishedAt: formData.publishedAt,
        })
          ? { published_at: new Date().toISOString() }
          : {}),
        featured: formData.featured || false,
        home_placement: formData.homePlacement === 'list' || formData.homePlacement === 'strip' ? formData.homePlacement : null,
        home_order: formData.homeOrder === '' || formData.homeOrder === null || formData.homeOrder === undefined
          ? null
          : Number(formData.homeOrder),
        client: formData.client || null,
        role: formData.role?.trim() ? formData.role.trim() : null,
        project_type: formData.projectType || null,
        start_date: formData.startDate || null,
        end_date: formData.endDate || null,
        repository_url: formData.repositoryUrl || null,
        demo_url: formData.demoUrl || null,
        visibility: formData.visibility || 'public',
        tags: formData.tags?.length > 0 ? formData.tags : [],
        meta_title: formData.metaTitle || null,
        meta_description: formData.metaDescription || null,
        hero_images: pendingImages(formData.heroImages),
        screenshots: pendingImages(formData.screenshots),
        content_sections: formData.content_sections || [],
        title_ar: arabicOrNull(formData.title_ar),
        description_ar: arabicOrNull(formData.description_ar),
        client_ar: arabicOrNull(formData.client_ar),
        role_ar: arabicOrNull(formData.role_ar),
        meta_title_ar: arabicOrNull(formData.meta_title_ar),
        meta_description_ar: arabicOrNull(formData.meta_description_ar),
      };


      const preValidation = validateProjectPayload(projectData, { isEditing });
      if (!preValidation.success) {
        setFormErrors(preValidation.errors || {});
        setIsSaving(false);
        showError(preValidation.error || 'Please fix the highlighted fields before saving.');
        return;
      }

      const uploadImages = async (images, folder) => {
        const stored = [];
        const failures = [];
        for (const img of images) {
          if (typeof img === 'string') {
            const item = toStoredScreenshot(img, null);
            if (item) stored.push(item);
            continue;
          }
          let url = '';
          if (img?.file) {
            const result = await uploadImage(img.file, editId || 'draft', folder);
            if (result.success) url = result.data;
            else failures.push(`${img.name || img.file.name || 'image'} (${result.error || 'upload failed'})`);
          } else if (typeof img?.url === 'string') {
            url = img.url;
          } else if (typeof img?.preview === 'string' && !img.preview.startsWith('blob:')) {
            url = img.preview;
          }
          const item = toStoredScreenshot(url, img);
          if (item) stored.push(item);
          else if (!img?.file) failures.push(img?.name || 'image with no usable URL');
        }
        // Never save a project that silently lost an image the owner picked:
        // abort the whole save, keep the form (and files) for a retry.
        if (failures.length) {
          throw new Error(`Upload failed for ${failures.join(', ')}. Nothing was saved; check the connection and save again.`);
        }
        return stored;
      };

      const [heroImages, screenshots] = await Promise.all([
        uploadImages(formData.heroImages || [], 'hero'),
        uploadImages(formData.screenshots || [], 'screenshots'),
      ]);

      projectData.hero_images = heroImages;
      projectData.screenshots = screenshots;

      const result = isEditing
        ? await editProject(editId, projectData)
        : await addProject(projectData);

      setIsSaving(false);
      if (result.success) {
        savedSnapshotRef.current = JSON.stringify(formData);
        if (result.arabicSkipped) {
          warning('Saved English text only: apply migration 008 to enable Arabic columns.', 8000);
        } else if (missingArabicPaths.length > 0) {
          warning(`Saved. Arabic is missing for ${missingArabicPaths.length} field${missingArabicPaths.length === 1 ? '' : 's'}.`, 6000);
        }
        success(nextStatus === 'draft'
          ? (isEditing ? 'Saved as draft. It is no longer live.' : 'Draft created.')
          : (isEditing ? 'Project updated and live.' : 'Project published.'));
        setTimeout(() => {
          navigate('/admin/projects');
        }, 800);
      } else {
        const msg = result.error || 'Failed to save project';
        showError(typeof msg === 'string' ? msg : JSON.stringify(msg));
      }
    } catch (error) {
      setIsSaving(false);
      showError(error.message || 'An unexpected error occurred');
    }
  }, [formData, addProject, editProject, editId, isEditing, navigate, missingArabicPaths, showError, success, warning]);

  const statusMeta = FORMAT_STATUS[formData.publishingStatus] || { label: formData.publishingStatus || 'Draft', tone: 'muted' };
  const isLive = formData.publishingStatus === 'published' || formData.publishingStatus === 'in_progress';

  if (isLoadingProject) {
    return (
      <div className="py-20 text-center">
        <p className="a-mono">Loading project…</p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4">
        <Link to="/admin/projects" className="a-mono hover:underline" style={{ color: 'var(--mute)' }}>
          ← All Projects
        </Link>
      </div>

      <SectionHeader
        num={isEditing ? 'EDIT' : 'NEW'}
        title={isEditing ? (formData.title || 'Untitled Project') : 'New Project'}
        placement={isEditing && isLive ? `/projects/${editId}` : undefined}
        placementLabel="LIVE PAGE"
        right={
          <>
            <div className="a-seg" role="group" aria-label="Language editing pass">
              {[
                { id: 'both', label: 'EN + AR' },
                { id: 'en', label: 'EN' },
                { id: 'ar', label: 'AR' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLangMode(opt.id)}
                  aria-pressed={langMode === opt.id}
                  className={langMode === opt.id ? 'is-active' : ''}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => handleSave(true)}
              disabled={isSaving}
              className="a-btn a-btn-secondary"
            >
              Save Draft
            </button>
            <button
              type="button"
              onClick={() => handleSave(false)}
              disabled={isSaving}
              className="a-btn a-btn-primary"
            >
              {isSaving ? 'Saving…' : isEditing ? 'Save Changes' : 'Publish Project'}
            </button>
          </>
        }
      />

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Section Rail */}
        <aside className="w-full lg:w-64 shrink-0 lg:sticky lg:top-6 space-y-4">
          <div className="a-panel !p-4">
            <p className="a-mono mb-3">Sections</p>
            <nav className="a-nav">
              {sections.map((section) => {
                const isActive = activeSection === section.id;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => setActiveSection(section.id)}
                    className={`a-nav-link text-start w-full ${isActive ? 'is-active' : ''}`}
                  >
                    <span>{section.num} · {section.label}</span>
                    {missingBySection[section.id] > 0 && (
                      <span className="a-nav-count" style={{ color: 'var(--a-warn)' }}>
                        AR {missingBySection[section.id]}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="pt-4 mt-4 border-t space-y-2 text-xs" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-center justify-between">
                <span className="a-mono">Status</span>
                <StatusMark tone={statusMeta.tone} label={statusMeta.label} />
              </div>
              <div className="flex items-center justify-between">
                <span className="a-mono">Arabic</span>
                <span className="a-mono" style={{ color: missingArabicPaths.length === 0 ? 'var(--a-ok)' : 'var(--a-warn)' }} data-arabic-status>
                  {missingArabicPaths.length === 0 ? 'Complete' : `${missingArabicPaths.length} missing`}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="a-mono">Images</span>
                <span className="a-mono" style={{ color: 'var(--ink)' }}>
                  {(formData.heroImages?.length || 0) + (formData.screenshots?.length || 0)}
                </span>
              </div>
            </div>
          </div>

          {missingArabicPaths.length > 0 && (
            <div className="a-panel !p-4" data-arabic-missing-list>
              <ArabicMissingBadge />
              <p className="text-xs mt-2">
                Click any item to jump to its Arabic field:
              </p>
              <ul className="mt-2 space-y-1">
                {missingArabicPaths.slice(0, 8).map((path) => (
                  <li key={path}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection(sectionOfPath(path));
                        setLangMode('ar');
                      }}
                      className="text-start text-xs capitalize underline-offset-2 hover:underline"
                      style={{ color: 'var(--a-warn)' }}
                    >
                      {describeMissing([path])[0]}
                    </button>
                  </li>
                ))}
                {missingArabicPaths.length > 8 && (
                  <li className="a-mono pt-1">+{missingArabicPaths.length - 8} more</li>
                )}
              </ul>
            </div>
          )}
        </aside>

        {/* Active Section Body */}
        <div className="flex-1 min-w-0 w-full">
          {Object.keys(formErrors).length > 0 && (
            <div
              className="mb-6 p-4 border"
              style={{ borderColor: 'var(--a-bad)', background: 'var(--card)' }}
              role="alert"
            >
              <p className="a-mono mb-2" style={{ color: 'var(--a-bad)' }}>Validation Required</p>
              <ul className="space-y-1 text-sm" style={{ color: 'var(--ink)' }}>
                {Object.values(formErrors).map((err, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <Icon name="AlertCircle" size={14} style={{ color: 'var(--a-bad)' }} />
                    <span>{err}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeSection === 'basic' && (
            <>
              <BasicInformation formData={formData} setFormData={setFormData} langMode={langMode} />
              <TechnicalDetails formData={formData} setFormData={setFormData} />
            </>
          )}

          {activeSection === 'media' && (
            <VisualAssets formData={formData} setFormData={setFormData} />
          )}

          {activeSection === 'story' && (
            <ContentSections formData={formData} setFormData={setFormData} langMode={langMode} />
          )}

          {activeSection === 'publish' && (
            <>
              <PublishingOptions formData={formData} setFormData={setFormData} langMode={langMode} />
              <ShareImagePanel projectId={editId} formData={formData} setFormData={setFormData} />
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProjectManager;
