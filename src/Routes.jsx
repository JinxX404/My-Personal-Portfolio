// src/Routes.jsx
import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes as RouterRoutes, Route, Navigate, Outlet, useLocation, useParams, useSearchParams } from "react-router-dom";
import Layout from "components/Layout";
import ScrollToTop from "components/ScrollToTop";
import ErrorBoundary from "components/ErrorBoundary";
import { adminLoaders, pageLoaders, prefetchPublicPagesWhenIdle } from "lib/routeChunks";
import { I18nProvider, useI18n } from "i18n/I18nContext";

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
  return <Navigate to={`/projects/${id}`} replace />;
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
  const isAdminRoute = ['/admin', '/login', '/forgot-password', '/admin-dashboard', '/projects-manager', '/project-manager', '/messages-manager', '/skills-manager', '/services-manager', '/settings-manager'].some(
    (prefix) => pathname.startsWith(prefix)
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
  <Route key={`${prefix}home`} path={prefix || "/"} element={<Homepage />} />,
  <Route key={`${prefix}projects`} path={`${prefix}/projects`} element={<PortfolioGallery />} />,
  <Route key={`${prefix}project`} path={`${prefix}/projects/:id`} element={<CaseStudyDetail />} />,
  <Route key={`${prefix}about`} path={`${prefix}/about-story`} element={<AboutStory />} />,
  <Route key={`${prefix}privacy`} path={`${prefix}/privacy`} element={<PrivacyPage />} />,
];

const Routes = () => {
  useEffect(() => {
    prefetchPublicPagesWhenIdle();
  }, []);

  return (
    <BrowserRouter>
      <I18nProvider>
      <ErrorBoundary>
        <ScrollToTop />
        <Layout>
          <Suspense fallback={<PageLoader />}>
            <RouterRoutes>
              {/* Public routes */}
              {localizedRoutes("")}
              {localizedRoutes("/ar")}
              <Route path="/homepage" element={<Navigate to="/" replace />} />
              <Route path="/portfolio-gallery" element={<Navigate to="/projects" replace />} />
              <Route path="/case-study-detail/:id" element={<LegacyProjectRedirect />} />
              <Route path="/login" element={<AuthProvider><Login /></AuthProvider>} />
              <Route path="/forgot-password" element={<ForgotPassword />} />

              {/* Protected admin routes. AuthProvider lives here — not around
                  the whole app — so public pages never run the auth session
                  check or its listener (see src/context/AuthContext.jsx). */}
              <Route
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
                <Route path="projects" element={<ProjectsManager />} />
                <Route path="projects/new" element={<ProjectManager />} />
                <Route path="projects/:id" element={<ProjectManager />} />
                <Route path="messages" element={<MessagesManager />} />
                <Route path="skills" element={<SkillsManager />} />
                <Route path="services" element={<ServicesManager />} />
                <Route path="settings" element={<SettingsManager />} />
                <Route path="analytics" element={<AnalyticsManager />} />
              </Route>

              {/* Legacy admin route aliases */}
              <Route path="/admin-dashboard" element={<Navigate to="/admin" replace />} />
              <Route path="/projects-manager" element={<Navigate to="/admin/projects" replace />} />
              <Route path="/project-manager" element={<LegacyProjectManagerRedirect />} />
              <Route path="/messages-manager" element={<Navigate to="/admin/messages" replace />} />
              <Route path="/skills-manager" element={<Navigate to="/admin/skills" replace />} />
              <Route path="/services-manager" element={<Navigate to="/admin/services" replace />} />
              <Route path="/settings-manager" element={<Navigate to="/admin/settings" replace />} />
              
              {/* Catch-all route for 404 */}
              <Route path="*" element={<NotFound />} />
            </RouterRoutes>
          </Suspense>
        </Layout>
      </ErrorBoundary>
      </I18nProvider>
    </BrowserRouter>
  );
};

export default Routes;
