import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSettingsPayload,
  mergeSettingsState,
  syncSettingsSlices,
  resolvePublishingStatus,
  shouldStampPublishedAt,
} from './adminSave.mjs';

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
