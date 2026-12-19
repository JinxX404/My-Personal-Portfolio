import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanupMediaCandidates,
  isManagedMediaPath,
  mediaCleanupDecision,
  MAX_STORAGE_FILE_BYTES,
  PORTFOLIO_ASSET_MIMES,
  PROJECT_IMAGE_MIMES,
  readMediaReferences,
  rowReferencesStorageObject,
  storagePathFromPublicUrl,
  validateStorageFile,
} from './mediaLifecycle.mjs';

const storageOrigin = 'https://example.supabase.co';
const publicUrl = (bucket, path) => `${storageOrigin}/storage/v1/object/public/${bucket}/${path}`;

test('validates exact bucket MIME types and the 10 MB limit before upload', () => {
  assert.deepEqual(validateStorageFile({ type: 'image/png', size: MAX_STORAGE_FILE_BYTES }, PROJECT_IMAGE_MIMES, 'Image'), { success: true });
  assert.equal(validateStorageFile({ type: 'image/avif', size: 100 }, PROJECT_IMAGE_MIMES, 'Image').success, false);
  assert.equal(validateStorageFile({ type: 'image/heic', size: 100 }, PROJECT_IMAGE_MIMES, 'Image').success, false);
  assert.equal(validateStorageFile({ type: 'image/bmp', size: 100 }, PROJECT_IMAGE_MIMES, 'Image').success, false);
  assert.equal(validateStorageFile({ type: 'image/png', size: MAX_STORAGE_FILE_BYTES + 1 }, PROJECT_IMAGE_MIMES, 'Image').success, false);
  assert.equal(validateStorageFile({ type: 'application/pdf', size: MAX_STORAGE_FILE_BYTES }, PORTFOLIO_ASSET_MIMES, 'PDF').success, true);
  assert.equal(validateStorageFile({ type: 'application/pdf', size: MAX_STORAGE_FILE_BYTES + 1 }, PORTFOLIO_ASSET_MIMES, 'PDF').success, false);
});

test('recognizes only managed paths owned by the named project or profile', () => {
  assert.equal(isManagedMediaPath('project-images', 'screenshots/project-1/1700000000000-abc123.png', 'project-1'), true);
  assert.equal(isManagedMediaPath('project-images', 'share/project-2/en-1700000000000.png', 'project-1'), false);
  assert.equal(isManagedMediaPath('project-images', 'share/project-1/en-1700000000000.png'), false);
  assert.equal(isManagedMediaPath('project-images', 'screenshots/../foreign.png', 'project-1'), false);
  assert.equal(isManagedMediaPath('project-images', 'avatars/profile/1700000000000-abc123.png', 'profile'), true);
  assert.equal(isManagedMediaPath('portfolio-assets', 'cv/1700000000000_Resume.pdf', 'profile'), true);
  assert.equal(isManagedMediaPath('portfolio-assets', 'private/resume.pdf', 'profile'), false);
  assert.equal(isManagedMediaPath('another-bucket', 'cv/resume.pdf', 'profile'), false);
});

test('parses media URLs only on the configured Supabase origin and matching bucket', () => {
  assert.equal(storagePathFromPublicUrl(publicUrl('project-images', 'hero/project%201/a.png'), 'project-images', storageOrigin), 'hero/project 1/a.png');
  assert.equal(storagePathFromPublicUrl(publicUrl('portfolio-assets', 'cv/a.pdf'), 'project-images', storageOrigin), '');
  assert.equal(storagePathFromPublicUrl('https://foreign.example/storage/v1/object/public/project-images/hero/p/a.png', 'project-images', storageOrigin), '');
  assert.equal(storagePathFromPublicUrl(`${storageOrigin}/storage/v1/object/public/project-images/%2e%2e/secret.png`, 'project-images', storageOrigin), '');
});

test('detects project and profile references, including object-shaped images', () => {
  const projectRows = [{
    hero_images: [{ url: publicUrl('project-images', 'hero/project-1/hero.png') }],
    screenshots: [publicUrl('project-images', 'screenshots/project-1/one.png')],
    share_image: publicUrl('project-images', 'share/project-1/en.png'),
  }];
  assert.equal(rowReferencesStorageObject(projectRows, 'project-images', 'hero/project-1/hero.png', storageOrigin), true);
  assert.equal(rowReferencesStorageObject(projectRows, 'project-images', 'share/project-1/en.png', storageOrigin), true);
  assert.equal(rowReferencesStorageObject(projectRows, 'project-images', 'share/project-1/ar.png', storageOrigin), false);

  const settingsRows = [{ profile: { avatar: publicUrl('project-images', 'avatars/profile/avatar.png'), cv_url: publicUrl('portfolio-assets', 'cv/resume.pdf') } }];
  assert.equal(rowReferencesStorageObject(settingsRows, 'project-images', 'avatars/profile/avatar.png', storageOrigin), true);
  assert.equal(rowReferencesStorageObject(settingsRows, 'portfolio-assets', 'cv/resume.pdf', storageOrigin), true);
});

test('cleanup removes only successful, owned uploads with a confirmed missing reference', async () => {
  const removed = [];
  const candidates = [
    { bucket: 'project-images', path: 'hero/project-1/1700000000000-new.png', ownerId: 'project-1', provenance: 'successful-upload' },
    { bucket: 'project-images', path: 'hero/project-1/1700000000001-shared.png', ownerId: 'project-1', provenance: 'successful-upload' },
    { bucket: 'project-images', path: 'hero/project-1/1700000000002-unknown.png', ownerId: 'project-1', provenance: 'successful-upload' },
    { bucket: 'project-images', path: 'hero/project-2/1700000000003-foreign.png', ownerId: 'project-1', provenance: 'successful-upload' },
    { bucket: 'project-images', path: 'hero/project-1/1700000000004-ambiguous.png', ownerId: 'project-1', provenance: 'ambiguous-upload' },
  ];
  const results = await cleanupMediaCandidates(candidates, {
    isReferenced: async (_bucket, path) => {
      if (path.endsWith('shared.png')) return true;
      if (path.endsWith('unknown.png')) throw new Error('Reference read failed');
      return false;
    },
    remove: async (bucket, path) => {
      removed.push(`${bucket}:${path}`);
      return { success: true };
    },
  });

  assert.deepEqual(removed, ['project-images:hero/project-1/1700000000000-new.png']);
  assert.equal(results.find((item) => item.path.endsWith('shared.png')).reason, 'referenced');
  assert.equal(results.find((item) => item.path.endsWith('unknown.png')).reason, 'unknown');
  assert.equal(results.find((item) => item.path.endsWith('foreign.png')).reason, 'foreign');
  assert.equal(results.find((item) => item.path.endsWith('ambiguous.png')).reason, 'unproven');
});

test('cleanup fails closed when reference reads or storage removal fail', async () => {
  let removeCalls = 0;
  const referenceFailure = await cleanupMediaCandidates([{
    bucket: 'portfolio-assets', path: 'cv/1700000000000-abc-Resume.pdf', ownerId: 'profile', provenance: 'successful-upload',
  }], {
    isReferenced: async () => { throw new Error('read failed'); },
    remove: async () => { removeCalls += 1; return true; },
  });
  assert.equal(referenceFailure[0].deleted, false);
  assert.equal(referenceFailure[0].reason, 'unknown');
  assert.equal(removeCalls, 0);

  const removeFailure = await cleanupMediaCandidates([{
    bucket: 'portfolio-assets', path: 'cv/1700000000000-abc-Resume.pdf', ownerId: 'profile', provenance: 'successful-upload',
  }], {
    isReferenced: async () => false,
    remove: async () => { throw new Error('remove failed'); },
  });
  assert.equal(removeFailure[0].deleted, false);
  assert.equal(removeFailure[0].reason, 'remove-failed');
});

test('cleanup decisions require managed paths, proof, and an unreferenced state', () => {
  assert.equal(mediaCleanupDecision({
    bucket: 'project-images', path: 'share/project-1/en-1700000000000.png', ownerId: 'project-1',
    provenance: 'successful-upload', referenceState: false,
  }), 'delete');
  assert.equal(mediaCleanupDecision({
    bucket: 'project-images', path: 'share/project-1/en-1700000000000.png', ownerId: 'project-1',
    provenance: 'successful-upload', referenceState: true,
  }), 'referenced');
  assert.equal(mediaCleanupDecision({
    bucket: 'project-images', path: 'share/project-1/en-1700000000000.png', ownerId: 'project-1',
    provenance: 'successful-upload', referenceState: undefined,
  }), 'unknown');
  assert.equal(mediaCleanupDecision({
    bucket: 'project-images', path: 'share/project-1/en-1700000000000.png', ownerId: 'project-1',
    provenance: 'ambiguous-upload', referenceState: false,
  }), 'unproven');
});

function referenceClient(admin, page) {
  return {
    rpc: async () => ({ data: admin }),
    from: (table) => ({
      select: () => ({ order: () => ({ range: (start) => page(table, start) }) }),
    }),
  };
}

test('the admin reference scan reads past server caps and retains profiles and embedded links', async () => {
  const avatar = 'avatars/profile/1700000000000-ab.png';
  const hero = 'hero/p/1700000000000-ab.png';
  const client = referenceClient(true, (table, start) => {
    if (table === 'projects') return { count: 2, data: [start
      ? { id: 2, content_sections: [{ html: '<img src="' + publicUrl('project-images', hero) + '">' }] }
      : { id: 1 }] };
    if (table === 'portfolio_settings') return { count: 1, data: [{ id: 3, profile: { avatar: publicUrl('project-images', avatar) } }] };
    return { count: 0, data: [] };
  });
  const rows = await readMediaReferences(client);
  for (const path of [hero, avatar]) assert.equal(rowReferencesStorageObject(rows, 'project-images', path, storageOrigin), true);
  assert.equal(storagePathFromPublicUrl(storageOrigin + '/proxy/storage/v1/object/public/project-images/' + hero, 'project-images', storageOrigin), '');
});

test('partial, repeated, unauthorized or uncounted reference pages fail closed', async () => {
  await assert.rejects(readMediaReferences(referenceClient(false)), /Admin/);
  for (const page of [{ data: [], count: 1 }, { data: [] }, { count: 2, data: [{ id: 1 }] }, { error: new Error('offline') }]) {
    await assert.rejects(readMediaReferences(referenceClient(true, () => page)));
  }
});
