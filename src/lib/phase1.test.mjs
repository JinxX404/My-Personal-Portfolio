// Phase-1 fixes (2026-12-27 audit): slugs, KPI forgery, triple name,
// contact validation, sitemap/llms, migration 033, CSP, prerender.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  slugifyTitle, projectSlug, projectPath, findProjectBySlugOrId,
} from './projectSlug.mjs';
import { sanitizeEvents, CUSTOM_EVENT_ALLOWLIST } from '../../netlify/functions/track.mjs';
import { aggregateEvents, isVerifiedLead } from './analyticsAggregate.mjs';
import {
  codePointLength, isValidEmail, mailtoHref, contactFieldErrors, CONTACT_LIMITS,
} from '../../netlify/lib/contactValidation.mjs';
import { formatPageTitle, personJsonLd, expandShortName } from './pageMeta.js';
import { buildSitemap } from '../../netlify/functions/sitemap.mjs';
import { buildLlms } from '../../netlify/functions/llms.mjs';
import { buildPreview, injectHead, HEAD_START, HEAD_END } from './linkPreview.mjs';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const UUID = '11111111-1111-4111-8111-111111111111';

test('phase1 slugs: slugify, collision suffix, UUID compat', () => {
  assert.equal(slugifyTitle('Café & Co: Dashboard!'), 'cafe-and-co-dashboard');
  const a = { id: UUID, title: 'My App' };
  const b = { id: '22222222-2222-4222-8222-222222222222', title: 'My App' };
  assert.equal(projectSlug(a, [a]), 'my-app');
  assert.notEqual(projectSlug(a, [a, b]), projectSlug(b, [a, b]));
  assert.equal(projectPath(a, [a]), '/projects/my-app');
  assert.equal(findProjectBySlugOrId([a, b], 'my-app-11111111'), a);
  assert.equal(findProjectBySlugOrId([a, b], UUID), a, 'legacy UUID still resolves');
  assert.equal(findProjectBySlugOrId([a, b], 'nope'), null);
  assert.equal(projectSlug({ id: UUID, title: 'مشروع' }, []), UUID, 'Arabic-only title falls back to UUID');
});

test('phase1 analytics: allowlist drops client KPI + unknown custom events', () => {
  const rows = sanitizeEvents([
    { event_type: 'custom', event_name: 'generate_lead', path: '/' },
    { event_type: 'custom', event_name: 'cv_download', path: '/' },
    { event_type: 'custom', event_name: 'made_up_event', path: '/' },
    { event_type: 'custom', event_name: 'scroll_depth', path: '/', meta: { scroll_pct: 50 } },
    { event_type: 'page_view', path: '/' },
  ]);
  assert.deepEqual(rows.map((r) => r.event_name), ['scroll_depth', 'page_view']);
  assert.ok(!CUSTOM_EVENT_ALLOWLIST.has('generate_lead'));
  assert.ok(!CUSTOM_EVENT_ALLOWLIST.has('cv_download'));
});

test('phase1 analytics: only server-verified lead / server CV count as KPI', () => {
  const base = { created_at: '2026-12-12T10:00:00Z', event_type: 'custom', path: '/', visitor_id: 'v', session_id: 's', meta: {}, utm: {}, device: {}, element: {} };
  const forged = aggregateEvents([
    { ...base, event_name: 'generate_lead' },
    { ...base, event_name: 'cv_download', meta: { file_name: 'cv' } },
  ], { days: 0 });
  assert.equal(forged.leads, 0);
  assert.equal(forged.cvDownloads, 0);
  const real = aggregateEvents([
    { ...base, event_name: 'generate_lead', meta: { verified: true } },
    { ...base, event_name: 'cv_download', path: '/cv', meta: { method: 'cv_link' } },
  ], { days: 0 });
  assert.equal(real.leads, 1);
  assert.equal(real.cvDownloads, 1);
  assert.equal(isVerifiedLead({ event_type: 'custom', event_name: 'generate_lead', meta: { verified: 'true' } }), true);
});

test('phase1 contact: code points, strict email, mailto encoding, no truncation', () => {
  assert.equal(codePointLength('a\u{1F600}b'), 3, 'emoji is one code point, like Postgres char_length');
  assert.equal(isValidEmail('ada@example.com'), true);
  assert.equal(isValidEmail('a..b@example.com'), false);
  assert.equal(isValidEmail('.ada@example.com'), false);
  assert.equal(isValidEmail('ada@example'), false);
  assert.equal(isValidEmail('ada@-example.com'), false);
  assert.equal(isValidEmail('ada lovelace@example.com'), false);
  assert.equal(mailtoHref('a?subject=x@example.com'), 'mailto:a%3Fsubject%3Dx@example.com');
  const errors = contactFieldErrors({
    name: 'x'.repeat(CONTACT_LIMITS.name.max + 1),
    email: 'nope',
    subject: 's'.repeat(CONTACT_LIMITS.subject.max + 1),
    message: 'short',
    phone: '1'.repeat(CONTACT_LIMITS.phone.max + 1),
  });
  assert.equal(errors.name, 'contact.form.errNameLong');
  assert.equal(errors.subject, 'contact.form.errSubjectLong');
  assert.equal(errors.message, 'contact.form.errMessageShort');
  assert.equal(errors.phone, 'contact.form.errPhoneLong');
  assert.ok(errors.email);
  assert.deepEqual(contactFieldErrors({
    name: 'Ada', email: 'ada@example.com', subject: 'Hi',
    message: 'Hello there, this is a message.', phone: '',
  }), {});
});

test('phase1 triple name in title, JSON-LD and stored copy expansion', () => {
  assert.equal(
    formatPageTitle('Projects', { full_name: 'Moataz Mohammed' }),
    'Projects | Moataz Mohammed Mohammed',
  );
  const person = personJsonLd({ full_name: 'Moataz Mohammed' }, {})['@graph'][0];
  assert.equal(person.name, 'Moataz Mohammed Mohammed');
  assert.ok(person.alternateName.includes('معتز محمد محمد'));
  assert.equal(expandShortName('Moataz Mohammed — developer'), 'Moataz Mohammed Mohammed — developer');
  assert.equal(expandShortName('Moataz Mohammed Mohammed — developer'), 'Moataz Mohammed Mohammed — developer', 'no double expansion');
  assert.equal(expandShortName('معتز محمد — مطور'), 'معتز محمد محمد — مطور');
});

test('phase1 sitemap: slug URLs and list lastmod tracks newest project', () => {
  const xml = buildSitemap([
    { id: UUID, title: 'Alpha Demo', updated_at: '2026-12-20T00:00:00Z' },
    { id: '22222222-2222-4222-8222-222222222222', title: 'Beta', updated_at: '2026-12-25T00:00:00Z' },
  ], { staticLastmod: '2026-12-16' });
  assert.match(xml, /\/projects\/alpha-demo</);
  assert.doesNotMatch(xml, new RegExp(UUID));
  // Home entry lastmod is the newest project date, not the static date.
  const home = xml.match(/<loc>https:\/\/moatazz\.site\/<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/);
  assert.equal(home?.[1], '2026-12-25');
});

test('phase1 llms: slug project links, triple name', () => {
  const text = buildLlms([{ id: UUID, title: 'Alpha Demo', title_ar: 'ألفا' }]);
  assert.match(text, /\[Alpha Demo\]\(https:\/\/moatazz\.site\/projects\/alpha-demo\)/);
  assert.match(text, /Moataz Mohammed Mohammed/);
  assert.match(text, /معتز محمد محمد/);
});

test('phase1 migration 033: RPCs, checks, service-role only', () => {
  const sql = read('supabase/migrations/033_phase1_hardening.sql');
  assert.match(sql, /create or replace function public\.insert_analytics_events_capped/);
  assert.match(sql, /create or replace function public\.reserve_rag_question/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /revoke all on function public\.reserve_rag_question\(text, text, int\)\s+from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.reserve_rag_question\(text, text, int\)\s+to service_role/);
  assert.match(sql, /contact_submissions_message_len/);
  assert.match(sql, /analytics_events_event_name_allowlist/);
  assert.match(sql, /projects_title_len/);
  assert.match(sql, /not valid/i);
});

test('phase1 CSP narrowed, netlify host redirect, prerender body richer', () => {
  const toml = read('netlify.toml');
  assert.match(toml, /img-src 'self' data: blob: https:\/\/\*\.supabase\.co/);
  assert.match(toml, /media-src 'self' blob: https:\/\/\*\.supabase\.co/);
  assert.doesNotMatch(toml, /img-src[^;"]*\bhttps:(?!\/\/)/);
  for (const f of ['netlify/edge-functions/not-found-status.mjs', 'netlify/edge-functions/link-preview.mjs']) {
    assert.match(read(f), /moatazportfolio\.netlify\.app/, f);
    assert.match(read(f), /moatazz\.site/, f);
  }
  const preview = buildPreview({
    pathname: '/',
    settings: { profile: { full_name: 'Moataz Mohammed', hero_bio: 'I build .NET systems.' } },
    projects: [{ id: UUID, title: 'Alpha Demo', description: 'A demo project.', publishing_status: 'published', visibility: 'public' }],
  });
  const markup = injectHead(`<html><head>${HEAD_START}${HEAD_END}</head><body><div id="root"></div></body></html>`, preview);
  assert.match(markup, /I build \.NET systems\./);
  assert.match(markup, /href="\/projects\/alpha-demo"/);
  assert.match(markup, /A demo project\./);
});
