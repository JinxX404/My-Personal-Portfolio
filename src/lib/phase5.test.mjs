import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { buildPreview, crawlerLinks, escapeAttr, HEAD_END, HEAD_START, injectHead, projectIdFromPath, renderHeadTags } from './linkPreview.mjs';
import { createPageViewTracker, fileNameFromUrl, trackContactRow, trackEvent } from './analytics.js';
import { SHARE_IMAGE_EXT, SHARE_IMAGE_MIME, SHARE_IMAGE_QUALITY } from './shareImage.js';
import { alertConfig, buildAlertEmail, sendContactAlert } from '../../netlify/lib/contactAlert.mjs';
import cvHandler, { cvDownloadPayload, cvTargetFromProfile, pingCvDownload } from '../../netlify/functions/cv.mjs';

const SETTINGS = {
  profile: { full_name: 'Test Person', full_name_ar: 'شخص تجريبي', title: 'Developer', title_ar: 'مطور' },
  seo_settings: { og_image: 'https://cdn.example.com/og.png', google_site_verification: 'abc123' },
  site_settings: {},
  social_links: {},
};
const PROJECT = {
  id: 'p-1', title: 'Shop "One"', title_ar: 'متجر واحد', description: 'A <b>shop</b>', description_ar: 'متجر إلكتروني',
  publishing_status: 'published', visibility: 'public', hero_images: ['https://cdn.example.com/hero.jpg'],
};

test('share images are JPEG at quality 82, and the default is Style D per language', () => {
  assert.equal(SHARE_IMAGE_MIME, 'image/jpeg');
  assert.equal(SHARE_IMAGE_QUALITY, 0.82);
  assert.equal(SHARE_IMAGE_EXT, 'jpg');
  assert.equal(buildPreview({ pathname: '/' }).image, 'https://moatazz.site/og-image.jpg');
  assert.equal(buildPreview({ pathname: '/ar' }).image, 'https://moatazz.site/og-image-ar.jpg');
  assert.equal(buildPreview({ pathname: '/projects', settings: SETTINGS }).image, 'https://cdn.example.com/og.png');
});

test('Turnstile only mounts when the contact dialog is open', async () => {
  const panel = await readFile(new URL('../components/style-d/ContactPanel.jsx', import.meta.url), 'utf8');
  assert.ok(!panel.includes('challenges.cloudflare.com'), 'the panel itself never loads the Turnstile script');
  assert.match(panel, /\{captchaRequired && open && \(/, 'TurnstileField renders only while the dialog is open');
});

test('a failed send drops the spent Turnstile token and resets the widget', async () => {
  const panel = await readFile(new URL('../components/style-d/ContactPanel.jsx', import.meta.url), 'utf8');
  const field = await readFile(new URL('../components/TurnstileField.jsx', import.meta.url), 'utf8');
  assert.match(panel, /setFields\(\(current\) => \(\{\s*\.\.\.current, turnstileToken: '' \}\)\)/, 'failed send clears the token');
  assert.ok(panel.includes('setCaptchaReset((count) => count + 1)'), 'failed send bumps the reset signal');
  assert.ok(panel.includes('resetSignal={captchaReset}'), 'the reset signal reaches the widget');
  assert.ok(field.includes('window.turnstile.reset(widgetIdRef.current)'), 'the widget is reset for a fresh token');
  assert.ok(field.includes("'expired-callback'") && field.includes('onCaptchaInvalidRef.current?.()'), 'expiry tells the form to show the captcha error');
});

test('AuthProvider only mounts on the login and admin routes', async () => {
  const app = await readFile(new URL('../App.jsx', import.meta.url), 'utf8');
  const routes = await readFile(new URL('../Routes.jsx', import.meta.url), 'utf8');
  assert.ok(!app.includes('AuthProvider'), 'public pages never run the auth session check');
  assert.ok(routes.includes('<AuthProvider><Login /></AuthProvider>'), 'login still gets auth state');
  assert.ok(routes.includes('<AuthProvider>') && routes.includes('<RequireAuth>'), 'admin still gets auth state');
  assert.equal((routes.match(/<AuthProvider>/g) || []).length, 2, 'no other route mounts the provider');
});

test('project images carry fetch priority, dimensions and async decoding', async () => {
  const view = await readFile(new URL('../pages/case-study-detail/CaseStudyView.jsx', import.meta.url), 'utf8');
  const work = await readFile(new URL('../components/style-d/WorkBlock.jsx', import.meta.url), 'utf8');
  assert.ok(view.includes('fetchpriority="high"'), 'the case-study hero is the LCP element');
  assert.ok(view.includes('decoding="async"'), 'case-study images decode off the main thread');
  assert.ok(view.includes('width={image.width || undefined}'), 'gallery images reserve their aspect ratio when dimensions are stored');
  assert.ok(work.includes('ResponsiveImage'), 'home strip images use responsive derivatives (#137)');
  const responsive = await readFile(new URL('../components/ResponsiveImage.jsx', import.meta.url), 'utf8');
  assert.ok(responsive.includes('decoding="async"'), 'responsive images decode off the main thread');
});

test('the lightbox shows the screenshot caption when one is filled in', async () => {
  const view = await readFile(new URL('../pages/case-study-detail/CaseStudyView.jsx', import.meta.url), 'utf8');
  assert.ok(view.includes('screenshotCaption(open, lang)'), 'the open screenshot resolves its caption');
  assert.ok(view.includes('{openCaption ? ('), 'the caption only shows when it is filled in');
});

test('named case-study sections are one click away in the editor and render only when filled', async () => {
  const editor = await readFile(new URL('../pages/project-manager/components/ContentSections.jsx', import.meta.url), 'utf8');
  const view = await readFile(new URL('../pages/case-study-detail/CaseStudyView.jsx', import.meta.url), 'utf8');
  for (const kind of ['problem', 'my_part', 'result', 'learned']) {
    assert.ok(editor.includes(`CASE_STUDY_SECTION_KINDS`), 'the editor offers the four named sections');
    assert.ok(editor.includes('handleAddKindSection'), 'a named section is added with one click');
  }
  assert.ok(editor.includes('usedKinds.has(kind)'), 'each named section can only be added once');
  assert.ok(view.includes('caseStudySectionKind(section)'), 'the page recognises named sections');
  assert.ok(view.includes("if (!body.trim()) return;"), 'an empty named section does not render');
});

test('a filled role shows as the Role row on the project page', async () => {
  const view = await readFile(new URL('../pages/case-study-detail/CaseStudyView.jsx', import.meta.url), 'utf8');
  const editor = await readFile(new URL('../pages/project-manager/components/BasicInformation.jsx', import.meta.url), 'utf8');
  assert.ok(view.includes("caseStudy.role && [t('d.role'), caseStudy.role]"), 'the Role row renders when a role is filled');
  assert.ok(editor.includes('label="Role on this project"'), 'the editor has the bilingual role field');
  assert.ok(editor.includes('leave blank to hide the Role row'), 'leaving it blank keeps the row hidden');
});

test('the privacy page exists in both languages and is linked for crawlers', async () => {
  const layout = await readFile(new URL('../components/Layout.jsx', import.meta.url), 'utf8');
  const seoTab = await readFile(new URL('../pages/admin-dashboard/components/settings-tabs/SEOSettingsTab.jsx', import.meta.url), 'utf8');
  const sitemap = await readFile(new URL('../../netlify/functions/sitemap.mjs', import.meta.url), 'utf8');
  assert.ok(!layout.includes('ConsentBanner'), 'no consent banner');
  assert.ok(layout.includes('const analyticsAllowed = settingsKnown'), 'analytics always on');
  assert.ok(!seoTab.includes('analytics_consent_required'), 'no consent toggle');
  assert.ok(sitemap.includes("'/privacy'"), 'the privacy page is in the sitemap');
  assert.ok(crawlerLinks('en').some((link) => link.href === '/privacy'), 'crawlers can follow the privacy link');
  assert.ok(crawlerLinks('ar').some((link) => link.href === '/ar/privacy'), 'the Arabic privacy link exists too');
});

test('page_view counts once per full load and once per SPA navigation', async () => {
  const layout = await readFile(new URL('../components/Layout.jsx', import.meta.url), 'utf8');
  // Enhanced measurement "Page loads" owns the initial view; the manual
  // effect must skip exactly that route or every full load counts twice.
  assert.ok(layout.includes("send_page_view: false"), 'config sends no page view');
  assert.ok(layout.includes('createGaViewQueue('), 'manual views queue until tag load');
  assert.ok(layout.includes('gaViewQueueRef.current.note(route)'), 'manual effect queues pre-load routes');
  assert.ok(layout.includes('page_path: location.pathname'), 'SPA views keep page_path without query variants');
  assert.ok(layout.includes('page_title: siteTitle'), 'SPA views carry this route title, not the previous page title');

  // Normal public start: initial route skipped once, SPA nav sends,
  // returning to the initial route later sends again.
  const normal = createPageViewTracker('/');
  assert.equal(normal.shouldSend('/'), false, 'initial route is enhanced-measurement covered');
  assert.equal(normal.shouldSend('/projects/p-1'), true, 'SPA navigation sends');
  assert.equal(normal.shouldSend('/'), true, 'returning to the initial route sends');

  // Slow settings/tag: visitor SPA-navigates before gtag exists, so the
  // first shouldSend call is for the case-study route. It must send —
  // anchoring coverage to the route at tag init skipped exactly this
  // view (observed live 2026-12-12).
  const slowTag = createPageViewTracker('/');
  assert.equal(slowTag.shouldSend('/projects/p-1'), true, 'early SPA navigation still sends');
  assert.equal(slowTag.shouldSend('/'), true, 'and home sends when reached again');

  // Consent-required: no shouldSend calls until accept; accepting on the
  // initial route still skips it once, next SPA navigation sends.
  const consent = createPageViewTracker('/ar');
  assert.equal(consent.shouldSend('/ar'), false, 'initial route covered after consent');
  assert.equal(consent.shouldSend('/ar/projects'), true, 'post-consent SPA navigation sends');

  // Excluded start (admin/login): first public page is an SPA navigation
  // enhanced measurement does not cover, so manual sends it.
  const adminStart = createPageViewTracker('/admin', { startedExcluded: true });
  assert.equal(adminStart.shouldSend('/'), true, 'first public view after admin start sends');
  assert.equal(adminStart.shouldSend('/projects'), true, 'later SPA navigation sends');
});

test('project id from path', () => {
  assert.equal(projectIdFromPath('/projects/abc-123'), 'abc-123');
  assert.equal(projectIdFromPath('/ar/projects/abc-123/'), 'abc-123');
  assert.equal(projectIdFromPath('/case-study-detail/abc'), 'abc');
  assert.equal(projectIdFromPath('/projects'), null);
  assert.equal(projectIdFromPath('/projects/a%3Cb'), null);
  assert.equal(projectIdFromPath('/projects/a/b'), null);
});

test('route meta in both languages, with settings', () => {
  const en = buildPreview({ pathname: '/about-story', settings: SETTINGS });
  assert.equal(en.title, 'About | Test Person');
  assert.equal(en.url, 'https://moatazz.site/about-story');
  assert.equal(en.image, 'https://cdn.example.com/og.png');
  assert.deepEqual(en.alternates.map((a) => a.href), ['https://moatazz.site/about-story', 'https://moatazz.site/ar/about-story', 'https://moatazz.site/about-story']);
  const ar = buildPreview({ pathname: '/ar/about-story', settings: SETTINGS });
  assert.equal(ar.lang, 'ar');
  assert.equal(ar.dir, 'rtl');
  assert.equal(ar.title, 'نبذة عني | شخص تجريبي');
  assert.equal(ar.locale, 'ar_EG');
  assert.ok(!/[A-Za-z]{4,}/.test(ar.description.replace(/Full Stack|\.NET|ASP\.NET Core|Entity Framework Core|SQL Server|Angular/g, '')), 'Arabic description on /ar');
  // Hidden /services and /contact-hub routes are treated as not-found (noindex).
  assert.equal(buildPreview({ pathname: '/services', settings: SETTINGS }).noindex, true);
  assert.equal(buildPreview({ pathname: '/ar/contact-hub', settings: SETTINGS }).noindex, true);
  // Without settings (Supabase down) it still works.
  assert.match(buildPreview({ pathname: '/ar' }).title, /^معتز محمد/);
});

test('project pages: localized, share image first, hidden ones noindex', () => {
  const en = buildPreview({ pathname: '/projects/p-1', settings: SETTINGS, project: PROJECT });
  assert.equal(en.title, 'Shop "One" | Test Person');
  assert.equal(en.image, 'https://cdn.example.com/hero.jpg');
  assert.equal(en.type, 'article');
  // JSON-LD: inline author, image, breadcrumb — no unresolved Person reference.
  const [work, crumbs] = en.jsonLd['@graph'];
  assert.equal(work['@type'], 'CreativeWork');
  assert.deepEqual(work.author, { '@type': 'Person', name: 'Test Person', url: 'https://moatazz.site/' });
  assert.equal(work.image, 'https://cdn.example.com/hero.jpg');
  assert.equal(crumbs['@type'], 'BreadcrumbList');
  assert.deepEqual(crumbs.itemListElement.map((item) => item.position), [1, 2, 3]);
  assert.equal(crumbs.itemListElement[2].item, 'https://moatazz.site/projects/p-1');
  const dated = buildPreview({
    pathname: '/projects/p-1',
    settings: SETTINGS,
    project: { ...PROJECT, technologies: ['React', '.NET'], created_at: '2026-01-10T00:00:00Z', updated_at: '2026-11-20T00:00:00Z' },
  });
  assert.equal(dated.jsonLd['@graph'][0].keywords, 'React, .NET');
  assert.equal(dated.jsonLd['@graph'][0].dateCreated, '2026-01-10T00:00:00Z');
  assert.equal(dated.jsonLd['@graph'][0].dateModified, '2026-11-20T00:00:00Z');
  assert.ok(!JSON.stringify(dated.jsonLd).includes('#person'));
  const ar = buildPreview({ pathname: '/ar/projects/p-1', settings: SETTINGS, project: { ...PROJECT, share_image: 'https://cdn.example.com/en.png', share_image_ar: 'https://cdn.example.com/ar.png' } });
  assert.equal(ar.title, 'متجر واحد | شخص تجريبي');
  assert.equal(ar.description, 'متجر إلكتروني');
  assert.equal(ar.image, 'https://cdn.example.com/ar.png');
  assert.equal(ar.imageIsShare, true);
  assert.equal(buildPreview({ pathname: '/projects/p-1', project: { ...PROJECT, share_image_ar: 'https://cdn.example.com/ar.png' } }).image, 'https://cdn.example.com/ar.png');
  for (const project of [null, { ...PROJECT, visibility: 'private' }, { ...PROJECT, publishing_status: 'draft' }]) {
    const p = buildPreview({ pathname: '/projects/p-1', settings: SETTINGS, project });
    assert.equal(p.noindex, true);
    assert.deepEqual(p.alternates, []);
  }
  // Lookup failed: generic project meta, still indexable.
  const unknown = buildPreview({ pathname: '/projects/p-1', settings: SETTINGS, project: undefined });
  assert.equal(unknown.noindex, false);
  assert.match(unknown.title, /^Project details/);
});

test('admin and unknown /ar pages are noindex', () => {
  assert.equal(buildPreview({ pathname: '/admin-dashboard' }).noindex, true);
  assert.equal(buildPreview({ pathname: '/ar/login' }).noindex, true);
  assert.equal(buildPreview({ pathname: '/ar/projects/p-1', project: PROJECT }).noindex, false);
});

test('rendered tags are escaped, owned by Helmet, and replace the defaults', () => {
  const p = buildPreview({ pathname: '/projects/p-1', settings: SETTINGS, project: { ...PROJECT, share_image: 'https://cdn.example.com/x.png' } });
  const tags = renderHeadTags(p);
  assert.ok(tags.includes('content="Shop &quot;One&quot; | Test Person"'));
  assert.ok(tags.includes('A &lt;b&gt;shop&lt;/b&gt;'));
  assert.ok(tags.includes('<meta property="og:image:width" content="1200" data-rh="true" />'));
  assert.ok(tags.includes('<meta name="google-site-verification" content="abc123" data-rh="true" />'));
  assert.ok(tags.includes('<link rel="alternate" hreflang="ar" href="https://moatazz.site/ar/projects/p-1" data-rh="true" />'));
  for (const line of tags.split('\n').map((l) => l.trim()).filter((l) => !l.startsWith('<title'))) {
    assert.ok(line.includes('data-rh="true"'), line);
  }
  assert.equal(escapeAttr('"<&>'), '&quot;&lt;&amp;&gt;');
  const home = renderHeadTags(buildPreview({ pathname: '/', settings: { ...SETTINGS, profile: { full_name: '</script><x>' } } }));
  assert.ok(!home.includes('</script><x>'), 'JSON-LD cannot close the script tag');
});

test('crawler summary links every public project on the home page', async () => {
  const projects = [
    { ...PROJECT, id: 'p-1' },
    { ...PROJECT, id: 'p-2', title: 'Second', title_ar: 'الثاني' },
    { ...PROJECT, id: 'p-3', visibility: 'private' },
    { ...PROJECT, id: 'p-4', publishing_status: 'draft' },
  ];
  const en = buildPreview({ pathname: '/', settings: SETTINGS, projects });
  assert.deepEqual(crawlerLinks('en', en.projects).map((l) => l.href), [
    '/', '/projects', '/about-story', '/privacy', '/projects/p-1', '/projects/p-2',
  ]);
  assert.equal(crawlerLinks('en', en.projects).find((l) => l.href === '/projects/p-1').label, 'Shop "One"');
  const ar = buildPreview({ pathname: '/ar', settings: SETTINGS, projects });
  assert.equal(crawlerLinks('ar', ar.projects).find((l) => l.href === '/ar/projects/p-2').label, 'الثاني');
  // Pages without a project list keep only the static links.
  assert.equal(crawlerLinks('en').length, 4);

  const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  const out = injectHead(html, en);
  assert.ok(out.includes('<a href="/projects/p-1">Shop &quot;One&quot;</a>'));
  assert.ok(out.includes('<a href="/projects/p-2">Second</a>'));
  assert.ok(!out.includes('/projects/p-3'), 'private project stays out of the summary');
  assert.ok(!out.includes('/projects/p-4'), 'draft project stays out of the summary');
  const arOut = injectHead(html, buildPreview({ pathname: '/ar', settings: SETTINGS, projects }));
  assert.ok(arOut.includes('<a href="/ar/projects/p-2">الثاني</a>'));
  assert.ok(arOut.includes('<a href="/ar/projects/p-1">متجر واحد</a>'));
});

test('injectHead replaces only the marked block and sets lang/dir', async () => {
  const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes(HEAD_START) && html.includes(HEAD_END));
  const block = html.slice(html.indexOf(HEAD_START), html.indexOf(HEAD_END));
  // Defaults are Helmet-owned, so the app replaces them (no duplicate English description on /ar).
  for (const line of block.split('\n').filter((l) => l.includes('<meta'))) assert.ok(line.includes('data-rh="true"'), line);
  const out = injectHead(html, buildPreview({ pathname: '/ar/about-story', settings: SETTINGS }));
  assert.ok(out.replace(/\r\n/g, '\n').startsWith('<!doctype html>\n<html lang="ar" dir="rtl">'));
  assert.equal((out.match(/name="description"/g) || []).length, 1);
  assert.equal((out.match(/<title>/g) || []).length, 1);
  assert.ok(out.includes('نبذة عني | شخص تجريبي'));
  assert.ok(out.includes('<div id="root"><div id="crawler-summary"><h1>'));
  assert.ok(out.includes('<nav><a href="/ar">الرئيسية</a> <a href="/ar/projects">الأعمال</a> <a href="/ar/about-story">نبذة عني</a> <a href="/ar/privacy">الخصوصية</a></nav>'));
  assert.ok(out.includes('<noscript><p lang="ar" dir="rtl">يحتاج هذا الموقع إلى تفعيل JavaScript'), 'Arabic page gets Arabic noscript');
  assert.equal((out.match(/<h1>/g) || []).length, 1);
  assert.ok(out.includes('<link rel="icon" href="/favicon.svg?v=dark-m-20261214"'), 'rest of head untouched');
  assert.equal(injectHead('<html><head></head></html>', buildPreview({ pathname: '/' })), null);
});

test('first paint hides the crawler summary and uses the Style D background', async () => {
  const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  // Inline <style> before the head-meta block, so the edge function never strips it.
  const preMeta = html.slice(0, html.indexOf(HEAD_START));
  assert.ok(preMeta.includes('#crawler-summary'), 'summary is visually hidden pre-mount');
  assert.ok(preMeta.includes('position: absolute'), 'hidden rule takes the summary out of flow');
  assert.ok(preMeta.includes('clip: rect(0 0 0 0)'), 'hidden rule clips the summary');
  assert.ok(preMeta.includes('html { background: #EDEBE5'), 'light pre-mount background is Style D cream');
  assert.ok(preMeta.includes('html.dark { background: #0F0F0E'), 'dark pre-mount background is Style D near-black');
  // The summary must still be injected for crawlers and no-JS views.
  const out = injectHead(html, buildPreview({ pathname: '/', settings: SETTINGS }));
  assert.ok(out.includes('<div id="crawler-summary"><h1>'), 'summary stays in the DOM for crawlers');
});

const ROW = {
  name: 'Sara <S>', email: 'sara@example.com', phone: '', subject: 'Hello\r\nBcc: x@example.com',
  message: 'Line 1\n<script>alert(1)</script>',
};

test('contact alert: off unless all three settings exist', () => {
  const env = (values) => (name) => values[name] || '';
  assert.equal(alertConfig(env({})), null);
  assert.equal(alertConfig(env({ RESEND_API_KEY: 'k', ALERT_EMAIL_TO: 'a@example.com' })), null);
  assert.deepEqual(alertConfig(env({ RESEND_API_KEY: 'k', ALERT_EMAIL_TO: 'a@example.com, b@example.com', ALERT_EMAIL_FROM: 'Site <s@example.com>' })).to, ['a@example.com', 'b@example.com']);
});

test('contact alert email: safe subject, escaped html, reply-to visitor', () => {
  const email = buildAlertEmail(ROW, { from: 'Site <s@example.com>', to: ['me@example.com'] });
  assert.equal(email.reply_to, 'sara@example.com');
  assert.ok(!/[\r\n]/.test(email.subject));
  assert.ok(email.subject.startsWith('New message: Hello Bcc'));
  assert.ok(email.html.includes('&lt;script&gt;'));
  assert.ok(!email.html.includes('<script>'));
  assert.ok(!email.text.includes('Budget:'));
  assert.ok(!email.text.includes('Company:'), 'empty fields left out');
  assert.ok(email.text.includes('https://moatazz.site/admin/messages'));
  assert.ok(email.html.includes('https://moatazz.site/admin/messages'));
});

test('sendContactAlert never throws and reports what happened', async () => {
  const env = (name) => ({ RESEND_API_KEY: 're_x', ALERT_EMAIL_TO: 'me@example.com', ALERT_EMAIL_FROM: 's@example.com' })[name] || '';
  let sent;
  const ok = async (url, init) => { sent = { url, init }; return { ok: true, status: 200 }; };
  assert.equal(await sendContactAlert(ROW, () => '', { fetchImpl: ok }), 'skipped');
  assert.equal(sent, undefined);
  assert.equal(await sendContactAlert(ROW, env, { fetchImpl: ok }), 'sent');
  assert.equal(sent.url, 'https://api.resend.com/emails');
  assert.equal(sent.init.headers.Authorization, 'Bearer re_x');
  assert.equal(JSON.parse(sent.init.body).to[0], 'me@example.com');
  const warn = console.warn; console.warn = () => {};
  try {
    assert.equal(await sendContactAlert(ROW, env, { fetchImpl: async () => ({ ok: false, status: 422 }) }), 'failed');
    assert.equal(await sendContactAlert(ROW, env, { fetchImpl: async () => { throw new Error('network'); } }), 'failed');
  } finally {
    console.warn = warn;
  }
});

test('migration 010 only adds nullable columns', async () => {
  const sql = (await readFile(new URL('../../supabase/migrations/010_project_share_images.sql', import.meta.url), 'utf8'))
    .split('\n').filter((line) => !line.trim().startsWith('--')).join('\n').toLowerCase();
  assert.ok(!/\bdrop\b/.test(sql));
  assert.ok(!/not null/.test(sql));
  assert.equal((sql.match(/add column if not exists/g) || []).length, 2);
  assert.ok(!/policy|grant|revoke/.test(sql));
});

test('the About page shows its own hero line instead of repeating the tagline', async () => {
  const about = await readFile(new URL('../pages/about-story/index.jsx', import.meta.url), 'utf8');
  assert.ok(about.includes("pick(profile, 'hero_bio', lang)"), 'the About Hero Line field renders on About');
  assert.ok(about.includes("aboutLine || sideSlogan(profile, lang) || jobTitle(profile, lang)"), 'it falls back to the tagline, then the job title');
});

test('the experience label and timeline are both editable in both languages', async () => {
  const profileTab = await readFile(new URL('../pages/admin-dashboard/components/settings-tabs/ProfileSettingsTab.jsx', import.meta.url), 'utf8');
  const careerTab = await readFile(new URL('../pages/admin-dashboard/components/settings-tabs/CareerDataTab.jsx', import.meta.url), 'utf8');
  const hero = await readFile(new URL('../components/style-d/HeroBlock.jsx', import.meta.url), 'utf8');
  const about = await readFile(new URL('../pages/about-story/index.jsx', import.meta.url), 'utf8');
  assert.ok(profileTab.includes('label="Experience Label"') && profileTab.includes('experience_label_ar'), 'the label is editable in English and Arabic');
  assert.ok(careerTab.includes('addTimelineItem') && careerTab.includes('label="Date Range"'), 'earlier entries can be added to the timeline');
  assert.ok(hero.includes('heroFacts(profile, lang'), 'the home hero renders the label from settings');
  assert.ok(about.includes('splitTimeline(settings?.career_data?.timeline, lang)'), 'About renders the timeline from settings');
  assert.ok(!/2 years/.test(hero), 'no years figure is hardcoded in the hero');
});

test('a project demo link can be removed from the editor, and write-ups are bilingual', async () => {
  const details = await readFile(new URL('../pages/project-manager/components/TechnicalDetails.jsx', import.meta.url), 'utf8');
  const manager = await readFile(new URL('../pages/project-manager/index.jsx', import.meta.url), 'utf8');
  const view = await readFile(new URL('../pages/case-study-detail/CaseStudyView.jsx', import.meta.url), 'utf8');
  assert.ok(details.includes('label') && details.includes('Live Demo URL'), 'the demo link is editable');
  assert.ok(manager.includes('demo_url: formData.demoUrl || null'), 'clearing the field removes the stored link');
  assert.ok(view.includes('const demo = safeHref(caseStudy.demoUrl)'), 'no demo link renders when the field is empty');
});

test('project covers and share images come from the stored images and current title', async () => {
  const media = await readFile(new URL('../lib/projectMedia.js', import.meta.url), 'utf8');
  const panel = await readFile(new URL('../pages/project-manager/components/ShareImagePanel.jsx', import.meta.url), 'utf8');
  const assets = await readFile(new URL('../pages/project-manager/components/VisualAssets.jsx', import.meta.url), 'utf8');
  assert.ok(media.includes("firstImageUrl(project?.hero_images) || firstImageUrl(project?.screenshots)"), 'the card and hero use the first stored hero image');
  assert.ok(panel.includes('title: pick(formData.title, formData.title_ar, lang)'), 'a regenerated share image uses the current project title');
  assert.ok(assets.includes('first image is used as cover'), 'replacing the first hero image replaces the cover');
});

test('analytics events fire once with context, never on excluded paths, never with personal data', () => {
  const calls = [];
  const previousWindow = globalThis.window;
  const stub = (pathname) => {
    globalThis.window = { gtag: (...args) => calls.push(args), location: { pathname } };
  };
  try {
    delete globalThis.window;
    assert.equal(trackEvent('generate_lead', { method: 'contact_form' }), false, 'no gtag, no event');
    stub('/admin');
    assert.equal(trackEvent('generate_lead', { method: 'contact_form' }), false, 'admin never tracks');
    stub('/ar/projects');
    assert.equal(trackEvent('generate_lead', { method: 'contact_form', language: 'ar' }), true);
    assert.deepEqual(calls, [['event', 'generate_lead', { method: 'contact_form', language: 'ar' }]]);
    calls.length = 0;
    assert.equal(trackEvent('contact_click', { method: 'email', location: 'contact', note: 'a@b.com' }), true);
    assert.deepEqual(calls[0][2], { method: 'email', location: 'contact' }, 'an email address is dropped from params');
    calls.length = 0;
    assert.equal(trackEvent('contact_click', { method: 'x', phone: '+20 100 123 4567' }), true);
    assert.deepEqual(calls[0][2], { method: 'x' }, 'a phone number is dropped from params');
    assert.equal(fileNameFromUrl('https://cdn.example.com/cv/Moataz-CV.pdf?x=1'), 'Moataz-CV.pdf');
    assert.equal(fileNameFromUrl('not a url'), 'not a url');
    calls.length = 0;
    assert.equal(trackContactRow('whatsapp', { location: 'contact' }), true);
    assert.deepEqual(calls[0], ['event', 'contact_click', { method: 'whatsapp', location: 'contact' }]);
    calls.length = 0;
    assert.equal(trackContactRow('cv', { location: 'contact', language: 'en', href: 'https://cdn.example.com/cv.pdf' }), true);
    assert.deepEqual(calls[0], ['event', 'cv_download', { file_name: 'cv.pdf', language: 'en', location: 'contact' }]);
    assert.equal(trackContactRow('github', { location: 'sidebar' }), true);
    assert.deepEqual(calls[1], ['event', 'social_click', { network: 'github', location: 'sidebar' }]);
    assert.equal(trackContactRow('phone', { location: 'contact' }), true, 'phone rows count as contact_click method phone');
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('contact actions are wired to analytics at every link site', async () => {
  const panel = await readFile(new URL('../components/style-d/ContactPanel.jsx', import.meta.url), 'utf8');
  const section = await readFile(new URL('../components/style-d/ContactSection.jsx', import.meta.url), 'utf8');
  const home = await readFile(new URL('../pages/homepage/index.jsx', import.meta.url), 'utf8');
  const view = await readFile(new URL('../pages/case-study-detail/CaseStudyView.jsx', import.meta.url), 'utf8');
  assert.ok(panel.includes("trackEvent('generate_lead', { method: 'contact_form', language: lang, location: 'contact_form' })"), 'a lead counts only after the server confirms the send');
  assert.ok(panel.indexOf('result.success') < panel.indexOf("trackEvent('generate_lead'"), 'the lead fires after success, not on click');
  assert.ok(section.includes("trackContactRow(row.key, { location: 'contact', language: lang, href: row.href })"), 'contact section rows track');
  assert.ok(home.includes("trackContactRow(link.key, { location: 'sidebar', language: lang, href: link.href })"), 'home sidebar links track');
  assert.ok(view.includes("trackEvent('project_link_click', { project_id: caseStudy.id, link_type: 'repo', language: lang, location: 'case_study' })"), 'repo clicks track');
  assert.ok(view.includes("trackEvent('project_link_click', { project_id: caseStudy.id, link_type: 'demo', language: lang, location: 'case_study' })"), 'demo clicks track');
});

test('/cv redirects to the current CV file and keeps working after a replacement', async () => {
  const supabaseBase = 'https://proj.supabase.co';
  const cvUrl = `${supabaseBase}/storage/v1/object/public/portfolio-assets/cv/1787124711677_CV.pdf`;
  const oldUrl = `${supabaseBase}/storage/v1/object/public/portfolio-assets/old.pdf`;
  const newUrl = `${supabaseBase}/storage/v1/object/public/portfolio-assets/cv/new.pdf`;
  assert.equal(cvTargetFromProfile({ cv_url: cvUrl }, supabaseBase), cvUrl);
  assert.equal(cvTargetFromProfile({ resume_url: oldUrl }, supabaseBase), oldUrl);
  assert.equal(cvTargetFromProfile({ cv_url: 'http://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv.pdf' }, supabaseBase), '', 'plain HTTP is never a target');
  assert.equal(cvTargetFromProfile({ cv_url: 'https://cdn.example.com/cv/1787124711677_CV.pdf' }, supabaseBase), '', 'external host rejected');
  assert.equal(cvTargetFromProfile({ cv_url: 'https://169.254.169.254/storage/v1/object/public/portfolio-assets/cv.pdf' }, supabaseBase), '', 'metadata SSRF host rejected');
  assert.equal(cvTargetFromProfile({ cv_url: `${supabaseBase}/storage/v1/object/public/project-images/cv.pdf` }, supabaseBase), '', 'wrong bucket rejected');
  assert.equal(cvTargetFromProfile({}, supabaseBase), '');
  assert.equal(cvTargetFromProfile(null, supabaseBase), '');

  const previousFetch = globalThis.fetch;
  const previousNetlify = globalThis.Netlify;
  try {
    globalThis.Netlify = { env: { get: (name) => ({ VITE_SUPABASE_URL: supabaseBase, VITE_SUPABASE_ANON_KEY: 'anon' })[name] || '' } };
    globalThis.fetch = async (url) => {
      assert.ok(String(url).includes('/rest/v1/portfolio_settings?select=profile'), 'the function reads the CV URL from settings');
      return { ok: true, json: async () => [{ profile: { cv_url: newUrl } }] };
    };
    const hit = await cvHandler();
    assert.equal(hit.status, 302);
    assert.equal(hit.headers.get('Location'), newUrl);
    assert.equal(hit.headers.get('Cache-Control'), 'no-store');
    globalThis.fetch = async () => ({ ok: true, json: async () => [{ profile: {} }] });
    assert.equal((await cvHandler()).status, 404);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousNetlify === undefined) delete globalThis.Netlify;
    else globalThis.Netlify = previousNetlify;
  }

  const config = await readFile(new URL('../../netlify.toml', import.meta.url), 'utf8');
  assert.ok(config.indexOf('from = "/cv"') < config.indexOf('from = "/*"'), 'the /cv redirect sits above the SPA fallback');
});

test('/cv visits ping GA server-side only when configured, and never block the redirect', async () => {
  const request = new Request('https://moatazz.site/cv', {
    headers: { 'user-agent': 'TestBrowser/1.0', 'accept-language': 'ar-EG' },
  });

  // Payload: stable anonymous client_id, no personal data, cv_link method.
  const payload = cvDownloadPayload(request, new Date('2026-12-12T10:00:00Z'));
  assert.match(payload.client_id, /^\d+\.\d+$/);
  assert.equal(payload.timestamp_micros, Date.parse('2026-12-12T10:00:00Z') * 1000);
  assert.equal(payload.events.length, 1);
  assert.equal(payload.events[0].name, 'cv_download');
  assert.equal(payload.events[0].params.method, 'cv_link');
  assert.equal(payload.events[0].params.debug_mode, undefined, 'no debug_mode: production events count in standard reports');
  assert.equal(payload.events[0].params.engagement_time_msec, 1000, 'engagement clears session thresholds');
  assert.equal(payload.events[0].params.page_location, 'https://moatazz.site/cv');
  assert.equal(payload.events[0].params.page_title, 'CV download');
  // Consent state granted (owner decision #39: no banner, analytics on), or
  // consent-mode filtering can silently drop the event.
  assert.deepEqual(payload.consent, { ad_user_data: 'DENIED', ad_personalization: 'DENIED' });
  // session_id: a string, per the GA docs type, or session attribution (and
  // Realtime surfacing) can silently ignore it.
  assert.equal(typeof payload.events[0].params.session_id, 'string', 'session_id is a string');
  assert.match(payload.events[0].params.session_id, /^\d+$/, 'session_id is epoch-seconds shaped');
  // session_id is the epoch-seconds start of the 30-minute bucket.
  assert.equal(payload.events[0].params.session_id, String(Date.parse('2026-12-12T10:00:00Z') / 1000));
  assert.equal(
    cvDownloadPayload(request, new Date('2026-12-12T10:29:59Z')).events[0].params.session_id,
    payload.events[0].params.session_id,
    'same 30-minute bucket, same session_id',
  );
  assert.notEqual(
    cvDownloadPayload(request, new Date('2026-12-12T10:30:00Z')).events[0].params.session_id,
    payload.events[0].params.session_id,
    'next bucket, new session_id',
  );
  assert.equal(cvDownloadPayload(request, new Date('2026-12-13T10:00:00Z')).client_id, payload.client_id, 'identity is stable across days, no daily rotation');
  assert.ok(!JSON.stringify(payload).includes('TestBrowser'), 'no raw user-agent in the payload');

  const previousFetch = globalThis.fetch;
  const previousNetlify = globalThis.Netlify;
  try {
    // Env vars missing: ping skipped, redirect untouched.
    globalThis.Netlify = { env: { get: (name) => ({ VITE_SUPABASE_URL: 'https://proj.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' })[name] || '' } };
    assert.equal(await pingCvDownload(request, async () => { throw new Error('must not be called'); }), false, 'no GA env, no ping');

    // Env vars set: one Measurement Protocol POST, redirect still 302.
    globalThis.Netlify = { env: { get: (name) => ({
      VITE_SUPABASE_URL: 'https://proj.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon',
      GA_MEASUREMENT_ID: 'G-TEST123',
      GA_API_SECRET: 'test-secret',
    })[name] || '' } };
    const calls = [];
    const logs = [];
    const previousLog = console.log;
    console.log = (...args) => logs.push(args.join(' '));
    globalThis.fetch = async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).includes('/rest/v1/portfolio_settings')) {
        return { ok: true, json: async () => [{ profile: { cv_url: 'https://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv/new.pdf' } }] };
      }
      return { ok: true, status: 204 };
    };
    const hit = await cvHandler(request);
    console.log = previousLog;
    assert.ok(logs.some((line) => line === 'cv: GA ping status 204'), 'ping outcome is logged with status only');
    assert.ok(!logs.join(' ').includes('mp/collect'), 'the ping URL (and secret) is never logged');
    assert.ok(!logs.join(' ').includes('test-secret'), 'the secret is never logged');
    assert.equal(hit.status, 302);
    const ping = calls.find((call) => call.url.startsWith('https://www.google-analytics.com/mp/collect'));
    assert.ok(ping, 'the /cv visit pings GA');
    assert.ok(ping.url.includes('measurement_id=G-TEST123'), 'measurement id comes from env');
    assert.equal(ping.options.method, 'POST');
    assert.equal(JSON.parse(ping.options.body).events[0].name, 'cv_download');
    assert.equal(JSON.parse(ping.options.body).events[0].params.method, 'cv_link');
    assert.equal(typeof JSON.parse(ping.options.body).events[0].params.session_id, 'string', 'ping carries a string session_id');
    assert.deepEqual(JSON.parse(ping.options.body).consent, { ad_user_data: 'DENIED', ad_personalization: 'DENIED' }, 'ping carries denied ad consent (#147)');
    assert.equal(calls.filter((call) => call.url.includes('mp/collect')).length, 1, 'exactly one GA ping per /cv visit');

    // No CV set: 404 and no ping.
    calls.length = 0;
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return { ok: true, json: async () => [{ profile: {} }] };
    };
    assert.equal((await cvHandler(request)).status, 404);
    assert.ok(!calls.some((url) => url.includes('mp/collect')), 'no ping when there is no CV to download');

    // Ping failure: redirect still happens, failure is logged by error name.
    const errors = [];
    const previousError = console.error;
    console.error = (...args) => errors.push(args.join(' '));
    globalThis.fetch = async (url) => {
      if (String(url).includes('/rest/v1/portfolio_settings')) {
        return { ok: true, json: async () => [{ profile: { cv_url: 'https://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv/new.pdf' } }] };
      }
      throw new Error('GA unreachable');
    };
    assert.equal((await cvHandler(request)).status, 302, 'a failed ping never breaks the redirect');
    console.error = previousError;
    assert.ok(errors.some((line) => line === 'cv: GA ping failed (Error)'), 'ping failure is logged');
  } finally {
    globalThis.fetch = previousFetch;
    if (previousNetlify === undefined) delete globalThis.Netlify;
    else globalThis.Netlify = previousNetlify;
  }
});

test('the link-preview edge function leaves /cv alone so the redirect can fire', async () => {
  const edge = await readFile(new URL('../../netlify/edge-functions/link-preview.mjs', import.meta.url), 'utf8');
  const excluded = edge.match(/excludedPath:\s*\[([\s\S]*?)\]/);
  assert.ok(excluded, 'the edge function declares an excludedPath list');
  assert.ok(excluded[1].includes("'/cv'"), '/cv is excluded, so the redirect reaches the function instead of the SPA fallback');
});

test('netlify.toml sends /cv to the function before the SPA fallback and _redirects is absent', async () => {
  assert.equal(existsSync(new URL('../../public/_redirects', import.meta.url)), false);
  const config = (await readFile(new URL('../../netlify.toml', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const cv = config.indexOf('from = "/cv"');
  const fallback = config.indexOf('from = "/*"');
  assert.ok(cv >= 0, 'netlify.toml sends /cv to the function');
  assert.match(config, /from = "\/cv"\n\s*to = "\/\.netlify\/functions\/cv"\n\s*status = 200/);
  assert.ok(fallback > cv, 'the /cv rule sits above the SPA fallback');
});

test('storage audit keeps files any stored row mentions, by path or file name', async () => {
  const { findUnreferenced } = await import('../../scripts/storage-audit.mjs');
  const files = [
    { bucket: 'project-images', path: 'hero/p1/111-a.jpg', name: '111-a.jpg', size: 100 },
    { bucket: 'project-images', path: 'shots/p1/222-b.jpg', name: '222-b.jpg', size: 100 },
    { bucket: 'project-images', path: 'draft/333-c.jpg', name: '333-c.jpg', size: 100 },
    { bucket: 'portfolio-assets', path: 'cv/444_CV.pdf', name: '444_CV.pdf', size: 100 },
    { bucket: 'portfolio-assets', path: 'cv/555_old.pdf', name: '555_old.pdf', size: 100 },
  ];
  const texts = [
    JSON.stringify({ hero_images: ['https://cdn.example.com/project-images/hero/p1/111-a.jpg'], content_sections: [{ content: 'see 222-b.jpg below' }] }),
    JSON.stringify({ profile: { cv_url: 'https://cdn.example.com/portfolio-assets/cv/444_CV.pdf' } }),
  ];
  assert.deepEqual(findUnreferenced(files, texts).map((f) => f.path), ['draft/333-c.jpg', 'cv/555_old.pdf']);
  assert.deepEqual(findUnreferenced(files, []).map((f) => f.path), ['hero/p1/111-a.jpg', 'shots/p1/222-b.jpg', 'draft/333-c.jpg', 'cv/444_CV.pdf', 'cv/555_old.pdf']);
  assert.deepEqual(findUnreferenced([], texts), []);
});

test('migration 014 fixes the advisor items it can fix, and nothing else', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/014_supabase_hygiene.sql', import.meta.url), 'utf8');
  const code = sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n').toLowerCase();
  assert.ok(code.includes('create index if not exists idx_skills_category_id on public.skills (category_id)'), 'the unindexed foreign key gets an index');
  assert.ok(code.includes('user_id = (select auth.uid())'), 'the admin membership check evaluates auth.uid() once');
  assert.ok(code.includes('drop policy if exists "public can view project images" on storage.objects'), 'anonymous bucket listing is removed');
  assert.ok(code.includes('drop policy if exists "public can view portfolio assets" on storage.objects'), 'the assets bucket too');
  assert.ok(!/\bdrop table\b/.test(code) && !/\bdrop column\b/.test(code), 'no tables or columns are dropped');
  assert.ok(!/\bdelete from\b/.test(code), 'no stored rows are deleted by the migration');
});

test('Arabic 404 head is Arabic, noindex, with Arabic noscript', () => {
  const preview = buildPreview({ pathname: '/ar/nope-xyz' });
  assert.equal(preview.lang, 'ar');
  assert.equal(preview.dir, 'rtl');
  assert.equal(preview.noindex, true);
  const html = `<html lang="en"><head>${HEAD_START}${HEAD_END}</head><body><noscript><p>EN</p></noscript><div id="root"></div></body></html>`;
  const out = injectHead(html, preview);
  assert.match(out, /<html lang="ar" dir="rtl">/);
  assert.match(out, /يحتاج هذا الموقع/);
  assert.doesNotMatch(out, /<noscript><p>EN<\/p>/);
  // Case-variant routes resolve to not-found meta, matching the 404 status.
  assert.equal(buildPreview({ pathname: '/PROJECTS' }).noindex, true);
});

test('theme-init, manifest and llms.txt cover privacy and language', () => {
  const themeInit = readFileSync(new URL('../../public/theme-init.js', import.meta.url), 'utf8');
  assert.match(themeInit, /privacy/);
  const manifest = JSON.parse(readFileSync(new URL('../../public/manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.lang, 'en');
  assert.equal(manifest.dir, 'ltr');
  assert.equal(manifest.id, '/');
  assert.equal(manifest.theme_color, manifest.background_color);
  const llms = readFileSync(new URL('../../public/llms.txt', import.meta.url), 'utf8');
  assert.match(llms, /moatazz\.site\/privacy/);
  assert.match(llms, /moatazz\.site\/ar\/privacy/);
  assert.match(llms, /sitemap\.xml/);
});

test('AUD-040 / AUD-041 / AUD-053 / AUD-054 public chrome, error, contact, toast, i18n, and image guards', async () => {
  const chrome = await readFile(new URL('../components/style-d/PublicChrome.jsx', import.meta.url), 'utf8');
  assert.match(chrome, /<nav className="r" aria-label=/);

  const errorBoundary = await readFile(new URL('../components/ErrorBoundary.jsx', import.meta.url), 'utf8');
  assert.match(errorBoundary, /collectClientError\(/);
  assert.match(errorBoundary, /prevProps\.resetKey !== this\.props\.resetKey/);
  assert.match(errorBoundary, /color: '#141414'/);
  assert.match(errorBoundary, /--acc-text/);
  assert.match(errorBoundary, /lang === 'ar' \? 'خطأ' : 'ERROR'/);

  const loadError = await readFile(new URL('../components/ui/LoadError.jsx', import.meta.url), 'utf8');
  assert.match(loadError, /--acc-text/);
  assert.match(loadError, /lang === 'ar' \? 'خطأ' : 'Error'/);

  const turnstile = await readFile(new URL('../components/TurnstileField.jsx', import.meta.url), 'utf8');
  assert.match(turnstile, /useTheme\(\)/);
  assert.match(turnstile, /theme: widgetTheme/);
  assert.match(turnstile, /className="d-retry"/);
  assert.match(turnstile, /t\('loadError\.retry'\)/);

  const panel = await readFile(new URL('../components/style-d/ContactPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /errors\.captcha && <span className="err" role="alert">/);
  assert.match(panel, /\['name', 'email', 'subject', 'message'\]\.find/);
  assert.match(panel, /if \(open && status === 'sent'\) sentRef\.current\?\.focus\(\)/);
  assert.doesNotMatch(panel, /ref=\{\(el\) => el\?\.focus\(\)\}/);
  assert.match(panel, /openerRef\.current =/);
  assert.match(panel, /closedSessionRef\.current/);
  assert.match(panel, /sessionIdRef\.current === submitSession/);
  assert.match(panel, /formatContactError\(result\.error, lang, t\)/);
  assert.match(panel, /const openPanel = useCallback\(\(\) => setOpen\(true\), \[\]\)/);

  const toast = await readFile(new URL('../components/Toast.jsx', import.meta.url), 'utf8');
  assert.match(toast, /z-\[75\]/);
  assert.match(toast, /useI18n\(\)/);

  const toastCtx = await readFile(new URL('../context/ToastContext.jsx', import.meta.url), 'utf8');
  assert.match(toastCtx, /const nextDuration = duration \?\? toast\.duration \?\? 5000;/);
  assert.match(toastCtx, /clearTimeout\(prior\)/);

  const i18n = await readFile(new URL('../i18n/I18nContext.jsx', import.meta.url), 'utf8');
  assert.match(i18n, /const \{ pathname, search, hash \} = useLocation\(\);/);
  assert.match(i18n, /`\$\{alt\}\$\{search\}\$\{hash\}`/);

  const routes = await readFile(new URL('../Routes.jsx', import.meta.url), 'utf8');
  assert.match(routes, /`\/projects\/\$\{id\}\$\{search\}\$\{hash\}`/);
  assert.match(routes, /matchesRoutePrefix\(pathname, prefix\)/);
  assert.match(routes, /<ErrorBoundary resetKey=\{pathname\}>/);
  assert.match(routes, /<Toast \/>/);

  const about = await readFile(new URL('../pages/about-story/index.jsx', import.meta.url), 'utf8');
  assert.match(about, /String\(pick\(settings\?\.career_data, 'philosophy', lang\) \|\| ''\)\.trim\(\)/);

  const home = await readFile(new URL('../pages/homepage/index.jsx', import.meta.url), 'utf8');
  assert.match(home, /t\('common\.newTab'\)/);
  assert.match(home, /visibleHomeSections\(\{/);

  const appImage = await readFile(new URL('../components/AppImage.jsx', import.meta.url), 'utf8');
  assert.match(appImage, /dataset\.fallbackApplied/);
  assert.match(appImage, /img\.onerror = null;/);
});
