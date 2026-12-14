import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { projectDuration, shouldServeNotFound } from './styleD.mjs';
import { formatAdminWhen } from './adminTime.mjs';
test('#144 arabic Since uses Latin digits; reversed dates are empty', () => {
  const s = projectDuration({ start_date: '2025-01-15' }, 'ar');
  assert.match(s, /2025/); assert.doesNotMatch(s, /[\u0660-\u0669]/);
  assert.equal(projectDuration({ start_date: '2025-06-01', end_date: '2025-01-01' }, 'en'), '');
});
test('#144 admin soft-404s are real 404s, real admin routes stay', () => {
  for (const bad of ['/admin/nope','/admin/projects/x/y','/skills-manager/extra','/admin/projects/new/extra']) assert.equal(shouldServeNotFound(bad), true, bad);
  for (const ok of ['/admin','/admin/projects','/admin/projects/new','/admin/analytics','/skills-manager']) assert.equal(shouldServeNotFound(ok), false, ok);
});
test('#144 admin times pin Africa/Cairo', () => {
  assert.match(formatAdminWhen('2026-01-01T00:30:00Z'), /02:30/);
});
test('#144 README/functions/favicon/cache drift fixed', () => {
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  assert.match(readme, /01[67]_/); assert.doesNotMatch(readme, /001–014|through `014/);
  assert.match(readFileSync(new URL('../../public/favicon.svg', import.meta.url), 'utf8'), /#E4471B/);
  assert.match(readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8'), /no_image\.png"[\s\S]{0,120}max-age=3600/);
});
