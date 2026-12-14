import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  loadMigrations,
  replayMigrations,
  schemaMarkdown,
} from '../../scripts/migration-replay-audit.mjs';
import {
  ANALYTICS_CONSENT_KEY,
  CONSENT_VERSION,
  clearConsent,
  consentFromStorageEvent,
  parseConsentRecord,
  readConsent,
  readConsentRecord,
  storeConsent,
} from './privacy.mjs';
import { MAX_GA_LOAD_RETRIES, gaLoadRetryDelay } from './analytics.js';
import { messages } from '../i18n/messages.mjs';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const migrationsDir = new URL('../../supabase/migrations/', import.meta.url).pathname;

test('#142/#146 static replay of 001-021 is clean and end state is sane', () => {
  const files = loadMigrations(migrationsDir);
  assert.equal(files.length, 21);
  const result = replayMigrations(files);
  assert.deepEqual(result.errors, []);
  // faqs/tech_stack/blogs captured as dropped (012/013, restated 019);
  // 020's guarded faqs trigger wiring is skipped, not an error.
  for (const dropped of ['faqs', 'tech_stack', 'blogs']) {
    assert.ok(!result.tables.has(dropped), `${dropped} must not exist`);
    assert.ok(result.droppedTables.includes(dropped), `${dropped} recorded dropped`);
  }
  assert.deepEqual(
    [...result.tables.keys()].sort(),
    ['admin_users', 'analytics_events', 'contact_submissions', 'portfolio_settings',
      'projects', 'services', 'skill_categories', 'skills'],
  );
  const projects = result.tables.get('projects');
  for (const col of ['project_type', 'start_date', 'end_date', 'share_image', 'role', 'title_ar']) {
    assert.ok(projects.includes(col), `projects.${col}`);
  }
  for (const col of ['status', 'problem', 'password', 'mockups']) {
    assert.ok(!projects.includes(col), `projects.${col} dropped`);
  }
  assert.ok(result.functions.has('update_updated_at_column'));
  assert.ok(result.functions.has('is_admin'));
  assert.equal(result.triggers.get('update_projects_updated_at'), 'projects');
  assert.equal(result.triggers.get('contact_force_server_fields'), 'contact_submissions');
  assert.ok(result.buckets.get('project-images').includes('image/svg+xml'));
});

test('#142 replay catches the fresh-DB mistakes it exists for', () => {
  const bad = replayMigrations([
    { name: '001_a.sql', sql: 'create table public.t (id uuid); create trigger trg before update on public.t for each row execute function public.missing_fn();' },
    { name: '003_b.sql', sql: 'alter table public.ghost add column if not exists x text;' },
  ]);
  assert.ok(bad.errors.some((e) => e.includes('undefined function "missing_fn"')));
  assert.ok(bad.errors.some((e) => e.includes('missing table "ghost"')));
  assert.ok(bad.errors.some((e) => e.includes('sequence')));
});

test('#146 schema.md is the generated end-state inventory, not runnable SQL', () => {
  const files = loadMigrations(migrationsDir);
  const expected = schemaMarkdown(replayMigrations(files), files);
  assert.equal(read('supabase/schema.md'), expected, 'regenerate: node scripts/migration-replay-audit.mjs --schema-md > supabase/schema.md');
  assert.doesNotMatch(read('supabase/schema.md'), /CREATE POLICY|Allow public insert/i);
});

test('#142 owner decisions are recorded, not silently taken', () => {
  const readme = read('README.md');
  assert.match(readme, /image\/svg\+xml.*Owner decision|Owner decision.*image\/svg\+xml/s);
  assert.match(readme, /React 18 → 19/);
  assert.match(readme, /Tailwind CSS 3 → 4/);
  // And the code really has not taken them:
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.dependencies.react, /18\./);
  assert.match(pkg.devDependencies.tailwindcss, /3\./);
});

const fakeStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    map,
  };
};

test('#147 consent record carries choice, version and timestamp', () => {
  const storage = fakeStorage();
  const now = new Date('2026-12-14T10:00:00.000Z');
  assert.equal(storeConsent('granted', storage, now), 'granted');
  assert.deepEqual(readConsentRecord(storage), {
    choice: 'granted', version: CONSENT_VERSION, at: '2026-12-14T10:00:00.000Z',
  });
  assert.equal(readConsent(storage), 'granted');
  // Cross-tab events carry the JSON record now; legacy plain still parses.
  assert.deepEqual(
    consentFromStorageEvent({ key: ANALYTICS_CONSENT_KEY, newValue: storage.map.get(ANALYTICS_CONSENT_KEY) }),
    { changed: true, consent: 'granted' },
  );
  assert.deepEqual(parseConsentRecord('denied'), { choice: 'denied', version: 0, at: null });
  assert.equal(parseConsentRecord('{"choice":"maybe"}'), null);
  assert.equal(parseConsentRecord('not json'), null);
  // Withdraw: record gone, choice back to not-chosen.
  clearConsent(storage);
  assert.equal(readConsentRecord(storage), null);
  assert.equal(readConsent(storage), null);
});

test('#147 GA load retry backoff is capped and finite', () => {
  assert.equal(gaLoadRetryDelay(1), 2000);
  assert.equal(gaLoadRetryDelay(2), 4000);
  assert.equal(gaLoadRetryDelay(MAX_GA_LOAD_RETRIES), 16000);
  assert.equal(gaLoadRetryDelay(MAX_GA_LOAD_RETRIES + 1), null);
  assert.equal(gaLoadRetryDelay(0), null);
  const layout = read('src/components/Layout.jsx');
  assert.match(layout, /gaLoadRetryDelay\(attempt\)/);
  assert.match(layout, /__portfolioGaRetryTimer = window\.setTimeout\(loadTag, delay\)/);
  assert.match(layout, /CONSENT_CHANGE_EVENT/);
});

test('#147 privacy inventory names processors, retention and storage keys EN+AR', () => {
  for (const lang of ['en', 'ar']) {
    const m = messages[lang];
    for (const key of ['privacy.processors', 'privacy.retention', 'privacy.consentBody',
      'consent.statusGranted', 'consent.statusDenied', 'consent.statusNone',
      'consent.recorded', 'consent.withdraw']) {
      assert.ok(m[key]?.length > 3, `${lang} ${key}`);
    }
    for (const name of ['Google', 'Supabase', 'Netlify', 'Cloudflare', 'Turnstile']) {
      assert.ok(m['privacy.processors'].includes(name), `${lang} processors names ${name}`);
    }
    for (const keyName of ['_ga', 'portfolio-consent-analytics', 'portfolio-analytics:visitor',
      'portfolio-analytics:session-seen', 'portfolio-consent:analytics',
      'portfolio-theme-preference', 'portfolio-language']) {
      assert.ok(m['privacy.cookies'].includes(keyName), `${lang} cookies names ${keyName}`);
    }
  }
  const page = read('src/pages/privacy/index.jsx');
  assert.match(page, /clearConsent/);
  assert.match(page, /id="consent"/);
  assert.match(read('src/components/Layout.jsx'), /#consent/);
});
