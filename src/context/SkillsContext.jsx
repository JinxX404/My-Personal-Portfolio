import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  fetchAllSkillsData,
  createSkillCategory,
  updateSkillCategory,
  deleteSkillCategory,
  createSkill,
  updateSkill as updateSkillService,
  deleteSkill as deleteSkillService,
} from '../services/skillsService';
import { isSupabaseConfigured } from '../lib/supabase';
import { parseSkillCategories, safeGetItem, safeSetItem } from '../lib/safeStorage.mjs';

const SkillsContext = createContext();

/**
 * Skill and category names stay in English on both / and /ar (owner
 * direction 2026-12-14: Arabic skill names are not meaningful). The raw
 * `_ar` fields remain available for the admin editor.
 */
export const useSkills = () => {
  const context = useContext(SkillsContext);
  if (!context) {
    throw new Error('useSkills must be used within a SkillsProvider');
  }
  return context;
};

export const SkillsProvider = ({ children, enabled = true }) => {
  // Corrupt/blocked storage must not white-screen the site (#130): this
  // provider sits outside the ErrorBoundary. A bad cached value parses
  // to {} and is overwritten by the save effect once data loads.
  const [skillCategories, setSkillCategories] = useState(() =>
    parseSkillCategories(safeGetItem('skillCategories'))
  );

  const [loading, setLoading] = useState(() => Object.keys(skillCategories).length === 0);
  const [error, setError] = useState(null);
  const [useSupabase] = useState(isSupabaseConfigured());
  const categoriesRef = useRef(skillCategories);
  categoriesRef.current = skillCategories;

  // Load data from Supabase
  const loadData = useCallback(async () => {
    if (!useSupabase) {
      setLoading(false);
      return { ok: false, error: 'Supabase not configured' };
    }

    if (Object.keys(categoriesRef.current || {}).length === 0) setLoading(true);
    try {
      const result = await fetchAllSkillsData();
      if (result.success) {
        // Convert Supabase format to local format
        const categoriesObj = {};
        result.data.categories.forEach(cat => {
          categoriesObj[cat.key] = {
            id: cat.id,
            key: cat.key,
            title: cat.title,
            title_ar: cat.title_ar || '',
            icon: cat.icon,
            color: cat.color,
            order_index: cat.order_index ?? 0,
            skills: cat.skills.map(skill => ({
              id: skill.id,
              name: skill.name,
              name_ar: skill.name_ar || '',
              level: skill.level,
              icon: skill.icon,
              order_index: skill.order_index ?? 0,
            })),
          };
        });

        setSkillCategories(categoriesObj);
        setError(null);
        safeSetItem('skillCategories', JSON.stringify(categoriesObj));
        return { ok: true };
      }
      const msg = result.error || 'Could not load skills from Supabase.';
      setError(msg);
      return { ok: false, error: msg };
    } catch (err) {
      const msg = err?.message || 'Could not load skills from Supabase.';
      setError(msg);
      return { ok: false, error: msg };
    } finally {
      setLoading(false);
    }
  }, [useSupabase]);

  // Fetch only once a route that needs skills is visited (#148: home and
  // admin render them; /privacy, /login, project pages do not).
  const startedRef = useRef(false);
  useEffect(() => {
    if (!enabled || startedRef.current) return;
    startedRef.current = true;
    loadData();
  }, [enabled, loadData]);

  // Save to localStorage whenever data changes (fallback)
  useEffect(() => {
    if (!loading) {
      safeSetItem('skillCategories', JSON.stringify(skillCategories));
    }
  }, [skillCategories, loading]);

  // Category CRUD operations
  const addCategory = useCallback(async (categoryKey, categoryData) => {
    let createdId = categoryData.id;
    let orderIndex = categoryData.order_index;
    if (useSupabase) {
      const result = await createSkillCategory({
        key: categoryKey,
        title: categoryData.title,
        ...(categoryData.title_ar ? { title_ar: categoryData.title_ar } : {}),
        icon: categoryData.icon,
        color: categoryData.color,
      });
      if (!result.success) {
        return result;
      }
      createdId = result.data?.id; // keep DB id or later writes silently go local-only (#150)
      if (!createdId) return { success: false, error: 'Category was created without an id; reload and try again.' };
      orderIndex = result.data?.order_index;
    }
    setSkillCategories(prev => ({
      ...prev,
      [categoryKey]: {
        ...categoryData,
        id: createdId,
        order_index: orderIndex ?? Object.keys(prev).length,
        skills: categoryData.skills || []
      }
    }));
    return { success: true };
  }, [useSupabase]);

  const updateCategory = useCallback(async (categoryKey, updates) => {
    if (useSupabase) {
      const category = categoriesRef.current[categoryKey];
      if (!category?.id) return { success: false, error: 'Category has no database id; reload and try again.' };
      {
        const result = await updateSkillCategory(category.id, updates);
        if (!result.success) {
          return result;
        }
      }
    }

    setSkillCategories(prev => ({
      ...prev,
      [categoryKey]: {
        ...prev[categoryKey],
        ...updates
      }
    }));
    return { success: true };
  }, [useSupabase]);

  const deleteCategory = useCallback(async (categoryKey) => {
    if (useSupabase) {
      const category = categoriesRef.current[categoryKey];
      if (!category?.id) return { success: false, error: 'Category has no database id; reload and try again.' };
      {
        const result = await deleteSkillCategory(category.id);
        if (!result.success) {
          return result;
        }
      }
    }

    setSkillCategories(prev => {
      const newCategories = { ...prev };
      delete newCategories[categoryKey];
      return newCategories;
    });
    return { success: true };
  }, [useSupabase]);

  // Skill CRUD operations within a category
  const addSkill = useCallback(async (categoryKey, skill) => {
    let newSkillId = Date.now().toString();
    let orderIndex = skill.order_index;

    if (useSupabase) {
      const category = categoriesRef.current[categoryKey];
      if (!category?.id) return { success: false, error: 'Category has no database id; reload and try again.' };
      {
        const result = await createSkill({
          category_id: category.id,
          name: skill.name,
          ...(skill.name_ar ? { name_ar: skill.name_ar } : {}),
          level: skill.level,
          icon: skill.icon,
        });
        if (result.success && result.data?.id) {
          newSkillId = result.data.id;
          orderIndex = result.data?.order_index;
        } else if (result.success) {
          return { success: false, error: 'Skill was created without an id; reload and try again.' };
        } else {
          return result;
        }
      }
    }

    setSkillCategories(prev => ({
      ...prev,
      [categoryKey]: {
        ...prev[categoryKey],
        skills: [
          ...(prev[categoryKey]?.skills || []),
          {
            ...skill,
            id: newSkillId,
            order_index: orderIndex ?? (prev[categoryKey]?.skills?.length || 0),
          },
        ]
      }
    }));
    return { success: true };
  }, [useSupabase]);

  const updateSkill = useCallback(async (categoryKey, skillId, updates) => {
    if (useSupabase) {
      const result = await updateSkillService(skillId, updates);
      if (!result.success) {
        return result;
      }
    }

    setSkillCategories(prev => ({
      ...prev,
      [categoryKey]: {
        ...prev[categoryKey],
        skills: prev[categoryKey].skills.map(skill =>
          skill.id === skillId ? { ...skill, ...updates } : skill
        )
      }
    }));
    return { success: true };
  }, [useSupabase]);

  const deleteSkill = useCallback(async (categoryKey, skillId) => {
    if (useSupabase) {
      const result = await deleteSkillService(skillId);
      if (!result.success) {
        return result;
      }
    }

    setSkillCategories(prev => ({
      ...prev,
      [categoryKey]: {
        ...prev[categoryKey],
        skills: prev[categoryKey].skills.filter(skill => skill.id !== skillId)
      }
    }));
    return { success: true };
  }, [useSupabase]);

  // Resync from database without wiping the cached copy if the refresh fails.
  const resyncFromDatabase = useCallback(async () => loadData(), [loadData]);

  const value = useMemo(() => ({
    skillCategories,
    loading,
    error,
    useSupabase,
    addCategory,
    updateCategory,
    deleteCategory,
    addSkill,
    updateSkill,
    deleteSkill,
    resyncFromDatabase,
    reloadSkills: loadData
  }), [skillCategories, loading, error, useSupabase, addCategory, updateCategory, deleteCategory, addSkill, updateSkill, deleteSkill, resyncFromDatabase, loadData]);

  return (
    <SkillsContext.Provider value={value}>
      {children}
    </SkillsContext.Provider>
  );
};
