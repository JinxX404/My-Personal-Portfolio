import React, { useState } from 'react';
import Icon from 'components/AppIcon';
import BilingualField, { ArabicMissingBadge } from 'components/admin/BilingualField';
import { missingArabic, SKILL_CATEGORY_SPEC } from '../../../i18n/content.mjs';
import Modal from 'components/ui/Modal';
import EmptyState from 'components/ui/EmptyState';
import Breadcrumb from 'components/ui/Breadcrumb';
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
    resyncFromDatabase
  } = useSkills();

  const [editingCategory, setEditingCategory] = useState(null);
  const [editingSkill, setEditingSkill] = useState(null);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showSkillModal, setShowSkillModal] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(null);

  // Form states
  const [categoryForm, setCategoryForm] = useState({
    key: '',
    title: '',
    title_ar: ''
  });

  const [skillForm, setSkillForm] = useState({
    name: '',
    name_ar: ''
  });

  // Category handlers
  const handleAddCategory = () => {
    if (categoryForm.key && categoryForm.title) {
      addCategory(categoryForm.key, {
        title: categoryForm.title,
        title_ar: categoryForm.title_ar,
        icon: 'Code',
        color: 'accent',
        skills: []
      });
      setCategoryForm({ key: '', title: '', title_ar: '' });
      setShowCategoryModal(false);
    }
  };

  const handleUpdateCategory = () => {
    if (editingCategory) {
      updateCategory(editingCategory, {
        title: categoryForm.title,
        title_ar: categoryForm.title_ar || null
      });
      setEditingCategory(null);
      setCategoryForm({ key: '', title: '', title_ar: '' });
      setShowCategoryModal(false);
    }
  };

  const handleDeleteCategory = (categoryKey) => {
    if (window.confirm(`Delete category "${skillCategories[categoryKey].title}"?\n\nThis will also delete all skills within this category. This action cannot be undone.`)) {
      deleteCategory(categoryKey);
    }
  };

  const openEditCategory = (categoryKey) => {
    const category = skillCategories[categoryKey];
    setCategoryForm({
      key: categoryKey,
      title: category.title,
      title_ar: category.title_ar || ''
    });
    setEditingCategory(categoryKey);
    setShowCategoryModal(true);
  };

  // Skill handlers
  const handleAddSkill = () => {
    if (skillForm.name && selectedCategory) {
      addSkill(selectedCategory, { ...skillForm, level: 50, icon: 'Code' });
      setSkillForm({ name: '', name_ar: '' });
      setShowSkillModal(false);
    }
  };

  const handleUpdateSkill = () => {
    if (editingSkill && selectedCategory) {
      updateSkill(selectedCategory, editingSkill.id, skillForm);
      setEditingSkill(null);
      setSkillForm({ name: '', name_ar: '' });
      setShowSkillModal(false);
    }
  };

  const handleDeleteSkill = (categoryKey, skillId) => {
    const category = skillCategories[categoryKey];
    const skill = category?.skills?.find(s => s.id === skillId);
    if (window.confirm(`Delete skill "${skill?.name || 'this skill'}"?\n\nThis action cannot be undone.`)) {
      deleteSkill(categoryKey, skillId);
    }
  };

  const openEditSkill = (categoryKey, skill) => {
    setSkillForm({
      name: skill.name,
      name_ar: skill.name_ar || ''
    });
    setEditingSkill(skill);
    setSelectedCategory(categoryKey);
    setShowSkillModal(true);
  };

  const openAddSkill = (categoryKey) => {
    setSkillForm({ name: '', name_ar: '' });
    setEditingSkill(null);
    setSelectedCategory(categoryKey);
    setShowSkillModal(true);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="max-w-7xl mx-auto">
        <Breadcrumb items={[
          { href: '/admin-dashboard', label: 'Dashboard' },
          { label: 'Skills Management' }
        ]} />
        {/* Header */}
        <div className="bg-white rounded-xl shadow-sm p-6 mb-6 dark:bg-surface">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold text-primary-800 dark:text-text-primary">Skills Management</h1>
              <p className="text-secondary-600 mt-1 dark:text-text-secondary">Manage your skill categories and individual skills</p>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={async () => {
                  if (window.confirm('Resync all data from database? This will clear cached data and reload from Supabase.')) {
                    await resyncFromDatabase();
                    success('Data resynced successfully!');
                  }
                }}
                className="flex items-center space-x-2 px-4 py-2 bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200 transition-colors"
                title="Clear cache and reload from database"
              >
                <Icon name="RefreshCw" size={18} strokeWidth={2} />
                <span className="font-medium">Resync from DB</span>
              </button>
            </div>
          </div>
        </div>

        {/* Categories */}
          <div className="space-y-6">
            <div className="flex justify-end">
              <button
                onClick={() => {
                  setCategoryForm({ key: '', title: '', title_ar: '' });
                  setEditingCategory(null);
                  setShowCategoryModal(true);
                }}
                className="flex items-center space-x-2 px-4 py-2 bg-accent text-white rounded-lg hover:bg-accent-600 transition-colors"
              >
                <Icon name="Plus" size={18} strokeWidth={2} />
                <span className="font-medium">Add Category</span>
              </button>
            </div>

            {Object.keys(skillCategories).length === 0 ? (
              <EmptyState
                icon="Folder"
                title="No skill categories yet"
                description="Start organizing your skills by creating your first category."
                actionLabel="Add Category"
                onAction={() => {
                  setCategoryForm({ key: '', title: '', title_ar: '' });
                  setEditingCategory(null);
                  setShowCategoryModal(true);
                }}
              />
            ) : (
            <div className="grid gap-6">
              {Object.entries(skillCategories).map(([key, category]) => (
                <div key={key} className="bg-white rounded-xl shadow-sm p-6 dark:bg-surface">
                  <div className="flex items-start justify-between mb-4">
                    <div>
                      <h3 className="text-xl font-bold text-primary-800 dark:text-text-primary">{category.title}</h3>
                      {category.title_ar && (
                        <p dir="rtl" lang="ar" className="text-sm text-secondary-700 dark:text-text-secondary">{category.title_ar}</p>
                      )}
                      <p className="text-sm text-secondary-600 dark:text-text-secondary">
                        Key: {key}
                        {missingArabic(category, SKILL_CATEGORY_SPEC).length > 0 && <ArabicMissingBadge className="ms-2" />}
                      </p>
                    </div>
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => openAddSkill(key)}
                        className="p-2 text-success-600 hover:bg-success-50 rounded-lg transition-colors dark:text-success-text"
                        aria-label={`Add skill to ${category.title}`}
                        title="Add Skill"
                      >
                        <Icon name="Plus" size={18} strokeWidth={2} />
                      </button>
                      <button
                        onClick={() => openEditCategory(key)}
                        className="p-2 text-accent hover:bg-accent-50 rounded-lg transition-colors dark:text-accent-text dark:hover:bg-accent-subtle"
                        aria-label={`Edit ${category.title}`}
                        title="Edit Category"
                      >
                        <Icon name="Edit" size={18} strokeWidth={2} />
                      </button>
                      <button
                        onClick={() => handleDeleteCategory(key)}
                        className="p-2 text-error-600 hover:bg-error-50 rounded-lg transition-colors dark:text-error"
                        aria-label={`Delete ${category.title}`}
                        title="Delete Category"
                      >
                        <Icon name="Trash2" size={18} strokeWidth={2} />
                      </button>
                    </div>
                  </div>

                  {/* Skills in this category */}
                  <div className="space-y-3">
                    {category.skills?.length > 0 ? (
                      category.skills.map((skill) => (
                        <div
                          key={skill.id}
                          className="flex items-center justify-between p-3 bg-primary-50 rounded-lg hover:bg-primary-100 transition-colors dark:bg-background dark:hover:bg-surface-elevated"
                        >
                          <div className="flex items-center space-x-3 flex-1">
                            <span className="font-medium text-primary-800 dark:text-text-primary">{skill.name}</span>
                            {skill.name_ar && (
                              <span dir="rtl" lang="ar" className="text-sm text-secondary-600 dark:text-text-secondary">· {skill.name_ar}</span>
                            )}
                          </div>
                          <div className="flex items-center space-x-1 ml-4">
                            <button
                              onClick={() => openEditSkill(key, skill)}
                              className="p-1.5 text-accent hover:bg-accent-50 rounded transition-colors dark:text-accent-text dark:hover:bg-accent-subtle"
                              aria-label={`Edit ${skill.name}`}
                              title={`Edit ${skill.name}`}
                            >
                              <Icon name="Edit" size={16} strokeWidth={2} />
                            </button>
                            <button
                              onClick={() => handleDeleteSkill(key, skill.id)}
                              className="p-1.5 text-error-600 hover:bg-error-50 rounded transition-colors dark:text-error"
                              aria-label={`Delete ${skill.name}`}
                              title={`Delete ${skill.name}`}
                            >
                              <Icon name="Trash2" size={16} strokeWidth={2} />
                            </button>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-secondary-500 text-center py-4 dark:text-muted">No skills yet. Add some!</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
            )}
          </div>
      </div>

      {/* Category Modal */}
      <Modal
        isOpen={showCategoryModal}
        onClose={() => { setShowCategoryModal(false); setEditingCategory(null); setCategoryForm({ key: '', title: '', title_ar: '' }); }}
        title={editingCategory ? 'Edit Category' : 'Add Category'}
        footer={
          <>
            <button
              onClick={() => { setShowCategoryModal(false); setEditingCategory(null); setCategoryForm({ key: '', title: '', title_ar: '' }); }}
              className="flex-1 px-4 py-2 border border-primary-200 text-primary-700 rounded-lg hover:bg-primary-50 transition-colors dark:border-border dark:text-text-primary dark:hover:bg-surface-elevated"
            >
              Cancel
            </button>
            <button
              onClick={editingCategory ? handleUpdateCategory : handleAddCategory}
              className="flex-1 px-4 py-2 bg-accent text-white rounded-lg hover:bg-accent-600 transition-colors"
            >
              {editingCategory ? 'Update' : 'Add'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {!editingCategory && (
            <div>
              <label className="block text-sm font-medium text-primary-700 mb-1 dark:text-text-primary">Category Key</label>
              <input
                type="text"
                value={categoryForm.key}
                onChange={(e) => setCategoryForm({ ...categoryForm, key: e.target.value })}
                placeholder="e.g., frontend"
                className="w-full px-4 py-2 border border-primary-200 rounded-lg focus:ring-2 focus:ring-accent focus:border-transparent dark:border-border"
              />
            </div>
          )}
          <BilingualField
            label="Title"
            value={categoryForm.title}
            valueAr={categoryForm.title_ar}
            onChange={(value) => setCategoryForm({ ...categoryForm, title: value })}
            onChangeAr={(value) => setCategoryForm({ ...categoryForm, title_ar: value })}
            placeholder="e.g., Frontend Development"
            placeholderAr="مثال: تطوير الواجهات"
          />
        </div>
      </Modal>

      {/* Skill Modal */}
      <Modal
        isOpen={showSkillModal}
        onClose={() => { setShowSkillModal(false); setEditingSkill(null); setSkillForm({ name: '', name_ar: '' }); }}
        title={editingSkill ? 'Edit Skill' : 'Add Skill'}
        footer={
          <>
            <button
              onClick={() => { setShowSkillModal(false); setEditingSkill(null); setSkillForm({ name: '', name_ar: '' }); }}
              className="flex-1 px-4 py-2 border border-primary-200 text-primary-700 rounded-lg hover:bg-primary-50 transition-colors dark:border-border dark:text-text-primary dark:hover:bg-surface-elevated"
            >
              Cancel
            </button>
            <button
              onClick={editingSkill ? handleUpdateSkill : handleAddSkill}
              className="flex-1 px-4 py-2 bg-accent text-white rounded-lg hover:bg-accent-600 transition-colors"
            >
              {editingSkill ? 'Update' : 'Add'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <BilingualField
              label="Skill Name"
              value={skillForm.name}
              flagMissing={false}
              valueAr={skillForm.name_ar}
              onChange={(value) => setSkillForm({ ...skillForm, name: value })}
              onChangeAr={(value) => setSkillForm({ ...skillForm, name_ar: value })}
              placeholder="e.g., React.js"
              placeholderAr="اتركه فارغًا لأسماء التقنيات"
            />
            <p className="mt-1 text-xs text-secondary-500 dark:text-muted">
              Technology names (React, Docker…) stay in English; add Arabic only for words such as "Design Patterns".
            </p>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default SkillsManager;
