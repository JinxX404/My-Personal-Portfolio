import { getSupabase, formatSupabaseResponse, isSupabaseConfigured } from '../lib/supabase';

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
    const fileExt = file.name.split('.').pop();
    const fileName = `${folder}/${projectId || 'draft'}/${Date.now()}-${Math.random().toString(36).slice(2)}.${fileExt}`;

    const supabase = await getSupabase();
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(fileName, file, {
        cacheControl: STORAGE_CACHE_CONTROL,
        upsert: false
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
    const supabase = await getSupabase();
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(path, blob, { cacheControl: STORAGE_CACHE_CONTROL, contentType, upsert: false });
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
