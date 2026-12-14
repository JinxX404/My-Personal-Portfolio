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
  assert.match(readFileSync(new URL('../../public/favicon.svg', import.meta.url), 'utf8'), /#FF6A3D/);
  assert.match(readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8'), /no_image\.png"[\s\S]{0,120}max-age=3600/);
});

test('favicon links are cache-busted and never immutable', () => {
  const v = '?v=dark-m-20261214';
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  for (const f of ['favicon.svg','favicon.ico','favicon-32.png','apple-touch-icon.png','manifest.json'])
    assert.ok(html.includes(`/${f}${v}`), f);
  for (const m of ['manifest.json','manifest-ar.json']) {
    const j = JSON.parse(readFileSync(new URL(`../../public/${m}`, import.meta.url), 'utf8'));
    for (const icon of j.icons) assert.ok(icon.src.endsWith(v), icon.src);
  }
  const toml = readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8');
  assert.match(toml, /for = "\/favicon\*"\s*\n\s*\[headers\.values\]\s*\n\s*Cache-Control = "public, max-age=3600, must-revalidate"/);
  assert.ok(!/favicon[^\n]*immutable/.test(toml));
});
