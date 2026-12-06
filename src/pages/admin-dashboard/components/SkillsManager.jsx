import React, { useState } from 'react';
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
import { useToast } from 'context/ToastContext';

const SkillsManager = () => {
  const { success } = useToast();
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

  const handleAddCategory = () => {
    if (categoryForm.key && categoryForm.title) {
      addCategory(categoryForm.key, {
        title: categoryForm.title,
        title_ar: categoryForm.title_ar,
        icon: 'Code',
        color: 'accent',
        skills: [],
      });
      setCategoryForm({ key: '', title: '', title_ar: '' });
      setShowCategorySheet(false);
      success('Skill category added.');
    }
  };

  const handleUpdateCategory = () => {
    if (editingCategory) {
      updateCategory(editingCategory, {
        title: categoryForm.title,
        title_ar: categoryForm.title_ar || null,
      });
      setEditingCategory(null);
      setCategoryForm({ key: '', title: '', title_ar: '' });
      setShowCategorySheet(false);
      success('Skill category updated.');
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

  const handleAddSkill = () => {
    if (skillForm.name && selectedCategory) {
      addSkill(selectedCategory, { ...skillForm, level: 50, icon: 'Code' });
      setSkillForm({ name: '', name_ar: '' });
      setShowSkillSheet(false);
      success('Skill added.');
    }
  };

  const handleUpdateSkill = () => {
    if (editingSkill && selectedCategory) {
      updateSkill(selectedCategory, editingSkill.id, skillForm);
      setEditingSkill(null);
      setSkillForm({ name: '', name_ar: '' });
      setShowSkillSheet(false);
      success('Skill updated.');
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
        success('Skills resynced from Supabase.');
      } else if (confirmState.type === 'delete-category') {
        deleteCategory(confirmState.categoryKey);
        success('Category deleted.');
      } else if (confirmState.type === 'delete-skill') {
        deleteSkill(confirmState.categoryKey, confirmState.skillId);
        success('Skill removed.');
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
        num="03"
        title="Skills"
        placement="/#skills"
        placementLabel="SKILLS CANVAS"
        right={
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
        }
      />

      {categoryEntries.length === 0 ? (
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
            : confirmState?.type === 'delete-category'
              ? 'Delete Skill Category'
              : 'Remove Skill'
        }
        description={
          confirmState?.type === 'resync'
            ? 'Clear local cached skill state and reload categories directly from Supabase?'
            : confirmState?.type === 'delete-category'
              ? `Permanently delete category "${confirmState.label}" and all skills inside it?`
              : `Remove "${confirmState?.label || 'this skill'}" from the category?`
        }
        confirmLabel={confirmState?.type === 'resync' ? 'Resync DB' : 'Delete'}
        danger={confirmState?.type !== 'resync'}
        busy={confirmBusy}
      />
    </div>
  );
};

export default SkillsManager;
