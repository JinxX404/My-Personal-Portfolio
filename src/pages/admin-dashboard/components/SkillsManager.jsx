import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Icon from 'components/AppIcon';
import BilingualField, { ArabicMissingBadge } from 'components/admin/BilingualField';
import { missingArabic, SKILL_CATEGORY_SPEC } from '../../../i18n/content.mjs';
import {
  AdminEmpty,
  ConfirmSheet,
  SectionHeader,
  Sheet,
} from 'components/admin/AdminPrimitives';
import { useSkills } from 'context/SkillsContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useToast } from 'context/ToastContext';
import StackMapTab, { EMPTY_STACK_MAP } from './settings-tabs/StackMapTab';

const SkillsManager = () => {
  const location = useLocation();
  const toast = useToast();
  const {
    skillCategories,
    addCategory,
    updateCategory,
    deleteCategory,
    addSkill,
    updateSkill,
    deleteSkill,
    resyncFromDatabase,
  } = useSkills();
  const { settings, updateSettings } = usePortfolioSettings();

  const [tab, setTab] = useState(location.state?.tab === 'stack' ? 'stack' : 'skills');
  const [langMode, setLangMode] = useState('both');
  const [stackDraft, setStackDraft] = useState(() => ({
    ...EMPTY_STACK_MAP,
    ...(settings?.site_settings?.stack_map || {}),
  }));
  const [savingStack, setSavingStack] = useState(false);

  const [editingCategory, setEditingCategory] = useState(null);
  const [editingSkill, setEditingSkill] = useState(null);
  const [showCategorySheet, setShowCategorySheet] = useState(false);
  const [showSkillSheet, setShowSkillSheet] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(null);

  const [confirmState, setConfirmState] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [categoryForm, setCategoryForm] = useState({
    key: '',
    title: '',
    title_ar: '',
  });

  const [skillForm, setSkillForm] = useState({
    name: '',
    name_ar: '',
  });

  useEffect(() => {
    if (location.state?.tab === 'stack' || location.state?.tab === 'skills') {
      setTab(location.state.tab);
    }
  }, [location.state?.tab]);

  useEffect(() => {
    setStackDraft({
      ...EMPTY_STACK_MAP,
      ...(settings?.site_settings?.stack_map || {}),
    });
  }, [settings?.site_settings?.stack_map]);

  const handleSaveStackMap = async () => {
    setSavingStack(true);
    try {
      const cleanNodes = (stackDraft.nodes || [])
        .map((n, index) => ({
          id: String(n?.id || `n${index}`),
          label: String(n?.label || '').trim(),
          group: ['fe', 'be', 'db', 'ops'].includes(n?.group) ? n.group : 'ops',
        }))
        .filter((n) => n.label.length > 0);

      const validIds = new Set(cleanNodes.map((n) => n.id));
      const cleanEdges = (stackDraft.edges || []).filter(
        (e) => Array.isArray(e) && validIds.has(e[0]) && validIds.has(e[1]) && e[0] !== e[1]
      );

      const cleanedMap = {
        nodes: cleanNodes,
        edges: cleanEdges,
        caption: String(stackDraft.caption || '').trim(),
        caption_ar: String(stackDraft.caption_ar || '').trim(),
      };

      const result = await updateSettings(
        { site_settings: { stack_map: cleanedMap } },
        { merge: ['site_settings'] },
      );

      if (!result?.success) {
        throw new Error(result?.error || 'Could not save Stack Map.');
      }

      setStackDraft(cleanedMap);
      toast.success(
        cleanNodes.length
          ? `Stack Map saved (${cleanNodes.length} nodes · ${cleanEdges.length} links).`
          : 'Stack Map saved (using automatic layout from Skills).'
      );
    } catch (error) {
      toast.error(error.message || 'Failed to save Stack Map.');
    } finally {
      setSavingStack(false);
    }
  };

  const handleAddCategory = async () => {
    if (categoryForm.key && categoryForm.title) {
      const result = await addCategory(categoryForm.key, {
        title: categoryForm.title,
        title_ar: categoryForm.title_ar,
        icon: 'Code',
        color: 'accent',
        skills: [],
      });
      if (!result?.success) { toast.error(result?.error || 'Could not add the category.'); return; }
      setCategoryForm({ key: '', title: '', title_ar: '' });
      setShowCategorySheet(false);
      toast.success('Skill category added.');
    }
  };

  const handleUpdateCategory = async () => {
    if (editingCategory) {
      const result = await updateCategory(editingCategory, {
        title: categoryForm.title,
        title_ar: categoryForm.title_ar || null,
      });
      if (!result?.success) { toast.error(result?.error || 'Could not update the category.'); return; }
      setEditingCategory(null);
      setCategoryForm({ key: '', title: '', title_ar: '' });
      setShowCategorySheet(false);
      toast.success('Skill category updated.');
    }
  };

  const openEditCategory = (categoryKey) => {
    const category = skillCategories[categoryKey];
    setCategoryForm({
      key: categoryKey,
      title: category.title,
      title_ar: category.title_ar || '',
    });
    setEditingCategory(categoryKey);
    setShowCategorySheet(true);
  };

  const handleAddSkill = async () => {
    if (skillForm.name && selectedCategory) {
      const result = await addSkill(selectedCategory, { ...skillForm, level: 50, icon: 'Code' });
      if (!result?.success) { toast.error(result?.error || 'Could not add the skill.'); return; }
      setSkillForm({ name: '', name_ar: '' });
      setShowSkillSheet(false);
      toast.success('Skill added.');
    }
  };

  const handleUpdateSkill = async () => {
    if (editingSkill && selectedCategory) {
      const result = await updateSkill(selectedCategory, editingSkill.id, skillForm);
      if (!result?.success) { toast.error(result?.error || 'Could not update the skill.'); return; }
      setEditingSkill(null);
      setSkillForm({ name: '', name_ar: '' });
      setShowSkillSheet(false);
      toast.success('Skill updated.');
    }
  };

  const openEditSkill = (categoryKey, skill) => {
    setSkillForm({
      name: skill.name,
      name_ar: skill.name_ar || '',
    });
    setEditingSkill(skill);
    setSelectedCategory(categoryKey);
    setShowSkillSheet(true);
  };

  const openAddSkill = (categoryKey) => {
    setSkillForm({ name: '', name_ar: '' });
    setEditingSkill(null);
    setSelectedCategory(categoryKey);
    setShowSkillSheet(true);
  };

  const runConfirm = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      if (confirmState.type === 'resync') {
        await resyncFromDatabase();
        toast.success('Skills resynced from Supabase.');
      } else if (confirmState.type === 'delete-category') {
        const result = await deleteCategory(confirmState.categoryKey);
        if (!result?.success) { toast.error(result?.error || 'Could not delete the category.'); return; }
        toast.success('Category deleted.');
      } else if (confirmState.type === 'delete-skill') {
        const result = await deleteSkill(confirmState.categoryKey, confirmState.skillId);
        if (!result?.success) { toast.error(result?.error || 'Could not remove the skill.'); return; }
        toast.success('Skill removed.');
      } else if (confirmState.type === 'revert-stack') {
        setStackDraft({
          ...EMPTY_STACK_MAP,
          ...(settings?.site_settings?.stack_map || {}),
        });
        toast.info('Reverted Stack Map changes.');
      }
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const categoryEntries = Object.entries(skillCategories || {});

  return (
    <div>
      <SectionHeader
        title="Skills"
        placement="/#skills"
        placementLabel="SKILLS CANVAS"
        right={
          tab === 'skills' ? (
            <>
              <button
                type="button"
                onClick={() => setConfirmState({ type: 'resync' })}
                className="a-btn a-btn-secondary"
              >
                <Icon name="RefreshCw" size={14} />
                <span>Resync DB</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCategoryForm({ key: '', title: '', title_ar: '' });
                  setEditingCategory(null);
                  setShowCategorySheet(true);
                }}
                className="a-btn a-btn-primary"
              >
                <Icon name="Plus" size={14} />
                <span>Add Category</span>
              </button>
            </>
          ) : (
            <>
              <div className="a-seg" role="group" aria-label="Language view">
                {[
                  { id: 'both', label: 'EN + AR' },
                  { id: 'en', label: 'EN' },
                  { id: 'ar', label: 'AR' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLangMode(opt.id)}
                    aria-pressed={langMode === opt.id}
                    className={langMode === opt.id ? 'is-active' : ''}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setConfirmState({ type: 'revert-stack' })}
                className="a-btn a-btn-secondary"
              >
                Revert
              </button>
              <button
                type="button"
                onClick={handleSaveStackMap}
                disabled={savingStack}
                className="a-btn a-btn-primary"
              >
                {savingStack ? 'Saving…' : 'Save Stack Map'}
              </button>
            </>
          )
        }
      />

      <div className="a-tabs" role="group" aria-label="Skills views">
        <button
          type="button"
          aria-pressed={tab === 'skills'}
          onClick={() => setTab('skills')}
          className={`a-tab ${tab === 'skills' ? 'is-active' : ''}`}
        >
          <span>Categories &amp; Skills</span>
          <span className="a-mono">({categoryEntries.length})</span>
        </button>
        <button
          type="button"
          aria-pressed={tab === 'stack'}
          onClick={() => setTab('stack')}
          className={`a-tab ${tab === 'stack' ? 'is-active' : ''}`}
        >
          <span>Stack Map</span>
          {stackDraft.nodes?.length > 0 && (
            <span className="a-mono">({stackDraft.nodes.length})</span>
          )}
        </button>
      </div>

      {tab === 'stack' ? (
        <StackMapTab
          stackMap={stackDraft}
          onChange={setStackDraft}
          skillCategories={skillCategories}
          langMode={langMode}
        />
      ) : categoryEntries.length === 0 ? (
        <AdminEmpty
          title="NO SKILL CATEGORIES YET"
          description="Group technical capabilities into clear categories rendered in Home #skills."
          actionLabel="Add Category"
          onAction={() => {
            setCategoryForm({ key: '', title: '', title_ar: '' });
            setEditingCategory(null);
            setShowCategorySheet(true);
          }}
        />
      ) : (
        <div className="space-y-6">
          {categoryEntries.map(([key, category], catIdx) => {
            const skills = category.skills || [];
            const missingCatAr = missingArabic(category, SKILL_CATEGORY_SPEC).length > 0;
            return (
              <section key={key} className="a-panel">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b" style={{ borderColor: 'var(--line)' }}>
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="a-mono">{String(catIdx + 1).padStart(2, '0')}</span>
                      <h3 className="a-cond text-lg">{category.title}</h3>
                      {category.title_ar && (
                        <span dir="rtl" lang="ar" className="text-sm" style={{ color: 'var(--mute)' }}>
                          {category.title_ar}
                        </span>
                      )}
                      {missingCatAr && <ArabicMissingBadge />}
                    </div>
                    <p className="a-mono mt-1">
                      KEY: {key} · {skills.length} SKILL{skills.length === 1 ? '' : 'S'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openAddSkill(key)}
                      className="a-btn a-btn-secondary !px-3 !py-1.5"
                    >
                      <Icon name="Plus" size={14} />
                      <span>Add Skill</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditCategory(key)}
                      className="a-btn a-btn-ghost"
                      aria-label={`Edit category ${category.title}`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmState({ type: 'delete-category', categoryKey: key, label: category.title })}
                      className="a-btn a-btn-danger !px-3 !py-1.5"
                      aria-label={`Delete category ${category.title}`}
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {skills.length === 0 ? (
                  <p className="a-mono py-6 text-center">No skills in this category yet.</p>
                ) : (
                  <div className="a-list mt-2">
                    {skills.map((skill, sIdx) => (
                      <div key={skill.id} className="a-row">
                        <span className="a-row-idx">{String(sIdx + 1).padStart(2, '0')}</span>
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
                          <span className="font-semibold text-sm" style={{ color: 'var(--ink)' }}>
                            {skill.name}
                          </span>
                          {skill.name_ar && (
                            <span dir="rtl" lang="ar" className="text-xs" style={{ color: 'var(--mute)' }}>
                              {skill.name_ar}
                            </span>
                          )}
                        </div>
                        <div className="a-row-actions flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditSkill(key, skill)}
                            className="a-btn a-btn-ghost"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmState({
                              type: 'delete-skill',
                              categoryKey: key,
                              skillId: skill.id,
                              label: skill.name,
                            })}
                            className="a-btn a-btn-ghost"
                            style={{ color: 'var(--a-bad)' }}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Category Sheet */}
      <Sheet
        isOpen={showCategorySheet}
        onClose={() => {
          setShowCategorySheet(false);
          setEditingCategory(null);
          setCategoryForm({ key: '', title: '', title_ar: '' });
        }}
        title={editingCategory ? 'Edit Category' : 'Add Skill Category'}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setShowCategorySheet(false);
                setEditingCategory(null);
              }}
              className="a-btn a-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={editingCategory ? handleUpdateCategory : handleAddCategory}
              disabled={!categoryForm.title || (!editingCategory && !categoryForm.key)}
              className="a-btn a-btn-primary"
            >
              {editingCategory ? 'Save Changes' : 'Create Category'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {!editingCategory && (
            <div>
              <label className="a-label" htmlFor="cat-key">Category Key *</label>
              <input
                id="cat-key"
                type="text"
                value={categoryForm.key}
                onChange={(e) => setCategoryForm({
                  ...categoryForm,
                  key: e.target.value.toLowerCase().replace(/\s+/g, '-'),
                })}
                placeholder="e.g., frontend"
              />
            </div>
          )}

          <BilingualField
            label="Category Title"
            required
            value={categoryForm.title}
            valueAr={categoryForm.title_ar}
            onChange={(value) => setCategoryForm((prev) => ({ ...prev, title: value }))}
            onChangeAr={(value) => setCategoryForm((prev) => ({ ...prev, title_ar: value }))}
            placeholder="e.g., Frontend Development"
            placeholderAr="تطوير الواجهات الأمامية"
          />
        </div>
      </Sheet>

      {/* Skill Sheet */}
      <Sheet
        isOpen={showSkillSheet}
        onClose={() => {
          setShowSkillSheet(false);
          setEditingSkill(null);
          setSkillForm({ name: '', name_ar: '' });
        }}
        title={editingSkill ? 'Edit Skill' : 'Add Skill'}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setShowSkillSheet(false);
                setEditingSkill(null);
              }}
              className="a-btn a-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={editingSkill ? handleUpdateSkill : handleAddSkill}
              disabled={!skillForm.name}
              className="a-btn a-btn-primary"
            >
              {editingSkill ? 'Save Skill' : 'Add Skill'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <BilingualField
            label="Skill Name"
            required
            value={skillForm.name}
            valueAr={skillForm.name_ar}
            onChange={(value) => setSkillForm((prev) => ({ ...prev, name: value }))}
            onChangeAr={(value) => setSkillForm((prev) => ({ ...prev, name_ar: value }))}
            placeholder="e.g., React, PostgreSQL, Docker"
            placeholderAr="مثال: React (اختياري بالعربية)"
          />
        </div>
      </Sheet>

      <ConfirmSheet
        isOpen={Boolean(confirmState)}
        onClose={() => !confirmBusy && setConfirmState(null)}
        onConfirm={runConfirm}
        title={
          confirmState?.type === 'resync'
            ? 'Resync Skills from Database'
            : confirmState?.type === 'revert-stack'
              ? 'Revert Stack Map'
              : confirmState?.type === 'delete-category'
                ? 'Delete Skill Category'
                : 'Remove Skill'
        }
        description={
          confirmState?.type === 'resync'
            ? 'Clear local cached skill state and reload categories directly from Supabase?'
            : confirmState?.type === 'revert-stack'
              ? 'Discard unsaved Stack Map edits and restore the last saved map?'
              : confirmState?.type === 'delete-category'
                ? `Permanently delete category "${confirmState.label}" and all skills inside it?`
                : `Remove "${confirmState?.label || 'this skill'}" from the category?`
        }
        confirmLabel={
          confirmState?.type === 'resync'
            ? 'Resync DB'
            : confirmState?.type === 'revert-stack'
              ? 'Revert'
              : 'Delete'
        }
        danger={confirmState?.type !== 'resync' && confirmState?.type !== 'revert-stack'}
        busy={confirmBusy}
      />
    </div>
  );
};

export default SkillsManager;
