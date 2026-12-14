// src/services/skillsService.js
import {
  getSupabase,
  readRows,
  formatSupabaseResponse,
  isSupabaseConfigured,
} from "../lib/supabase";
import { writeWithArabicFallback, withArabicFlag } from "../lib/arabicWrite";

/**
 * Skills Service - Handles all database operations for skills and tech stack
 */

// Explicit columns instead of select=* (#148), with a select=* retry if a
// column (title_ar/name_ar on an unmigrated database) is missing.
const CATEGORY_COLUMNS = 'id,key,title,title_ar,icon,color,order_index';
const SKILL_COLUMNS = 'id,category_id,name,name_ar,level,icon,order_index';

async function readSkillsTable(table, columns, params) {
  const result = await readRows(table, { ...params, select: columns });
  if (result.error && /PGRST204|42703|column/i.test(`${result.error.code || ''} ${result.error.message || ''}`)) {
    return readRows(table, { ...params, select: '*' });
  }
  return result;
}

// ==================== SKILL CATEGORIES ====================

export const fetchSkillCategories = async () => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const { data, error } = await readSkillsTable("skill_categories", CATEGORY_COLUMNS, {
      order: "order_index.asc",
    });

    return formatSupabaseResponse(data, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const fetchSkillCategoryWithSkills = async (categoryKey) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    // First get the category
    const { data: categories, error: categoryError } = await readSkillsTable("skill_categories", CATEGORY_COLUMNS, {
      key: `eq.${categoryKey}`,
      limit: "1",
    });
    const category = categories?.[0] ?? null;

    if (categoryError || !category) {
      return formatSupabaseResponse(null, categoryError || {
        message: "Category not found",
        code: "PGRST116",
      });
    }

    // Then get its skills
    const { data: skills, error: skillsError } = await readSkillsTable("skills", SKILL_COLUMNS, {
      category_id: `eq.${category.id}`,
      order: "order_index.asc",
    });

    if (skillsError) {
      return formatSupabaseResponse(null, skillsError);
    }

    return {
      success: true,
      data: {
        ...category,
        skills: skills || [],
      },
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const createSkillCategory = async (categoryData) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const supabase = await getSupabase();
    const result = await writeWithArabicFallback(categoryData, (row) =>
      supabase.from("skill_categories").insert([row]).select().single()
    );

    return withArabicFlag(formatSupabaseResponse(result.data, result.error), result);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const updateSkillCategory = async (categoryId, updates) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const supabase = await getSupabase();
    const result = await writeWithArabicFallback(updates, (row) =>
      supabase.from("skill_categories").update(row).eq("id", categoryId).select().single()
    );

    return withArabicFlag(formatSupabaseResponse(result.data, result.error), result);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const deleteSkillCategory = async (categoryId) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const supabase = await getSupabase();
    const { error } = await supabase
      .from("skill_categories")
      .delete()
      .eq("id", categoryId);

    return formatSupabaseResponse({ deleted: true }, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

// ==================== SKILLS ====================

export const fetchSkills = async (categoryId = null) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const params = { order: "order_index.asc" };
    if (categoryId) params.category_id = `eq.${categoryId}`;

    const { data, error } = await readSkillsTable("skills", SKILL_COLUMNS, params);
    return formatSupabaseResponse(data, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const createSkill = async (skillData) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const supabase = await getSupabase();
    const result = await writeWithArabicFallback(skillData, (row) =>
      supabase.from("skills").insert([row]).select().single()
    );

    return withArabicFlag(formatSupabaseResponse(result.data, result.error), result);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const updateSkill = async (skillId, updates) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const supabase = await getSupabase();
    const result = await writeWithArabicFallback(updates, (row) =>
      supabase.from("skills").update(row).eq("id", skillId).select().single()
    );

    return withArabicFlag(formatSupabaseResponse(result.data, result.error), result);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const deleteSkill = async (skillId) => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const supabase = await getSupabase();
    const { error } = await supabase.from("skills").delete().eq("id", skillId);

    return formatSupabaseResponse({ deleted: true }, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
};

// ==================== BULK OPERATIONS ====================

export const fetchAllSkillsData = async () => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const [categoriesResult, skillsResult] = await Promise.all([
      fetchSkillCategories(),
      fetchSkills(),
    ]);

    if (!categoriesResult.success) {
      return categoriesResult;
    }
    if (!skillsResult.success) {
      return skillsResult;
    }

    const categoriesWithSkills = categoriesResult.data.map((category) => ({
      ...category,
      skills: skillsResult.data.filter(
        (skill) => skill.category_id === category.id
      ),
    }));

    return {
      success: true,
      data: {
        categories: categoriesWithSkills,
      },
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
};
