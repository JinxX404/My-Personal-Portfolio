import { getSupabase, formatSupabaseResponse, isSupabaseConfigured } from '../lib/supabase';
import { isSvgFile, normalizeMime, sanitizeSvgBlob } from '../lib/svgSanitize.mjs';

const ALLOWED_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif']);
const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
};

export const safeImageExtension = (file) => {
  const name = typeof file?.name === 'string' ? file.name.trim() : '';
  const dot = name.lastIndexOf('.');
  if (dot > 0 && dot < name.length - 1) {
    const ext = name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (ALLOWED_IMAGE_EXTS.has(ext)) return ext;
  }
  return MIME_EXTENSIONS[normalizeMime(file?.type)] || 'bin';
};

const BUCKET_NAME = 'project-images';
// Every upload path is unique (timestamp + random, or share stamp), so a
// replaced image is a new URL and a day of caching is safe (#150). A
// year-long value was served malformed by storage; 86400 normalizes to
// a well-formed max-age. Existing objects keep their old header until
// re-uploaded/regenerated.
export const STORAGE_CACHE_CONTROL = '86400';

export const uploadImage = async (file, projectId, folder) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: 'Supabase not configured' };
  }

  try {
    // SVG is allowed in the bucket (#142) but never uploaded raw: it is
    // rebuilt from an allowlist first (script/handlers/external refs
    // stripped), and refused outright when it cannot be sanitized.
    // Uploads are admin-only, so this guards against untrusted file
    // content the owner picks up, not against the admin.
    let body = file;
    let contentType;
    let fileExt = safeImageExtension(file);
    if (isSvgFile(file)) {
      body = await sanitizeSvgBlob(file);
      if (!body) {
        return { success: false, error: 'That SVG could not be sanitized and was not uploaded.' };
      }
      contentType = 'image/svg+xml';
      fileExt = 'svg';
    }
    const fileName = `${folder}/${projectId || 'draft'}/${Date.now()}-${Math.random().toString(36).slice(2)}.${fileExt}`;

    const supabase = await getSupabase();
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(fileName, body, {
        cacheControl: STORAGE_CACHE_CONTROL,
        upsert: false,
        ...(contentType ? { contentType } : {})
      });

    if (error) throw error;

    const { data: { publicUrl } } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(data.path);

    return { success: true, data: publicUrl };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const deleteImage = async (filePath) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: 'Supabase not configured' };
  }

  try {
    const supabase = await getSupabase();
    const { error } = await supabase.storage
      .from(BUCKET_NAME)
      .remove([filePath]);

    return formatSupabaseResponse(null, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

/** Uploads a generated blob (e.g. a share image) to `path` in the project images bucket. */
export const uploadBlob = async (blob, path, contentType) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: 'Supabase not configured' };
  }
  try {
    // Same SVG rule as uploadImage (#142): sanitize, never upload raw.
    let body = blob;
    let resolvedType = contentType || blob?.type || 'image/png';
    if (
      normalizeMime(resolvedType) === 'image/svg+xml'
      || normalizeMime(blob?.type) === 'image/svg+xml'
      || /\.svg$/i.test(String(path || '').trim())
    ) {
      body = await sanitizeSvgBlob(blob);
      if (!body) {
        return { success: false, error: 'That SVG could not be sanitized and was not uploaded.' };
      }
      resolvedType = 'image/svg+xml';
    }
    const supabase = await getSupabase();
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(path, body, { cacheControl: STORAGE_CACHE_CONTROL, contentType: resolvedType, upsert: false });
    if (error) throw error;
    const { data: { publicUrl } } = supabase.storage.from(BUCKET_NAME).getPublicUrl(data.path);
    return { success: true, data: publicUrl, path: data.path };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

/** Path inside the bucket for one of its public URLs, or '' for other URLs. */
export const bucketPathFromUrl = (url) => {
  const marker = `/storage/v1/object/public/${BUCKET_NAME}/`;
  const index = typeof url === 'string' ? url.indexOf(marker) : -1;
  return index === -1 ? '' : decodeURIComponent(url.slice(index + marker.length).split('?')[0]);
};
