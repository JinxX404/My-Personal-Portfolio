export const MAX_STORAGE_FILE_BYTES = 10 * 1024 * 1024;

export const PROJECT_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
]);

export const PORTFOLIO_ASSET_MIMES = new Set(['application/pdf']);

export function validateStorageFile(file, allowedMimes, label = 'File') {
  if (!file || typeof file !== 'object') {
    return { success: false, error: `Choose a ${label.toLowerCase()} to upload.` };
  }
  if (!allowedMimes.has(String(file.type || '').toLowerCase())) {
    return { success: false, error: `${label} type is not supported.` };
  }
  if (!Number.isFinite(Number(file.size)) || Number(file.size) <= 0) {
    return { success: false, error: `${label} size could not be checked.` };
  }
  if (Number(file.size) > MAX_STORAGE_FILE_BYTES) {
    return { success: false, error: `${label} must be 10 MB or smaller.` };
  }
  return { success: true };
}

export function normalizedStoragePath(path) {
  if (typeof path !== 'string' || !path.trim()) return '';
  let decoded;
  try {
    decoded = decodeURIComponent(path.trim());
  } catch {
    return '';
  }
  if (decoded.includes('\\') || decoded.startsWith('/')) return '';
  const segments = decoded.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return '';
  return segments.join('/');
}

export function isManagedMediaPath(bucket, path, ownerId) {
  const normalized = normalizedStoragePath(path);
  if (!normalized) return false;
  const segments = normalized.split('/');

  if (bucket === 'project-images') {
    if (segments.length !== 3) return false;
    const allowedFolder = ['hero', 'screenshots', 'share', 'avatars'].includes(segments[0]);
    if (!allowedFolder || (segments[0] === 'avatars') !== (ownerId === 'profile')) return false;
    if (ownerId === undefined || ownerId === null) return false;
    if (segments[1] !== String(ownerId)) return false;
    const filename = segments.at(-1);
    const imageExtensions = '(?:jpg|jpeg|png|gif|webp|svg)';
    if (segments[0] === 'share') {
      return new RegExp(`^(?:en|ar)-\\d{10,}(?:-[a-z0-9]+)?\\.${imageExtensions}$`, 'i').test(filename);
    }
    return new RegExp(`^\\d{10,}-[a-z0-9]+\\.${imageExtensions}$`, 'i').test(filename);
  }

  if (bucket === 'portfolio-assets') {
    if (segments.length !== 2 || segments[0] !== 'cv') return false;
    if (ownerId === undefined || ownerId === null || String(ownerId) !== 'profile') return false;
    const filename = segments.at(-1);
    return /^\d{10,}_[a-z0-9._-]+\.pdf$/i.test(filename)
      || /^\d{10,}-[a-z0-9]+-[a-z0-9._-]+\.pdf$/i.test(filename);
  }

  return false;
}

export function storagePathFromPublicUrl(url, bucket, supabaseUrl) {
  if (typeof url !== 'string' || typeof supabaseUrl !== 'string') return '';
  try {
    const candidate = new URL(url);
    const base = new URL(supabaseUrl);
    if (candidate.protocol !== 'https:' || base.protocol !== 'https:'
      || candidate.origin !== base.origin || candidate.username || candidate.password) return '';
    const marker = `/storage/v1/object/public/${bucket}/`;
    if (!candidate.pathname.startsWith(marker)) return '';
    const path = candidate.pathname.slice(marker.length);
    return normalizedStoragePath(path);
  } catch {
    return '';
  }
}

function collectStrings(value, out) {
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectStrings(item, out));
    return;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach((item) => collectStrings(item, out));
  }
}

export function projectMediaUrls(project) {
  const values = [];
  [project?.hero_images, project?.screenshots, project?.share_image, project?.share_image_ar]
    .forEach((value) => collectStrings(value, values));
  return values;
}

export function profileMediaUrls(profile) {
  return [profile?.avatar, profile?.cv_url].filter(Boolean);
}

// Read all public content as an admin, including drafts and rich text. An
// unexpected count, missing page or changed row set cannot prove absence.
export async function readMediaReferences(client) {
  const admin = await client.rpc('is_admin');
  if (admin.error || admin.data !== true) throw new Error('Admin access required');
  const tables = ['projects', 'portfolio_settings', 'services', 'skills', 'skill_categories'];
  const groups = await Promise.all(tables.map(async (table) => {
    const rows = [];
    const seen = new Set();
    let total;
    do {
      const { data, count, error } = await client.from(table)
        .select('*', { count: 'exact' }).order('id').range(rows.length, rows.length + 99);
      if (error) throw error;
      total ??= count;
      if (!Number.isSafeInteger(count) || count < 0 || count !== total || !Array.isArray(data)
        || (!data.length && rows.length < total) || rows.length + data.length > total) {
        throw new Error('Incomplete media reference scan');
      }
      for (const row of data) {
        if (!row?.id || seen.has(row.id)) throw new Error('Inconsistent media reference scan');
        seen.add(row.id);
        rows.push(row);
      }
    } while (rows.length < total);
    return rows;
  }));
  return groups.flat();
}

export function rowReferencesStorageObject(rows, bucket, path, supabaseUrl) {
  const expectedPath = normalizedStoragePath(path);
  if (!expectedPath || !Array.isArray(rows)) return undefined;
  const strings = [];
  collectStrings(rows, strings);
  return strings.some((value) => {
    if (storagePathFromPublicUrl(value, bucket, supabaseUrl) === expectedPath) return true;
    // Retain embedded links, rendered variants, relative paths and aliases.
    try { return decodeURIComponent(value).includes(expectedPath); }
    catch { return value.includes(expectedPath); }
  });
}

export function mediaCleanupDecision({ bucket, path, ownerId, provenance, referenceState }) {
  if (!isManagedMediaPath(bucket, path, ownerId)) return 'foreign';
  if (provenance !== 'successful-upload' && provenance !== 'owned-record') return 'unproven';
  if (referenceState !== false) return referenceState === true ? 'referenced' : 'unknown';
  return 'delete';
}

export async function cleanupMediaCandidates(candidates, { isReferenced, remove }) {
  const results = [];
  const seen = new Set();
  for (const candidate of candidates || []) {
    const key = `${candidate?.bucket || ''}:${candidate?.path || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const ownershipDecision = mediaCleanupDecision({ ...candidate, referenceState: undefined });
    if (ownershipDecision === 'foreign' || ownershipDecision === 'unproven') {
      results.push({ ...candidate, deleted: false, reason: ownershipDecision });
      continue;
    }

    let referenceState;
    try {
      referenceState = await isReferenced(candidate.bucket, candidate.path);
    } catch {
      referenceState = undefined;
    }
    const decision = mediaCleanupDecision({ ...candidate, referenceState });
    if (decision !== 'delete') {
      results.push({ ...candidate, deleted: false, reason: decision });
      continue;
    }

    try {
      const result = await remove(candidate.bucket, candidate.path);
      const deleted = result === true || result?.success === true;
      results.push({ ...candidate, deleted, reason: deleted ? 'deleted' : 'remove-failed' });
    } catch {
      results.push({ ...candidate, deleted: false, reason: 'remove-failed' });
    }
  }
  return results;
}
