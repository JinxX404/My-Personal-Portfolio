// Pure helpers for admin save integrity (#131). Kept framework-free so the
// rules are unit-testable without rendering the admin UI.

export const SETTINGS_SLICES = [
  'profile',
  'social_links',
  'site_settings',
  'seo_settings',
  'career_data',
];

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Build the DB payload for a settings save from ONLY the slices the caller
 * actually edited. Slices absent from `patch` are not written at all, so a
 * save can no longer roll back another tab/device's newer values from a
 * stale whole-row snapshot. Slices named in `mergeSlices` are shallow-merged
 * onto the freshest DB row (e.g. site_settings.work_layout must not clobber
 * other site_settings keys); other slices replace wholesale, because the
 * settings tabs edit a whole slice and deletions inside it are intended.
 */
export function buildSettingsPayload(existingRow, patch, mergeSlices = []) {
  const payload = {};
  for (const slice of SETTINGS_SLICES) {
    if (!patch || !(slice in patch) || patch[slice] === undefined) continue;
    if (
      mergeSlices.includes(slice) &&
      isPlainObject(existingRow?.[slice]) &&
      isPlainObject(patch[slice])
    ) {
      payload[slice] = { ...existingRow[slice], ...patch[slice] };
    } else {
      payload[slice] = patch[slice];
    }
  }
  return payload;
}

/** Merge a saved payload into local settings state, keeping untouched slices. */
export function mergeSettingsState(current, payload) {
  return { ...current, ...payload };
}

const sameJson = (a, b) => {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return a === b;
  }
};

/**
 * Decide which local settings-tab slices may be refreshed from `settings`
 * after it changes. A slice with unsaved edits (local differs from the last
 * synced server value) is preserved; only clean slices follow the server.
 * Returns { slices, synced } — the next local slices and the new synced
 * snapshot to compare against next time.
 */
export function syncSettingsSlices(local, synced, settings) {
  const slices = {};
  const nextSynced = {};
  for (const slice of SETTINGS_SLICES) {
    const serverValue = settings?.[slice];
    const dirty = !sameJson(local?.[slice], synced?.[slice]);
    slices[slice] = dirty ? local[slice] : serverValue;
    nextSynced[slice] = serverValue;
  }
  return { slices, synced: nextSynced };
}

/**
 * The publishing_status a save must write, matching the button pressed:
 * - "Save Draft" always saves a draft (even when editing a live project —
 *   it must never silently save live while claiming to be a draft).
 * - The primary button on a NEW project is "Publish Project", so it must
 *   not create a draft just because the workflow selector still says draft;
 *   an explicit in_progress choice is honoured.
 * - The primary button when editing is "Save Changes" and respects the
 *   workflow selector.
 */
export function resolvePublishingStatus({ isDraft, isEditing, selected }) {
  if (isDraft) return 'draft';
  const status = selected || 'draft';
  if (!isEditing && status === 'draft') return 'published';
  return status;
}

const LIVE_STATUSES = ['published', 'in_progress'];

/**
 * published_at is stamped when a project becomes live (or is live with the
 * stamp missing, as older editor saves left it blank); an existing stamp on
 * an already-live project is preserved.
 */
export function shouldStampPublishedAt({ nextStatus, previousStatus, publishedAt }) {
  if (!LIVE_STATUSES.includes(nextStatus)) return false;
  if (!publishedAt) return true;
  return !LIVE_STATUSES.includes(previousStatus);
}
