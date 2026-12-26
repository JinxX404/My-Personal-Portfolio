// Pure helpers for the style D public site. No React, so node tests can import them.
import { CAREER_SPEC, missingArabic, pick, PROJECT_SPEC, translateTerm } from '../i18n/content.mjs';
import { detectPlatform } from './socialPlatforms.mjs';
import { safeHref } from './safeUrl.js';
import { whatsappUrl } from './whatsapp.mjs';

export const CANONICAL_ROLE = 'Full-Stack .NET Developer';

const ARABIC_LETTERS = /[\u0600-\u06FF]/;

/** One role string. Variants of "full-stack .NET developer" collapse to the canonical casing. */
export function displayRole(value, fallback = CANONICAL_ROLE) {
  const raw = typeof value === 'string' ? value.replace(/\u200e/g, '').trim() : '';
  if (!raw) return fallback;
  if (/^full[\s-]*stack(?:\s+\.?\s*net)?(?:\s+developer)?$/i.test(raw)) return CANONICAL_ROLE;
  return normalizeTechName(raw);
}

/** The job title for a language. Arabic uses title_ar when it is filled in, otherwise the English title. */
export function jobTitle(profile, lang) {
  const english = displayRole(profile?.title, CANONICAL_ROLE);
  if (lang !== 'ar') return english;
  const arabic = typeof profile?.title_ar === 'string' ? profile.title_ar.trim() : '';
  return arabic ? displayRole(arabic, english) : english;
}

/** Known stack names, so "c#", ".net" and "sql server" render as C#, .NET and SQL Server. */
export function normalizeTechName(value) {
  if (typeof value !== 'string') return '';
  let text = value.trim();
  if (!text) return '';
  text = text.replace(/\basp\.?\s*net(\s+core)?\b/gi, (_, core) => (core ? 'ASP.NET Core' : 'ASP.NET'));
  text = text.replace(/\bentity\s+framework(\s+core)?\b/gi, (_, core) => (core ? 'Entity Framework Core' : 'Entity Framework'));
  text = text.replace(/\bsql\s*servers?\b|\bsqlserver\b/gi, 'SQL Server');
  text = text.replace(/\bdotnet\b/gi, '.NET');
  text = text.replace(/\bc\s*#(?!\w)|\bcsharp\b/gi, 'C#');
  text = text.replace(/(^|[^A-Za-z.])\.?\s*net\b/gi, (_, pre) => `${pre}.NET`);
  return text;
}

/** Largest font-size the hero fit may use. The line box is reserved at this size. */
export const HERO_LINE_CAP = { ratio: 0.32, vh: 0.26, max: 320 };

export function heroLineCap(containerWidth, viewportHeight) {
  const width = Number(containerWidth);
  const height = Number(viewportHeight);
  const fromWidth = width > 0 ? width * HERO_LINE_CAP.ratio : Infinity;
  const fromHeight = height > 0 ? height * HERO_LINE_CAP.vh : Infinity;
  const cap = Math.min(fromWidth, fromHeight, HERO_LINE_CAP.max);
  return Number.isFinite(cap) ? cap : 0;
}

/**
 * Font size that makes one nowrap line fill its box without overflowing.
 * scrollWidth and clientWidth are the same box (padding included), so the
 * ratio stays valid when padding is in em. A half pixel is left inside the clip.
 */
export function heroLineFontSize(fontSize, scrollWidth, clientWidth, cap = 0) {
  const size = Number(fontSize);
  const scroll = Number(scrollWidth);
  const box = Number(clientWidth);
  if (!(size > 0) || !(scroll > 0) || !(box > 0)) return size > 0 ? size : 0;
  if (Math.abs(scroll - box) <= 0.5) return cap > 0 ? Math.min(size, cap) : size;
  const next = size * Math.max(0, box - 0.5) / scroll;
  const limited = cap > 0 ? Math.min(next, cap) : next;
  return Math.round(limited * 100) / 100;
}

export function splitDisplayName(fullName, fallback = 'Moataz Mohammed') {
  const name = (typeof fullName === 'string' && fullName.trim()) || fallback;
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: parts[0] || fallback, rest: '' };
  return { first: parts[0], rest: parts.slice(1).join(' ') };
}

/** English names are revealed letter by letter. Arabic words stay whole so the letters keep joining. */
export function nameGlyphs(word, startIndex = 0) {
  if (!word) return [];
  if (ARABIC_LETTERS.test(word)) return [{ ch: word, i: startIndex }];
  return [...word].map((ch, index) => ({ ch, i: startIndex + index }));
}

export function sideIntro(profile, lang) {
  return String(pick(profile, 'intro', lang) || pick(profile, 'bio', lang) || '').trim();
}

export function sideSlogan(profile, lang) {
  return String(pick(profile, 'tagline', lang) || '').trim();
}

export function heroBio(profile, lang) {
  return String(pick(profile, 'hero_bio', lang) || pick(profile, 'intro', lang) || pick(profile, 'bio', lang) || '').trim();
}

export function experienceLabel(profile, lang) {
  return String(pick(profile, 'experience_label', lang) || '').trim();
}

export function experienceDetail(profile, lang) {
  return String(pick(profile, 'experience_detail', lang) || pick(profile, 'experience_label', lang) || '').trim();
}

export function locationLabel(profile, lang) {
  return String(pick(profile, 'location', lang) || '').trim();
}

/**
 * Home shows a short about. A second paragraph, or a paragraph longer than
 * about three lines, is clamped and links to the about page.
 */
export function homeAbout(text) {
  const value = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!value) return { text: '', more: false };
  const first = value.split(/\n\s*\n/).map((part) => part.trim()).find(Boolean) || value;
  return { text: first, more: first !== value || first.length > 140 };
}

/** Desktop hero facts. Training is not one of them. */
export function heroFacts(profile, lang, labels) {
  return [
    [labels.role, jobTitle(profile, lang), true],
    [labels.experience, experienceLabel(profile, lang), false],
    [labels.basedIn, locationLabel(profile, lang), false],
  ].filter(([, value]) => value);
}

/** "Assiut, Egypt · 2 years of experience" for the mobile hero. Either half can be missing. */
export function mobileFactLine(profile, lang) {
  const place = locationLabel(profile, lang);
  const detail = experienceDetail(profile, lang);
  return [place, detail].filter(Boolean).join(' · ');
}

const EDUCATION_HINT = /university|institute|\biti\b|\bdepi\b|bachelor|degree|\btrack\b|جامعة|معهد|بكالوريوس/i;

export function timelineKind(item) {
  if (item?.kind === 'education' || item?.kind === 'experience') return item.kind;
  const blob = `${item?.title || ''} ${item?.company || ''}`;
  return EDUCATION_HINT.test(blob) ? 'education' : 'experience';
}

/** Timeline rows split into experience and education. Empty title and body are dropped. */
export function splitTimeline(items, lang = 'en') {
  const experience = [];
  const education = [];
  (Array.isArray(items) ? items : []).forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;
    const kind = timelineKind(raw);
    const when = String(pick(raw, 'year', lang) || '').trim();
    const body = String(pick(raw, 'description', lang) || '').trim();
    const row = {
      key: raw.id || index,
      when,
      title: kind === 'education' ? String(raw.title || '').trim() : String(pick(raw, 'title', lang) || '').trim(),
      org: kind === 'education' ? String(raw.company || '').trim() : String(pick(raw, 'company', lang) || '').trim(),
      body,
      english: kind === 'education',
    };
    if (!row.title && !row.body) return;
    (kind === 'education' ? education : experience).push(row);
  });
  return { experience, education };
}

const HOME_SECTION_DEFS = [
  ['work', 'd.work'],
  ['services', 'd.services'],
  ['experience', 'd.experience'],
  ['education', 'd.education'],
  ['skills', 'd.skills'],
  ['contact', 'nav.contact'],
];

/** Section nav with empty optional sections omitted and numbers closed up. */
export function visibleHomeSections(options = {}) {
  const flags = typeof options === 'boolean'
    ? { services: true, experience: options, education: true }
    : {
        services: options?.services ?? true,
        experience: Boolean(options?.experience),
        education: options?.education ?? true,
      };
  return HOME_SECTION_DEFS
    .filter(([id]) => {
      if (id === 'services') return Boolean(flags.services);
      if (id === 'experience') return Boolean(flags.experience);
      if (id === 'education') return Boolean(flags.education);
      return true;
    })
    .map(([id, key], index) => ({ id, key, num: String(index + 1).padStart(2, '0') }));
}

export function isListedProject(project) {
  return Boolean(project)
    && project.visibility !== 'private'
    && (project.publishing_status === 'published' || project.publishing_status === 'in_progress');
}

function homeOrder(project) {
  // null/'' means "no explicit order" and sorts last — Number(null) is 0,
  // which used to jump unordered projects to the front.
  if (project?.home_order === null || project?.home_order === undefined || project?.home_order === '') {
    return Number.POSITIVE_INFINITY;
  }
  const value = Number(project.home_order);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

function byHomeOrder(a, b) {
  const orderA = homeOrder(a);
  const orderB = homeOrder(b);
  if (orderA !== orderB) return orderA - orderB;
  return String(b.published_at || b.created_at || '').localeCompare(String(a.published_at || a.created_at || ''));
}

/**
 * Numbered list vs filmstrip.
 * 1. Explicit home_placement values on the project rows.
 * 2. site settings work_layout id lists.
 * 3. featured projects in the list, everyone else in the strip. If nobody is featured, the six newest are the list.
 */
export function partitionWork(projects, workLayout) {
  const published = (Array.isArray(projects) ? projects : []).filter(isListedProject);
  const placed = published.some((project) => project.home_placement === 'list' || project.home_placement === 'strip');
  if (placed) {
    return {
      list: published.filter((project) => project.home_placement === 'list').sort(byHomeOrder),
      strip: published.filter((project) => project.home_placement !== 'list').sort(byHomeOrder),
    };
  }

  const listIds = Array.isArray(workLayout?.list) ? workLayout.list.map(String) : [];
  const stripIds = Array.isArray(workLayout?.strip) ? workLayout.strip.map(String) : [];
  if (listIds.length || stripIds.length) {
    const byId = new Map(published.map((project) => [String(project.id), project]));
    const used = new Set();
    const take = (ids) => ids.map((id) => byId.get(String(id))).filter((project) => {
      if (!project || used.has(project.id)) return false;
      used.add(project.id);
      return true;
    });
    const list = take(listIds);
    const strip = take(stripIds);
    const rest = published.filter((project) => !used.has(project.id));
    return { list, strip: [...strip, ...rest] };
  }

  const featured = published.filter((project) => project.featured);
  const list = (featured.length ? featured : published.slice(0, 6)).slice();
  const ids = new Set(list.map((project) => project.id));
  return { list, strip: published.filter((project) => !ids.has(project.id)) };
}

/**
 * The order the home page shows projects in: the Work list first, then the
 * strip, each in its own order. /projects uses the same order so the
 * strongest projects come first everywhere.
 */
export function orderProjects(projects, workLayout) {
  const { list, strip } = partitionWork(projects, workLayout);
  return [...list, ...strip];
}

export function projectYear(project) {
  const raw = project?.end_date || project?.start_date || project?.published_at || '';
  const match = String(raw).match(/\d{4}/);
  return match ? match[0] : '';
}

function parseIsoDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return utc;
}

function formatUnit(count, unit, lang) {
  if (lang === 'ar') {
    const ar = {
      day: ['يوم واحد', 'يومان', 'أيام', 'يومًا'],
      week: ['أسبوع واحد', 'أسبوعان', 'أسابيع', 'أسبوعًا'],
      month: ['شهر واحد', 'شهران', 'أشهر', 'شهرًا'],
      year: ['سنة واحدة', 'سنتان', 'سنوات', 'سنة'],
    }[unit];
    if (count === 1) return ar[0];
    if (count === 2) return ar[1];
    if (count >= 3 && count <= 10) return `${count} ${ar[2]}`;
    return `${count} ${ar[3]}`;
  }
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

const EXPLICIT_DURATION_RE = /^(\d+)\s+(day|days|week|weeks|month|months|year|years)$/i;

/** Human-readable project duration, preferring an explicit duration or formatting start_date to end_date. */
export function projectDuration(project, lang = 'en') {
  const explicit = typeof project?.duration === 'string' ? project.duration.trim() : '';
  if (explicit) {
    if (lang === 'ar') {
      const match = EXPLICIT_DURATION_RE.exec(explicit);
      if (match) return formatUnit(Number(match[1]), match[2].toLowerCase().replace(/s$/, ''), 'ar');
    }
    return explicit;
  }
  const start = parseIsoDay(project?.start_date);
  const end = parseIsoDay(project?.end_date);
  if (start !== null && end !== null && end >= start) {
    const days = Math.round((end - start) / 86400000);
    if (days < 7) return formatUnit(Math.max(1, days), 'day', lang);
    if (days < 28) return formatUnit(Math.max(1, Math.round(days / 7)), 'week', lang);
    const months = days < 45 ? 1 : Math.round(days / 30.4375);
    return formatUnit(months, 'month', lang);
  }
  if (start !== null && end !== null && end < start) return '';
  if (start !== null) {
    const label = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(start));
    return lang === 'ar' ? `منذ ${label}` : `Since ${label}`;
  }
  return '';
}

/** Project title in the page language (#148): title_ar when filled on
 * /ar, English otherwise (proper names stay English until translated). */
export function projectTitle(project, lang = 'en') {
  return String(pick(project, 'title', lang) || '').trim();
}

const BULLET_LINE = /^\s*[-•]\s+(.*)$/;

// Named case-study sections (issue #48): Problem, My part, Result, Learned.
// A content section carries one as its `kind`; the heading is fixed and
// translated on the public page, so the editor never stores a title for it
// and the section renders only when its body is filled in.
export const CASE_STUDY_SECTION_KINDS = ['problem', 'my_part', 'result', 'learned'];
export const CASE_STUDY_SECTION_LABELS = {
  problem: 'd.problem',
  my_part: 'd.myPart',
  result: 'd.result',
  learned: 'd.learned',
};
export function caseStudySectionKind(section) {
  return CASE_STUDY_SECTION_KINDS.includes(section?.kind) ? section.kind : null;
}
export function caseStudySectionTitle(section, t) {
  const kind = caseStudySectionKind(section);
  return kind ? t(CASE_STUDY_SECTION_LABELS[kind]) : String(section?.title || '').trim();
}

/** Split chapter prose into paragraphs and bullet lists so newline-separated bullets do not collapse. */
export function chapterBlocks(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let current = null;

  const flush = () => {
    if (!current) return;
    if (current.type === 'list' && current.items.length) blocks.push(current);
    if (current.type === 'paragraph') {
      const value = current.lines.join('\n').trim();
      if (value) blocks.push({ type: 'paragraph', text: value });
    }
    current = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    const bullet = BULLET_LINE.exec(rawLine);
    if (bullet) {
      if (current?.type !== 'list') {
        flush();
        current = { type: 'list', items: [] };
      }
      if (bullet[1].trim()) current.items.push(bullet[1].trim());
      continue;
    }
    if (current?.type !== 'paragraph') {
      flush();
      current = { type: 'paragraph', lines: [] };
    }
    current.lines.push(trimmed);
  }
  flush();
  return blocks;
}

export function projectKindLabel(project, lang) {
  const type = String(project?.project_type || '').trim();
  if (!type) return '';
  return String(translateTerm(type, lang) || '').trim();
}

export function projectMetaLine(project, lang) {
  return [projectKindLabel(project, lang), projectYear(project)].filter(Boolean).join(' · ');
}

/** Project types, in the admin form order (BasicInformation.jsx). */
export const PROJECT_TYPE_ORDER = [
  'Web Application',
  'Website',
  'Mobile App',
  'Desktop Software',
  'API Development',
  'UI/UX Design',
  'E-commerce',
  'Other',
];

export const PROJECT_FILTER_ALL = 'all';

/**
 * Filter options for /projects: the project types actually present among the
 * listed projects, in admin order, each with its count. A type nobody uses
 * never becomes a button, and a project without a type only shows under All.
 */
export function projectFilterOptions(projects) {
  const listed = (Array.isArray(projects) ? projects : []).filter(isListedProject);
  const counts = new Map();
  for (const project of listed) {
    const type = String(project?.project_type || '').trim();
    if (!type) continue;
    counts.set(type, (counts.get(type) || 0) + 1);
  }
  const known = PROJECT_TYPE_ORDER.filter((type) => counts.has(type));
  const unknown = [...counts.keys()].filter((type) => !PROJECT_TYPE_ORDER.includes(type));
  return [...known, ...unknown].map((type) => ({ type, count: counts.get(type) }));
}

/** Listed projects of one type; 'all' (or anything blank) returns them all. */
export function filterProjectsByType(projects, type) {
  const list = Array.isArray(projects) ? projects : [];
  const wanted = String(type || '').trim();
  if (!wanted || wanted === PROJECT_FILTER_ALL) return list.slice();
  return list.filter((project) => String(project?.project_type || '').trim() === wanted);
}

function phoneLink(raw) {
  if (typeof raw !== 'string') return null;
  const display = raw.trim();
  const compact = display.replace(/[^\d+]/g, '');
  const digits = compact.replace(/\D/g, '');
  if (digits.length < 8) return null;
  return { href: `tel:${compact}`, display };
}

const RESERVED_SOCIAL_KEYS = new Set(['github', 'linkedin', 'email', 'leetcode']);

function extraSocialRows(social, lang = 'en') {
  return Object.entries(social || {})
    .filter(([key, value]) => !RESERVED_SOCIAL_KEYS.has(String(key).toLowerCase())
      && typeof value === 'string' && value.trim())
    .map(([key, value]) => {
      const href = safeHref(value);
      if (!href || /(^|[/.])leetcode\.com([/:?#]|$)/i.test(href)) return null;
      const platform = detectPlatform(value, key, lang);
      const fallbackLabel = String(key)
        .replace(/[_-]+/g, ' ')
        .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
      return {
        key: `social:${key}`,
        label: platform.key === 'website' ? (fallbackLabel || platform.label) : platform.label,
        href,
      };
    })
    .filter(Boolean);
}

function emailAddress(profile, social) {
  const fromValue = (value) => {
    const email = String(value || '').trim().replace(/^mailto:/i, '').trim();
    return email.includes('@') ? email : '';
  };
  return fromValue(social?.email) || fromValue(profile?.email);
}

/**
 * Contact rows in the approved order. A row is omitted when its value is empty.
 * The number is whatever the admin saved. Nothing here is a real phone number.
 */
export function contactRows(profile, social, labels, lang = 'en') {
  const rows = [];
  const email = emailAddress(profile, social);
  if (email) {
    rows.push({ key: 'email', label: labels.email, href: `mailto:${email}` });
  }
  // Link the stable /cv address, not the raw storage URL: /cv serves the
  // clean Moataz_Mohammed_CV.pdf filename and counts the download.
  const cv = safeHref(profile?.cv_url || profile?.resume_url);
  if (cv) rows.push({ key: 'cv', label: labels.cv, href: '/cv' });
  const linkedin = safeHref(social?.linkedin);
  if (linkedin) rows.push({ key: 'linkedin', label: 'LinkedIn', href: linkedin });
  const github = safeHref(social?.github);
  if (github) rows.push({ key: 'github', label: 'GitHub', href: github });
  rows.push(...extraSocialRows(social, lang));
  const phone = phoneLink(profile?.phone);
  if (phone) rows.push({ key: 'phone', label: labels.phone, href: phone.href, value: phone.display });
  const whatsapp = whatsappUrl(profile?.whatsapp || '');
  if (whatsapp) {
    const shown = phoneLink(profile.whatsapp);
    rows.push({ key: 'whatsapp', label: lang === 'ar' ? 'واتساب' : 'WhatsApp', href: whatsapp, value: shown?.display || String(profile.whatsapp).trim() });
  }
  return rows;
}

/** Side column links: social profiles, email, CV. Same hide-when-empty rule. */
export function sideLinks(profile, social, labels, lang = 'en') {
  const rows = [];
  const github = safeHref(social?.github);
  if (github) rows.push({ key: 'github', label: 'GitHub', href: github });
  const linkedin = safeHref(social?.linkedin);
  if (linkedin) rows.push({ key: 'linkedin', label: 'LinkedIn', href: linkedin });
  rows.push(...extraSocialRows(social, lang));
  const email = emailAddress(profile, social);
  if (email) rows.push({ key: 'email', label: labels.email, href: `mailto:${email}` });
  const cv = safeHref(profile?.cv_url || profile?.resume_url);
  if (cv) rows.push({ key: 'cv', label: labels.cv, href: '/cv' });
  return rows;
}

const GROUP_OF = [
  [/front|ui|client|react|web(?!.*api)/i, 'fe'],
  [/back|server|api|dotnet|\.net/i, 'be'],
  [/data|sql|database/i, 'db'],
];

export function groupForCategory(category) {
  const blob = `${category?.key || ''} ${category?.title || ''}`;
  const found = GROUP_OF.find(([pattern]) => pattern.test(blob));
  return found ? found[1] : 'ops';
}

/**
 * Stack map nodes. A saved map wins. Links come from the saved edges, or from each skill's related list and the known families.
 */
export function resolveStack(stackMap, categories) {
  const saved = Array.isArray(stackMap?.nodes) ? stackMap.nodes : [];
  if (saved.length) {
    const nodes = saved.map((node, index) => ({
      id: String(node?.id || `n${index}`),
      label: normalizeTechName(node?.label || ''),
      group: ['fe', 'be', 'db', 'ops'].includes(node?.group) ? node.group : 'ops',
      related: Array.isArray(node?.related) ? node.related : [],
    })).filter((node) => node.label);
    const ids = new Set(nodes.map((node) => node.id));
    const savedEdges = (Array.isArray(stackMap?.edges) ? stackMap.edges : [])
      .map((edge) => (Array.isArray(edge) ? [String(edge[0]), String(edge[1])] : null))
      .filter((edge) => edge && ids.has(edge[0]) && ids.has(edge[1]) && edge[0] !== edge[1]);
    return {
      nodes,
      // Saved lines are kept, then known-family lines fill any gaps so no
      // node is left unconnected on the canvas.
      edges: defaultStackEdges(nodes, savedEdges),
      caption: String(stackMap?.caption || '').trim(),
      captionAr: String(stackMap?.caption_ar || '').trim(),
    };
  }

  const nodes = [];
  for (const category of Object.values(categories || {})) {
    const group = groupForCategory(category);
    const skills = [...(category?.skills || [])].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
    for (const skill of skills) {
      const label = normalizeTechName(skill?.name || '');
      if (!label) continue;
      nodes.push({
        id: String(skill.id || label),
        label,
        group,
        related: Array.isArray(skill.related) ? skill.related : [],
      });
    }
  }
  return {
    nodes,
    edges: defaultStackEdges(nodes),
    caption: String(stackMap?.caption || '').trim(),
    captionAr: String(stackMap?.caption_ar || '').trim(),
  };
}

const STACK_ORDERS = [
  ['html', 'css', 'css3', 'javascript', 'typescript', 'react', 'angular', 'tailwind css', 'tailwindcss', 'tailwind', 'bootstrap', 'ajax'],
  ['asp.net mvc', 'asp.net core web api', 'asp.net api', 'asp.net core', 'entity framework core', 'linq', 'design patterns', 'solid principles'],
  ['postgresql', 'postgres', 'sql server', 'redis'],
  ['node.js', 'django'],
  ['git', 'github', 'docker'],
];

const STACK_BRIDGES = [
  ['entity framework core', 'sql server'],
  ['entity framework core', 'postgresql'],
  ['asp.net core web api', 'react'],
  ['asp.net core web api', 'angular'],
  ['asp.net api', 'react'],
  ['asp.net api', 'angular'],
  ['javascript', 'ajax'],
  ['javascript', 'node.js'],
  ['typescript', 'angular'],
  ['css', 'tailwind css'],
  ['css', 'bootstrap'],
  ['django', 'postgresql'],
  ['node.js', 'react'],
  ['docker', 'asp.net core web api'],
  ['docker', 'postgresql'],
  ['github', 'docker'],
  ['solid principles', 'design patterns'],
  ['design patterns', 'asp.net mvc'],
  ['linq', 'entity framework core'],
  ['redis', 'asp.net core web api'],
];

function stackKey(label) {
  return normalizeTechName(String(label || '')).toLowerCase();
}

/** Lines between related tools. A node can name its own `related` labels. Otherwise the known families are linked in order. */
export function defaultStackEdges(nodes, presetEdges = []) {
  const list = Array.isArray(nodes) ? nodes : [];
  const byKey = new Map();
  list.forEach((node) => {
    const key = stackKey(node.label);
    if (key && !byKey.has(key)) byKey.set(key, node.id);
  });
  const idFor = (value) => {
    const key = stackKey(value);
    if (byKey.has(key)) return byKey.get(key);
    return list.find((node) => node.id === value)?.id || null;
  };
  const edges = [];
  const seen = new Set();
  const add = (from, to) => {
    if (!from || !to || from === to) return;
    const key = from < to ? `${from}|${to}` : `${to}|${from}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push([from, to]);
  };
  (Array.isArray(presetEdges) ? presetEdges : []).forEach((edge) => {
    if (Array.isArray(edge)) add(edge[0], edge[1]);
  });
  list.forEach((node) => {
    (Array.isArray(node.related) ? node.related : []).forEach((other) => add(node.id, idFor(other)));
  });
  const linkOrder = (order) => {
    const ids = order.map((key) => byKey.get(key)).filter(Boolean);
    for (let index = 0; index < ids.length - 1; index += 1) add(ids[index], ids[index + 1]);
  };
  STACK_ORDERS.forEach(linkOrder);
  STACK_BRIDGES.forEach(([from, to]) => add(byKey.get(from), byKey.get(to)));
  // Guarantee: no orphan nodes, whatever skills exist now or later. Any
  // still-unconnected node links to the next node in its group (or the
  // first other node), so every box on the canvas has a clear line.
  const connected = new Set(edges.flat());
  list.forEach((node) => {
    if (connected.has(node.id) || list.length < 2) return;
    const partner = list.find((other) => other.id !== node.id && other.group === node.group)
      || list.find((other) => other.id !== node.id);
    add(node.id, partner?.id);
    connected.add(node.id);
    if (partner) connected.add(partner.id);
  });
  return edges;
}

/** Push box centers apart so the rectangles do not sit on each other. */
export function separateBoxes(boxes, width, height, gap = 8) {
  const list = (Array.isArray(boxes) ? boxes : []).map((box) => ({ ...box }));
  const pad = 6;
  for (let pass = 0; pass < 80; pass += 1) {
    let moved = false;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        const overlapX = (a.w + b.w) / 2 + gap - Math.abs(b.x - a.x);
        const overlapY = (a.h + b.h) / 2 + gap - Math.abs(b.y - a.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        moved = true;
        if (overlapX < overlapY) {
          const push = overlapX / 2 + 0.25;
          const sign = b.x === a.x ? (i % 2 ? 1 : -1) : Math.sign(b.x - a.x);
          a.x -= sign * push;
          b.x += sign * push;
        } else {
          const push = overlapY / 2 + 0.25;
          const sign = b.y === a.y ? 1 : Math.sign(b.y - a.y);
          a.y -= sign * push;
          b.y += sign * push;
        }
      }
    }
    list.forEach((box) => {
      const minX = pad + box.w / 2;
      const maxX = Math.max(minX, width - pad - box.w / 2);
      const minY = pad + box.h / 2;
      const maxY = Math.max(minY, height - pad - box.h / 2);
      const x = Math.min(Math.max(box.x, minX), maxX);
      const y = Math.min(Math.max(box.y, minY), maxY);
      if (x !== box.x || y !== box.y) moved = true;
      box.x = x;
      box.y = y;
    });
    if (!moved) break;
  }
  return list;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Fields for the header contact panel. Subject is optional and falls back to a plain line. */
export function contactPayload(fields, { subjectFallback = 'Website message', captchaRequired = false } = {}) {
  const name = String(fields?.name || '').trim();
  const email = String(fields?.email || '').trim();
  const message = String(fields?.message || '').trim();
  const subject = String(fields?.subject || '').trim() || subjectFallback;
  const errors = {};
  // Limits mirror the server + DB checks exactly, with a specific
  // translated reason per field (never a generic send failure).
  if (!name) errors.name = 'contact.form.errName';
  else if (name.length < 2) errors.name = 'contact.form.errNameShort';
  else if (name.length > 100) errors.name = 'contact.form.errNameLong';
  if (!email) errors.email = 'contact.form.errEmail';
  else if (email.length > 254) errors.email = 'contact.form.errEmailLong';
  else if (!EMAIL_RE.test(email)) errors.email = 'contact.form.errEmailInvalid';
  if (subject.length > 200) errors.subject = 'contact.form.errSubjectLong';
  if (!message) errors.message = 'contact.form.errMessage';
  else if (message.length < 10) errors.message = 'contact.form.errMessageShort';
  else if (message.length > 5000) errors.message = 'contact.form.errMessageLong';
  const phone = String(fields?.phone || '').trim();
  if (phone.length > 30) errors.phone = 'contact.form.errPhoneLong';
  if (captchaRequired && !String(fields?.turnstileToken || '').trim()) errors.captcha = 'contact.form.errCaptcha';
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    payload: {
      name,
      email,
      subject,
      message,
      ...(phone ? { phone } : {}),
      turnstileToken: String(fields?.turnstileToken || '').trim(),
    },
  };
}

export function stackCaption(stack, lang, fallback) {
  if (lang === 'ar' && stack?.captionAr) return stack.captionAr;
  return stack?.caption || fallback;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return UUID_RE.test(String(value ?? '').trim());
}

/** Paths that are real pages. Everything else can answer 404 on Netlify. */
const APP_ROUTES = [
  /^\/$/,
  /^\/index\.html$/,
  /^\/ar\/?$/,
  /^\/projects\/?$/,
  /^\/ar\/projects\/?$/,
  /^\/projects\/[^/]+\/?$/,
  /^\/ar\/projects\/[^/]+\/?$/,
  /^\/about-story\/?$/,
  /^\/ar\/about-story\/?$/,
  /^\/privacy\/?$/,
  /^\/ar\/privacy\/?$/,
  /^\/login\/?$/,
  /^\/forgot-password\/?$/,
  /^\/reset-password\/?$/,
  /^\/homepage\/?$/,
  /^\/portfolio-gallery\/?$/,
  /^\/case-study-detail\/[^/]+\/?$/,
  /^\/admin\/?$/,
  /^\/admin\/(?:projects(?:\/(?:new|[^/]+))?|messages|skills|services|settings|analytics)\/?$/,
  /^\/(?:admin-dashboard|project-manager|skills-manager|projects-manager|settings-manager|messages-manager|services-manager)\/?$/,
];

const STATIC_EXTENSIONS = new Set(['js','mjs','css','map','json','xml','txt','png','jpg','jpeg','gif','svg','webp','avif','ico','woff','woff2','ttf','otf','pdf','mp4','webm','mp3','wav','html','htm','webmanifest']);
export function isStaticAssetPath(pathname = '/') {
  const path = String(pathname).split('?')[0];
  if (path.startsWith('/assets/') || path.startsWith('/screenshot-slices/') || path.startsWith('/image-variants/') || path.startsWith('/fonts/') || path.startsWith('/.netlify/')) return true;
  // Only known asset extensions at known roots; dotted junk (/foo.json,
  // /.env, /cv.txt) is a 404, not an indexable shell (#151). Real root
  // files (robots.txt, sitemap.xml, favicon.svg, manifest.json...) pass.
  const match = /^\/[^/]+\.([a-z0-9]{1,12})$/i.exec(path);
  return Boolean(match && STATIC_EXTENSIONS.has(match[1].toLowerCase())
    && ['robots.txt','sitemap.xml','favicon.svg','favicon.ico','favicon-32.png','apple-touch-icon.png','icon-192.png','icon-512.png','manifest.json','manifest-ar.json','icon-maskable-512.png','llms.txt','theme-init.js','error-init.js','image-variants.json','screenshot-slices.json','fonts-deferred.css','og-image.jpg','og-image-ar.jpg','index.html'].includes(path.slice(1).toLowerCase()));
}

export function isAppRoute(pathname = '/') {
  const path = String(pathname).split('?')[0] || '/';
  return APP_ROUTES.some((pattern) => pattern.test(path));
}

/**
 * True when the path is not a real page, so an HTML answer for it is the
 * SPA shell standing in for something missing and must be a 404 (#128).
 * That includes asset paths: a missing /assets/*.js used to return the
 * shell as 200 text/html with a 1-year immutable cache header. Real
 * files are safe -- the edge function only rewrites HTML responses, and
 * a real asset answers with its own content type.
 */
export function shouldServeNotFound(pathname = '/') {
  // /.netlify/* is never a page: an unknown function name must answer 404,
  // not the SPA shell (#144). Real functions answer non-HTML (redirect,
  // JSON, text), which the edge function passes through untouched.
  if (String(pathname).split('?')[0].startsWith('/.netlify/')) return true;
  // Real static files / asset prefixes are not pages (#151); the edge
  // function still plain-404s them when the answer is the HTML shell (#128).
  return !isAppRoute(pathname) && !isStaticAssetPath(pathname);
}

/**
 * Status for an HTML document.
 * `projectExists`: true = a public project row, false = confirmed missing,
 * null = not a project URL or the lookup failed (do not force 404).
 */
function projectSlug(pathname = '/') {
  const path = String(pathname).split('?')[0].replace(/\/+$/, '') || '/';
  const match = path.match(/^\/(?:(?:ar\/)?projects|case-study-detail)\/([^/]+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** Canonical duplicate -> 301 target, or null. Netlify/Cloudflare
 * normalize some of these before _redirects matching, so the edge
 * function enforces them: collapsed slashes, sitemap case/trailing
 * variants. Query strings are preserved by the caller. */
export function canonicalPath(pathname = '/') {
  const path = String(pathname).split('?')[0] || '/';
  let target = path.replace(/\/{2,}/g, '/');
  if (/^\/(?:ar\/)?sitemap\.xml\/?$/i.test(target)) target = '/sitemap.xml';
  return target === path ? null : target;
}

export function htmlStatus({ pathname = '/', projectExists = null } = {}) {
  const slug = projectSlug(pathname);
  if (slug && !isUuid(slug)) return 404;
  if (projectExists === false) return 404;
  return shouldServeNotFound(pathname) ? 404 : 200;
}

/** Space between the sticky section bar and the chapter title it scrolls to. */
export const TOC_GAP = 16;

/** Section id whose top has reached the sticky bar. `sections` are { id, top }. */
export function activeTocSection(sections, barHeight = 0, slack = TOC_GAP) {
  const list = Array.isArray(sections) ? sections.filter((section) => section && section.id) : [];
  let current = list[0]?.id || '';
  for (const section of list) {
    if (typeof section.top === 'number' && section.top <= barHeight + slack) current = section.id;
  }
  return current;
}

/** Document scroll position that places a section just under the sticky bar, with breathing room. */
export function tocScrollTop(sectionTop, scrollY, barHeight = 0, gap = TOC_GAP) {
  return Math.max(0, Number(sectionTop) + Number(scrollY) - (Number(barHeight) || 0) - (Number(gap) || 0));
}

const ENGLISH_PROJECT_FIELDS = new Set(['title', 'client', 'problem', 'solution', 'results']);

/** Arabic gaps for a project. Titles, client names, and tech names stay English. */
export function arabicProjectGaps(project) {
  const spec = {
    fields: (PROJECT_SPEC.fields || []).filter((field) => !ENGLISH_PROJECT_FIELDS.has(field)),
    lists: { content_sections: PROJECT_SPEC.lists?.content_sections || ['title', 'content'] },
  };
  return missingArabic(project, spec);
}

/** Arabic gaps for career data. Education names (ITI, degrees, universities) stay English. */
export function arabicCareerGaps(career) {
  const missing = missingArabic(career, CAREER_SPEC);
  const items = Array.isArray(career?.timeline) ? career.timeline : [];
  return missing.filter((path) => {
    const match = /^timeline\[(\d+)\]\.(title|company)$/.exec(path);
    if (!match) return true;
    return timelineKind(items[Number(match[1])]) !== 'education';
  });
}

const LATIN_CHAR = /[A-Za-z0-9]/;
const WORD_MARK = /[+/#&_]/;
const RANGE_DASH = /[-–—]/;
const BIDI_ISOLATE = /[\u2066\u2067\u2068\u2069\u200e\u200f]/g;

/** Drop directional isolates so a later pass can re-isolate each Latin run once. */
function stripIsolates(text) {
  return text.replace(BIDI_ISOLATE, '');
}

function isDatePrefix(text) {
  return /(?:[A-Za-z]{3,9}\.?\s+)?\d{4}\s*$/.test(text);
}

function dateSuffixLength(value, index) {
  const match = value.slice(index).match(/^\s*(?:[A-Za-z]{3,9}\.?\s+)?\d{4}/);
  return match ? match[0].length : 0;
}

function completedRange(text) {
  return /(?:[A-Za-z]{3,9}\.?\s+)?\d{4}\s*[–—-]\s*(?:[A-Za-z]{3,9}\.?\s+)?\d{4}\s*\)?\s*$/.test(text);
}

/** A short run that is itself a date range, safe to keep on one line. */
export function isDateRange(text) {
  const value = String(text || '').trim();
  return value.length <= 48 && /(?:[A-Za-z]{3,9}\.?\s+)?\d{4}\s*[–—-]\s*(?:[A-Za-z]{3,9}\.?\s+)?\d{4}/.test(value);
}

/** Month and year stay on one line: "أكتوبر 2025" does not leave the year behind. */
export function yearPieces(text) {
  const value = String(text || '');
  const parts = [];
  const pattern = /(\S+)\s+(\d{4})/g;
  let last = 0;
  for (const match of value.matchAll(pattern)) {
    if (match.index > last) parts.push({ text: value.slice(last, match.index), pair: false });
    parts.push({ text: `${match[1]}\u00A0${match[2]}`, pair: true });
    last = match.index + match[0].length;
  }
  if (!parts.length) return [{ text: value, pair: false }];
  if (last < value.length) parts.push({ text: value.slice(last), pair: false });
  return parts;
}

/** True when more Latin (a word, .NET, or a date after a dash) still follows. */
function latinAhead(value, index) {
  let i = index;
  while (i < value.length && /[\s(]/.test(value[i])) i += 1;
  if (RANGE_DASH.test(value[i] || '') && latinAhead(value, i + 1)) return true;
  if (value[i] === '.' && LATIN_CHAR.test(value[i + 1] || '')) return true;
  return LATIN_CHAR.test(value[i] || '');
}

/** Index of the next Latin run, including a leading dot (.NET) or opening parenthesis. */
function latinStart(value, from) {
  for (let i = from; i < value.length; i += 1) {
    const ch = value[i];
    if (LATIN_CHAR.test(ch)) return i;
    if (ch === '.' && LATIN_CHAR.test(value[i + 1] || '')) return i;
    if (ch === '(' && latinAhead(value, i + 1)) return i;
  }
  return -1;
}

/**
 * Split prose so Latin terms, including date ranges like "Oct. 2025 to Aug. 2026",
 * stay one left-to-right run inside Arabic text.
 */
export function bidiSegments(text) {
  const value = stripIsolates(typeof text === 'string' ? text : '');
  if (!value) return [];
  const parts = [];
  let i = 0;
  while (i < value.length) {
    const start = latinStart(value, i);
    if (start < 0) {
      parts.push({ text: value.slice(i), latin: false });
      break;
    }
    if (start > i) parts.push({ text: value.slice(i, start), latin: false });
    let end = start;
    while (end < value.length) {
      const ch = value[end];
      const soFar = value.slice(start, end);
      if (completedRange(soFar) && ch !== ')') break;
      if (LATIN_CHAR.test(ch) || WORD_MARK.test(ch) || ch === '#') {
        end += 1;
        continue;
      }
      if (ch === '(' && latinAhead(value, end + 1)) {
        end += 1;
        continue;
      }
      if (ch === ')') {
        end += 1;
        continue;
      }
      if (RANGE_DASH.test(ch)) {
        const suffix = dateSuffixLength(value, end + 1);
        if (isDatePrefix(soFar) && suffix) {
          end += 1 + suffix;
          continue;
        }
        if (LATIN_CHAR.test(value[end + 1] || '')) {
          end += 1;
          continue;
        }
        break;
      }
      if (ch === '.') {
        if (LATIN_CHAR.test(value[end + 1] || '')) {
          end += 1;
          continue;
        }
        const year = /[A-Za-z]{2,9}$/.test(soFar) ? value.slice(end + 1).match(/^\s+\d{4}/) : null;
        if (year) {
          end += 1 + year[0].length;
          continue;
        }
        break;
      }
      if (/\s/.test(ch) && latinAhead(value, end)) {
        end += 1;
        continue;
      }
      break;
    }
    parts.push({ text: value.slice(start, end), latin: true });
    i = end;
  }
  return parts;
}

/**
 * A standalone Arabic و before a Latin term. The و stays its own token, with a
 * normal space, and the pair is rendered as one unbreakable unit so a line
 * wrap cannot glue the و onto "Core" or "Angular".
 */
function peelWaw(text) {
  const separated = text.match(/^(.*?)\sو\s*$/);
  if (separated) {
    const head = separated[1];
    // Keep a real space before و so it cannot sit against the previous word.
    return { before: head.endsWith(' ') ? head : `${head} `, waw: 'و' };
  }
  if (/^و\s*$/.test(text)) return { before: '', waw: 'و' };
  return null;
}

export function bidiPieces(text) {
  const segments = bidiSegments(text);
  const pieces = [];
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const next = segments[index + 1];
    if (!segment.latin && next?.latin) {
      const peeled = peelWaw(segment.text);
      if (peeled) {
        const head = peeled.before || (pieces.length ? ' ' : '');
        if (head) pieces.push({ type: 'text', text: head });
        pieces.push({ type: 'pair', waw: 'و', latin: next.text });
        index += 1;
        continue;
      }
    }
    pieces.push(segment.latin ? { type: 'latin', text: segment.text } : { type: 'text', text: segment.text });
  }
  return pieces;
}

/**
 * A reveal target that is already on screen must become visible even if the
 * intersection observer never saw it mount. `rect` is { top, bottom }.
 */
export function intersectsViewport(rect, viewportHeight) {
  if (!rect || !Number.isFinite(viewportHeight)) return false;
  return rect.bottom > 0 && rect.top < viewportHeight;
}

const STACK_GROUPS = ['fe', 'be', 'db', 'ops'];

/**
 * Home positions for stack-map nodes, in 0..1. A group with many nodes gets
 * extra columns so labels are not stacked on the same three slots.
 * Returns an array aligned with `nodes`.
 */
export function stackPositions(nodes, { rtl = false, maxRows = 5 } = {}) {
  const list = Array.isArray(nodes) ? nodes : [];
  const buckets = Object.fromEntries(STACK_GROUPS.map((group) => [group, []]));
  list.forEach((node, index) => {
    const group = STACK_GROUPS.includes(node?.group) ? node.group : 'ops';
    buckets[group].push(index);
  });
  const layouts = STACK_GROUPS.filter((group) => buckets[group].length).map((group) => {
    const count = buckets[group].length;
    const cols = Math.max(1, Math.ceil(count / maxRows));
    const rows = Math.ceil(count / cols);
    return { group, cols, rows, indexes: buckets[group] };
  });
  const totalCols = layouts.reduce((sum, layout) => sum + layout.cols, 0) || 1;
  const positions = new Array(list.length);
  const pad = 0.08;
  let columnStart = 0;
  layouts.forEach((layout) => {
    layout.indexes.forEach((index, item) => {
      const column = item % layout.cols;
      const row = Math.floor(item / layout.cols);
      const across = (columnStart + column + 0.5) / totalCols;
      const down = (row + 0.5) / layout.rows;
      let x = pad + across * (1 - pad * 2);
      const y = pad + down * (1 - pad * 2);
      if (rtl) x = 1 - x;
      positions[index] = { x, y };
    });
    columnStart += layout.cols;
  });
  return positions;
}
