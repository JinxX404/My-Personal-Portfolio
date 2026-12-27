// Human-readable project URLs (/projects/<slug>) derived from the
// English title, so no database column/migration is needed before the
// slug URLs work. UUID URLs stay valid forever: the edge function
// 301s them to the slug, and the client resolves both forms.
// Collision rule: when two public projects slugify alike, every one of
// them gets a short id suffix, so a slug never points at two projects.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isProjectUuid = (value) => UUID_RE.test(String(value ?? '').trim());

/** Title -> URL slug. Arabic-only titles slugify to '' (caller falls back). */
export function slugifyTitle(title) {
  return String(title ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

const shortId = (id) => String(id || '').replace(/-/g, '').slice(0, 8).toLowerCase();

/**
 * Slug for one project. Pass the full public list as `siblings` so
 * collisions get the id suffix; without it the plain slug is returned
 * (link generators that only hold one row).
 */
export function projectSlug(project, siblings = null) {
  if (!project || typeof project.id !== 'string' || !project.id) return '';
  const base = slugifyTitle(project.title);
  if (!base) return project.id.toLowerCase();
  if (Array.isArray(siblings)) {
    const clash = siblings.some(
      (other) => other && other.id !== project.id && slugifyTitle(other.title) === base,
    );
    if (clash) return `${base}-${shortId(project.id)}`;
  }
  return base;
}

/** `/projects/<slug>` path for a project row. */
export function projectPath(project, siblings = null) {
  const slug = projectSlug(project, siblings);
  return slug ? `/projects/${slug}` : '/projects';
}

/**
 * Resolve a URL segment (slug or UUID) against project rows.
 * Returns the matching row or null. Slug match uses the same
 * collision rule as projectSlug, so suffixed slugs resolve too.
 */
export function findProjectBySlugOrId(rows, segment) {
  const wanted = String(segment ?? '').trim().toLowerCase();
  if (!wanted || !Array.isArray(rows)) return null;
  if (isProjectUuid(wanted)) {
    return rows.find((row) => String(row?.id || '').toLowerCase() === wanted) || null;
  }
  return rows.find((row) => row && projectSlug(row, rows) === wanted) || null;
}
