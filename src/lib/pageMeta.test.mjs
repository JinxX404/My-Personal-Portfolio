import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { messages } from '../i18n/messages.mjs';
import {
  alternateUrls,
  canonicalUrl,
  clipMetaDescription,
  defaultShareImage,
  formatPageTitle,
  isAnalyticsExcludedPath,
  matchesRoutePrefix,
  personJsonLd,
  projectJsonLd,
  resolveRouteMeta,
} from './pageMeta.js';

test('default share image is Style D JPEG, Arabic version for /ar', () => {
  assert.equal(defaultShareImage('en'), '/og-image.jpg');
  assert.equal(defaultShareImage('ar'), '/og-image-ar.jpg');
  assert.equal(defaultShareImage(''), '/og-image.jpg');
});

test('home, projects and about descriptions are specific, 120 to 160 characters, no dashes', () => {
  const checks = [
    ['en', 'meta.home.description', ['ASP.NET Core', 'Entity Framework Core', 'SQL Server', 'Angular', 'Assiut']],
    ['en', 'meta.projects.description', ['ASP.NET Core', 'Entity Framework Core', 'SQL Server', 'Angular', 'Assiut']],
    ['en', 'meta.about.description', ['ASP.NET Core', 'Entity Framework Core', 'SQL Server', 'Angular', 'Assiut']],
    ['ar', 'meta.home.description', ['ASP.NET Core', 'Entity Framework Core', 'SQL Server', 'Angular', 'أسيوط']],
    ['ar', 'meta.projects.description', ['ASP.NET Core', 'Entity Framework Core', 'SQL Server', 'Angular', 'أسيوط']],
    ['ar', 'meta.about.description', ['ASP.NET Core', 'Entity Framework Core', 'SQL Server', 'Angular', 'أسيوط']],
  ];
  for (const [lang, key, markers] of checks) {
    const text = messages[lang][key];
    assert.ok(text.length >= 120 && text.length <= 160, `${lang} ${key} is ${text.length} characters`);
    assert.ok(!/[-–—]/.test(text), `${lang} ${key} has no dashes`);
    for (const marker of markers) assert.ok(text.includes(marker), `${lang} ${key} names ${marker}`);
  }
  // The settings defaults are the live fallback for the home page, so they
  // must carry the same text (the stored Supabase row still needs updating
  // in the dashboard; see the README note in the #41 commit).
  const defaults = readFileSync(new URL('../context/PortfolioSettingsContext.jsx', import.meta.url), 'utf8');
  assert.ok(defaults.includes(messages.en['meta.home.description']), 'the English home default matches');
  assert.ok(defaults.includes('meta_description_ar'), 'there is an Arabic home default');
});

test('canonical URL stays in the page language', () => {
  assert.equal(canonicalUrl('/'), 'https://moatazz.site/');
  assert.equal(canonicalUrl('/ar'), 'https://moatazz.site/ar');
  assert.equal(canonicalUrl('/ar/'), 'https://moatazz.site/ar');
  assert.equal(canonicalUrl('/ar/projects/42'), 'https://moatazz.site/ar/projects/42');
  assert.equal(canonicalUrl('/portfolio-gallery'), 'https://moatazz.site/projects');
  assert.equal(canonicalUrl('/case-study-detail/9?x=1'), 'https://moatazz.site/projects/9');
});

test('hreflang alternates for bilingual pages only', () => {
  assert.deepEqual(alternateUrls('/ar/about-story'), [
    { hrefLang: 'en', href: 'https://moatazz.site/about-story' },
    { hrefLang: 'ar', href: 'https://moatazz.site/ar/about-story' },
    { hrefLang: 'x-default', href: 'https://moatazz.site/about-story' },
  ]);
  assert.equal(alternateUrls('/')[1].href, 'https://moatazz.site/ar');
  assert.deepEqual(alternateUrls('/login'), []);
  assert.deepEqual(alternateUrls('/admin-dashboard'), []);
});

test('route meta resolves in both languages; unknown /ar paths are 404s', () => {
  assert.equal(resolveRouteMeta('/ar/about-story').page, 'meta.about.page');
  assert.equal(resolveRouteMeta('/ar').isHome, true);
  assert.equal(resolveRouteMeta('/privacy').page, 'meta.privacy.page');
  assert.equal(resolveRouteMeta('/ar/privacy').description, 'meta.privacy.description');
  assert.equal(resolveRouteMeta('/ar/login').noindex, true);
  assert.equal(resolveRouteMeta('/ar/login').page, 'meta.notFound.page');
  assert.equal(resolveRouteMeta('/login').page, 'meta.login.page');
  assert.equal(resolveRouteMeta('/services').page, 'meta.notFound.page');
  assert.equal(resolveRouteMeta('/ar/services').page, 'meta.notFound.page');
  assert.equal(resolveRouteMeta('/contact-hub').page, 'meta.notFound.page');
  assert.equal(resolveRouteMeta('/ar/contact-hub').page, 'meta.notFound.page');
  assert.equal(resolveRouteMeta('/services').noindex, true);
  assert.equal(resolveRouteMeta('/ar/contact-hub').noindex, true);
  assert.equal(resolveRouteMeta('/services-manager').noindex, true);
});

test('analytics stays off login and admin, including /ar', () => {
  assert.equal(isAnalyticsExcludedPath('/login'), true);
  assert.equal(isAnalyticsExcludedPath('/login/'), true);
  assert.equal(isAnalyticsExcludedPath('/admin'), true);
  assert.equal(isAnalyticsExcludedPath('/admin/'), true);
  assert.equal(isAnalyticsExcludedPath('/admin/projects/new'), true);
  assert.equal(isAnalyticsExcludedPath('/ar/login'), true);
  assert.equal(isAnalyticsExcludedPath('/ar/admin'), true);
  assert.equal(isAnalyticsExcludedPath('/ar/admin/settings'), true);
  assert.equal(isAnalyticsExcludedPath('/'), false);
  assert.equal(isAnalyticsExcludedPath('/ar'), false);
  assert.equal(isAnalyticsExcludedPath('/projects/abc'), false);
  assert.equal(isAnalyticsExcludedPath('/ar/about-story'), false);
  assert.equal(isAnalyticsExcludedPath('/forgot-password'), true);
  assert.equal(isAnalyticsExcludedPath('/reset-password'), true);
  assert.equal(resolveRouteMeta('/reset-password').noindex, true);
  assert.equal(isAnalyticsExcludedPath('/forgot-password/'), true);
  assert.equal(isAnalyticsExcludedPath('/ar/forgot-password'), true);
  assert.equal(isAnalyticsExcludedPath('/admin-dashboard'), true);
  assert.equal(isAnalyticsExcludedPath('/admin-dashboard/'), true);
  assert.equal(isAnalyticsExcludedPath('/projects-manager'), true);
  assert.equal(isAnalyticsExcludedPath('/project-manager'), true);
  assert.equal(isAnalyticsExcludedPath('/project-manager?id=abc'), true);
  assert.equal(isAnalyticsExcludedPath('/project-manager/edit'), true);
  assert.equal(isAnalyticsExcludedPath('/messages-manager'), true);
  assert.equal(isAnalyticsExcludedPath('/skills-manager'), true);
  assert.equal(isAnalyticsExcludedPath('/services-manager'), true);
  assert.equal(isAnalyticsExcludedPath('/settings-manager'), true);
  assert.equal(isAnalyticsExcludedPath('/ar/admin-dashboard'), true);
});

test('page title', () => {
  assert.equal(formatPageTitle(null, { full_name: 'A', title: 'B' }), 'A | B');
  assert.equal(formatPageTitle('X', null, { name: 'N', role: 'R' }), 'X | N');
  assert.equal(formatPageTitle(null, { full_name: 'Moataz Mohammed', title: 'Full Stack Developer' }), 'Moataz Mohammed Mohammed | Full-Stack .NET Developer');
});

test('person json-ld uses the profile role and the short intro, not the tagline', () => {
  const data = personJsonLd({
    full_name: 'Moataz Mohammed',
    title: 'Full Stack Developer',
    tagline: "Let's Build What You Imagine",
    intro: 'I build web applications with ASP.NET Core.',
    hero_bio: 'Short intro.',
    bio: 'A much longer biography that should not be the description.',
  }, {});
  const person = data['@graph'][0];
  assert.equal(person.jobTitle, 'Full-Stack .NET Developer');
  assert.equal(person.description, 'Short intro.');
});

test('person json-ld omits optional facts when the CMS has no values', () => {
  const data = personJsonLd({ full_name: 'Test Person' }, {});
  const person = data['@graph'][0];
  assert.equal(person.name, 'Test Person');
  assert.equal('alternateName' in person, false);
  assert.equal('jobTitle' in person, false);
  assert.equal('knowsAbout' in person, false);
  assert.equal('alumniOf' in person, false);
  assert.equal('homeLocation' in person, false);
  const withSocials = personJsonLd({ full_name: 'Moataz Mohammed' }, {
    github: 'https://github.com/JinxX404',
    leetcode: 'https://leetcode.com/u/JinxX404/',
    coding: 'https://www.leetcode.com/u/JinxX404/',
  })['@graph'][0];
  // Short stored name expands to the triple name; short/full AR forms stay alternate.
  assert.equal(withSocials.name, 'Moataz Mohammed Mohammed');
  assert.deepEqual(withSocials.alternateName, ['Moataz Mohammed', 'معتز محمد محمد', 'معتز محمد']);
  assert.deepEqual(withSocials.sameAs, ['https://github.com/JinxX404']);
});

test('project json-ld inlines the author and adds image, dates, keywords, breadcrumbs', () => {
  const data = projectJsonLd({
    name: 'Shop One',
    description: 'A shop',
    url: 'https://moatazz.site/projects/p-1',
    image: 'https://cdn.example.com/share.png',
    dateCreated: '2026-01-10T00:00:00Z',
    dateModified: '2026-11-20T00:00:00Z',
    keywords: 'React, .NET',
    authorName: 'Moataz Mohammed',
    repositoryUrl: 'https://github.com/example/shop',
    inLanguage: 'en',
    homeLabel: 'Home',
    workLabel: 'Work',
  });
  const [work, crumbs] = data['@graph'];
  assert.equal(work['@type'], 'SoftwareSourceCode');
  assert.equal(work.codeRepository, 'https://github.com/example/shop');
  // No unresolved @id reference: the author is inline on the page.
  assert.deepEqual(work.author, { '@type': 'Person', name: 'Moataz Mohammed Mohammed', alternateName: ['Moataz Mohammed', 'معتز محمد محمد'], url: 'https://moatazz.site/' });
  assert.ok(!JSON.stringify(data).includes('#person'), 'no dangling Person reference');
  assert.equal(work.image, 'https://cdn.example.com/share.png');
  assert.equal(work.dateCreated, '2026-01-10T00:00:00Z');
  assert.equal(work.dateModified, '2026-11-20T00:00:00Z');
  assert.equal(work.keywords, 'React, .NET');
  assert.equal(crumbs['@type'], 'BreadcrumbList');
  assert.deepEqual(crumbs.itemListElement.map((item) => [item.position, item.name, item.item]), [
    [1, 'Home', 'https://moatazz.site/'],
    [2, 'Work', 'https://moatazz.site/projects'],
    [3, 'Shop One', 'https://moatazz.site/projects/p-1'],
  ]);
  // Without a repo it is a CreativeWork, and empty fields are left out.
  const plain = projectJsonLd({ name: 'X', url: 'https://moatazz.site/projects/x' });
  assert.equal(plain['@graph'][0]['@type'], 'CreativeWork');
  assert.equal('image' in plain['@graph'][0], false);
  assert.equal('keywords' in plain['@graph'][0], false);
  assert.equal('dateCreated' in plain['@graph'][0], false);
});

test('trailing-slash pages resolve to the real page meta, not not-found (#127)', () => {
  for (const [slashed, plain] of [
    ['/projects/', '/projects'],
    ['/ar/projects/', '/ar/projects'],
    ['/privacy/', '/privacy'],
    ['/ar/privacy/', '/ar/privacy'],
    ['/homepage/', '/homepage'],
    ['/about-story/', '/about-story'],
    ['/ar/about-story/', '/ar/about-story'],
    ['/login/', '/login'],
    ['/forgot-password/', '/forgot-password'],
    ['/admin/', '/admin'],
  ]) {
    assert.deepEqual(resolveRouteMeta(slashed), resolveRouteMeta(plain), slashed);
    assert.notEqual(resolveRouteMeta(slashed).page, 'meta.notFound.page', slashed);
  }
  assert.equal(resolveRouteMeta('/projects/').noindex, undefined);
  assert.equal(resolveRouteMeta('/ar/privacy/').page, 'meta.privacy.page');
});

test('junk prefixes do not inherit a real page meta (#127)', () => {
  for (const junk of ['/portfolio-galleryXYZ', '/about-storyXYZ', '/loginXYZ', '/adminXYZ', '/projectsXYZ', '/privacyXYZ']) {
    assert.equal(resolveRouteMeta(junk).page, 'meta.notFound.page', junk);
    assert.equal(resolveRouteMeta(junk).noindex, true, junk);
  }
  // Real sub-paths still match.
  assert.equal(resolveRouteMeta('/admin/projects').page, 'meta.admin.page');
  assert.equal(resolveRouteMeta('/projects/abc').page, 'meta.project.page');
});

test('/index.html is home meta with root canonical; case-study uppercase uuid lowercases', () => {
  assert.equal(resolveRouteMeta('/index.html').isHome, true);
  assert.equal(resolveRouteMeta('/index.html').noindex, undefined);
  assert.equal(canonicalUrl('/index.html'), 'https://moatazz.site/');
  const id = 'B15D7E3B-A77B-4E2B-9A1B-1234567890AB';
  assert.equal(canonicalUrl(`/case-study-detail/${id}`), `https://moatazz.site/projects/${id.toLowerCase()}`);
});

test('matchesRoutePrefix stops at segment boundaries', () => {
  assert.equal(matchesRoutePrefix('/admin', '/admin'), true);
  assert.equal(matchesRoutePrefix('/admin/projects', '/admin'), true);
  assert.equal(matchesRoutePrefix('/admin-foo', '/admin'), false);
  assert.equal(matchesRoutePrefix('/login2', '/login'), false);
});

test('clipMetaDescription keeps short text and clips long text at word boundary', () => {
  assert.equal(clipMetaDescription('Short description.'), 'Short description.');
  const clipped = clipMetaDescription('word '.repeat(60));
  assert.ok(clipped.length <= 160, String(clipped.length));
  assert.ok(clipped.endsWith('…'));
});

test('personJsonLd localizes Arabic fields and reads dynamic alumniOf and knowsAbout', () => {
  const data = personJsonLd(
    {
      full_name: 'Moataz Mohammed',
      full_name_ar: 'معتز محمد',
      title: 'Full-Stack .NET Developer',
      title_ar: 'مطور ويب متكامل',
      location: 'Assiut, Egypt',
      location_ar: 'أسيوط، مصر',
      intro: 'English intro',
      intro_ar: 'مقدمة عربية',
    },
    {},
    {
      lang: 'ar',
      skills: [{ label: 'csharp' }, { label: 'sql server' }],
      careerData: {
        timeline: [
          { kind: 'education', title: 'Track', company: 'Custom Institute' },
          { kind: 'experience', title: 'Dev', company: 'Ignore Corp' },
        ],
      },
    },
  );
  const [person, site] = data['@graph'];
  assert.equal(person.name, 'معتز محمد محمد', 'short Arabic name expands to the triple name');
  assert.equal(person.url, 'https://moatazz.site/ar');
  assert.equal(person.jobTitle, 'مطور ويب متكامل');
  assert.deepEqual(person.homeLocation, { '@type': 'Place', name: 'أسيوط، مصر' });
  assert.equal(person.description, 'مقدمة عربية');
  assert.ok(person.alternateName.includes('Moataz Mohammed'));
  assert.ok(person.alternateName.includes('معتز محمد'));
  assert.deepEqual(person.knowsAbout, ['C#', 'SQL Server']);
  assert.deepEqual(person.alumniOf, [{ '@type': 'EducationalOrganization', name: 'Custom Institute' }]);
  assert.equal(site.url, 'https://moatazz.site/ar');
  assert.equal(site.inLanguage, 'ar');
});

test('projectJsonLd includes optional datePublished when provided', () => {
  const data = projectJsonLd({
    name: 'Demo',
    url: 'https://moatazz.site/projects/d',
    datePublished: '2026-02-01T00:00:00Z',
  });
  assert.equal(data['@graph'][0].datePublished, '2026-02-01T00:00:00Z');
  const without = projectJsonLd({ name: 'Demo', url: 'https://moatazz.site/projects/d' });
  assert.equal('datePublished' in without['@graph'][0], false);
});

test('home preview uses configured keywords, localized location and active skills', async () => {
  const { buildPreview, renderHeadTags } = await import('./linkPreview.mjs');
  const preview = buildPreview({
    pathname: '/ar',
    settings: {
      profile: { full_name: 'Owner', location: 'English', location_ar: 'Localized' },
      site_settings: { site_keywords: 'Data & design' },
    },
    skills: [{ name: 'Postgres' }],
  });
  const tags = renderHeadTags(preview);
  assert.match(tags, /name="keywords" content="Data &amp; design"/);
  assert.match(tags, /Localized/);
  assert.match(tags, /Postgres/);
});
