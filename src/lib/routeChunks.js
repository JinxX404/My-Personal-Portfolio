import { SHOW_SERVICES_AND_CONTACT_ROUTES } from 'i18n/paths.mjs';

// One place for page chunks, so the router and prefetcher share the same
// import() calls (Vite then reuses one module per page).
export const pageLoaders = {
  home: () => import('pages/homepage'),
  projects: () => import('pages/portfolio-gallery'),
  project: () => import('pages/case-study-detail'),
  about: () => import('pages/about-story'),
  contact: () => import('pages/contact-hub'),
  services: () => import('pages/services'),
};

export const adminLoaders = {
  overview: () => import('pages/admin-dashboard'),
  projects: () => import('pages/admin-dashboard/components/ProjectsManager'),
  projectEditor: () => import('pages/project-manager'),
  messages: () => import('pages/admin-dashboard/components/MessagesManager'),
  skills: () => import('pages/admin-dashboard/components/SkillsManager'),
  services: () => import('pages/admin-dashboard/components/ServicesManager'),
  settings: () => import('pages/admin-dashboard/components/SettingsManager'),
};

const started = new Set();

const loaderForPath = (path = '') => {
  const clean = path.split(/[?#]/)[0];
  if (clean === '/' || clean === '/homepage') return 'home';
  if (clean === '/projects' || clean === '/portfolio-gallery') return 'projects';
  if (/^\/projects\/[^/]+/.test(clean)) return 'project';
  if (clean.startsWith('/about-story')) return 'about';
  if (SHOW_SERVICES_AND_CONTACT_ROUTES && clean.startsWith('/contact-hub')) return 'contact';
  if (SHOW_SERVICES_AND_CONTACT_ROUTES && clean === '/services') return 'services';
  return null;
};

/** Start downloading a page's code before the click lands (hover, focus, touch). */
export function prefetchPath(path) {
  const key = loaderForPath(path);
  if (!key || started.has(key)) return;
  started.add(key);
  pageLoaders[key]().catch(() => started.delete(key));
}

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
  const activeLoaders = SHOW_SERVICES_AND_CONTACT_ROUTES
    ? pageLoaders
    : Object.fromEntries(Object.entries(pageLoaders).filter(([key]) => key !== 'contact' && key !== 'services'));
  prefetchGroup(activeLoaders, 'pub:');
}

/** After entering /admin, preload every admin screen so tab switches never pause. */
export function prefetchAdminPagesWhenIdle() {
  prefetchGroup(adminLoaders, 'adm:');
}
