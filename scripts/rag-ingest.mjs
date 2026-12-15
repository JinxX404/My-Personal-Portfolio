// Ingest portfolio content into rag_chunks from the shell. Prefer the
// admin-only rag-reindex Netlify function (key stays in Netlify env);
// this script is the local fallback. Run after migration 024 and
// whenever projects/skills/timeline change:
//   GEMINI_API_KEY=... SUPABASE_SERVICE_ROLE_KEY=... \
//   VITE_SUPABASE_URL=... npm run rag:ingest
// Re-runnable: upserts on (source, source_id, lang), deletes stale rows.
import { reindexRag } from '../netlify/lib/ragIngest.mjs';

const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const geminiKey = process.env.GEMINI_API_KEY;
if (!supabaseUrl || !serviceKey || !geminiKey) {
  console.error('Set VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY');
  process.exit(1);
}
const result = await reindexRag({
  supabaseUrl, serviceKey, geminiKey,
  embedModel: process.env.GEMINI_EMBED_MODEL || undefined,
});
console.log(`done: ${result.chunks} chunks`, result.byLang, `${result.staleDeleted} stale deleted`);
