// Batch 2 (audit round 2, slices A/C/E): admin auth dedupe/parallel/
// deadline, contrast, localized errors + skeleton/retry, tap targets,
// tablet image sizes, RAG numeric profile facts + AR refusal,
// analytics webdriver/internal exclusion + CV journey not engaged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  AUTH_SYNC_DEADLINE_MS,
  createSyncDeduper,
  syncKeyFor,
  withDeadline,
} from './authSync.mjs';
import { isInternalTraffic } from './collector.js';
import { aggregateEvents } from './analyticsAggregate.mjs';
import { isRefusal } from '../../netlify/lib/rag.mjs';
import { collectChunks } from '../../netlify/lib/ragIngest.mjs';

const read = (rel) => readFile(new URL(rel, import.meta.url), 'utf8');

test('auth deadline: 8s, rejects on expiry, late result discarded', async () => {
  assert.equal(AUTH_SYNC_DEADLINE_MS, 8000);
  assert.equal(await withDeadline(Promise.resolve('ok'), 1000), 'ok');
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  await assert.rejects(withDeadline(slow, 20), (e) => e.code === 'auth_sync_timeout');
  release('late grant'); // settles after deadline: no throw, no grant path
  await new Promise((r) => setTimeout(r, 5));
  await assert.rejects(
    withDeadline(Promise.reject(new Error('down')), 1000),
    /down/,
    'real failures pass through, not masked as timeouts',
  );
});

test('auth dedupe: same session joins, new token (post-MFA) re-verifies', async () => {
  const deduper = createSyncDeduper();
  const user = { id: 'u1' };
  const keyA = syncKeyFor(user, { access_token: 'aal1-token' });
  const keyB = syncKeyFor(user, { access_token: 'aal2-token' });
  assert.notEqual(keyA, keyB);
  assert.equal(syncKeyFor(user, null), null);
  assert.equal(syncKeyFor(null, { access_token: 'x' }), null);

  let release;
  const run = new Promise((resolve) => { release = resolve; });
  deduper.track(keyA, run);
  assert.equal(deduper.join(keyA), run, 'mount double-fire joins in-flight check');
  assert.equal(deduper.join(keyB), null, 'AAL2 session never joins the AAL1 check');
  assert.equal(deduper.busy, true);
  release();
  await run;
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(deduper.join(keyA), null, 'settled check no longer dedupes');
  assert.equal(deduper.busy, false);
});

test('auth wiring: parallel admin+MFA under deadline, session-keyed dedupe, retry', async () => {
  const auth = await read('../context/AuthContext.jsx');
  assert.match(auth, /withDeadline\(Promise\.all\(\[\s*userIsAdmin\(currentUser\),\s*getSupabase\(\)\.then\(\(supabase\) => mfaStatus\(supabase\)\)/);
  assert.match(auth, /syncKeyFor\(currentUser, currentSession\)/);
  assert.match(auth, /session: currentSession/);
  assert.match(auth, /auth_sync_timeout/);
  assert.match(auth, /retryAuthCheck/);
  // Fail-closed semantics preserved (#129).
  assert.match(auth, /status\.error && !keepVerifiedGrant/);
  assert.match(auth, /needsMfaChallenge\(status\.factor/);
  const gate = await read('../components/RequireAuth.jsx');
  assert.match(gate, /onClick=\{retryAuthCheck\}/);
  assert.match(gate, /Try again/);
});

test('contrast: send + load-error retry use dark ink on accent (AA both themes)', async () => {
  const css = await read('../styles/style-d.css');
  const go = css.match(/\.d-sheet \.go \{\s*background: var\(--acc\);([^}]*)\}/)[1];
  assert.match(go, /color: #141414/);
  assert.doesNotMatch(go, /color: #fff/);
  const loadError = await read('../components/ui/LoadError.jsx');
  assert.match(loadError, /color: '#141414'/);
  assert.doesNotMatch(loadError, /text-white/);
});

test('projects/case-study: localized error + retry, never raw message', async () => {
  const gallery = await read('../pages/portfolio-gallery/index.jsx');
  assert.match(gallery, /<LoadError onRetry=\{\(\) => loadProjects\(\)\} \/>/);
  assert.doesNotMatch(gallery, /\{error\}/, 'raw err.message not rendered');
  const detail = await read('../pages/case-study-detail/index.jsx');
  assert.doesNotMatch(detail, /result\?\.error \|\|/);
  assert.doesNotMatch(detail, /error\?\.message \|\|/);
  assert.match(detail, /setLoadError\(t\("caseStudy\.loadError"\)\)/);
});

test('home skeleton is styled with retry; no error panel in home sections', async () => {
  const css = await read('../styles/style-d.css');
  assert.match(css, /\.d-skeleton \{[^}]*display: grid/);
  assert.match(css, /\.d-skeleton span \{[^}]*height: 54px/);
  assert.match(css, /prefers-reduced-motion: no-preference\) \{\s*\.d-skeleton span \{ animation/);
  const work = await read('../components/style-d/WorkBlock.jsx');
  assert.match(work, /className="d-retry" onClick=\{\(\) => loadProjects\(\)\}/);
  assert.ok(!work.includes('<LoadError'), 'skeleton + retry, not an error panel');
  const skills = await read('../components/style-d/SkillsBlock.jsx');
  assert.match(skills, /className="d-retry" onClick=\{\(\) => reloadSkills\(\)\}/);
});

test('tap targets: mbar/filter/toc/side/cta/rag minimums', async () => {
  const css = await read('../styles/style-d.css');
  assert.match(css, /\.d-mbar a \{[^}]*min-height: 44px/);
  assert.match(css, /\.d-filter button \{[^}]*min-height: 44px/);
  assert.match(css, /\.d-toc a \{[^}]*min-height: 44px/);
  assert.match(css, /\.d-side \.lk a \{[^}]*min-height: 44px/);
  assert.match(css, /\.d-cta-secondary \{[^}]*min-height: 44px/);
  const rag = await read('../styles/rag.css');
  assert.match(rag, /\.d-rag-close\{[^}]*width:44px;height:44px/);
  assert.match(rag, /\.d-rag-inputbar button\{[^}]*width:44px;height:44px/);
  assert.match(rag, /\.d-rag-chips button\{[^}]*min-height:44px/);
});

test('image sizes match tablet/container widths', async () => {
  const work = await read('../components/style-d/WorkBlock.jsx');
  assert.match(work, /sizes="\(max-width: 900px\) 78vw, 300px"/);
  const view = await read('../pages/case-study-detail/CaseStudyView.jsx');
  assert.match(view, /calc\(100vw - 36px\)/);
  assert.match(view, /calc\(\(100vw - 80px\) \/ 2\), 520px/);
  assert.doesNotMatch(view, /100vw, 1056px/);
});

test('RAG refusal: Arabic لا يتضمن/لا يذكر lead clauses are refusals', () => {
  assert.equal(isRefusal('لا يتضمن البورتفوليو ذكر عدد سنوات الخبرة بالتحديد.'), true);
  assert.equal(isRefusal('لا يذكر الموقع راتبه.'), true);
  assert.equal(isRefusal('لا تحتوي الصفحة على هذه المعلومة.'), true);
  // Partial answer leading with supported facts keeps citations.
  assert.equal(isRefusal('بنى معتز مشاريع بـ .NET [1]. لا يتضمن البورتفوليو ذكر راتبه.'), false);
  assert.equal(isRefusal('خبرته سنتان في تطوير .NET [1].'), false);
});

test('RAG ingestion: numeric + scalar profile facts reach identity chunk EN/AR', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('/rest/v1/projects')) return Response.json([]);
    if (/\/rest\/v1\/(skills|skill_categories|services)\?/.test(url)) return Response.json([]);
    if (url.includes('/rest/v1/portfolio_settings')) return Response.json([{
      profile: {
        full_name: 'Moataz Mohammed', full_name_ar: 'معتز محمد',
        title: 'Full-Stack .NET Developer', title_ar: 'مطوّر Full-Stack .NET',
        location: 'Assiut, Egypt',
        experience_years: 2,
        experience_label: '2 years', experience_label_ar: 'سنتان',
        available_for_work: true,
        email: 'someone@example.com', cv_url: 'https://example.com/cv.pdf',
        bio: 'Long prose that belongs in the about chunk, not identity facts.',
      },
      career_data: { timeline: [] },
    }]);
    return Response.json([], { status: 404 });
  };
  const chunks = await collectChunks({ fetchImpl, supabaseUrl: 'https://x.supabase.co', serviceKey: 'k' });
  const en = chunks.find((c) => c.source_id === 'identity' && c.lang === 'en');
  const ar = chunks.find((c) => c.source_id === 'identity' && c.lang === 'ar');
  assert.match(en.content, /experience years: 2/, 'numeric years labelled, not dropped');
  assert.match(en.content, /experience label: 2 years/);
  assert.match(en.content, /available for work: true/);
  assert.match(ar.content, /experience years: 2/);
  assert.match(ar.content, /experience label: سنتان/);
  for (const c of [en, ar]) {
    assert.ok(!c.content.includes('someone@example.com'), 'contact plumbing excluded');
    assert.ok(!c.content.includes('example.com/cv.pdf'), 'URLs excluded');
  }
  const about = chunks.find((c) => c.source_id === 'about' && c.lang === 'en');
  assert.match(about.content, /experience years: 2/, 'deepText keeps labelled numbers too');
});

test('analytics: webdriver and internal flag excluded, param clears', () => {
  assert.equal(isInternalTraffic({ webdriver: true }), true);
  assert.equal(isInternalTraffic({ storedFlag: '1' }), true);
  assert.equal(isInternalTraffic({ search: '?internal=1' }), true);
  assert.equal(isInternalTraffic({ storedFlag: '1', search: '?internal=0' }), false);
  assert.equal(isInternalTraffic({}), false);
  assert.equal(isInternalTraffic({ search: '?utm_source=x' }), false);
});

test('analytics wiring: collector funnel + GA gate check internal traffic', async () => {
  const collector = await read('./collector.js');
  assert.match(collector, /function record\(descriptor\) \{\s*if \(mode === 'disabled'\) return false;\s*if \(internalTrafficNow\(\)\) return false;/);
  assert.match(collector, /navigator\.webdriver === true/);
  const layout = await read('../components/Layout.jsx');
  assert.match(layout, /const analyticsAllowed = settingsKnown && !internalTrafficNow\(\)/);
});

test('analytics: CV-only journey is labelled and not engaged; in-site CV still engages', () => {
  const R = (o) => ({
    created_at: '2026-12-12T10:00:00Z', lang: 'en', path: '/', referrer: '', utm: {},
    device: { type: 'desktop', browser: 'Chrome', os: 'Windows' }, element: {}, meta: {}, ...o,
  });
  const stats = aggregateEvents([
    // Synthetic shared-/cv session: download, no page view.
    R({ event_type: 'custom', event_name: 'cv_download', path: '/cv', visitor_id: 'hash', session_id: 'cv-hash-1', meta: { method: 'cv_link', client_ts: 1 } }),
    // Real visit that downloads the CV: engaged.
    R({ created_at: '2026-12-12T12:00:00Z', event_type: 'page_view', event_name: 'page_view', visitor_id: 'v1', session_id: 's1', meta: { client_ts: 2 } }),
    R({ created_at: '2026-12-12T12:01:00Z', event_type: 'custom', event_name: 'cv_download', visitor_id: 'v1', session_id: 's1', meta: { file_name: 'cv', client_ts: 3 } }),
    // Server-verified /cv row for that click (client copy alone is not
    // a KPI); pairing gives it the real v1/s1 identity.
    R({ created_at: '2026-12-12T12:01:05Z', event_type: 'custom', event_name: 'cv_download', path: '/cv', visitor_id: 'hash2', session_id: 'cv-hash-2', meta: { method: 'cv_link', client_ts: 5 } }),
    // Lone page view: not engaged.
    R({ event_type: 'page_view', event_name: 'page_view', visitor_id: 'v2', session_id: 's2', meta: { client_ts: 4 } }),
  ], { days: 0, now: new Date('2026-12-12T12:00:00Z') });
  assert.equal(stats.cvDownloads, 2, 'downloads still counted');
  assert.equal(stats.engagedSessions, 1, 'only the in-site CV session engages');
  const cvJourney = stats.recentSessions.find((s) => s.cvOnly);
  assert.ok(cvJourney, 'CV-only journey flagged for the direct-link label');
  assert.equal(cvJourney.views, 0);
});
