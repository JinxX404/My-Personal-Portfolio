import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildSettingsPayload,
  mergeSettingsState,
  syncSettingsSlices,
  resolvePublishingStatus,
  shouldStampPublishedAt,
} from './adminSave.mjs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('settings payload writes only the edited slice, never the whole row', () => {
  const existing = {
    profile: { full_name: 'Newer name' },
    seo_settings: { meta_title: 'Newer title' },
    site_settings: { site_title: 'Site' },
  };
  const payload = buildSettingsPayload(existing, { profile: { full_name: 'Edited' } });
  assert.deepEqual(payload, { profile: { full_name: 'Edited' } });
});

test('merge slices merge onto the fresh DB row instead of a stale snapshot', () => {
  const existing = { site_settings: { site_title: 'Fresh', stack_map: { nodes: [1] } } };
  const payload = buildSettingsPayload(
    existing,
    { site_settings: { work_layout: { list: ['a'], strip: [] } } },
    ['site_settings'],
  );
  assert.deepEqual(payload.site_settings, {
    site_title: 'Fresh',
    stack_map: { nodes: [1] },
    work_layout: { list: ['a'], strip: [] },
  });
});

test('mergeSettingsState keeps untouched slices', () => {
  const current = { profile: { a: 1 }, seo_settings: { b: 2 } };
  assert.deepEqual(mergeSettingsState(current, { profile: { a: 9 } }), {
    profile: { a: 9 },
    seo_settings: { b: 2 },
  });
});

test('syncing settings preserves unsaved edits in dirty tabs only', () => {
  const synced = {
    profile: { full_name: 'Old' },
    social_links: { github: 'old' },
    site_settings: {},
    seo_settings: {},
    career_data: { timeline: [] },
  };
  const local = { ...synced, profile: { full_name: 'Unsaved edit' } };
  const settings = { ...synced, social_links: { github: 'saved-elsewhere' } };
  const { slices } = syncSettingsSlices(local, synced, settings);
  assert.equal(slices.profile.full_name, 'Unsaved edit');
  assert.equal(slices.social_links.github, 'saved-elsewhere');
});

test('Save Draft on a live project really saves a draft', () => {
  assert.equal(
    resolvePublishingStatus({ isDraft: true, isEditing: true, selected: 'published' }),
    'draft',
  );
});

test('Publish Project on a new project does not create a draft', () => {
  assert.equal(
    resolvePublishingStatus({ isDraft: false, isEditing: false, selected: 'draft' }),
    'published',
  );
  assert.equal(
    resolvePublishingStatus({ isDraft: false, isEditing: false, selected: 'in_progress' }),
    'in_progress',
  );
});

test('Save Changes when editing respects the workflow selector', () => {
  assert.equal(
    resolvePublishingStatus({ isDraft: false, isEditing: true, selected: 'draft' }),
    'draft',
  );
  assert.equal(
    resolvePublishingStatus({ isDraft: false, isEditing: true, selected: 'published' }),
    'published',
  );
});

test('published_at is stamped on becoming live or when missing, preserved otherwise', () => {
  assert.equal(shouldStampPublishedAt({ nextStatus: 'published', previousStatus: 'draft', publishedAt: '2026-01-01' }), true);
  assert.equal(shouldStampPublishedAt({ nextStatus: 'published', previousStatus: 'published', publishedAt: null }), true);
  assert.equal(shouldStampPublishedAt({ nextStatus: 'published', previousStatus: 'published', publishedAt: '2026-01-01' }), false);
  assert.equal(shouldStampPublishedAt({ nextStatus: 'draft', previousStatus: 'published', publishedAt: null }), false);
});

test('AUD-015, AUD-016, AUD-043, AUD-046, AUD-047, AUD-049, AUD-054, AUD-055 admin CMS invariants', () => {
  const projectsCtx = read('src/context/ProjectsContext.jsx');
  assert.match(projectsCtx, /updateProjectsState/);
  assert.match(projectsCtx, /writeCache\(next\)/);
  assert.match(projectsCtx, /syncProject/);

  const skillsCtx = read('src/context/SkillsContext.jsx');
  assert.match(skillsCtx, /order_index: cat\.order_index \?\? 0/);
  assert.match(skillsCtx, /order_index: skill\.order_index \?\? 0/);
  assert.match(skillsCtx, /return \{ ok: true \}/);
  assert.match(skillsCtx, /useCallback\(async \(\) => loadData\(\)/);

  const pm = read('src/pages/project-manager/index.jsx');
  assert.match(pm, /let cancelled = false/);
  assert.match(pm, /createEmptyFormData/);
  assert.match(pm, /arabicProjectGaps/);
  assert.match(pm, /isListedProject/);
  assert.match(pm, /handleShareImagesSaved/);
  assert.match(pm, /redirectTimerRef/);

  const sharePanel = read('src/pages/project-manager/components/ShareImagePanel.jsx');
  assert.match(sharePanel, /SHARE_IMAGE_MIME/);

  const primitives = read('src/components/admin/AdminPrimitives.jsx');
  assert.match(primitives, /as = 'h1'/);
  assert.match(primitives, /closeDisabled/);

  const arabicChecklist = read('src/pages/admin-dashboard/components/ArabicChecklist.jsx');
  const contentChecklist = read('src/pages/admin-dashboard/components/ContentChecklist.jsx');
  const projectsMgr = read('src/pages/admin-dashboard/components/ProjectsManager.jsx');
  const settingsMgr = read('src/pages/admin-dashboard/components/SettingsManager.jsx');
  assert.match(arabicChecklist, /\.filter\(isListedProject\)/);
  assert.match(contentChecklist, /\.filter\(isListedProject\)/);
  assert.match(projectsMgr, /isListedProject\(project\)/);
  assert.match(projectsMgr, /arabicProjectGaps\(project\)/);
  assert.match(settingsMgr, /arabicCareerGaps\(careerData\)/);

  const social = read('src/pages/admin-dashboard/components/settings-tabs/SocialLinksTabDynamic.jsx');
  assert.match(social, /nextLinkKey/);
  assert.match(social, /safeHref/);
  assert.match(social, /activeCount/);
  assert.doesNotMatch(social, /\/email\|mail\/i/);

  const skillsMgr = read('src/pages/admin-dashboard/components/SkillsManager.jsx');
  assert.match(skillsMgr, /if \(!result\?\.ok\)/);
  assert.match(skillsMgr, /!isStackDirtyRef\.current/);

  const servicesMgr = read('src/pages/admin-dashboard/components/ServicesManager.jsx');
  assert.match(servicesMgr, /busyAction/);
  assert.match(servicesMgr, /closeDisabled=\{saving\}/);
});

test('AUD-043: every React hook called in SettingsManager and admin components is imported from react', () => {
  const hookNames = ['useState', 'useEffect', 'useMemo', 'useRef', 'useCallback'];
  const settingsMgr = read('src/pages/admin-dashboard/components/SettingsManager.jsx');
  const reactImport = [...settingsMgr.matchAll(/import\s+(?:React\s*,\s*)?\{([^}]+)\}\s+from\s+['"]react['"]/g)]
    .map((m) => m[1])
    .join(',');
  const imported = new Set(
    reactImport.split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean),
  );
  for (const hook of hookNames) {
    const called = new RegExp(`(?<!React\\.|\\.)\\b${hook}\\s*\\(`).test(settingsMgr);
    if (called) {
      assert.ok(imported.has(hook), `SettingsManager.jsx calls ${hook} without importing it from react`);
    }
  }
  assert.ok(imported.has('useCallback'));
});
