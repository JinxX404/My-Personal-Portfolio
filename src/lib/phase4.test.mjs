import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { detectPlatform } from './socialPlatforms.mjs';
import { whatsappNumber, whatsappUrl } from './whatsapp.mjs';
import { isMissingTableError, prepareServices } from './services.mjs';
import { missingArabic, SERVICE_SPEC } from '../i18n/content.mjs';
import { buildSitemap, staticLastmodFor, STATIC_CONTENT_UPDATED } from '../../netlify/functions/sitemap.mjs';

test('social links: Mostaql and hostname matching', () => {
  assert.equal(detectPlatform('https://mostaql.com/u/someone').key, 'mostaql');
  assert.equal(detectPlatform('https://mostaql.com/u/someone', '', 'ar').label, 'مستقل');
  assert.equal(detectPlatform('https://x.com/someone').key, 'twitter');
  assert.equal(detectPlatform('https://twitter.com/someone').key, 'twitter');
  // Substrings of other domains must not match.
  assert.equal(detectPlatform('https://dropbox.com/s/file').key, 'website');
  assert.equal(detectPlatform('https://www.linkedin.com/in/someone').key, 'linkedin');
  assert.equal(detectPlatform('https://wa.me/201000000000').key, 'whatsapp');
  // Unknown URL falls back to the saved key, then to a generic website.
  assert.equal(detectPlatform('https://example.org', 'github').key, 'github');
  assert.equal(detectPlatform('https://example.org', 'custom').label, 'Website');
  assert.equal(detectPlatform('not a url', 'mostaql').key, 'mostaql');
});

test('whatsapp number and link', () => {
  assert.equal(whatsappNumber('+20 100 000 0000'), '201000000000');
  assert.equal(whatsappNumber('00201000000000'), '201000000000');
  assert.equal(whatsappNumber('+٢٠ ١٠٠ ٠٠٠ ٠٠٠٠'), '201000000000');
  assert.equal(whatsappNumber('010'), '');
  assert.equal(whatsappNumber(''), '');
  assert.equal(whatsappNumber(undefined), '');
  assert.equal(whatsappUrl('+20 100 000 0000', 'مرحبا'), `https://wa.me/201000000000?text=${encodeURIComponent('مرحبا')}`);
  assert.equal(whatsappUrl('abc', 'hi'), '');
});

test('services: filter, order and localize', () => {
  const rows = [
    { id: 'b', title: 'B', title_ar: 'ب', published: true, order_index: 2, deliverables: [{ text: 'x', text_ar: 'س' }, { text: 'y' }] },
    { id: 'a', title: 'A', published: true, order_index: 1, deliverables: [] },
    { id: 'c', title: 'C', published: false, order_index: 0 },
    { id: 'd', title: '', published: true, order_index: 0 },
  ];
  const ar = prepareServices(rows, 'ar');
  assert.deepEqual(ar.map((s) => s.id), ['a', 'b']);
  assert.equal(ar[1].title, 'ب');
  assert.deepEqual(ar[1].deliverables, ['س', 'y']);
  assert.equal(prepareServices(rows, 'en')[1].title, 'B');

  assert.equal(isMissingTableError({ code: 'PGRST205' }), true);
  assert.equal(isMissingTableError({ code: '42P01' }), true);
  assert.equal(isMissingTableError({ code: '42501' }), false);

  assert.deepEqual(missingArabic({ title: 'T', deliverables: [{ text: 'x', text_ar: 'س' }] }, SERVICE_SPEC), ['title']);
});

test('sitemap omits removed /services and /contact-hub routes and dates static pages', () => {
  const xml = buildSitemap([], { staticLastmod: '2026-12-10' });
  assert.ok(xml.includes('<lastmod>2026-12-10</lastmod>'));
  assert.ok(!xml.includes('/services</loc>'));
  assert.ok(!xml.includes('/ar/services</loc>'));
  assert.ok(!xml.includes('/contact-hub</loc>'));
  assert.ok(!xml.includes('/ar/contact-hub</loc>'));
});

test('static sitemap lastmod is stable: newest of settings/content dates, never today', () => {
  // Content-date floor: static pages changed in code after the settings row.
  assert.equal(STATIC_CONTENT_UPDATED, '2026-12-16');
  assert.equal(
    staticLastmodFor({ settingsUpdatedAt: '2026-11-20T10:00:00Z', projects: [{ updated_at: '2026-12-01T00:00:00Z' }] }),
    '2026-12-16'
  );
  assert.equal(
    staticLastmodFor({ settingsUpdatedAt: '2027-01-05T10:00:00Z' }),
    '2027-01-05'
  );
  assert.equal(
    staticLastmodFor({
      contentUpdatedAt: '',
      projects: [
        { updated_at: '2026-11-02T00:00:00Z' },
        { updated_at: '2026-11-15T00:00:00Z', created_at: '2026-11-01T00:00:00Z' },
        { created_at: '2026-10-01T00:00:00Z' },
      ],
    }),
    '2026-11-15'
  );
  assert.equal(staticLastmodFor({ contentUpdatedAt: '' }), '');
  assert.equal(staticLastmodFor({ settingsUpdatedAt: 'not a date', contentUpdatedAt: '', projects: [] }), '');
  // A stable date does not change between calls.
  assert.equal(staticLastmodFor({ settingsUpdatedAt: '2026-11-20T10:00:00Z' }), staticLastmodFor({ settingsUpdatedAt: '2026-11-20T10:00:00Z' }));
});

test('migration 009 is additive and admin-only for writes', async () => {
  const sql = (await readFile(new URL('../../supabase/migrations/009_services_faq.sql', import.meta.url), 'utf8'))
    .split('\n').filter((line) => !line.trim().startsWith('--')).join('\n').toLowerCase();
  assert.ok(!/\bdrop\s+(table|column)\b/.test(sql), 'no drops');
  assert.ok(!/alter\s+table\s+(public\.)?(projects|skills|portfolio_settings|contact_submissions)\b/.test(sql), 'existing tables untouched');
  for (const table of ['services', 'faqs']) {
    assert.ok(sql.includes(`create table if not exists public.${table}`));
    assert.ok(sql.includes(`alter table public.${table} enable row level security`));
  }
  assert.ok(sql.includes('grant select on table public.services, public.faqs to anon'));
  const policies = sql.match(/create policy/g) || [];
  assert.equal(policies.length, 10);
  const writes = sql.match(/create policy[^;]*for (insert|update|delete)[^;]*;/g) || [];
  assert.equal(writes.length, 6);
  for (const policy of writes) assert.ok(policy.includes('is_admin()'), policy);
  assert.ok((sql.match(/using \(published = true\)/g) || []).length === 2);
  assert.ok(!/grant (insert|update|delete|all)[^;]*to anon/.test(sql), 'anon cannot write');
});

test('migration 013 drops only the unused FAQ, price, and contact columns', async () => {
  const sql = (await readFile(new URL('../../supabase/migrations/013_lightweight_cleanup.sql', import.meta.url), 'utf8'))
    .split('\n').filter((line) => !line.trim().startsWith('--')).join('\n').toLowerCase();
  assert.ok(sql.includes('drop table if exists public.faqs'));
  for (const column of ['price_from', 'currency', 'price_note', 'price_note_ar']) {
    assert.ok(sql.includes(`drop column if exists ${column}`), column);
  }
  for (const column of ['company', 'budget', 'timeline', 'inquiry_type']) {
    assert.ok(sql.includes(`drop column if exists ${column}`), column);
  }
  assert.ok(sql.includes('alter table if exists public.services'));
  assert.ok(sql.includes('alter table if exists public.contact_submissions'));
  assert.ok(sql.includes('add column if not exists role'));
  assert.ok(sql.includes('add column if not exists role_ar'));
  assert.ok(!/drop table if exists public\.services\b/.test(sql));
  assert.ok(!/drop column if exists phone\b/.test(sql));
});

test('migration 017 requires AAL2 in is_admin() when a verified MFA factor exists', async () => {
  const sql = (await readFile(new URL('../../supabase/migrations/017_mfa_aal2_rls.sql', import.meta.url), 'utf8'))
    .split('\n').filter((line) => !line.trim().startsWith('--')).join('\n').toLowerCase();
  assert.ok(sql.includes('create or replace function public.is_admin()'));
  assert.ok(sql.includes('security definer'), 'owner reads auth.mfa_factors, callers cannot');
  // Membership check from 006/014 is preserved.
  assert.ok(sql.includes('from public.admin_users'));
  assert.ok(sql.includes("auth.jwt() -> 'app_metadata' ->> 'is_admin'"));
  // AAL2 required only when a verified factor exists (mirrors the UI
  // and Netlify verifyAdmin gates; factor-less admins are not locked out).
  assert.ok(sql.includes("coalesce(auth.jwt() ->> 'aal', '') = 'aal2'"));
  assert.ok(sql.includes('from auth.mfa_factors'));
  assert.ok(sql.includes("status = 'verified'"));
  // One function redefinition only: no policy/table churn.
  assert.ok(!/create policy|drop policy|drop table|alter table/.test(sql));
});

test('migration 019 captures DB drift and 009 defines its trigger function', () => {
  const m009 = readFileSync(new URL('../../supabase/migrations/009_services_faq.sql', import.meta.url), 'utf8');
  assert.ok(
    m009.indexOf('create or replace function public.update_updated_at_column()')
      < m009.indexOf('create trigger update_services_updated_at'),
    '009 defines the trigger function before using it',
  );
  const m017 = readFileSync(new URL('../../supabase/migrations/019_db_drift_capture.sql', import.meta.url), 'utf8');
  for (const needle of [
    'add column if not exists project_type',
    'add column if not exists start_date',
    'add column if not exists end_date',
    'update_projects_updated_at',
    'update_portfolio_settings_updated_at',
    'revoke execute on function public.is_admin() from anon',
    'drop table if exists public.faqs',
    'drop table if exists public.tech_stack',
  ]) assert.ok(m017.includes(needle), needle);
});

test('.env.example documents every environment variable the code reads', () => {
  const example = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
  for (const name of [
    'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_TURNSTILE_SITE_KEY',
    'TURNSTILE_SECRET_KEY', 'SUPABASE_URL', 'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY', 'RESEND_API_KEY', 'ALERT_EMAIL_TO', 'ALERT_EMAIL_FROM',
    'GA_MEASUREMENT_ID', 'GA_API_SECRET', 'GA_PROPERTY_ID', 'GA_SERVICE_ACCOUNT_JSON',
    'SEARCH_CONSOLE_SITE_URL',
  ]) assert.match(example, new RegExp(`^${name}=`, 'm'), name);
});
