// Shared RAG ingestion: collect portfolio content from Supabase, embed
// with Gemini, upsert into rag_chunks, delete stale rows. Used by the
// admin-only rag-reindex Netlify function (keys from Netlify env) and by
// scripts/rag-ingest.mjs (keys from shell env). fetch is injectable.
import { chunkText } from './rag.mjs';
import { projectPath } from '../../src/lib/projectSlug.mjs';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const pick = (row, en, ar, lang) => (lang === 'ar' ? row[ar] || row[en] : row[en]) || '';

export async function collectChunks({ fetchImpl = fetch, supabaseUrl, serviceKey, timeoutMs = 10000 }) {
  const svc = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' };
  const timeout = () => (AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined);
  // A failed source read must stop the rebuild. Treating an outage as an
  // empty table would delete that table's existing chunks as stale.
  const get = async (path, single = false) => {
    const table = path.split('?')[0];
    const rows = [];
    let total;
    for (;;) {
      const headers = single ? svc : {
        ...svc, Prefer: 'count=exact', 'Range-Unit': 'items',
        Range: `${rows.length}-${rows.length + 999}`,
      };
      const r = await fetchImpl(`${supabaseUrl}/rest/v1/${path}`, { headers, signal: timeout() });
      if (!r.ok) throw new Error(`${table} ${r.status}`);
      const page = await r.json().catch(() => null);
      if (!Array.isArray(page)) throw new Error(`${table} invalid response`);
      if (single) return page;
      const range = r.headers?.get('content-range');
      const match = /^(?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(range || '');
      if (!match) {
        if (range || rows.length || page.length >= 1000 || r.status === 206) throw new Error(`${table} incomplete page`);
        return page;
      }
      total ??= Number(match[3]);
      if (Number(match[3]) !== total || (page.length && (Number(match[1]) !== rows.length
        || Number(match[2]) !== rows.length + page.length - 1))) throw new Error(`${table} changed during rebuild`);
      rows.push(...page);
      if (rows.length === total) return rows;
      if (!page.length || rows.length > total) throw new Error(`${table} incomplete page`);
    }
  };
  const [projects, services, skills, categories, settings] = await Promise.all([
    get('projects?select=*&publishing_status=in.(published,in_progress)&visibility=eq.public&order=id.asc'),
    get('services?published=eq.true&select=id,title,title_ar,description,description_ar,deliverables,order_index&order=order_index.asc,id.asc'),
    get('skills?select=*&order=id.asc'),
    get('skill_categories?select=*&order=id.asc'),
    get('portfolio_settings?select=profile,career_data,social_links&order=updated_at.desc&limit=1', true),
  ]);
  const chunks = [];
  // Rich chunks: every meaningful field, labeled, so any phrasing of a
  // question about a record can match and be answered from it.
  const list = (v) => (Array.isArray(v) ? v.join(', ') : v || '');
  // Human label for a field key: experience_years -> "experience years".
  const labelFor = (k) => String(k).replace(/_ar$/, '').replace(/_/g, ' ').trim();
  const sectionText = (sections, lang) => (Array.isArray(sections) ? sections : [])
    .map((sec) => {
      if (!sec || typeof sec !== 'object') return '';
      return [pick(sec, 'title', 'title_ar', lang), pick(sec, 'content', 'content_ar', lang)].filter(Boolean).join(': ');
    })
    .filter(Boolean)
    .join('. ');
  // Short scalar profile facts for identity and about chunks:
  // every top-level string/number/boolean field in the chunk's
  // language, labelled, excluding contact/URL/id plumbing and fields
  // already rendered explicitly.
  const scalarFacts = (profile, lang) => {
    const skip = /id|url|image|icon|color|order|email|phone|whatsapp|cv|avatar|bio|intro|hero|headline|slogan|tagline|full_name|^title(_ar)?$|^location(_ar)?$|experience_detail|training|contact_headline/i;
    const facts = [];
    for (const [k, v] of Object.entries(profile || {})) {
      if (skip.test(k)) continue;
      const isAr = /_ar$/.test(k);
      if (lang === 'ar' ? (!isAr && profile[`${k}_ar`] != null) : isAr) continue;
      if (typeof v === 'number' || typeof v === 'boolean') {
        if (Number.isFinite(Number(v))) facts.push(`${labelFor(k)}: ${v}`);
      } else if (typeof v === 'string') {
        const t = v.trim();
        if (t && t.length <= 80 && !/^https?:|^\//.test(t)) facts.push(`${labelFor(k)}: ${t}`);
      }
    }
    return facts.join('. ');
  };
  for (const p of projects) for (const lang of ['en', 'ar']) {
    const title = pick(p, 'title', 'title_ar', lang) || p.title;
    const text = [
      `${lang === 'ar' ? 'مشروع' : 'Project'}: ${title}`,
      pick(p, 'description', 'description_ar', lang),
      pick(p, 'long_description', 'long_description_ar', lang),
      pick(p, 'meta_description', 'meta_description_ar', lang),
      p.category ? `Category: ${p.category}` : '',
      p.project_type ? `Type: ${p.project_type}` : '',
      pick(p, 'role', 'role_ar', lang) ? `Moataz's role: ${pick(p, 'role', 'role_ar', lang)}` : '',
      pick(p, 'client', 'client_ar', lang) ? `Client: ${pick(p, 'client', 'client_ar', lang)}` : '',
      list(p.technologies) ? `Technologies: ${list(p.technologies)}` : '',
      list(p.tags) ? `Tags: ${list(p.tags)}` : '',
      p.start_date || p.end_date ? `Period: ${p.start_date || ''} - ${p.end_date || ''}` : '',
      sectionText(p.content_sections, lang),
    ].filter(Boolean).join('. ');
    chunkText(text).forEach((content, i) => chunks.push({
      source: 'project', source_id: `${p.id}${i ? `#${i}` : ''}`, title,
      url: `${lang === 'ar' ? '/ar' : ''}${projectPath(p, projects)}`, lang, content }));
  }
  for (const lang of ['en', 'ar']) {
    const titles = projects.map((p) => pick(p, 'title', 'title_ar', lang) || p.title).filter(Boolean);
    if (titles.length) chunks.push({ source: 'project', source_id: 'overview',
      title: lang === 'ar' ? 'كل المشاريع' : 'All projects',
      url: `${lang === 'ar' ? '/ar' : ''}/projects`, lang,
      content: lang === 'ar'
        ? `عدد مشاريع معتز محمد في البورتفوليو: ${titles.length} مشروع. المشاريع هي: ${titles.join('، ')}.`
        : `Moataz Mohammed has ${titles.length} projects in his portfolio. The projects are: ${titles.join(', ')}.` });
  }
  if (Array.isArray(services) && services.length) {
    for (const lang of ['en', 'ar']) {
      const items = services.map((s) => {
        const sTitle = pick(s, 'title', 'title_ar', lang);
        const sDesc = pick(s, 'description', 'description_ar', lang);
        const dels = (Array.isArray(s.deliverables) ? s.deliverables : [])
          .map((d) => (typeof d === 'string' ? d.trim() : pick(d || {}, 'text', 'text_ar', lang)))
          .filter(Boolean);
        return [sTitle, sDesc, dels.length ? `${lang === 'ar' ? 'المخرجات' : 'Deliverables'}: ${dels.join(', ')}` : '']
          .filter(Boolean).join(': ');
      }).filter(Boolean);
      if (items.length) {
        const serviceText = lang === 'ar'
          ? `الخدمات التي يقدمها معتز محمد للعملاء: ${items.join('. ')}.`
          : `Services Moataz Mohammed offers to clients: ${items.join('. ')}.`;
        chunkText(serviceText).forEach((content, i) => chunks.push({
          source: 'service', source_id: i ? `all#${i}` : 'all',
          title: lang === 'ar' ? 'الخدمات' : 'Services',
          url: `${lang === 'ar' ? '/ar' : ''}/#services`, lang, content,
        }));
      }
    }
  }
  if (skills.length) {
    // Grouped by category, ordered by level/order from the data itself —
    // the model can rank/compare from structure, no hardcoded core list.
    const catName = new Map((Array.isArray(categories) ? categories : [])
      .map((c) => [c.id, c]));
    const sorted = [...skills].filter((s) => s.name || s.name_ar)
      .sort((a, b) => (Number(b.level) || 0) - (Number(a.level) || 0)
        || (Number(a.order_index) || 0) - (Number(b.order_index) || 0));
    for (const lang of ['en', 'ar']) {
      const groups = new Map();
      for (const s of sorted) {
        const cat = catName.get(s.category_id);
        const label = (lang === 'ar' ? cat?.title_ar || cat?.title : cat?.title) || (lang === 'ar' ? 'مهارات أخرى' : 'Other skills');
        if (!groups.has(label)) groups.set(label, []);
        const skillName = pick(s, 'name', 'name_ar', lang) || s.name;
        const levelNum = s.level != null && s.level !== '' && Number.isFinite(Number(s.level)) ? Number(s.level) : null;
        groups.get(label).push(levelNum != null ? `${skillName} (level ${levelNum})` : skillName);
      }
      const body = [...groups.entries()].map(([k, v]) => `${k}: ${v.join(', ')}`).join('. ');
      const skillText = lang === 'ar'
        ? `مهارات معتز محمد وتقنياته حسب التصنيف (ترتيب التصنيفات لا يعني الأقوى): ${body}.`
        : `Moataz Mohammed's skills and technologies grouped by category (category order does not indicate strength): ${body}.`;
      chunkText(skillText).forEach((content, i) => chunks.push({
        source: 'skill', source_id: i ? `all#${i}` : 'all',
        title: lang === 'ar' ? 'المهارات' : 'Skills',
        url: `${lang === 'ar' ? '/ar' : ''}/#skills`, lang, content,
      }));
    }
  }
  const row = Array.isArray(settings) ? settings[0] : null;
  const profile = row?.profile || {};
  const career = row?.career_data || {};
  const timeline = Array.isArray(career.timeline) ? career.timeline : [];
  const socialLinks = row?.social_links && typeof row.social_links === 'object' ? row.social_links : {};
  const publicSocials = Object.entries(socialLinks)
    .filter(([k]) => !/email|mail|phone|whatsapp/i.test(k))
    .map(([k, v]) => {
      const rawUrl = typeof v === 'string' ? v.trim() : (typeof v?.url === 'string' ? v.url.trim() : '');
      const label = typeof v === 'object' && v?.label ? String(v.label).trim() : labelFor(k);
      return /^https?:\/\//i.test(rawUrl) ? `${label}: ${rawUrl}` : '';
    })
    .filter(Boolean);
  for (const lang of ['en', 'ar']) {
    const name = pick(profile, 'full_name', 'full_name_ar', lang) || (lang === 'ar' ? 'معتز محمد' : 'Moataz Mohammed');
    const title = pick(profile, 'title', 'title_ar', lang) || 'Full-Stack .NET Developer';
    const place = pick(profile, 'location', 'location_ar', lang) || (lang === 'ar' ? 'أسيوط، مصر' : 'Assiut, Egypt');
    chunks.push({ source: 'profile', source_id: 'identity', title: lang === 'ar' ? 'معتز محمد' : 'Moataz Mohammed',
      url: `${lang === 'ar' ? '/ar' : ''}/about-story`, lang,
      content: lang === 'ar'
        ? `الاسم: ${name} (Moataz Mohammed). المسمى الوظيفي: ${title}. الموقع: ${place}. ${scalarFacts(profile, lang)}. هذا موقع ${name} الشخصي (البورتفوليو) الذي يعرض مشاريعه ومهاراته وخبرته. للتواصل أو التوظيف: واتساب أو الإيميل من قسم التواصل في الموقع.`
        : `Name: ${name} (معتز محمد). Job title: ${title}. Location: ${place}. ${scalarFacts(profile, lang)}. This is ${name}'s personal portfolio website showing his projects, skills and experience. Contact or hire him via WhatsApp or email from the contact section.` });
    const aboutText = [
      name, title, place,
      pick(profile, 'hero_bio', 'hero_bio_ar', lang),
      pick(profile, 'tagline', 'tagline_ar', lang),
      pick(profile, 'bio', 'bio_ar', lang),
      pick(profile, 'intro', 'intro_ar', lang),
      pick(profile, 'experience_detail', 'experience_detail_ar', lang),
      pick(profile, 'training', 'training_ar', lang),
      scalarFacts(profile, lang),
    ].filter(Boolean).join('. ');
    chunkText(aboutText).forEach((content, i) => chunks.push({
      source: 'profile', source_id: i ? `about#${i}` : 'about',
      title: lang === 'ar' ? 'عن معتز محمد' : 'About Moataz',
      url: `${lang === 'ar' ? '/ar' : ''}/about-story`, lang, content,
    }));
    const philosophyText = pick(career, 'philosophy', 'philosophy_ar', lang);
    if (philosophyText) {
      chunkText(philosophyText).forEach((content, i) => chunks.push({
        source: 'profile', source_id: i ? `philosophy#${i}` : 'philosophy',
        title: lang === 'ar' ? 'فلسفة العمل' : 'Work philosophy',
        url: `${lang === 'ar' ? '/ar' : ''}/about-story`, lang, content,
      }));
    }
    const contactBase = lang === 'ar'
      ? 'لتوظيف معتز أو بدء مشروع أو مناقشة العمل عن بُعد كفريلانسر، أسرع طريقة هي واتساب من قسم التواصل في الموقع، أو إرسال رسالة من نموذج التواصل أو الإيميل. السيرة الذاتية CV متاحة للتحميل من الموقع على /cv. صفحة التواصل فيها كل الروابط.'
      : 'To hire Moataz, start a project, or discuss remote freelance work, the fastest way is WhatsApp from the contact section of this site, or send a message through the contact form or email. His CV/resume can be downloaded from this site at /cv. The contact section has all links.';
    const contactText = publicSocials.length
      ? `${contactBase} ${lang === 'ar' ? 'الروابط العامة' : 'Public profiles'}: ${publicSocials.join(', ')}.`
      : contactBase;
    chunkText(contactText).forEach((content, i) => chunks.push({
      source: 'profile', source_id: i ? `contact#${i}` : 'contact',
      title: lang === 'ar' ? 'التواصل والتوظيف' : 'Contact and hiring',
      url: `${lang === 'ar' ? '/ar' : ''}/#contact`, lang, content,
    }));
    const usedTimelineIds = new Set();
    timeline.forEach((t, i) => {
      if (!t || typeof t !== 'object') return;
      const text = [pick(t, 'title', 'title_ar', lang), pick(t, 'company', 'company_ar', lang), pick(t, 'description', 'description_ar', lang), pick(t, 'year', 'year_ar', lang) || t.period || t.date, t.kind].filter(Boolean).join('. ');
      if (!text) return;
      const rawId = t.id != null && String(t.id).trim() ? `id:${String(t.id).trim()}` : `idx:${i}`;
      let baseId = rawId;
      let dup = 1;
      while (usedTimelineIds.has(baseId)) { dup += 1; baseId = `${rawId}-${dup}`; }
      usedTimelineIds.add(baseId);
      const tlTitle = pick(t, 'title', 'title_ar', lang) || (lang === 'ar' ? 'الخبرة والتعليم' : 'Timeline');
      chunkText(text).forEach((content, j) => chunks.push({
        source: 'timeline', source_id: j ? `${baseId}#${j}` : baseId,
        title: tlTitle, url: `${lang === 'ar' ? '/ar' : ''}/#experience`, lang, content,
      }));
    });
  }
  // The project list and identity facts can also outgrow the prompt limit.
  return chunks.flatMap((chunk) => chunk.content.length <= 800 ? [chunk]
    : chunkText(chunk.content).map((content, i) => ({
      ...chunk, content, source_id: i ? `${chunk.source_id}#${i}` : chunk.source_id,
    })));
}

export function normalizeEmbedding(values) {
  let sumSq = 0;
  for (let i = 0; i < values.length; i += 1) sumSq += values[i] * values[i];
  const norm = Math.sqrt(sumSq);
  if (!(norm > 0)) return values.slice();
  return values.map((v) => v / norm);
}

export async function embedChunks(chunks, { fetchImpl = fetch, geminiKey, embedModel = 'gemini-embedding-001', timeoutMs = 20000 }) {
  const timeout = () => (AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined);
  for (let i = 0; i < chunks.length; i += 20) {
    const batch = chunks.slice(i, i + 20);
    const r = await fetchImpl(`${GEMINI}/${embedModel}:batchEmbedContents`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
      body: JSON.stringify({ requests: batch.map((c) => ({
        model: `models/${embedModel}`, content: { parts: [{ text: c.content }] },
        taskType: 'RETRIEVAL_DOCUMENT', outputDimensionality: 768 })) }),
      signal: timeout(),
    });
    if (!r.ok) throw new Error(`embed ${r.status}`);
    const { embeddings } = await r.json();
    batch.forEach((c, j) => {
      const v = embeddings?.[j]?.values;
      if (!Array.isArray(v) || v.length !== 768 || !v.every(Number.isFinite)) throw new Error('bad embedding shape');
      c.embedding = normalizeEmbedding(v);
    });
  }
  return chunks;
}

export async function reindexRag({ fetchImpl = fetch, supabaseUrl, serviceKey, geminiKey, embedModel, now = () => new Date() }) {
  const svc = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' };
  const timeout = () => (AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined);
  const chunks = await collectChunks({ fetchImpl, supabaseUrl, serviceKey });
  if (!chunks.length) throw new Error('no chunks collected');
  await embedChunks(chunks, { fetchImpl, geminiKey, embedModel });
  const stampedAt = now().toISOString();
  for (let i = 0; i < chunks.length; i += 500) {
    const batch = chunks.slice(i, i + 500);
    const up = await fetchImpl(`${supabaseUrl}/rest/v1/rag_chunks?on_conflict=source,source_id,lang`, {
      method: 'POST', headers: { ...svc, Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify(batch.map((c) => ({ ...c, updated_at: stampedAt }))),
      signal: timeout(),
    });
    if (!up.ok) throw new Error(`upsert ${up.status}`);
  }
  const keep = new Set(chunks.map((c) => `${c.source}|${c.source_id}|${c.lang}`));
  const existing = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const er = await fetchImpl(`${supabaseUrl}/rest/v1/rag_chunks?select=id,source,source_id,lang&order=id.asc`, {
      headers: { ...svc, Range: `${from}-${from + PAGE - 1}`, 'Range-Unit': 'items' },
      signal: timeout(),
    });
    if (er.status === 416 && from > 0) break;
    if (!er.ok) throw new Error(`list ${er.status}`);
    const page = await er.json();
    if (!Array.isArray(page) || !page.length) break;
    existing.push(...page);
    if (page.length < PAGE) break;
  }
  const stale = existing
    .filter((r) => !keep.has(`${r.source}|${r.source_id}|${r.lang}`)).map((r) => r.id);
  for (let i = 0; i < stale.length; i += 200) {
    const batch = stale.slice(i, i + 200);
    const del = await fetchImpl(`${supabaseUrl}/rest/v1/rag_chunks?id=in.(${batch.join(',')})`,
      { method: 'DELETE', headers: svc, signal: timeout() });
    if (!del.ok) throw new Error(`stale delete ${del.status}`);
  }
  const byLang = chunks.reduce((a, c) => ({ ...a, [c.lang]: (a[c.lang] || 0) + 1 }), {});
  return { chunks: chunks.length, byLang, staleDeleted: stale.length };
}
