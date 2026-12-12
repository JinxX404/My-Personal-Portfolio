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

// ==================== SKILL CATEGORIES ====================

export const fetchSkillCategories = async () => {
  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase not configured" };
  }

  try {
    const { data, error } = await readRows("skill_categories", {
      select: "*",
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
    const { data: categories, error: categoryError } = await readRows("skill_categories", {
      select: "*",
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
    const { data: skills, error: skillsError } = await readRows("skills", {
      select: "*",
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
    const params = { select: "*", order: "order_index.asc" };
    if (categoryId) params.category_id = `eq.${categoryId}`;

    const { data, error } = await readRows("skills", params);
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
