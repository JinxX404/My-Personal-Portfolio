// Ingest portfolio content into rag_chunks. Run after migration 024 and
// whenever projects/skills/timeline change:
//   GEMINI_API_KEY=... SUPABASE_SERVICE_ROLE_KEY=... VITE_SUPABASE_URL=... node scripts/rag-ingest.mjs
// Re-runnable: upserts on (source, source_id, lang), deletes stale rows.
import { chunkText } from '../netlify/lib/rag.mjs';

const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const geminiKey = process.env.GEMINI_API_KEY;
if (!url || !svcKey || !geminiKey) { console.error('Set VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY'); process.exit(1); }
const svc = { apikey: svcKey, Authorization: `Bearer ${svcKey}`, 'content-type': 'application/json' };
const get = async (path) => { const r = await fetch(`${url}/rest/v1/${path}`, { headers: svc }); if (!r.ok) throw new Error(`${path} ${r.status}`); return r.json(); };
const pick = (row, en, ar, lang) => (lang === 'ar' ? row[ar] || row[en] : row[en]) || '';

async function collect() {
  const chunks = [];
  const projects = await get('projects?select=*&publishing_status=in.(published,in_progress)&visibility=eq.public');
  for (const p of projects) for (const lang of ['en', 'ar']) {
    const text = [pick(p, 'title', 'title_ar', lang), pick(p, 'description', 'description_ar', lang),
      pick(p, 'long_description', 'long_description_ar', lang),
      Array.isArray(p.technologies) ? `Technologies: ${p.technologies.join(', ')}` : ''].filter(Boolean).join('. ');
    chunkText(text).forEach((content, i) => chunks.push({
      source: 'project', source_id: `${p.id}${i ? `#${i}` : ''}`, title: p.title,
      url: `${lang === 'ar' ? '/ar' : ''}/projects/${p.id}`, lang, content }));
  }
  const skills = await get('skills?select=*').catch(() => []);
  if (skills.length) for (const lang of ['en', 'ar']) {
    const text = `Moataz skills: ${skills.map((s) => s.name).join(', ')}.`;
    chunks.push({ source: 'skill', source_id: 'all', title: lang === 'ar' ? 'المهارات' : 'Skills', url: `${lang === 'ar' ? '/ar' : ''}/#skills`, lang, content: text });
  }
  const settings = await get('site_settings?select=*').catch(() => []);
  const profile = settings[0]?.profile || settings.find((s) => s.profile)?.profile || {};
  const timeline = settings[0]?.career_data?.timeline || [];
  for (const lang of ['en', 'ar']) {
    const about = [profile.title, pick(profile, 'bio', 'bio_ar', lang), profile.location].filter(Boolean).join('. ');
    if (about) chunks.push({ source: 'profile', source_id: 'about', title: 'About Moataz', url: `${lang === 'ar' ? '/ar' : ''}/about-story`, lang, content: about });
    timeline.forEach((t, i) => {
      const text = [pick(t, 'title', 'title_ar', lang), pick(t, 'description', 'description_ar', lang), t.period || t.date].filter(Boolean).join('. ');
      if (text) chunks.push({ source: 'timeline', source_id: String(t.id || i), title: t.title || 'Timeline', url: `${lang === 'ar' ? '/ar' : ''}/#experience`, lang, content: text });
    });
  }
  return chunks;
}

async function embedAll(chunks) {
  const model = process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001';
  for (let i = 0; i < chunks.length; i += 20) {
    const batch = chunks.slice(i, i + 20);
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
      body: JSON.stringify({ requests: batch.map((c) => ({
        model: `models/${model}`, content: { parts: [{ text: c.content }] },
        taskType: 'RETRIEVAL_DOCUMENT', outputDimensionality: 768 })) }),
    });
    if (!r.ok) throw new Error(`embed ${r.status}: ${await r.text()}`);
    const { embeddings } = await r.json();
    batch.forEach((c, j) => { c.embedding = embeddings[j].values; });
    console.log(`embedded ${Math.min(i + 20, chunks.length)}/${chunks.length}`);
  }
}

const chunks = await collect();
console.log(`${chunks.length} chunks collected`);
await embedAll(chunks);
const up = await fetch(`${url}/rest/v1/rag_chunks?on_conflict=source,source_id,lang`, {
  method: 'POST', headers: { ...svc, Prefer: 'resolution=merge-duplicates' },
  body: JSON.stringify(chunks.map((c) => ({ ...c, updated_at: new Date().toISOString() }))),
});
if (!up.ok) throw new Error(`upsert ${up.status}: ${await up.text()}`);
console.log('done');
