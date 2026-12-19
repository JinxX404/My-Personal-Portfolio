// One place for page chunks, so the router and prefetcher share the same
// import() calls (Vite then reuses one module per page).
export const pageLoaders = {
  home: () => import('pages/homepage'),
  projects: () => import('pages/portfolio-gallery'),
  project: () => import('pages/case-study-detail'),
  about: () => import('pages/about-story'),
  privacy: () => import('pages/privacy'),
};

export const adminLoaders = {
  overview: () => import('pages/admin-dashboard'),
  projects: () => import('pages/admin-dashboard/components/ProjectsManager'),
  projectEditor: () => import('pages/project-manager'),
  messages: () => import('pages/admin-dashboard/components/MessagesManager'),
  skills: () => import('pages/admin-dashboard/components/SkillsManager'),
  services: () => import('pages/admin-dashboard/components/ServicesManager'),
  settings: () => import('pages/admin-dashboard/components/SettingsManager'),
  analytics: () => import('pages/admin-dashboard/components/AnalyticsManager'),
};

const started = new Set();

function prefetchGroup(loaders, prefix = '') {
  if (typeof window === 'undefined') return;
  const conn = navigator.connection;
  if (conn && (conn.saveData || /2g/.test(conn.effectiveType || ''))) return;
  const run = () => Object.keys(loaders).forEach((key) => {
    const id = `${prefix}${key}`;
    if (started.has(id)) return;
    started.add(id);
    loaders[key]().catch(() => started.delete(id));
  });
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 });
  else window.setTimeout(run, 1500);
}

/** After the first page is up, quietly fetch the other public pages. */
export function prefetchPublicPagesWhenIdle() {
  prefetchGroup(pageLoaders, 'pub:');
}

/** After entering /admin, preload every admin screen so tab switches never pause. */
export function prefetchAdminPagesWhenIdle() {
  prefetchGroup(adminLoaders, 'adm:');
}
