// src/Routes.jsx
import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes as RouterRoutes, Route, Navigate, Outlet, useLocation, useParams, useSearchParams } from "react-router-dom";
import Layout from "components/Layout";
import ScrollToTop from "components/ScrollToTop";
import ErrorBoundary from "components/ErrorBoundary";
import Toast from "components/Toast";
import { matchesRoutePrefix } from "lib/pageMeta";
import { adminLoaders, pageLoaders, prefetchPublicPagesWhenIdle } from "lib/routeChunks";
import { I18nProvider, useI18n } from "i18n/I18nContext";
import { SkillsProvider } from "context/SkillsContext";
import { ProjectsProvider } from "context/ProjectsContext";
import { dataNeedsForPath } from "lib/providerRoutes.mjs";

// Admin shell, auth gate and auth provider are lazy: importing them here
// used to pull admin-d.css (and the admin sidebar) into the main bundle
// every public visitor downloads. They only mount on /login and /admin.
const AdminLayout = lazy(() => import("components/AdminLayout"));
const RequireAuth = lazy(() => import("components/RequireAuth"));
const AuthProvider = lazy(() =>
  import("context/AuthContext").then((module) => ({ default: module.AuthProvider }))
);

// Lazy-loaded page imports for code splitting
const Homepage = lazy(pageLoaders.home);
const PortfolioGallery = lazy(pageLoaders.projects);
const CaseStudyDetail = lazy(pageLoaders.project);
const AboutStory = lazy(pageLoaders.about);
const Login = lazy(() => import("pages/login"));
const ForgotPassword = lazy(() => import("pages/forgot-password"));
const ResetPassword = lazy(() => import("pages/reset-password"));
const PrivacyPage = lazy(() => import("pages/privacy"));
const NotFound = lazy(() => import("pages/not-found"));

// Admin pages (protected)
const AdminDashboard = lazy(adminLoaders.overview);
const ProjectManager = lazy(adminLoaders.projectEditor);
const SkillsManager = lazy(adminLoaders.skills);
const ProjectsManager = lazy(adminLoaders.projects);
const SettingsManager = lazy(adminLoaders.settings);
const AnalyticsManager = lazy(adminLoaders.analytics);

const MessagesManager = lazy(adminLoaders.messages);
const ServicesManager = lazy(adminLoaders.services);

// Old project URLs keep working but send visitors to the canonical address.
const LegacyProjectRedirect = () => {
  const { id } = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={`/projects/${id}${search}${hash}`} replace />;
};

const LegacyProjectManagerRedirect = () => {
  const [searchParams] = useSearchParams();
  const id = searchParams.get("id");
  return <Navigate to={id ? `/admin/projects/${id}` : "/admin/projects/new"} replace />;
};

// Shown only on the very first page load. Later navigations run as React
// transitions (see `future` below), so the current page stays on screen until
// the next one is ready instead of being swapped for this spinner.
const PageLoader = () => {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const isAdminRoute = ['/admin', '/login', '/forgot-password', '/reset-password', '/admin-dashboard', '/projects-manager', '/project-manager', '/messages-manager', '/skills-manager', '/services-manager', '/settings-manager'].some(
    (prefix) => matchesRoutePrefix(pathname, prefix)
  );
  return (
    <div
      className={`${isAdminRoute ? 'a-site' : 'd-site'} min-h-screen flex items-center justify-center`}
      role="status"
      aria-label={t('common.loading')}
    >
      <p className={isAdminRoute ? 'a-mono' : 'mono'}>{t('common.loading')}</p>
    </div>
  );
};

// Public pages, rendered at their English address and again under /ar.
// The language itself comes from the URL (I18nProvider), so the same page
// components serve both.
const localizedRoutes = (prefix) => [
  <Route caseSensitive key={`${prefix}home`} path={prefix || "/"} element={<Homepage />} />,
  <Route caseSensitive key={`${prefix}projects`} path={`${prefix}/projects`} element={<PortfolioGallery />} />,
  <Route caseSensitive key={`${prefix}project`} path={`${prefix}/projects/:id`} element={<CaseStudyDetail />} />,
  <Route caseSensitive key={`${prefix}about`} path={`${prefix}/about-story`} element={<AboutStory />} />,
  <Route caseSensitive key={`${prefix}privacy`} path={`${prefix}/privacy`} element={<PrivacyPage />} />,
];

// Providers stay mounted across navigation (state survives) but only fetch
// when a route that needs their data is visited (#148).
const DataProviders = ({ children }) => {
  const { pathname } = useLocation();
  const needs = dataNeedsForPath(pathname);
  return (
    <SkillsProvider enabled={needs.skills}>
      <ProjectsProvider enabled={needs.projects}>{children}</ProjectsProvider>
    </SkillsProvider>
  );
};

const RouteErrorBoundary = ({ children }) => {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
};

const Routes = () => {
  useEffect(() => {
    prefetchPublicPagesWhenIdle();
  }, []);

  return (
    <BrowserRouter>
      <DataProviders>
      <I18nProvider>
      <RouteErrorBoundary>
        <ScrollToTop />
        <Layout>
          <Suspense fallback={<PageLoader />}>
            <RouterRoutes>
              {/* Public routes */}
              {localizedRoutes("")}
              {localizedRoutes("/ar")}
              <Route caseSensitive path="/homepage" element={<Navigate to="/" replace />} />
              <Route caseSensitive path="/portfolio-gallery" element={<Navigate to="/projects" replace />} />
              <Route caseSensitive path="/case-study-detail/:id" element={<LegacyProjectRedirect />} />
              <Route caseSensitive path="/login" element={<AuthProvider><Login /></AuthProvider>} />
              <Route caseSensitive path="/forgot-password" element={<ForgotPassword />} />
              <Route caseSensitive path="/reset-password" element={<ResetPassword />} />

              {/* Protected admin routes. AuthProvider lives here — not around
                  the whole app — so public pages never run the auth session
                  check or its listener (see src/context/AuthContext.jsx). */}
              <Route
                caseSensitive
                path="/admin"
                element={
                  <AuthProvider>
                    <RequireAuth>
                      <AdminLayout>
                        <Suspense fallback={<div className="py-20 text-center"><p className="a-mono">Loading…</p></div>}>
                          <Outlet />
                        </Suspense>
                      </AdminLayout>
                    </RequireAuth>
                  </AuthProvider>
                }
              >
                <Route index element={<AdminDashboard />} />
                <Route caseSensitive path="projects" element={<ProjectsManager />} />
                <Route caseSensitive path="projects/new" element={<ProjectManager />} />
                <Route caseSensitive path="projects/:id" element={<ProjectManager />} />
                <Route caseSensitive path="messages" element={<MessagesManager />} />
                <Route caseSensitive path="skills" element={<SkillsManager />} />
                <Route caseSensitive path="services" element={<ServicesManager />} />
                <Route caseSensitive path="settings" element={<SettingsManager />} />
                <Route caseSensitive path="analytics" element={<AnalyticsManager />} />
              </Route>

              {/* Legacy admin route aliases */}
              <Route caseSensitive path="/admin-dashboard" element={<Navigate to="/admin" replace />} />
              <Route caseSensitive path="/projects-manager" element={<Navigate to="/admin/projects" replace />} />
              <Route caseSensitive path="/project-manager" element={<LegacyProjectManagerRedirect />} />
              <Route caseSensitive path="/messages-manager" element={<Navigate to="/admin/messages" replace />} />
              <Route caseSensitive path="/skills-manager" element={<Navigate to="/admin/skills" replace />} />
              <Route caseSensitive path="/services-manager" element={<Navigate to="/admin/services" replace />} />
              <Route caseSensitive path="/settings-manager" element={<Navigate to="/admin/settings" replace />} />
              
              {/* Catch-all route for 404 */}
              <Route caseSensitive path="*" element={<NotFound />} />
            </RouterRoutes>
          </Suspense>
        </Layout>
      </RouteErrorBoundary>
      <Toast />
      </I18nProvider>
      </DataProviders>
    </BrowserRouter>
  );
};

export default Routes;
