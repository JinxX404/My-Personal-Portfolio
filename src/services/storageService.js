import { getSupabase, formatSupabaseResponse, isSupabaseConfigured } from '../lib/supabase';
import { isSvgFile, sanitizeSvgBlob } from '../lib/svgSanitize.mjs';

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
    let fileExt = file.name.split('.').pop();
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
export const uploadBlob = async (blob, path, contentType = 'image/png') => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: 'Supabase not configured' };
  }
  try {
    // Same SVG rule as uploadImage (#142): sanitize, never upload raw.
    let body = blob;
    if (contentType === 'image/svg+xml' || /\.svg$/i.test(path)) {
      body = await sanitizeSvgBlob(blob);
      if (!body) {
        return { success: false, error: 'That SVG could not be sanitized and was not uploaded.' };
      }
      contentType = 'image/svg+xml';
    }
    const supabase = await getSupabase();
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(path, body, { cacheControl: STORAGE_CACHE_CONTROL, contentType, upsert: false });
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
