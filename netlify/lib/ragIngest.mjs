// Shared RAG ingestion: collect portfolio content from Supabase, embed
// with Gemini, upsert into rag_chunks, delete stale rows. Used by the
// admin-only rag-reindex Netlify function (keys from Netlify env) and by
// scripts/rag-ingest.mjs (keys from shell env). fetch is injectable.
import { chunkText } from './rag.mjs';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const pick = (row, en, ar, lang) => (lang === 'ar' ? row[ar] || row[en] : row[en]) || '';

export async function collectChunks({ fetchImpl = fetch, supabaseUrl, serviceKey, timeoutMs = 10000 }) {
  const svc = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' };
  const timeout = () => (AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined);
  const get = async (path) => {
    const r = await fetchImpl(`${supabaseUrl}/rest/v1/${path}`, { headers: svc, signal: timeout() });
    if (!r.ok) throw new Error(`${path.split('?')[0]} ${r.status}`);
    return r.json();
  };
  const chunks = [];
  // Rich chunks: every meaningful field, labeled, so any phrasing of a
  // question about a record can match and be answered from it.
  const list = (v) => (Array.isArray(v) ? v.join(', ') : v || '');
  // Human label for a field key: experience_years -> "experience years".
  const labelFor = (k) => String(k).replace(/_ar$/, '').replace(/_/g, ' ').trim();
  const deepText = (v, depth = 0, label = '') => {
    if (depth > 4 || v == null) return '';
    if (typeof v === 'string') return /^https?:|^\/|^[0-9a-f-]{36}$/i.test(v.trim()) ? '' : v;
    // Numeric/boolean scalars are facts too (e.g. years of experience
    // stored as a number): keep them, labelled, instead of dropping
    // them silently — a bare "2" would mean nothing to the model.
    if (typeof v === 'number' || typeof v === 'boolean') {
      return Number.isFinite(Number(v)) && label ? `${label}: ${v}` : '';
    }
    if (Array.isArray(v)) return v.map((x) => deepText(x, depth + 1, label)).filter(Boolean).join('. ');
    if (typeof v === 'object') return Object.entries(v)
      .filter(([k]) => !/id|url|image|icon|color|order/i.test(k))
      .map(([k, x]) => deepText(x, depth + 1, labelFor(k))).filter(Boolean).join('. ');
    return '';
  };
  // Short scalar profile facts for the identity (core-context) chunk:
  // every top-level string/number/boolean field in the chunk's
  // language, labelled, excluding contact/URL/id plumbing and long
  // prose (bio/intro already have the about chunk). General by
  // construction — experience label/years, availability, etc. all ride
  // along without per-field rules, and being in the identity chunk
  // they cannot be lost to the about chunk's prompt truncation.
  const scalarFacts = (profile, lang) => {
    const skip = /id|url|image|icon|color|order|email|phone|whatsapp|cv|bio|intro|hero|headline|slogan/i;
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
  const projects = await get('projects?select=*&publishing_status=in.(published,in_progress)&visibility=eq.public');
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
      deepText(p.content_sections),
    ].filter(Boolean).join('. ');
    chunkText(text).forEach((content, i) => chunks.push({
      source: 'project', source_id: `${p.id}${i ? `#${i}` : ''}`, title: p.title,
      url: `${lang === 'ar' ? '/ar' : ''}/projects/${p.id}`, lang, content }));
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
  const skills = await get('skills?select=*').catch(() => []);
  if (skills.length) {
    // Grouped by category, ordered by level/order from the data itself —
    // the model can rank/compare from structure, no hardcoded core list.
    const categories = await get('skill_categories?select=*').catch(() => []);
    const catName = new Map((Array.isArray(categories) ? categories : [])
      .map((c) => [c.id, c]));
    const sorted = [...skills].filter((s) => s.name)
      .sort((a, b) => (Number(b.level) || 0) - (Number(a.level) || 0)
        || (Number(a.order_index) || 0) - (Number(b.order_index) || 0));
    for (const lang of ['en', 'ar']) {
      const groups = new Map();
      for (const s of sorted) {
        const cat = catName.get(s.category_id);
        const label = (lang === 'ar' ? cat?.title_ar || cat?.title : cat?.title) || (lang === 'ar' ? 'مهارات أخرى' : 'Other skills');
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(s.name);
      }
      const body = [...groups.entries()].map(([k, v]) => `${k}: ${v.join(', ')}`).join('. ');
      chunks.push({ source: 'skill', source_id: 'all', title: lang === 'ar' ? 'المهارات' : 'Skills',
        url: `${lang === 'ar' ? '/ar' : ''}/#skills`, lang,
        content: lang === 'ar'
          ? `مهارات معتز محمد وتقنياته حسب التصنيف (ترتيب التصنيفات لا يعني الأقوى): ${body}.`
          : `Moataz Mohammed's skills and technologies grouped by category (category order does not indicate strength): ${body}.` });
    }
  }
  let settings = await get('portfolio_settings?select=profile,career_data').catch(() => []);
  if (!settings.length) settings = await get('site_settings?select=*').catch(() => []);
  const profile = settings[0]?.profile || settings.find((s) => s.profile)?.profile || {};
  const timeline = settings[0]?.career_data?.timeline || [];
  for (const lang of ['en', 'ar']) {
    const name = pick(profile, 'full_name', 'full_name_ar', lang) || (lang === 'ar' ? 'معتز محمد' : 'Moataz Mohammed');
    const title = pick(profile, 'title', 'title_ar', lang) || 'Full-Stack .NET Developer';
    const place = profile.location || (lang === 'ar' ? 'أسيوط، مصر' : 'Assiut, Egypt');
    chunks.push({ source: 'profile', source_id: 'identity', title: lang === 'ar' ? 'معتز محمد' : 'Moataz Mohammed',
      url: `${lang === 'ar' ? '/ar' : ''}/about-story`, lang,
      content: lang === 'ar'
        ? `الاسم: ${name} (Moataz Mohammed). المسمى الوظيفي: ${title}. الموقع: ${place}. ${scalarFacts(profile, lang)}. هذا موقع ${name} الشخصي (البورتفوليو) الذي يعرض مشاريعه ومهاراته وخبرته. للتواصل أو التوظيف: واتساب أو الإيميل من قسم التواصل في الموقع.`
        : `Name: ${name} (معتز محمد). Job title: ${title}. Location: ${place}. ${scalarFacts(profile, lang)}. This is ${name}'s personal portfolio website showing his projects, skills and experience. Contact or hire him via WhatsApp or email from the contact section.` });
    const about = [name, profile.title, pick(profile, 'bio', 'bio_ar', lang), pick(profile, 'intro', 'intro_ar', lang), profile.location, deepText(profile)].filter(Boolean).join('. ');
    if (about) chunks.push({ source: 'profile', source_id: 'about', title: 'About Moataz', url: `${lang === 'ar' ? '/ar' : ''}/about-story`, lang, content: about });
    chunks.push({ source: 'profile', source_id: 'contact', title: lang === 'ar' ? 'التواصل والتوظيف' : 'Contact and hiring',
      url: `${lang === 'ar' ? '/ar' : ''}/#contact`, lang,
      content: lang === 'ar' ? 'لتوظيف معتز أو بدء مشروع أو مناقشة العمل عن بُعد كفريلانسر، أسرع طريقة هي واتساب من قسم التواصل في الموقع، أو إرسال رسالة من نموذج التواصل أو الإيميل. السيرة الذاتية CV متاحة للتحميل من الموقع على /cv. صفحة التواصل فيها كل الروابط.'
        : 'To hire Moataz, start a project, or discuss remote freelance work, the fastest way is WhatsApp from the contact section of this site, or send a message through the contact form or email. His CV/resume can be downloaded from this site at /cv. The contact section has all links.' });
    timeline.forEach((t, i) => {
      const text = [pick(t, 'title', 'title_ar', lang), pick(t, 'company', 'company_ar', lang), pick(t, 'description', 'description_ar', lang), pick(t, 'year', 'year_ar', lang) || t.period || t.date, t.kind].filter(Boolean).join('. ');
      if (text) chunks.push({ source: 'timeline', source_id: String(t.id || i), title: t.title || 'Timeline', url: `${lang === 'ar' ? '/ar' : ''}/#experience`, lang, content: text });
    });
  }
  return chunks;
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
      c.embedding = v;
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
  const up = await fetchImpl(`${supabaseUrl}/rest/v1/rag_chunks?on_conflict=source,source_id,lang`, {
    method: 'POST', headers: { ...svc, Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify(chunks.map((c) => ({ ...c, updated_at: now().toISOString() }))),
    signal: timeout(),
  });
  if (!up.ok) throw new Error(`upsert ${up.status}`);
  const keep = new Set(chunks.map((c) => `${c.source}|${c.source_id}|${c.lang}`));
  const er = await fetchImpl(`${supabaseUrl}/rest/v1/rag_chunks?select=id,source,source_id,lang`, { headers: svc, signal: timeout() });
  if (!er.ok) throw new Error(`list ${er.status}`);
  const existing = await er.json();
  const stale = (Array.isArray(existing) ? existing : [])
    .filter((r) => !keep.has(`${r.source}|${r.source_id}|${r.lang}`)).map((r) => r.id);
  if (stale.length) {
    const del = await fetchImpl(`${supabaseUrl}/rest/v1/rag_chunks?id=in.(${stale.join(',')})`,
      { method: 'DELETE', headers: svc, signal: timeout() });
    if (!del.ok) throw new Error(`stale delete ${del.status}`);
  }
  const byLang = chunks.reduce((a, c) => ({ ...a, [c.lang]: (a[c.lang] || 0) + 1 }), {});
  return { chunks: chunks.length, byLang, staleDeleted: stale.length };
}
