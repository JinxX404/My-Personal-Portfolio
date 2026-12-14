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
import { useI18n } from '../i18n/I18nContext';
import { pick } from '../i18n/content.mjs';
import { parseSkillCategories, safeGetItem, safeRemoveItem, safeSetItem } from '../lib/safeStorage.mjs';

const SkillsContext = createContext();

/**
 * Skills for the current page language: on /ar, category titles and skill
 * names use their Arabic text where it is filled in. The admin (English)
 * always gets the raw values, including the `_ar` fields it edits.
 */
export const useSkills = () => {
  const context = useContext(SkillsContext);
  if (!context) {
    throw new Error('useSkills must be used within a SkillsProvider');
  }
  const { lang } = useI18n();
  return useMemo(() => {
    if (lang !== 'ar') return context;
    const skillCategories = {};
    Object.entries(context.skillCategories || {}).forEach(([key, category]) => {
      skillCategories[key] = {
        ...category,
        title: pick(category, 'title', lang),
        skills: (category.skills || []).map((skill) => ({ ...skill, name: pick(skill, 'name', lang) })),
      };
    });
    return { ...context, skillCategories };
  }, [context, lang]);
};

export const SkillsProvider = ({ children, enabled = true }) => {
  // Corrupt/blocked storage must not white-screen the site (#130): this
  // provider sits outside the ErrorBoundary. A bad cached value parses
  // to {} and is overwritten by the save effect once data loads.
  const [skillCategories, setSkillCategories] = useState(() =>
    parseSkillCategories(safeGetItem('skillCategories'))
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [useSupabase] = useState(isSupabaseConfigured());

  // Load data from Supabase
  const loadData = useCallback(async () => {
    if (!useSupabase) {
      setLoading(false);
      return;
    }

    setLoading(true);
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
            skills: cat.skills.map(skill => ({
              id: skill.id,
              name: skill.name,
              name_ar: skill.name_ar || '',
              level: skill.level,
              icon: skill.icon,
            })),
          };
        });
        
        setSkillCategories(categoriesObj);
        setError(null);
      } else {
        setError(result.error);
      }
    } catch (err) {
      setError(err.message);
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
  const addCategory = async (categoryKey, categoryData) => {
    let createdId = categoryData.id;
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
    }
    setSkillCategories(prev => ({
      ...prev,
      [categoryKey]: {
        ...categoryData,
        id: createdId,
        skills: categoryData.skills || []
      }
    }));
    return { success: true };
  };

  const updateCategory = async (categoryKey, updates) => {
    if (useSupabase) {
      const category = skillCategories[categoryKey];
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
  };

  const deleteCategory = async (categoryKey) => {
    if (useSupabase) {
      const category = skillCategories[categoryKey];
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
  };

  // Skill CRUD operations within a category
  const addSkill = async (categoryKey, skill) => {
    let newSkillId = Date.now().toString();
    
    if (useSupabase) {
      const category = skillCategories[categoryKey];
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
        skills: [...(prev[categoryKey]?.skills || []), { ...skill, id: newSkillId }]
      }
    }));
    return { success: true };
  };

  const updateSkill = async (categoryKey, skillId, updates) => {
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
  };

  const deleteSkill = async (categoryKey, skillId) => {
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
  };

  // Resync from database
  const resyncFromDatabase = async () => {
    safeRemoveItem('skillCategories');
    await loadData();
  };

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
