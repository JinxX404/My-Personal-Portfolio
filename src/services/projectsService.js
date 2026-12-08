// src/services/projectsService.js
import {
  supabase,
  formatSupabaseResponse,
  isSupabaseConfigured,
} from "../lib/supabase";
// zod-based validation is only needed when saving, so it loads on demand
// instead of shipping with every public page.
const loadValidation = () => import("../lib/validation");
import { writeWithArabicFallback, withArabicFlag } from "../lib/arabicWrite";
import {
  screenshotLimitMessage,
  screenshotsWithinLimit,
} from "../lib/screenshotLayout.mjs";
import { isUuid } from "../lib/styleD.mjs";

/**
 * Projects Service - Handles all database operations for projects
 */

// ==================== FETCH OPERATIONS ====================

export const fetchProjects = async (filters = {}) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    let query = supabase
      .from("projects")
      .select("*")
      .order("created_at", { ascending: false });

    // Apply filters
    if (filters.status) {
      query = query.eq("status", filters.status);
    }
    if (filters.category) {
      query = query.eq("category", filters.category);
    }
    if (filters.featured !== undefined) {
      query = query.eq("featured", filters.featured);
    }
    if (filters.publishing_status) {
      query = query.eq("publishing_status", filters.publishing_status);
    }
    if (filters.visibility) {
      query = query.eq("visibility", filters.visibility);
    }

    const { data, error } = await query;
    return formatSupabaseResponse(data, error);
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
    let query = supabase
      .from("projects")
      .select("*", { count: 'exact' })
      .in("publishing_status", ["published", "in_progress"])
      .eq("visibility", "public")
      .order("created_at", { ascending: false });

    if (limit) query = query.range(offset || 0, (offset || 0) + limit - 1);

    const { data, error, count } = await query;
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
    const { data, error } = await supabase
      .from("projects")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error && (error.code === "22P02" || error.code === "PGRST116")) {
      return { success: true, data: null };
    }

    return formatSupabaseResponse(data, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const fetchProjectBySlug = async (slug) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const { data, error } = await supabase
      .from("projects")
      .select("*")
      .eq("title", slug)
      .single();

    return formatSupabaseResponse(data, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

const HOME_COLUMNS = ['home_placement', 'home_order'];

/** Migration 011 is optional. A missing home_* column is stripped and the save is retried. */
async function writeProjectRow(row, write) {
  let result = await writeWithArabicFallback(row, write);
  const text = `${result?.error?.code || ''} ${result?.error?.message || ''}`;
  if (!result?.error || !/PGRST204|column/i.test(text)) return result;
  const next = { ...row };
  let changed = false;
  for (const key of HOME_COLUMNS) {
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

  if (!screenshotsWithinLimit(projectData?.screenshots)) {
    const message = screenshotLimitMessage();
    return { success: false, error: message, errors: { screenshots: message } };
  }

  // Validate input
  const { projectCreateSchema, validate } = await loadValidation();
  const validation = validate(projectCreateSchema, projectData);
  if (!validation.success) {
    return {
      success: false,
      error: Object.values(validation.errors)[0],
      errors: validation.errors,
    };
  }

  try {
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

  if (!screenshotsWithinLimit(updates?.screenshots)) {
    const message = screenshotLimitMessage();
    return { success: false, error: message, errors: { screenshots: message } };
  }

  // Validate input
  const { projectUpdateSchema, validate } = await loadValidation();
  const validation = validate(projectUpdateSchema, updates);
  if (!validation.success) {
    return {
      success: false,
      error: Object.values(validation.errors)[0],
      errors: validation.errors,
    };
  }

  try {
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

export const markProjectInProgress = async (projectId) => {
  return updateProject(projectId, {
    publishing_status: "in_progress",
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
    const { error } = await supabase
      .from("projects")
      .delete()
      .eq("id", projectId);

    return formatSupabaseResponse({ deleted: true }, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

// ==================== STATISTICS ====================

export const getProjectStats = async () => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const { data, error } = await supabase
      .from("projects")
      .select("status, publishing_status, featured");

    if (error) {
      return formatSupabaseResponse(null, error);
    }

    const stats = {
      total: data.length,
      published: data.filter((p) => p.publishing_status === "published").length,
      draft: data.filter((p) => p.publishing_status === "draft").length,
      featured: data.filter((p) => p.featured).length,
      inProgress: data.filter((p) => p.status === "in-progress").length,
      completed: data.filter((p) => p.status === "completed").length,
    };

    return { success: true, data: stats };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

// ==================== SEARCH & FILTER ====================

export const searchProjects = async (searchTerm) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const { data, error } = await supabase
      .from("projects")
      .select("*")
      .or(`title.ilike.%${searchTerm}%,description.ilike.%${searchTerm}%`)
      .order("created_at", { ascending: false });

    return formatSupabaseResponse(data, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const getProjectCategories = async () => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const { data, error } = await supabase
      .from("projects")
      .select("category")
      .not("category", "is", null);

    if (error) {
      return formatSupabaseResponse(null, error);
    }

    // Get unique categories
    const categories = [...new Set(data.map((p) => p.category))];
    return { success: true, data: categories };
  } catch (error) {
    return { success: false, error: error.message };
  }
};
