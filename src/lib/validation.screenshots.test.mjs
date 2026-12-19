import assert from 'node:assert/strict';
import test from 'node:test';
import {
  projectCreateSchema,
  projectDraftSchema,
  projectUpdateSchema,
  validate,
  validateProjectPayload,
} from './validation.js';

const project = {
  title: 'Gallery project',
  description: 'A description that is long enough to pass validation.',
  category: 'Web Apps',
  hero_images: ['https://cdn.example/hero.jpg'],
  mockups: [],
};

const shots = (count) =>
  Array.from({ length: count }, (_, index) =>
    index % 2
      ? { url: `https://cdn.example/${index}.jpg`, layout: 'fullpage', caption: 'Shot' }
      : `https://cdn.example/${index}.jpg`
  );

test('creating a project accepts 15 mixed screenshot values', () => {
  const result = validate(projectCreateSchema, { ...project, screenshots: shots(15) });
  assert.equal(result.success, true);
});

test('creating or updating a project rejects a 16th screenshot', () => {
  const created = validate(projectCreateSchema, { ...project, screenshots: shots(16) });
  assert.equal(created.success, false);
  assert.equal(created.errors.screenshots, 'A project can include at most 15 screenshots.');

  const updated = validate(projectUpdateSchema, { screenshots: shots(16) });
  assert.equal(updated.success, false);
  assert.equal(updated.errors.screenshots, 'A project can include at most 15 screenshots.');
});

test('a named case-study section validates without a title, a custom one does not', () => {
  const kind = { kind: 'my_part', content: 'I built the checkout flow.' };
  assert.equal(validate(projectCreateSchema, { ...project, content_sections: [kind] }).success, true);
  const custom = { title: '', content: 'Some text.' };
  assert.equal(validate(projectCreateSchema, { ...project, content_sections: [custom] }).success, false);
  const emptyKind = { kind: 'result', content: '  ' };
  assert.equal(validate(projectCreateSchema, { ...project, content_sections: [emptyKind] }).success, true);
  const badKind = { kind: 'teamwork', title: 'Team', content: 'We did it.' };
  assert.equal(validate(projectCreateSchema, { ...project, content_sections: [badKind] }).success, false);
});

test('screenshot validation stays compatible with older payloads', () => {
  assert.equal(validate(projectCreateSchema, project).success, true);
  assert.equal(validate(projectCreateSchema, { ...project, screenshots: null }).success, true);
  assert.equal(
    validate(projectCreateSchema, { ...project, screenshots: { url: 'https://cdn.example/legacy.jpg' } }).success,
    true
  );
  assert.equal(validate(projectUpdateSchema, { publishing_status: 'published' }).success, true);
});

test('empty and Arabic-only sections do not block saving (#132)', () => {
  const ok = (sections) =>
    validate(projectCreateSchema, { ...project, content_sections: sections }).success;
  assert.equal(ok([{ kind: 'problem', content: '', content_ar: '' }]), true);
  assert.equal(ok([{ kind: 'problem', content: '', content_ar: 'المشكلة بالعربية' }]), true);
  assert.equal(ok([{ title: '', title_ar: 'عنوان', content: '', content_ar: 'محتوى' }]), true);
  assert.equal(ok([{ title: 'Overview', content: '', content_ar: 'محتوى' }]), true);
  assert.equal(ok([{ title: '', title_ar: '', content: '', content_ar: '' }]), true);
  assert.equal(ok([{ title: 'Draft heading', content: '', content_ar: '' }]), true);
  // A custom body with no title in either language is still rejected.
  assert.equal(ok([{ title: '', title_ar: '', content: 'Body', content_ar: '' }]), false);
  assert.equal(ok([{ title: '', title_ar: '', content: '', content_ar: 'محتوى' }]), false);
});

test('section count, length and duplicate named kinds are capped (#132)', () => {
  const ok = (sections) =>
    validate(projectCreateSchema, { ...project, content_sections: sections }).success;
  assert.equal(ok([{ kind: 'problem', content: 'a' }, { kind: 'problem', content: 'b' }]), false);
  assert.equal(ok(Array.from({ length: 51 }, () => ({ title: 'T', content: 'C' }))), false);
  assert.equal(ok([{ title: 'T', content: 'x'.repeat(50001) }]), false);
  assert.equal(ok([{ title: 'T', content_ar: 'x'.repeat(50001), title_ar: 'ع' }]), false);
});

test('AUD-045 draft schema, unpublish update, URL scheme, date order, home_order, and _ar caps', () => {
  assert.equal(validate(projectDraftSchema, { title: 'WIP', description: '' }).success, true);
  assert.equal(validate(projectDraftSchema, { title: '   ', description: '' }).success, false);
  assert.equal(validateProjectPayload({ title: 'WIP', description: '', publishing_status: 'draft' }).success, true);
  assert.equal(validateProjectPayload({ publishing_status: 'draft' }, { isEditing: true }).success, true);

  assert.equal(validate(projectCreateSchema, { ...project, demo_url: 'javascript:alert(1)' }).success, false);
  assert.equal(validate(projectCreateSchema, { ...project, repository_url: 'data:text/html,hi' }).success, false);
  assert.equal(validate(projectCreateSchema, { ...project, demo_url: 'https://example.com' }).success, true);

  assert.equal(validate(projectCreateSchema, { ...project, start_date: '2026-05-10', end_date: '2026-05-01' }).success, false);
  assert.equal(validate(projectCreateSchema, { ...project, start_date: '2026-05-01', end_date: '2026-05-10' }).success, true);

  const floatOrder = validate(projectCreateSchema, { ...project, home_order: 1.5 });
  assert.equal(floatOrder.success, false);
  assert.equal(floatOrder.errors.home_order, 'Home order must be a whole number');

  assert.equal(validate(projectCreateSchema, { ...project, title_ar: 'ع'.repeat(201) }).success, false);
  assert.equal(validate(projectCreateSchema, { ...project, description_ar: 'ع'.repeat(2001) }).success, false);
  assert.equal(validate(projectCreateSchema, { ...project, client_ar: 'ع'.repeat(101) }).success, false);
  assert.equal(validate(projectCreateSchema, { ...project, meta_title_ar: 'ع'.repeat(71) }).success, false);
  assert.equal(validate(projectCreateSchema, { ...project, meta_description_ar: 'ع'.repeat(161) }).success, false);
});
