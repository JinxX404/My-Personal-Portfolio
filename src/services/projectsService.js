// src/services/projectsService.js
import {
  getSupabase,
  readRows,
  formatSupabaseResponse,
  isSupabaseConfigured,
} from "../lib/supabase";
// zod-based validation is only needed when saving, so it loads on demand
// instead of shipping with every public page.
const loadValidation = () => import("../lib/validation");
import { writeWithArabicFallback, withArabicFlag } from "../lib/arabicWrite";
import { isUuid } from "../lib/styleD.mjs";

/**
 * Projects Service - Handles all database operations for projects
 */

// Explicit column list instead of select=* (#148): only columns the site
// and admin actually read. If a column is missing on an unmigrated
// database, the read retries once with select=* (same defensive pattern
// as the share-image columns in the link-preview edge function).
export const PROJECT_COLUMNS = [
  'id', 'title', 'title_ar', 'description', 'description_ar', 'category',
  'client', 'client_ar', 'technologies', 'tags', 'demo_url', 'repository_url',
  'publishing_status', 'featured', 'visibility', 'hero_images', 'screenshots',
  'content_sections', 'meta_title', 'meta_title_ar', 'meta_description',
  'meta_description_ar', 'share_image', 'share_image_ar', 'home_placement',
  'home_order', 'role', 'role_ar', 'project_type', 'start_date', 'end_date',
  'created_at', 'updated_at', 'published_at',
].join(',');

const isMissingColumnError = (error) =>
  Boolean(error) && /PGRST204|42703|column/i.test(`${error.code || ''} ${error.message || ''}`);

async function readProjects(params, options) {
  const result = await readRows('projects', { ...params, select: PROJECT_COLUMNS }, options);
  if (result.error && isMissingColumnError(result.error)) {
    return readRows('projects', { ...params, select: '*' }, options);
  }
  return result;
}

// ==================== FETCH OPERATIONS ====================

export const fetchProjects = async (filters = {}) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    // Plain REST read: a public visitor never downloads supabase-js for
    // this (see lib/restRead.mjs). Filters map to PostgREST eq. params.
    const params = { order: "created_at.desc" };
    if (filters.category) params.category = `eq.${filters.category}`;
    if (filters.featured !== undefined) params.featured = `eq.${filters.featured}`;
    if (filters.publishing_status) params.publishing_status = `eq.${filters.publishing_status}`;
    if (filters.visibility) params.visibility = `eq.${filters.visibility}`;

    // Page past PostgREST's 1000-row cap instead of silently truncating.
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await readProjects(params, { range: { from, to: from + 999 } });
      if (error) return formatSupabaseResponse(null, error);
      rows.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return formatSupabaseResponse(rows, null);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const fetchPublishedProjects = async (options = {}) => {
  const { limit, offset } = options;
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const { data, error, count } = await readProjects({
      publishing_status: "in.(published,in_progress)",
      visibility: "eq.public",
      order: "created_at.desc",
    }, {
      count: true,
      range: limit ? { from: offset || 0, to: (offset || 0) + limit - 1 } : null,
    });
    if (error) {
      return { success: false, error: error.message, data: [], count: 0 };
    }
    return { success: true, data: data || [], count: count || 0 };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const fetchFeaturedProjects = async () => {
  return fetchProjects({ publishing_status: "published", featured: true });
};

export const fetchProjectById = async (projectId) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  const id = String(projectId ?? "").trim();
  if (!isUuid(id)) {
    return { success: true, data: null };
  }

  try {
    const { data, error } = await readProjects({
      id: `eq.${id}`,
      limit: "1",
    });

    if (error && (error.code === "22P02" || error.code === "PGRST116")) {
      return { success: true, data: null };
    }

    return formatSupabaseResponse(data?.[0] ?? null, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

const OPTIONAL_COLUMNS = ['home_placement', 'home_order', 'role', 'role_ar'];

/** Migration 011 is optional. A missing home_* column is stripped and the save is retried. */
async function writeProjectRow(row, write) {
  let result = await writeWithArabicFallback(row, write);
  const text = `${result?.error?.code || ''} ${result?.error?.message || ''}`;
  if (!result?.error || !/PGRST204|column/i.test(text)) return result;
  const next = { ...row };
  let changed = false;
  for (const key of OPTIONAL_COLUMNS) {
    if (key in next && text.includes(key)) {
      delete next[key];
      changed = true;
    }
  }
  if (!changed) return result;
  console.warn('Homepage placement columns are missing. Apply supabase/migrations/011_style_d.sql. Saved the rest of the project.');
  result = await writeWithArabicFallback(next, write);
  if (!result?.error) result.homeColumnsSkipped = true;
  return result;
}

// ==================== CREATE OPERATIONS ====================

export const createProject = async (projectData) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  const { validateProjectPayload } = await loadValidation();
  const validation = validateProjectPayload(projectData, { isEditing: false });
  if (!validation.success) return validation;

  try {
    const supabase = await getSupabase();
    const result = await writeProjectRow(projectData, (row) =>
      supabase.from("projects").insert([row]).select().single()
    );

    return withArabicFlag(formatSupabaseResponse(result.data, result.error), result);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

// ==================== UPDATE OPERATIONS ====================

export const updateProject = async (projectId, updates) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  const { validateProjectPayload } = await loadValidation();
  const validation = validateProjectPayload(updates, { isEditing: true });
  if (!validation.success) return validation;

  try {
    const supabase = await getSupabase();
    const result = await writeProjectRow(updates, (row) =>
      supabase.from("projects").update(row).eq("id", projectId).select().single()
    );

    return withArabicFlag(formatSupabaseResponse(result.data, result.error), result);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const publishProject = async (projectId) => {
  return updateProject(projectId, {
    publishing_status: "published",
    published_at: new Date().toISOString(),
  });
};

export const unpublishProject = async (projectId) => {
  return updateProject(projectId, {
    publishing_status: "draft",
  });
};

export const toggleFeaturedProject = async (projectId, featured) => {
  return updateProject(projectId, { featured });
};

// ==================== DELETE OPERATIONS ====================

export const deleteProject = async (projectId) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const supabase = await getSupabase();
    const { data: deleted, error } = await supabase
      .from("projects")
      .delete()
      .eq("id", projectId)
      .select("*")
      .single();

    if (!error && deleted?.id !== projectId) return { success: false, error: "Project was not deleted." };
    const result = formatSupabaseResponse({ deleted: true }, error);
    if (result.success) {
      try {
        const { cleanupProjectRecordMedia } = await import('./storageService');
        await cleanupProjectRecordMedia(deleted, projectId);
      } catch {
        // Project deletion has committed. A failed reference check leaves media intact.
      }
    }
    return result;
  } catch (error) {
    return { success: false, error: error.message };
  }
};
