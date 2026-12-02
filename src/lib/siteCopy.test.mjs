import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteCopy, siteCopyDefaults, textForMetaKey, SITE_COPY_FIELDS } from './siteCopy.mjs';

test('empty site copy uses the current public wording', () => {
  assert.equal(siteCopy({}, 'work', 'en'), 'Work');
  assert.equal(siteCopy({}, 'work', 'ar'), 'الأعمال');
  assert.equal(siteCopy({ copy: { work: 'Projects' } }, 'work', 'ar'), 'Projects');
  assert.equal(siteCopy({ copy: { work: 'Projects', work_ar: 'مشاريع' } }, 'work', 'ar'), 'مشاريع');
  assert.equal(siteCopy({ copy: { work: '   ' } }, 'work', 'en'), 'Work');
});

test('page descriptions can be overridden without dropping unknown meta keys', () => {
  const settings = { copy: { homeMeta: 'Custom home', homeMeta_ar: 'وصف' } };
  assert.equal(textForMetaKey(settings, 'meta.home.description', 'en', 'fallback'), 'Custom home');
  assert.equal(textForMetaKey(settings, 'meta.home.description', 'ar', 'fallback'), 'وصف');
  assert.equal(textForMetaKey(settings, 'meta.admin.page', 'en', 'Admin'), 'Admin');
});

test('migration 012 seeds every copy field and does not add a table', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
  const sql = readFileSync(join(root, 'supabase/migrations/012_site_copy.sql'), 'utf8');
  assert.match(sql, /site_settings/);
  assert.doesNotMatch(sql, /create table/i);
  const defaults = siteCopyDefaults();
  SITE_COPY_FIELDS.forEach((field) => {
    assert.equal(defaults[field.key], field.en);
    assert.ok(sql.includes(field.en), `missing English seed for ${field.key}`);
  });
});
