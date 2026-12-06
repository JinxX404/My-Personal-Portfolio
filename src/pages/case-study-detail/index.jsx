import React, { useState, useLayoutEffect, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useProjects } from "context/ProjectsContext";
import { usePortfolioSettings } from "context/PortfolioSettingsContext";
import CaseStudyView from "./CaseStudyView";
import { coverForProject, projectShareImage } from "lib/projectMedia";
import { jobTitle, projectDuration } from "lib/styleD.mjs";
import { useI18n } from "i18n/I18nContext";
import { localizeProject } from "i18n/content.mjs";

// Shape a project record for the detail page, in the page language (Arabic
// fields on /ar where filled in, English otherwise).
const toCaseStudy = (raw, lang, profile) => {
  const project = localizeProject(raw, lang);
  const role = typeof project.role === "string" && project.role.trim()
    ? project.role.trim()
    : jobTitle(profile, lang);
  return {
    id: project.id,
    title: project.title || "",
    titleEnglish: raw.title || "",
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
    category: project.category,
    categoryKey: raw.category,
    status: project.status,
    heroImage: coverForProject(project),
    shareImage: projectShareImage(project, lang),
    description: project.description,
    metaTitle: project.meta_title,
    metaDescription: project.meta_description,
    repositoryUrl: project.repository_url,
    demoUrl: project.demo_url,
    enableCaseStudy: project.enable_case_study || false,
    problem: project.problem,
    solution: project.solution,
    results: project.results,
    content_sections: project.content_sections || [],
    hero_images: project.hero_images || [],
    screenshots: project.screenshots || [],
    mockups: project.mockups || [],
    gallery: Array.isArray(project.screenshots)
      ? project.screenshots.map((img, idx) => ({
          id: idx + 1,
          title:
            typeof img === "object"
              ? img.caption
              : "",
          image: typeof img === "object" ? img.url : img,
          type: "desktop",
        }))
      : [],
    testimonial:
      Array.isArray(project.testimonials) &&
      project.testimonials.length > 0
        ? {
            quote: project.testimonials[0].content || project.testimonials[0].quote,
            author: project.testimonials[0].name,
            role: project.testimonials[0].role || "",
            company: project.testimonials[0].company || "",
            avatar: project.testimonials[0].avatar || null,
          }
        : null,
  };
};

const CaseStudyDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { getProjectById, projects } = useProjects();
  const { profile } = usePortfolioSettings();
  const { t, lp, lang } = useI18n();

  // Start from the project the app already holds (list cache), so opening a
  // project shows it at once; the fresh copy below replaces it quietly.
  const knownProject = useMemo(
    () => (projects || []).find((project) => project?.id === id) || null,
    [projects, id]
  );
  const [rawProject, setRawProject] = useState(() => knownProject);
  const [isLoading, setIsLoading] = useState(() => !knownProject);
  const [loadError, setLoadError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const knownProjectRef = useRef(knownProject);
  knownProjectRef.current = knownProject;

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
          setLoadError(result?.error || t("caseStudy.loadError"));
        }
      } catch (error) {
        if (cancelled) return;
        if (!cached) {
          setRawProject(null);
          setLoadError(error?.message || t("caseStudy.loadError"));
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
    () => (rawProject ? toCaseStudy(rawProject, lang, profile) : null),
    [rawProject, lang, profile]
  );

  return (
    <CaseStudyView
      caseStudy={caseStudy}
      rawTitle={caseStudy?.titleEnglish}
      isLoading={isLoading}
      loadError={loadError}
      onRetry={() => setReloadKey((value) => value + 1)}
      projects={projects}
    />
  );
};

export default CaseStudyDetail;
