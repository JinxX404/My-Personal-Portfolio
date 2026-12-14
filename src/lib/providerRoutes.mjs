// Which data providers a route actually needs (#148). Projects/skills used
// to fetch on every route -- including /privacy, /login and 404s, which
// render neither. Providers stay mounted (state survives navigation) but
// only fetch once a route that needs them is visited.

const atOrUnder = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

export function dataNeedsForPath(pathname = '/') {
  let path = String(pathname || '/').split(/[?#]/)[0] || '/';
  if (path === '/ar' || path.startsWith('/ar/')) path = path.slice(3) || '/';
  if (path.length > 1) path = path.replace(/\/+$/, '');
  const home = path === '/' || path === '/homepage' || path === '/index.html';
  const admin = atOrUnder(path, '/admin')
    || ['/admin-dashboard', '/projects-manager', '/project-manager', '/skills-manager']
      .some((prefix) => atOrUnder(path, prefix));
  const projects = home || admin
    || atOrUnder(path, '/projects')
    || path === '/portfolio-gallery'
    || atOrUnder(path, '/case-study-detail');
  const skills = home || admin;
  return { projects, skills };
}
