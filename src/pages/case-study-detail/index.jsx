import React, { useState, useLayoutEffect, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useProjects } from "context/ProjectsContext";
import CaseStudyView from "./CaseStudyView";
import { coverForProject, projectShareImage } from "lib/projectMedia";
import { projectDuration } from "lib/styleD.mjs";
import { useI18n } from "i18n/I18nContext";
import { localizeProject, pick } from "i18n/content.mjs";
import { findProjectBySlugOrId, isProjectUuid, projectPath } from "lib/projectSlug.mjs";

// Shape a project record for the detail page, in the page language (Arabic
// fields on /ar where filled in, English otherwise).
const toCaseStudy = (raw, lang) => {
  const project = localizeProject(raw, lang);
  const englishRole = typeof raw.role === "string" ? raw.role.trim() : "";
  const role = englishRole ? String(pick(raw, "role", lang) || englishRole).trim() : "";
  return {
    id: project.id,
    slugPath: projectPath(raw, undefined),
    title: project.title || "",
    subtitle:
      project.tagline ||
      project.short_description ||
      project.description ||
      "",
    client: project.client,
    duration: projectDuration(raw, lang),
    role,
    team: Array.isArray(project.team_members)
      ? project.team_members
      : null,
    tags: Array.isArray(project.technologies)
      ? project.technologies
      : [],
    topics: Array.isArray(project.tags) ? project.tags : [],
    // Edge JSON-LD keywords = technologies + tags; mirror it client-side.
    keywords: [...new Set([
      ...(Array.isArray(project.technologies) ? project.technologies : []),
      ...(Array.isArray(project.tags) ? project.tags : []),
    ].filter((value) => typeof value === 'string' && value.trim()))],
    category: project.category,
    categoryKey: raw.category,
    heroImage: coverForProject(project),
    shareImage: projectShareImage(project, lang),
    description: project.description,
    metaTitle: project.meta_title,
    metaDescription: project.meta_description,
    repositoryUrl: project.repository_url,
    demoUrl: project.demo_url,
    content_sections: project.content_sections || [],
    hero_images: project.hero_images || [],
    screenshots: project.screenshots || [],
    mockups: project.mockups || [],
    publishedAt: project.published_at || '',
    createdAt: project.created_at || '',
    updatedAt: project.updated_at || '',
  };
};

const CaseStudyDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { getProjectById, projects } = useProjects();
  const { t, lp, lang } = useI18n();

  // Start from the project the app already holds (list cache), so opening a
  // project shows it at once; the fresh copy below replaces it quietly.
  const knownProject = useMemo(
    () => findProjectBySlugOrId(projects || [], id),
    [projects, id]
  );
  const [rawProject, setRawProject] = useState(() => knownProject);
  const [isLoading, setIsLoading] = useState(() => !knownProject);
  const [loadError, setLoadError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const knownProjectRef = useRef(knownProject);
  knownProjectRef.current = knownProject;
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  // UUID (or stale-slug) URL -> canonical slug URL, replace so Back
  // does not bounce through the duplicate.
  useLayoutEffect(() => {
    if (!rawProject?.id) return;
    const canonical = projectPath(rawProject, projectsRef.current || []);
    if (id && id.toLowerCase() !== canonical.split('/').pop()) {
      navigate(lp(canonical), { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawProject?.id, id]);

  // Load the fresh project from Supabase. When a cached copy is already on
  // screen this happens quietly: no skeleton, and a failed refresh keeps it.
  // Layout effect so moving to another project never paints the previous one.
  useLayoutEffect(() => {
    let cancelled = false;

    const loadProject = async () => {
      if (!id) {
        navigate(lp("/projects"));
        return;
      }

      const cached = knownProjectRef.current;
      if (cached) {
        setRawProject(cached);
        setLoadError(null);
        setIsLoading(false);
      } else {
        setRawProject(null);
        setIsLoading(true);
      }

      try {
        // Slug URLs resolve against the public list (no slug column);
        // UUID URLs keep working and canonicalise to the slug below.
        const fromList = findProjectBySlugOrId(projectsRef.current || [], id);
        if (fromList) {
          if (!cancelled) { setRawProject(fromList); setLoadError(null); setIsLoading(false); }
          return;
        }
        if (!isProjectUuid(id)) {
          if (!cancelled) { setRawProject(null); setLoadError(null); setIsLoading(false); }
          return;
        }
        const result = await getProjectById(id);
        if (cancelled) return;

        if (result.success && result.data) {
          setRawProject(result.data);
          setLoadError(null);
        } else if (result?.success) {
          setRawProject(null);
          setLoadError(null);
        } else if (!cached) {
          setRawProject(null);
          setLoadError(t("caseStudy.loadError")); // localized; raw service errors stay internal
        }
      } catch {
        if (cancelled) return;
        if (!cached) {
          setRawProject(null);
          setLoadError(t("caseStudy.loadError"));
        }
      }

      setIsLoading(false);
    };

    loadProject();
    return () => {
      cancelled = true;
    };
    // t/lp only feed error text and the redirect; a language switch should not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, getProjectById, navigate, reloadKey]);

  const caseStudy = useMemo(
    () => (rawProject ? { ...toCaseStudy(rawProject, lang), slugPath: projectPath(rawProject, projects || []) } : null),
    [rawProject, lang, projects]
  );

  return (
    <CaseStudyView
      caseStudy={caseStudy}
      isLoading={isLoading}
      loadError={loadError}
      onRetry={() => setReloadKey((value) => value + 1)}
      projects={projects}
    />
  );
};

export default CaseStudyDetail;
