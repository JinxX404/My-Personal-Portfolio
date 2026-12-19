import { getSupabase, isSupabaseConfigured } from '../lib/supabase';
import { isSvgFile, normalizeMime, sanitizeSvgBlob } from '../lib/svgSanitize.mjs';
import {
  cleanupMediaCandidates,
  isManagedMediaPath,
  PORTFOLIO_ASSET_MIMES,
  readMediaReferences,
  projectMediaUrls,
  PROJECT_IMAGE_MIMES,
  rowReferencesStorageObject,
  storagePathFromPublicUrl,
  validateStorageFile,
} from '../lib/mediaLifecycle.mjs';

const ALLOWED_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg']);
const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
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
const PORTFOLIO_BUCKET = 'portfolio-assets';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
// New media gets a fresh URL, so a day of caching is safe (#150).
export const STORAGE_CACHE_CONTROL = '86400';
const randomSuffix = () => Math.random().toString(36).slice(2) || '0';

const failed = (error) => ({ success: false, error: error?.message || String(error || 'Storage operation failed.') });

const cleanCandidates = async (candidates) => {
  let snapshot;
  return cleanupMediaCandidates(candidates, {
    async isReferenced(bucket, path) {
      snapshot ??= getSupabase().then(readMediaReferences);
      return rowReferencesStorageObject(await snapshot, bucket, path, SUPABASE_URL);
    },
    async remove(bucket, path) {
      const supabase = await getSupabase();
      const { data, error } = await supabase.storage.from(bucket).remove([path]);
      return !error && data?.some((item) => item.name === path);
    },
  });
};

export const uploadImage = async (file, projectId, folder) => {
  const validation = validateStorageFile(file, PROJECT_IMAGE_MIMES, 'Image');
  if (!validation.success) return validation;
  if (!isSupabaseConfigured()) return { success: false, error: 'Supabase not configured' };

  try {
    // SVGs are rebuilt from an allowlist before upload.
    let body = file;
    let contentType;
    let fileExt = safeImageExtension(file);
    if (isSvgFile(file)) {
      body = await sanitizeSvgBlob(file);
      if (!body) return { success: false, error: 'That SVG could not be sanitized and was not uploaded.' };
      contentType = 'image/svg+xml';
      fileExt = 'svg';
      const sanitizedValidation = validateStorageFile(
        { type: contentType, size: body.size }, PROJECT_IMAGE_MIMES, 'Image',
      );
      if (!sanitizedValidation.success) return sanitizedValidation;
    }

    const ownerId = String(projectId || 'draft');
    const fileName = `${folder}/${ownerId}/${Date.now()}-${randomSuffix()}.${fileExt}`;
    if (!isManagedMediaPath(BUCKET_NAME, fileName, ownerId)) {
      return { success: false, error: 'Invalid image storage path.' };
    }

    const supabase = await getSupabase();
    const { data, error } = await supabase.storage.from(BUCKET_NAME).upload(fileName, body, {
      cacheControl: STORAGE_CACHE_CONTROL,
      upsert: false,
      ...(contentType ? { contentType } : {}),
    });
    if (error) throw error;

    const path = data?.path;
    if (path !== fileName) throw new Error('Storage did not confirm the uploaded image path.');
    const { data: { publicUrl } } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
    return { success: true, data: publicUrl, path, bucket: BUCKET_NAME, ownerId, created: true };
  } catch (error) {
    // A rejected request may have reached Storage. Without a successful response,
    // this path is not a cleanup candidate.
    return failed(error);
  }
};

export const uploadBlob = async (blob, path, contentType) => {
  let resolvedType = contentType || blob?.type || 'image/png';
  resolvedType = normalizeMime(resolvedType);
  const ownerId = String(path || '').split('/')[1] || '';
  if (!String(path || '').startsWith(`share/${ownerId}/`) || !isManagedMediaPath(BUCKET_NAME, path, ownerId)) {
    return { success: false, error: 'Invalid share image storage path.' };
  }
  if (!PROJECT_IMAGE_MIMES.has(resolvedType)) {
    return { success: false, error: 'Image type is not supported.' };
  }
  const validation = validateStorageFile({ type: resolvedType, size: blob?.size }, PROJECT_IMAGE_MIMES, 'Image');
  if (!validation.success) return validation;
  if (!isSupabaseConfigured()) return { success: false, error: 'Supabase not configured' };

  try {
    let body = blob;
    let finalType = resolvedType;
    if (normalizeMime(resolvedType) === 'image/svg+xml' || normalizeMime(blob?.type) === 'image/svg+xml' || /\.svg$/i.test(path)) {
      body = await sanitizeSvgBlob(blob);
      if (!body) return { success: false, error: 'That SVG could not be sanitized and was not uploaded.' };
      finalType = 'image/svg+xml';
      const sanitizedValidation = validateStorageFile(
        { type: finalType, size: body.size }, PROJECT_IMAGE_MIMES, 'Image',
      );
      if (!sanitizedValidation.success) return sanitizedValidation;
    }

    const supabase = await getSupabase();
    const { data, error } = await supabase.storage.from(BUCKET_NAME).upload(path, body, {
      cacheControl: STORAGE_CACHE_CONTROL,
      contentType: finalType,
      upsert: false,
    });
    if (error) throw error;

    const storedPath = data?.path;
    if (storedPath !== path) throw new Error('Storage did not confirm the uploaded image path.');
    const { data: { publicUrl } } = supabase.storage.from(BUCKET_NAME).getPublicUrl(storedPath);
    return { success: true, data: publicUrl, path: storedPath, bucket: BUCKET_NAME, ownerId, created: true };
  } catch (error) {
    return failed(error);
  }
};

export const uploadPortfolioAsset = async (file) => {
  const validation = validateStorageFile(file, PORTFOLIO_ASSET_MIMES, 'PDF');
  if (!validation.success) return validation;
  if (!isSupabaseConfigured()) return { success: false, error: 'Supabase not configured' };

  try {
    const originalName = String(file.name || 'resume.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeName = /\.pdf$/i.test(originalName) ? originalName : `${originalName}.pdf`;
    const path = `cv/${Date.now()}-${randomSuffix()}-${safeName}`;
    const supabase = await getSupabase();
    const { data, error } = await supabase.storage.from(PORTFOLIO_BUCKET).upload(path, file, {
      contentType: 'application/pdf',
      upsert: false,
    });
    if (error) throw error;

    const storedPath = data?.path;
    if (storedPath !== path) throw new Error('Storage did not confirm the uploaded PDF path.');
    const { data: { publicUrl } } = supabase.storage.from(PORTFOLIO_BUCKET).getPublicUrl(storedPath);
    return { success: true, data: publicUrl, path: storedPath, bucket: PORTFOLIO_BUCKET, ownerId: 'profile', created: true };
  } catch (error) {
    return failed(error);
  }
};

export const cleanupUploadedMedia = async (uploads) => {
  const candidates = (uploads || [])
    .filter((upload) => upload?.success === true && upload?.created === true)
    .map((upload) => ({
      bucket: upload.bucket,
      path: upload.path,
      ownerId: upload.ownerId,
      provenance: 'successful-upload',
    }));
  return cleanCandidates(candidates);
};

export const cleanupProjectMediaUrls = async (urls, projectId) => {
  const candidates = [...new Set(urls || [])].flatMap((url) => {
    const path = storagePathFromPublicUrl(url, BUCKET_NAME, SUPABASE_URL);
    return path ? [{ bucket: BUCKET_NAME, path, ownerId: String(projectId), provenance: 'owned-record' }] : [];
  });
  return cleanCandidates(candidates);
};

export const cleanupProfileMediaUrls = async (urls) => {
  const candidates = [...new Set(urls || [])].flatMap((url) => {
    const projectPath = storagePathFromPublicUrl(url, BUCKET_NAME, SUPABASE_URL);
    if (projectPath) return [{ bucket: BUCKET_NAME, path: projectPath, ownerId: 'profile', provenance: 'owned-record' }];
    const assetPath = storagePathFromPublicUrl(url, PORTFOLIO_BUCKET, SUPABASE_URL);
    return assetPath ? [{ bucket: PORTFOLIO_BUCKET, path: assetPath, ownerId: 'profile', provenance: 'owned-record' }] : [];
  });
  return cleanCandidates(candidates);
};

export const cleanupProjectRecordMedia = async (project, projectId) =>
  cleanupProjectMediaUrls(projectMediaUrls(project), projectId);
