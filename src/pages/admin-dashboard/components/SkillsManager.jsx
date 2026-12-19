import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Icon from 'components/AppIcon';
import BilingualField from 'components/admin/BilingualField';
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
import { shouldGuardNavigation } from '../../../lib/unsavedGuard.mjs';

const STACK_LEAVE_MESSAGE = 'You have unsaved Stack Map changes. Leave without saving?';
const normalizeStackMap = (raw) => ({
  ...EMPTY_STACK_MAP,
  ...(raw || {}),
});

const SkillsManager = () => {
  const location = useLocation();
  const navigate = useNavigate();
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
  const [syncedStack, setSyncedStack] = useState(() =>
    normalizeStackMap(settings?.site_settings?.stack_map),
  );
  const [stackDraft, setStackDraft] = useState(() =>
    normalizeStackMap(settings?.site_settings?.stack_map),
  );
  const [savingStack, setSavingStack] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [savingSkill, setSavingSkill] = useState(false);
  const isStackDirty = useMemo(
    () => JSON.stringify(stackDraft) !== JSON.stringify(syncedStack),
    [stackDraft, syncedStack],
  );
  const isStackDirtyRef = useRef(isStackDirty);
  isStackDirtyRef.current = isStackDirty;
  const guardPushedRef = useRef(false);
  const leavingRef = useRef(false);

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
    const nextServer = normalizeStackMap(settings?.site_settings?.stack_map);
    setSyncedStack(nextServer);
    if (!isStackDirtyRef.current) {
      setStackDraft(nextServer);
    }
  }, [settings?.site_settings?.stack_map]);

  useEffect(() => {
    if (!isStackDirty || savingStack) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isStackDirty, savingStack]);

  useEffect(() => {
    if (!isStackDirty) {
      if (!savingStack && !leavingRef.current && guardPushedRef.current && window.history.state?.unsavedGuard) {
        guardPushedRef.current = false;
        window.history.back();
      }
      return undefined;
    }
    if (savingStack) return undefined;
    leavingRef.current = false;
    if (!guardPushedRef.current) {
      guardPushedRef.current = true;
      if (!window.history.state?.unsavedGuard) {
        window.history.pushState(
          { ...(window.history.state || {}), unsavedGuard: true },
          '',
          window.location.href,
        );
      }
    }
    const onClick = (event) => {
      const leaveEl = event.target.closest?.('[data-leave-guard]');
      const anchor = event.target.closest?.('a[href]');
      const leaves = leaveEl || (anchor && shouldGuardNavigation({
        href: anchor.getAttribute('href'),
        currentUrl: window.location.href,
        target: anchor.getAttribute('target') || '',
        button: event.button,
        modifierKey: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
      }));
      if (!leaves) return;
      if (!window.confirm(STACK_LEAVE_MESSAGE)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const hadSentinel = guardPushedRef.current || Boolean(window.history.state?.unsavedGuard);
      guardPushedRef.current = false;
      leavingRef.current = true;
      if (anchor && !leaveEl && hadSentinel) {
        const dest = new URL(anchor.getAttribute('href'), window.location.href);
        if (dest.origin === window.location.origin) {
          event.preventDefault();
          event.stopPropagation();
          navigate(dest.pathname + dest.search + dest.hash, { replace: true });
        }
      }
    };
    const onPopState = () => {
      if (window.confirm(STACK_LEAVE_MESSAGE)) {
        guardPushedRef.current = false;
        leavingRef.current = true;
        window.removeEventListener('popstate', onPopState);
        window.history.back();
      } else {
        guardPushedRef.current = true;
        window.history.pushState(
          { ...(window.history.state || {}), unsavedGuard: true },
          '',
          window.location.href,
        );
      }
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', onPopState);
    };
  }, [isStackDirty, savingStack, navigate]);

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

      setSyncedStack(cleanedMap);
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
    if (savingCategory) return;
    const key = categoryForm.key.trim();
    const title = categoryForm.title.trim();
    const titleAr = categoryForm.title_ar.trim();
    if (!key || !title) {
      toast.error('Category key and title are required.');
      return;
    }
    setSavingCategory(true);
    try {
      const result = await addCategory(key, {
        title,
        title_ar: titleAr,
        icon: 'Code',
        color: 'accent',
        skills: [],
      });
      if (!result?.success) { toast.error(result?.error || 'Could not add the category.'); return; }
      setCategoryForm({ key: '', title: '', title_ar: '' });
      setShowCategorySheet(false);
      toast.success('Skill category added.');
    } finally {
      setSavingCategory(false);
    }
  };

  const handleUpdateCategory = async () => {
    if (savingCategory || !editingCategory) return;
    const title = categoryForm.title.trim();
    const titleAr = categoryForm.title_ar.trim();
    if (!title) {
      toast.error('Category title is required.');
      return;
    }
    setSavingCategory(true);
    try {
      const result = await updateCategory(editingCategory, {
        title,
        title_ar: titleAr || null,
      });
      if (!result?.success) { toast.error(result?.error || 'Could not update the category.'); return; }
      setEditingCategory(null);
      setCategoryForm({ key: '', title: '', title_ar: '' });
      setShowCategorySheet(false);
      toast.success('Skill category updated.');
    } finally {
      setSavingCategory(false);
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
    if (savingSkill || !selectedCategory) return;
    const name = skillForm.name.trim();
    const nameAr = skillForm.name_ar.trim();
    if (!name) {
      toast.error('Skill name is required.');
      return;
    }
    setSavingSkill(true);
    try {
      const result = await addSkill(selectedCategory, { name, name_ar: nameAr, level: 50, icon: 'Code' });
      if (!result?.success) { toast.error(result?.error || 'Could not add the skill.'); return; }
      setSkillForm({ name: '', name_ar: '' });
      setShowSkillSheet(false);
      toast.success('Skill added.');
    } finally {
      setSavingSkill(false);
    }
  };

  const handleUpdateSkill = async () => {
    if (savingSkill || !editingSkill || !selectedCategory) return;
    const name = skillForm.name.trim();
    const nameAr = skillForm.name_ar.trim();
    if (!name) {
      toast.error('Skill name is required.');
      return;
    }
    setSavingSkill(true);
    try {
      const result = await updateSkill(selectedCategory, editingSkill.id, { name, name_ar: nameAr });
      if (!result?.success) { toast.error(result?.error || 'Could not update the skill.'); return; }
      setEditingSkill(null);
      setSkillForm({ name: '', name_ar: '' });
      setShowSkillSheet(false);
      toast.success('Skill updated.');
    } finally {
      setSavingSkill(false);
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
        const result = await resyncFromDatabase();
        if (!result?.ok) {
          toast.error(result?.error || 'Could not resync skills from Supabase.');
          return;
        }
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
        setStackDraft(syncedStack);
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
        closeDisabled={savingCategory}
        onClose={() => {
          if (savingCategory) return;
          setShowCategorySheet(false);
          setEditingCategory(null);
          setCategoryForm({ key: '', title: '', title_ar: '' });
        }}
        title={editingCategory ? 'Edit Category' : 'Add Skill Category'}
        footer={
          <>
            <button
              type="button"
              disabled={savingCategory}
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
              disabled={savingCategory || !categoryForm.title.trim() || (!editingCategory && !categoryForm.key.trim())}
              className="a-btn a-btn-primary"
            >
              {savingCategory ? 'Saving…' : editingCategory ? 'Save Changes' : 'Create Category'}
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
          <p className="text-xs mt-2" style={{ color: 'var(--mute)' }}>
            Arabic titles are saved for admin reference. Public skill categories stay in English.
          </p>
        </div>
      </Sheet>

      {/* Skill Sheet */}
      <Sheet
        isOpen={showSkillSheet}
        closeDisabled={savingSkill}
        onClose={() => {
          if (savingSkill) return;
          setShowSkillSheet(false);
          setEditingSkill(null);
          setSkillForm({ name: '', name_ar: '' });
        }}
        title={editingSkill ? 'Edit Skill' : 'Add Skill'}
        footer={
          <>
            <button
              type="button"
              disabled={savingSkill}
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
              disabled={savingSkill || !skillForm.name.trim()}
              className="a-btn a-btn-primary"
            >
              {savingSkill ? 'Saving…' : editingSkill ? 'Save Skill' : 'Add Skill'}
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
          <p className="text-xs" style={{ color: 'var(--mute)' }}>
            Arabic names are saved for admin reference. Public technology names stay in English.
          </p>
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
