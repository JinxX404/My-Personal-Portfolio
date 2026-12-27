import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { messages } from '../i18n/messages.mjs';
import {
  bidiPieces,
  bidiSegments,
  CANONICAL_ROLE,
  caseStudySectionKind,
  caseStudySectionTitle,
  chapterBlocks,
  contactPayload,
  canonicalPath,
  contactRows,
  defaultStackEdges,
  displayRole,
  filterProjectsByType,
  heroFacts,
  heroLineCap,
  heroLineFontSize,
  homeAbout,
  intersectsViewport,
  isDateRange,
  isListedProject,
  isUuid,
  jobTitle,
  mobileFactLine,
  normalizeTechName,
  orderProjects,
  partitionWork,
  projectDuration,
  projectFilterOptions,
  resolveStack,
  separateBoxes,
  projectTitle,
  activeTocSection,
  arabicCareerGaps,
  arabicProjectGaps,
  htmlStatus,
  shouldServeNotFound,
  tocScrollTop,
  sideLinks,
  sideSlogan,
  splitDisplayName,
  splitTimeline,
  visibleHomeSections,
  yearPieces,
  stackPositions,
  timelineKind,
} from './styleD.mjs';

test('job title casing is the same fallback in both languages', () => {
  assert.equal(displayRole(''), CANONICAL_ROLE);
  assert.equal(displayRole('full-stack .net developer'), CANONICAL_ROLE);
  assert.equal(displayRole('Full Stack .NET Developer'), CANONICAL_ROLE);
  assert.equal(jobTitle({}, 'en'), CANONICAL_ROLE);
  assert.equal(jobTitle({}, 'ar'), CANONICAL_ROLE);
  assert.equal(jobTitle({ title: 'Full-stack .NET developer' }, 'ar'), CANONICAL_ROLE);
  assert.equal(jobTitle({ title: 'Engineer', title_ar: 'مهندس' }, 'ar'), 'مهندس');
  assert.equal(jobTitle({ title: 'Engineer', title_ar: 'مهندس' }, 'en'), 'Engineer');
});

test('stack names use C#, .NET, and SQL Server', () => {
  assert.equal(normalizeTechName('c#'), 'C#');
  assert.equal(normalizeTechName('csharp'), 'C#');
  assert.equal(normalizeTechName('.net'), '.NET');
  assert.equal(normalizeTechName('dotnet'), '.NET');
  assert.equal(normalizeTechName('asp.net core'), 'ASP.NET Core');
  assert.equal(normalizeTechName('sql server'), 'SQL Server');
  assert.equal(normalizeTechName('Entity Framework Core'), 'Entity Framework Core');
});

test('homepage groups: columns, then settings, then featured', () => {
  const projects = [
    { id: 'a', title: 'A', publishing_status: 'published', visibility: 'public', featured: true, created_at: '2026-01-01' },
    { id: 'b', title: 'B', publishing_status: 'published', visibility: 'public', featured: false, created_at: '2026-02-01' },
    { id: 'c', title: 'C', publishing_status: 'draft', visibility: 'public', featured: true },
    { id: 'd', title: 'D', publishing_status: 'published', visibility: 'private', featured: true },
  ];
  assert.equal(isListedProject(projects[2]), false);
  const featured = partitionWork(projects);
  assert.deepEqual(featured.list.map((p) => p.id), ['a']);
  assert.deepEqual(featured.strip.map((p) => p.id), ['b']);

  const fromSettings = partitionWork(projects, { list: ['b'], strip: ['a'] });
  assert.deepEqual(fromSettings.list.map((p) => p.id), ['b']);
  assert.deepEqual(fromSettings.strip.map((p) => p.id), ['a']);

  const fromColumns = partitionWork(projects.map((p) => (
    p.id === 'b' ? { ...p, home_placement: 'list', home_order: 0 } : p
  )));
  assert.deepEqual(fromColumns.list.map((p) => p.id), ['b']);
  assert.ok(fromColumns.strip.some((p) => p.id === 'a'));
});

test('/projects order matches the home page Work order', () => {
  const projects = [
    { id: 'a', title: 'A', publishing_status: 'published', visibility: 'public', featured: true, created_at: '2026-01-01' },
    { id: 'b', title: 'B', publishing_status: 'published', visibility: 'public', featured: false, created_at: '2026-02-01' },
    { id: 'c', title: 'C', publishing_status: 'draft', visibility: 'public', featured: true },
    { id: 'd', title: 'D', publishing_status: 'published', visibility: 'private', featured: true },
  ];
  // Featured first (home list), then the rest (home strip); drafts/private excluded.
  assert.deepEqual(orderProjects(projects).map((p) => p.id), ['a', 'b']);
  // Settings order wins, list before strip, in both cases.
  assert.deepEqual(orderProjects(projects, { list: ['b'], strip: ['a'] }).map((p) => p.id), ['b', 'a']);
  // Column placement wins too, ordered by home_order.
  assert.deepEqual(
    orderProjects(projects.map((p) => (
      p.id === 'b' ? { ...p, home_placement: 'list', home_order: 0 } : p
    ))).map((p) => p.id),
    ['b', 'a']
  );
});

test('the contact panel requires name, email and message, and subject is optional', () => {
  const missing = contactPayload({ name: '', email: 'nope', message: '' });
  assert.equal(missing.ok, false);
  assert.equal(missing.errors.name, 'contact.form.errName');
  assert.equal(missing.errors.email, 'contact.form.errEmailInvalid');
  assert.equal(missing.errors.message, 'contact.form.errMessage');
  const sent = contactPayload(
    { name: 'Ada', email: 'ada@example.com', message: 'Hello there, this is a test.' },
    { subjectFallback: 'Website message' },
  );
  assert.equal(sent.ok, true);
  assert.equal(sent.payload.subject, 'Website message');
  assert.equal(sent.payload.inquiryType, undefined);
  const named = contactPayload({ name: 'Ada', email: 'ada@example.com', subject: 'A project', message: 'Hello there, this is a test.' });
  assert.equal(named.payload.subject, 'A project');
});

test('contact rows omit empty phone and WhatsApp and never invent a number', () => {
  const rows = contactRows(
    { email: 'me@example.com', phone: '', whatsapp: 'not a number', cv_url: 'https://cdn.example.com/cv.pdf' },
    { github: 'https://github.com/example', linkedin: '' },
    { email: 'Email', phone: 'Phone', cv: 'CV (PDF)' },
  );
  assert.deepEqual(rows.map((row) => row.key), ['email', 'cv', 'github']);
  assert.equal(rows.find((row) => row.key === 'cv').href, '/cv');
  assert.ok(rows.every((row) => !String(row.href).includes('1045678210')));

  const withPhone = contactRows(
    { email: 'me@example.com', phone: '+20 10 4567 8210', whatsapp: '+20 10 4567 8210', cv_url: 'https://cdn.example.com/cv.pdf' },
    { linkedin: 'https://linkedin.com/in/example', github: 'https://github.com/example', leetcode: 'https://leetcode.com/u/example/' },
    { email: 'Email', phone: 'Phone', cv: 'CV (PDF)' },
  );
  assert.deepEqual(withPhone.map((row) => row.key), ['email', 'cv', 'linkedin', 'github', 'phone', 'whatsapp']);
  assert.equal(withPhone.find((row) => row.key === 'phone').href, 'tel:+201045678210');
  assert.match(withPhone.find((row) => row.key === 'whatsapp').href, /^https:\/\/wa\.me\/201045678210$/);
  assert.equal(withPhone.find((row) => row.key === 'whatsapp').label, 'WhatsApp');
  const arabic = contactRows(
    { email: 'me@example.com', whatsapp: '+20 10 4567 8210' },
    {},
    { email: 'Email', phone: 'Phone', cv: 'CV' },
    'ar',
  );
  assert.equal(arabic.find((row) => row.key === 'whatsapp').label, 'واتساب');
  // A stale stored LeetCode link never renders in contact or side links.
  const side = sideLinks(
    { email: 'me@example.com' },
    { github: 'https://github.com/example', linkedin: 'https://linkedin.com/in/example', leetcode: 'https://leetcode.com/u/example/' },
    { email: 'Email', cv: 'CV' },
  );
  assert.deepEqual(side.map((row) => row.key), ['github', 'linkedin', 'email']);
});

test('localized project titles and education timeline entries', () => {
  assert.equal(projectTitle({ title: 'Mostashar', title_ar: 'مستشار' }), 'Mostashar'); assert.equal(projectTitle({ title: 'Mostashar', title_ar: 'مستشار' }, 'ar'), 'مستشار');
  assert.equal(timelineKind({ title: 'Professional Web Development Track', company: 'Information Technology Institute (ITI)' }), 'education');
  assert.equal(timelineKind({ kind: 'experience', title: 'ITI' }), 'experience');
  assert.equal(splitDisplayName('Moataz Mohammed').rest, 'Mohammed');
});

test('hero line font size fills the box for a wide or a narrow face', () => {
  const css = readFileSync(new URL('../styles/style-d.css', import.meta.url), 'utf8');
  assert.match(css, /font-size:\s*min\(14\.5cqi,\s*22vh,\s*220px\)/);
  // 6.5em at 80px is 520px, in a 354px clip. The result must fit.
  const wide = heroLineFontSize(80, 80 * 6.5, 354, heroLineCap(354, 844));
  assert.ok(wide * 6.5 <= 354, `wide face overflows: ${wide}`);
  // 4.53em at the conservative 14.5cqi size still grows toward the box.
  const start = 354 * 0.145;
  const narrow = heroLineFontSize(start, start * 4.53, 354, heroLineCap(354, 844));
  assert.ok(narrow > start);
  assert.ok(narrow * 4.53 <= 354);
  assert.equal(heroLineFontSize(40, 80, 400, 50), 50);
  assert.equal(heroLineFontSize(50, 100, 100, 320), 50);
  assert.equal(heroLineFontSize(0, 100, 100), 0);
});

test('one freelance entry shows Experience with the date kept together', () => {
  const items = [
    { kind: 'experience', title: 'Freelance', year: '2024 – 2026', description: 'I build web apps for clients.' },
    { title: 'Professional Web Development Track', company: 'ITI', description: 'Nine months.' },
  ];
  const { experience, education } = splitTimeline(items, 'ar');
  assert.equal(experience.length, 1);
  assert.equal(experience[0].title, 'Freelance');
  assert.equal(experience[0].when, '2024 – 2026');
  assert.equal(education.length, 1);
  const sections = visibleHomeSections(true);
  assert.equal(sections.find((section) => section.id === 'experience').num, '03');
  assert.equal(sections.find((section) => section.id === 'education').num, '04');
  assert.deepEqual(
    bidiSegments(experience[0].when).filter((part) => part.latin).map((part) => part.text),
    ['2024 – 2026'],
  );
});

test('an all-education timeline hides Experience and renumbers the rest', () => {
  const items = [
    { title: 'Professional Web Development Track', company: 'ITI', description: 'Nine months.' },
    { kind: 'education', title: 'Bachelor', company: 'University', description: 'Degree.' },
  ];
  const { experience, education } = splitTimeline(items, 'en');
  assert.equal(experience.length, 0);
  assert.equal(education.length, 2);
  const hidden = visibleHomeSections(false).map((section) => `${section.num} ${section.id}`);
  assert.deepEqual(hidden, ['01 work', '02 services', '03 education', '04 skills', '05 contact']);
  const shown = visibleHomeSections(true).map((section) => section.id);
  assert.ok(shown.includes('experience'));
  assert.equal(visibleHomeSections(true).find((section) => section.id === 'education').num, '04');
});

test('home about keeps the first paragraph and flags a long bio', () => {
  assert.deepEqual(homeAbout(''), { text: '', more: false });
  assert.deepEqual(homeAbout('I build web apps.'), { text: 'I build web apps.', more: false });
  const long = 'I build web apps for clients. '.repeat(8).trim();
  assert.equal(homeAbout(long).more, true);
  assert.equal(homeAbout(long).text, long);
  const split = homeAbout('First paragraph stays.\n\nSecond paragraph is only on the about page.');
  assert.equal(split.text, 'First paragraph stays.');
  assert.equal(split.more, true);
});

test('side slogan reads localized tagline from profile settings', () => {
  assert.equal(sideSlogan({}, 'en'), '');
  assert.equal(sideSlogan({ tagline: '  Build what lasts.  ' }, 'en'), 'Build what lasts.');
  assert.equal(sideSlogan({ tagline: 'Build what lasts.', tagline_ar: 'نبني ما يدوم.' }, 'ar'), 'نبني ما يدوم.');
  assert.equal(sideSlogan({ tagline: 'Build what lasts.', tagline_ar: '' }, 'ar'), 'Build what lasts.');
});

test('hero facts leave out training on desktop and mobile', () => {
  const profile = {
    title: 'Full-Stack .NET Developer',
    title_ar: 'مطوّر',
    experience_label: '3 years',
    location: 'Assiut, Egypt',
    training: 'ITI, 2026',
  };
  const labels = heroFacts(profile, 'en', { role: 'Role', experience: 'Experience', basedIn: 'Based in' });
  assert.deepEqual(labels.map((fact) => fact[0]), ['Role', 'Experience', 'Based in']);
  assert.equal(heroFacts(profile, 'ar', { role: 'الدور', experience: 'الخبرة', basedIn: 'المكان' }).length, 3);
  assert.equal(
    mobileFactLine({ ...profile, experience_detail: '3 years of experience' }, 'en'),
    'Assiut, Egypt · 3 years of experience',
  );
});

test('mobile hero line includes experience when that field is set', () => {
  assert.equal(
    mobileFactLine({ location: 'Assiut, Egypt', experience_detail: '3 years of experience' }, 'en'),
    'Assiut, Egypt · 3 years of experience',
  );
  assert.equal(
    mobileFactLine({ location: 'Assiut, Egypt', experience_label: '3 years of experience' }, 'en'),
    'Assiut, Egypt · 3 years of experience',
  );
  assert.equal(mobileFactLine({ location: 'Assiut, Egypt' }, 'en'), 'Assiut, Egypt');
});

test('Arabic prose keeps Latin terms in their own runs', () => {
  const parts = bidiSegments('أبني الواجهات بـ ASP.NET Core و Angular و SQL Server.');
  const latin = parts.filter((part) => part.latin).map((part) => part.text);
  assert.deepEqual(latin, ['ASP.NET Core', 'Angular', 'SQL Server']);
  assert.ok(parts.some((part) => !part.latin && part.text.includes('أبني')));
});

test('the conjunction و stays a separate token in front of each Latin term', () => {
  const pieces = bidiPieces('أبني الواجهات بـ ASP.NET Core و Angular و SQL Server.');
  const pairs = pieces.filter((part) => part.type === 'pair');
  assert.deepEqual(pairs.map((part) => part.waw), ['و', 'و']);
  assert.deepEqual(pairs.map((part) => part.latin), ['Angular', 'SQL Server']);
  assert.ok(pieces.some((part) => part.type === 'latin' && part.text === 'ASP.NET Core'));
  assert.ok(pieces.every((part) => part.latin !== 'و' && !String(part.latin || '').includes('و')));
  assert.ok(pieces.some((part) => part.type === 'text' && part.text.includes('بـ')));
  const bio = bidiPieces('في ASP.NET Core وEntity Framework Core وSQL Server وAngular، وفي .NET.');
  assert.ok(bio.some((part) => part.type === 'latin' && part.text === '.NET'));
  assert.deepEqual(
    bio.filter((part) => part.type === 'pair').map((part) => part.latin),
    ['Entity Framework Core', 'SQL Server', 'Angular'],
  );
});

test('a date range stays one left-to-right run', () => {
  const parts = bidiSegments('أكملت ITI (Oct. 2025 – Aug. 2026).');
  const latin = parts.filter((part) => part.latin).map((part) => part.text);
  assert.deepEqual(latin, ['ITI (Oct. 2025 – Aug. 2026)']);
  assert.ok(parts.some((part) => !part.latin && part.text.includes('أكملت')));
  assert.equal(parts[parts.length - 1].text, '.');
  assert.equal(isDateRange(latin[0]), true);
});

test('a date range does not swallow the prose after it', () => {
  const text = 'Completed the track (Oct. 2025 – Aug. 2026). Specialized in full-stack web development using .NET.';
  const latin = bidiSegments(text).filter((part) => part.latin).map((part) => part.text);
  assert.ok(latin[0].includes('Oct. 2025 – Aug. 2026'));
  assert.ok(!latin[0].includes('Specialized'));
  assert.ok(latin.some((part) => part.includes('Specialized')));
  assert.equal(isDateRange('Specialized in full-stack web development using .NET'), false);
});

test('existing isolates around a company name stay one و pair', () => {
  const sample = 'منها مواقع شركات و⁦Rainbow Kidz⁩ و⁦Power Saving Systems⁩ و⁦Lamsa Printing⁩.';
  const pairs = bidiPieces(sample).filter((part) => part.type === 'pair').map((part) => part.latin);
  assert.deepEqual(pairs, ['Rainbow Kidz', 'Power Saving Systems', 'Lamsa Printing']);
  assert.ok(bidiPieces(sample).every((part) => !String(part.text || part.latin || '').includes('\u2066')));
});

test('a month stays with its year', () => {
  const parts = yearPieces('أكتوبر 2025 إلى أغسطس 2026');
  assert.deepEqual(parts.filter((part) => part.pair).map((part) => part.text), ['أكتوبر\u00A02025', 'أغسطس\u00A02026']);
});

test('stack lines connect front end, C# and databases', () => {
  const names = ['HTML', 'CSS3', 'JavaScript', 'React', 'ASP.NET MVC', 'ASP.NET API', 'Entity Framework Core', 'LINQ', 'PostgreSQL', 'SQL Server', 'Redis'];
  const nodes = names.map((label) => ({ id: label, label }));
  const edges = defaultStackEdges(nodes);
  const pair = (a, b) => edges.some(([from, to]) => (from === a && to === b) || (from === b && to === a));
  assert.ok(pair('HTML', 'CSS3'));
  assert.ok(pair('ASP.NET MVC', 'ASP.NET API'));
  assert.ok(pair('Entity Framework Core', 'SQL Server'));
  assert.ok(pair('PostgreSQL', 'SQL Server'));
  assert.ok(pair('SQL Server', 'Redis'));
  const custom = defaultStackEdges([
    { id: 'a', label: 'Django', related: ['Redis'] },
    { id: 'b', label: 'Redis' },
  ]);
  assert.ok(custom.some(([from, to]) => (from === 'a' && to === 'b') || (from === 'b' && to === 'a')));
});

test('every live skill is connected on the canvas, no orphans', () => {
  const names = ['HTML', 'Bootstrap', 'AJAX', 'React', 'Angular', 'ASP.NET MVC', 'Entity Framework Core', 'LINQ', 'PostgreSQL', 'Redis', 'Django', 'Docker', 'Git', 'Node.js', 'Design Patterns', 'Tailwind CSS', 'TypeScript', 'JavaScript', 'SQL Server', 'GitHub', 'SOLID Principles', 'ASP.NET Core Web API', 'CSS'];
  const nodes = names.map((label) => ({ id: label, label, group: 'ops' }));
  const edges = defaultStackEdges(nodes);
  const connected = new Set(edges.flat());
  assert.deepEqual(names.filter((name) => !connected.has(name)), []);
  const pair = (a, b) => edges.some(([from, to]) => (from === a && to === b) || (from === b && to === a));
  assert.ok(pair('Git', 'GitHub'));
  assert.ok(pair('ASP.NET Core Web API', 'React'));
  assert.ok(pair('Tailwind CSS', 'Bootstrap') || pair('CSS', 'Tailwind CSS'));
  // Unknown future skill still gets a line via its group.
  const future = defaultStackEdges([...nodes, { id: 'x', label: 'Rust', group: 'ops' }]);
  assert.ok(new Set(future.flat()).has('x'));
});

test('saved stack links win, and an empty map derives them', () => {
  const saved = resolveStack({
    nodes: [{ id: 'a', label: 'React', group: 'fe' }, { id: 'b', label: 'HTML', group: 'fe' }],
    edges: [['a', 'b']],
  }, {});
  assert.deepEqual(saved.edges, [['a', 'b']]);
  const derived = resolveStack(null, {
    fe: { title: 'Frontend', skills: [{ id: 'h', name: 'HTML' }, { id: 'c', name: 'CSS3' }] },
  });
  assert.deepEqual(derived.edges, [['h', 'c']]);
});

test('stack boxes are pushed apart when their labels would overlap', () => {
  const boxes = [
    { id: 'a', x: 40, y: 40, w: 80, h: 28 },
    { id: 'b', x: 50, y: 44, w: 80, h: 28 },
  ];
  const placed = separateBoxes(boxes, 400, 240, 8);
  const [a, b] = placed;
  const overlapX = (a.w + b.w) / 2 + 8 - Math.abs(b.x - a.x);
  const overlapY = (a.h + b.h) / 2 + 8 - Math.abs(b.y - a.y);
  assert.ok(overlapX <= 0.5 || overlapY <= 0.5);
});

test('stack map gives every node its own slot', () => {
  const nodes = Array.from({ length: 9 }, (_, index) => ({ id: `fe${index}`, group: 'fe', label: `Skill ${index}` }));
  nodes.push({ id: 'db', group: 'db', label: 'SQL Server' }, { id: 'be', group: 'be', label: 'ASP.NET Core' });
  const spots = stackPositions(nodes);
  assert.equal(spots.length, nodes.length);
  const keys = spots.map((spot) => `${spot.x.toFixed(3)},${spot.y.toFixed(3)}`);
  assert.equal(new Set(keys).size, keys.length);
  for (let i = 0; i < spots.length; i += 1) {
    for (let j = i + 1; j < spots.length; j += 1) {
      const distance = Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y);
      assert.ok(distance > 0.08, `nodes ${i} and ${j} are ${distance} apart`);
    }
  }
});

test('on-screen reveal targets are not left hidden', () => {
  assert.equal(intersectsViewport({ top: 40, bottom: 120 }, 900), true);
  assert.equal(intersectsViewport({ top: 1000, bottom: 1100 }, 900), false);
  assert.equal(intersectsViewport(null, 900), false);
});

test('unknown and hidden paths are 404s and real pages are not', () => {
  assert.equal(shouldServeNotFound('/missing'), true);
  assert.equal(shouldServeNotFound('/ar/nope'), true);
  assert.equal(shouldServeNotFound('/services'), true);
  assert.equal(shouldServeNotFound('/ar/services'), true);
  assert.equal(shouldServeNotFound('/contact-hub'), true);
  assert.equal(shouldServeNotFound('/ar/contact-hub'), true);
  assert.equal(shouldServeNotFound('/'), false);
  assert.equal(shouldServeNotFound('/ar'), false);
  assert.equal(shouldServeNotFound('/privacy'), false, 'the privacy page is a real page, not a 404');
  assert.equal(shouldServeNotFound('/ar/privacy'), false);
  assert.equal(shouldServeNotFound('/ar/projects/abc'), false);
  assert.equal(shouldServeNotFound('/projects'), false);
  // Asset paths are not pages (#151); missing ones still plain-404 in the
  // edge function when answered with the HTML shell (#128).
  assert.equal(shouldServeNotFound('/assets/app.js'), false);
  assert.equal(shouldServeNotFound('/fonts/nope.woff2'), false);
  assert.equal(shouldServeNotFound('/screenshot-slices/nope.webp'), false);
  assert.equal(shouldServeNotFound('/sitemap.xml'), false);
  assert.equal(shouldServeNotFound('/index.html'), false);
});

test('sticky toc picks the section that has reached the bar and scrolls under it', () => {
  const sections = [
    { id: 'one', top: 80 },
    { id: 'two', top: 40 },
    { id: 'three', top: 400 },
  ];
  assert.equal(activeTocSection(sections, 48), 'two');
  assert.equal(activeTocSection([{ id: 'one', top: 200 }], 48), 'one');
  assert.equal(activeTocSection([], 48), '');
  assert.equal(tocScrollTop(500, 200, 64), 620);
  assert.equal(tocScrollTop(10, 0, 64), 0);
});

test('missing project uuids are 404 and a failed lookup stays 200', () => {
  const id = 'f2827b86-4d58-4c8b-9a39-6991d11dc167';
  assert.equal(htmlStatus({ pathname: `/projects/${id}`, projectExists: false }), 404);
  assert.equal(htmlStatus({ pathname: `/ar/projects/${id}`, projectExists: false }), 404);
  assert.equal(htmlStatus({ pathname: `/projects/${id}`, projectExists: true }), 200);
  assert.equal(htmlStatus({ pathname: `/projects/${id}`, projectExists: null }), 200);
  assert.equal(htmlStatus({ pathname: '/missing', projectExists: null }), 404);
  assert.equal(htmlStatus({ pathname: '/projects', projectExists: null }), 200);
  assert.equal(htmlStatus({ pathname: '/projects/not-a-real-slug', projectExists: false }), 404);
  assert.equal(htmlStatus({ pathname: '/ar/projects/not-a-real-slug', projectExists: false }), 404);
});

test('arabic parity ignores English titles, clients, tech names, and education names', () => {
  assert.deepEqual(arabicProjectGaps({
    title: 'LMS',
    client: 'ITI',
    description: 'A system',
    description_ar: 'نظام',
    technologies: ['React', 'C#'],
    content_sections: [{ title: 'Overview', title_ar: 'نظرة', content: 'Built it', content_ar: 'تم' }],
  }), []);
  assert.deepEqual(arabicProjectGaps({ title: 'LMS', description: 'A system' }), ['description']);
  const gaps = arabicCareerGaps({
    philosophy: 'Build carefully',
    philosophy_ar: 'أبني بعناية',
    timeline: [
      { title: '.NET Track', company: 'DEPI', description: 'Nine months', description_ar: 'تسعة أشهر' },
      { title: 'Developer', company: 'Acme', description: 'Built APIs' },
    ],
  });
  assert.deepEqual(gaps.filter((path) => path.startsWith('timeline[0]')), []);
  assert.ok(gaps.includes('timeline[1].title'));
  assert.ok(gaps.includes('timeline[1].company'));
  assert.ok(gaps.includes('timeline[1].description'));
});

test('isUuid recognizes valid UUIDs and rejects invalid project ids', () => {
  assert.equal(isUuid('f2827b86-4d58-4c8b-9a39-6991d11dc167'), true);
  assert.equal(isUuid('  F2827B86-4D58-4C8B-9A39-6991D11DC167  '), true);
  assert.equal(isUuid('invalid-id'), false);
  assert.equal(isUuid(''), false);
  assert.equal(isUuid(null), false);
});

test('the CSP allows the Cloudflare Web Analytics beacon (issue #145)', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
  const config = readFileSync(join(root, 'netlify.toml'), 'utf8');
  const policy = config.match(/Content-Security-Policy = """([^"]+)"""/)?.[1] || '';
  assert.ok(policy, 'CSP present');
  // Cloudflare Web Analytics beacon (auto-injected) is allowed so it
  // does not produce a CSP console error.
  assert.match(policy, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/);
  assert.match(policy, /connect-src[^;]*https:\/\/cloudflareinsights\.com/);
  // Turnstile is a different Cloudflare service and stays allowed.
  assert.match(policy, /script-src[^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.match(policy, /connect-src[^;]*https:\/\/challenges\.cloudflare\.com/);
  for (const lang of ['en', 'ar']) {
    const privacyText = Object.entries(messages[lang])
      .filter(([key]) => key.startsWith('privacy.'))
      .map(([, value]) => value)
      .join(' ');
    for (const processor of ['Sentry', 'Gemini', 'Turnstile', 'Cloudflare', 'cloudflareinsights', 'Google Analytics', 'GA4', 'Resend', 'Supabase', 'Netlify']) {
      assert.ok(privacyText.includes(processor), `${lang} privacy copy discloses ${processor}`);
    }
  }
});

test('AUD-007 privacy links appear in ContactSection, ContactPanel, and RagChat', () => {
  const section = readFileSync(new URL('../components/style-d/ContactSection.jsx', import.meta.url), 'utf8');
  assert.match(section, /to=\{lp\('\/privacy'\)\}/);
  assert.match(section, /t\('nav\.privacy'\)/);

  const panel = readFileSync(new URL('../components/style-d/ContactPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /to=\{lp\('\/privacy'\)\}/);
  assert.match(panel, /onClick=\{close\}/);
  assert.match(panel, /t\('nav\.privacy'\)/);

  const rag = readFileSync(new URL('../components/style-d/RagChat.jsx', import.meta.url), 'utf8');
  assert.match(rag, /to=\{lp\('\/privacy'\)\}/);
  assert.match(rag, /onClick=\{\(\) => setOpen\(false\)\}/);
  assert.match(rag, /t\('nav\.privacy'\)/);

  const privacyPage = readFileSync(new URL('../pages/privacy/index.jsx', import.meta.url), 'utf8');
  for (const key of ['privacy.errorsHeading', 'privacy.assistantHeading', 'privacy.hostingHeading']) {
    assert.ok(privacyPage.includes(key), `privacy page renders ${key}`);
  }
});

test('HSTS forces HTTPS on subdomains too, without preload', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
  const config = readFileSync(join(root, 'netlify.toml'), 'utf8');
  const hsts = config.match(/Strict-Transport-Security = "([^"]+)"/)?.[1] || '';
  assert.match(hsts, /max-age=31536000/);
  assert.match(hsts, /includeSubDomains/);
  assert.ok(!/preload/i.test(hsts), 'preload is a separate decision and stays out');
});

test('projectDuration formats explicit durations and date spans in English and Arabic', () => {
  assert.equal(projectDuration({ duration: ' 3 months ', start_date: '2026-01-01', end_date: '2026-02-01' }, 'en'), '3 months');
  assert.equal(projectDuration({ duration: ' 3 months ' }, 'ar'), '3 أشهر');
  assert.equal(projectDuration({ duration: '1 year' }, 'ar'), 'سنة واحدة');
  assert.equal(projectDuration({ duration: '2 years' }, 'ar'), 'سنتان');
  assert.equal(projectDuration({ duration: '2 weeks' }, 'ar'), 'أسبوعان');
  assert.equal(projectDuration({ duration: 'Ongoing' }, 'ar'), 'Ongoing');
  assert.equal(projectDuration({ start_date: '2026-07-11', end_date: '2026-07-27' }, 'en'), '2 weeks');
  assert.equal(projectDuration({ start_date: '2026-07-11', end_date: '2026-07-27' }, 'ar'), 'أسبوعان');
  assert.equal(projectDuration({ start_date: '2026-01-01', end_date: '2026-02-01' }, 'en'), '1 month');
  assert.equal(projectDuration({ start_date: '2026-01-01', end_date: '2026-02-01' }, 'ar'), 'شهر واحد');
  assert.equal(projectDuration({ start_date: '2026-07-05', end_date: '2026-08-20' }, 'en'), '2 months');
  assert.equal(projectDuration({ start_date: '2026-07-05', end_date: '2026-08-20' }, 'ar'), 'شهران');
  assert.equal(projectDuration({ start_date: '2026-04-27', end_date: '2026-07-27' }, 'en'), '3 months');
  assert.equal(projectDuration({ start_date: '2026-04-27', end_date: '2026-07-27' }, 'ar'), '3 أشهر');
  assert.equal(projectDuration({ start_date: '2026-07-05' }, 'en'), 'Since Jul 2026');
  assert.equal(projectDuration({}, 'en'), '');
});

test('named case-study sections resolve to fixed translated headings', () => {
  const t = (key) => key;
  assert.equal(caseStudySectionKind({ kind: 'problem' }), 'problem');
  assert.equal(caseStudySectionKind({ kind: 'my_part' }), 'my_part');
  assert.equal(caseStudySectionKind({ kind: 'teamwork' }), null);
  assert.equal(caseStudySectionKind({}), null);
  assert.equal(caseStudySectionTitle({ kind: 'result' }, t), 'd.result');
  assert.equal(caseStudySectionTitle({ kind: 'learned' }, t), 'd.learned');
  assert.equal(caseStudySectionTitle({ title: 'Architecture' }, t), 'Architecture');
});

test('chapterBlocks splits paragraphs and bullet lists cleanly', () => {
  const sample = 'First paragraph.\n\nSecond paragraph.\n- Feature one\n- Feature two\nClosing note.';
  assert.deepEqual(chapterBlocks(sample), [
    { type: 'paragraph', text: 'First paragraph.' },
    { type: 'paragraph', text: 'Second paragraph.' },
    { type: 'list', items: ['Feature one', 'Feature two'] },
    { type: 'paragraph', text: 'Closing note.' },
  ]);
  assert.deepEqual(chapterBlocks(''), []);
});

test('project filters use only the types the listed projects actually have', () => {
  const projects = [
    { id: 'a', title: 'A', project_type: 'Website', publishing_status: 'published', visibility: 'public' },
    { id: 'b', title: 'B', project_type: 'Web Application', publishing_status: 'published', visibility: 'public' },
    { id: 'c', title: 'C', project_type: 'Website', publishing_status: 'published', visibility: 'public' },
    { id: 'd', title: 'D', project_type: '', publishing_status: 'published', visibility: 'public' },
    { id: 'e', title: 'E', project_type: 'Website', publishing_status: 'draft', visibility: 'public' },
    { id: 'f', title: 'F', project_type: 'Website', publishing_status: 'published', visibility: 'private' },
  ];
  assert.deepEqual(projectFilterOptions(projects), [
    { type: 'Web Application', count: 1 },
    { type: 'Website', count: 2 },
  ]);
  assert.deepEqual(filterProjectsByType(projects, 'all').map((p) => p.id), ['a', 'b', 'c', 'd', 'e', 'f']);
  // The helper filters by type only; the gallery passes it the listed projects,
  // so draft/private rows never reach it there.
  assert.deepEqual(filterProjectsByType(projects, 'Website').map((p) => p.id), ['a', 'c', 'e', 'f']);
  assert.deepEqual(filterProjectsByType(projects, 'Desktop Software'), []);
  assert.deepEqual(filterProjectsByType([], 'Website'), []);
  assert.deepEqual(projectFilterOptions([]), []);
});

test('light accent text colour meets WCAG AA on the page background', () => {
  const css = readFileSync(new URL('../styles/style-d.css', import.meta.url), 'utf8');
  const accText = css.match(/--acc-text:\s*(#[0-9A-Fa-f]{6})/)[1];
  const bg = css.match(/--bg:\s*(#[0-9A-Fa-f]{6})/)[1];
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (lum(bg) + 0.05) / (lum(accText) + 0.05);
  assert.ok(ratio >= 4.5, `--acc-text ${accText} on ${bg} is ${ratio.toFixed(2)}:1`);
  assert.doesNotMatch(css, /color:\s*var\(--acc\)/);
});

test('partitionWork sorts null home_order last, not first', () => {
  const mk = (id, home_order, created_at) => ({
    id, home_order, home_placement: 'strip', publishing_status: 'published',
    visibility: 'public', created_at,
  });
  const { strip } = partitionWork([
    mk('order0', 0, '2026-01-01'),
    mk('unordered', null, '2026-12-01'),
    mk('order1', 1, '2026-06-01'),
    mk('also-unordered', undefined, '2026-11-01'),
  ]);
  assert.deepEqual(strip.map((p) => p.id), ['order0', 'order1', 'unordered', 'also-unordered']);
});

test('contactPayload gives specific per-field length errors (DB-aligned)', () => {
  const base = { name: 'Ada', email: 'ada@example.com', message: 'hello there world' };
  assert.equal(contactPayload({ ...base, name: 'A' }).errors.name, 'contact.form.errNameShort');
  assert.equal(contactPayload({ ...base, name: 'x'.repeat(101) }).errors.name, 'contact.form.errNameLong');
  assert.equal(contactPayload({ ...base, email: `${'a'.repeat(245)}@example.com` }).errors.email, 'contact.form.errEmailLong');
  assert.equal(contactPayload({ ...base, subject: 's'.repeat(201) }).errors.subject, 'contact.form.errSubjectLong');
  assert.equal(contactPayload({ ...base, message: 'test' }).errors.message, 'contact.form.errMessageShort');
  assert.equal(contactPayload({ ...base, message: 'm'.repeat(5001) }).errors.message, 'contact.form.errMessageLong');
  assert.equal(contactPayload({ ...base, phone: '1'.repeat(31) }).errors.phone, 'contact.form.errPhoneLong');
  assert.equal(contactPayload({ name: 'Al', email: 'ada@example.com', message: 'm'.repeat(10) }).ok, true);
  assert.equal(contactPayload({ ...base, message: 'm'.repeat(5000) }).ok, true);
  assert.equal(contactPayload({ name: 'x'.repeat(101), email: 'ada@example.com', subject: 's'.repeat(201), message: 'm'.repeat(5001) }).ok, false, 'over-long input is an error, never truncated');
});

test('canonicalPath collapses duplicate-slash and sitemap variants only', () => {
  assert.equal(canonicalPath('//projects'), '/projects');
  assert.equal(canonicalPath('/SITEMAP.XML'), '/sitemap.xml');
  assert.equal(canonicalPath('/sitemap.xml/'), '/sitemap.xml');
  assert.equal(canonicalPath('/ar/sitemap.xml'), '/sitemap.xml');
  assert.equal(canonicalPath('/projects'), null);
  assert.equal(canonicalPath('/'), null);
  assert.equal(canonicalPath('/ar/projects'), null);
});

test('visibleHomeSections accepts object flags and keeps boolean compatibility', () => {
  assert.deepEqual(
    visibleHomeSections({ services: false, experience: false, education: false }).map((s) => `${s.num} ${s.id}`),
    ['01 work', '02 skills', '03 contact'],
  );
  assert.deepEqual(
    visibleHomeSections({ services: true, experience: true, education: false }).map((s) => `${s.num} ${s.id}`),
    ['01 work', '02 services', '03 experience', '04 skills', '05 contact'],
  );
  assert.deepEqual(
    visibleHomeSections(false).map((s) => `${s.num} ${s.id}`),
    ['01 work', '02 services', '03 education', '04 skills', '05 contact'],
  );
});

test('AUD-008 useStyleMotion delegates [data-s], binds dynamic strips/magnets, and cancels scrollFrame', () => {
  const src = readFileSync(new URL('../components/style-d/useStyleMotion.js', import.meta.url), 'utf8');
  assert.match(src, /const boundMagnets = new WeakSet\(\)/);
  assert.match(src, /const boundStrips = new WeakSet\(\)/);
  assert.match(src, /document\.querySelectorAll\('\.d-strip'\)\.forEach\(bindStrip\)/);
  assert.match(src, /document\.addEventListener\('click', onStripStep\)/);
  assert.match(src, /document\.removeEventListener\('click', onStripStep\)/);
  assert.match(src, /cancelAnimationFrame\(scrollFrame\)/);
  assert.doesNotMatch(src, /document\.querySelectorAll\('\.d-site \[data-s\]'\)/);
});

test('AUD-011 / AUD-040 / AUD-041 CSS leading, hoisted tokens, AA contrast, and empty strip guard', () => {
  const indexCss = readFileSync(new URL('../styles/index.css', import.meta.url), 'utf8');
  const starRule = indexCss.match(/\*\s*\{([^}]*)\}/)?.[1] || '';
  assert.doesNotMatch(starRule, /line-height:\s*normal/);

  const css = readFileSync(new URL('../styles/style-d.css', import.meta.url), 'utf8');
  assert.match(css, /\.d-page \.d-body\s*\{/);
  assert.doesNotMatch(css, /\.d-about-page \.d-body\s*\{/);
  assert.match(css, /:root\s*\{[^}]*--bg:\s*#EDEBE5;[^}]*--acc-text:\s*#BE3510;[^}]*--card:\s*#F6F5F1;/s);
  assert.match(css, /html\.dark\s*\{[^}]*--bg:\s*#0F0F0E;[^}]*--acc:\s*#FF6A3D;[^}]*--card:\s*#171716;/s);
  assert.match(css, /\.d-map-node\.on,[\s\S]*?color:\s*#141414;/);
  assert.match(css, /\.d-cta-arrow\s*\{[^}]*color:\s*#141414;/);
  assert.match(css, /\.d-sheet \.go\s*\{[^}]*color:\s*#141414;/);
  assert.match(css, /\.d-more\.d-more-mobile-only\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /\.d-more\.d-more-mobile-only\s*\{\s*display:\s*block;\s*\}/);
});

test('AUD-040 / AUD-041 / AUD-053 WorkBlock, InfoBlocks, and CaseStudyView behavior wiring', () => {
  const work = readFileSync(new URL('../components/style-d/WorkBlock.jsx', import.meta.url), 'utf8');
  assert.match(work, /d-more-mobile-only/);

  const info = readFileSync(new URL('../components/style-d/InfoBlocks.jsx', import.meta.url), 'utf8');
  assert.match(info, /invalidatePublicServices/);
  assert.match(info, /if \(isEmpty\) return null;/);
  assert.match(info, /\{education\.length > 0 && \(/);
  assert.match(info, /className="d-retry" onClick=\{onRetry\}/);

  const view = readFileSync(new URL('../pages/case-study-detail/CaseStudyView.jsx', import.meta.url), 'utf8');
  assert.match(view, /orderProjects\(projects, siteSettings\?\.work_layout\)/);
  assert.match(view, /wasLightboxOpenRef/);
  assert.match(view, /document\.body\.style\.overflow = 'hidden'/);
  assert.match(view, /aria-label=\{openAlt \? `\$\{t\('d\.gallery'\)\}: \$\{openAlt\}` : t\('d\.gallery'\)\}/);
  assert.match(view, /<BidiText text=\{caseStudy\.subtitle\} \/>/);
  assert.match(view, /<BidiText text=\{value\} \/>/);
  assert.match(view, /projectTitle\(caseStudy, lang\)/);
});

test('configured contact email and extra profiles reach both public link lists', () => {
  const social = {
    email: 'mailto:public@example.org', upwork: 'https://upwork.com/example',
    bad: 'javascript:void(0)', coding: 'https://www.leetcode.com/example',
  };
  for (const list of [contactRows, sideLinks]) {
    const rows = list({ email: 'fallback@example.org' }, social, { email: 'Email' });
    assert.equal(rows.length, 2);
    assert.equal(rows.find((row) => row.key === 'email').href, 'mailto:public@example.org');
    assert.equal(rows.find((row) => row.key === 'social:upwork').href, social.upwork);
  }
});
