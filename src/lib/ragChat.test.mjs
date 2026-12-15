import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanQuestion, groundedPrompt, citationsFrom, refuseText, isArabic } from '../../netlify/lib/rag.mjs';
import { createHandler } from '../../netlify/functions/rag-chat.mjs';

test('cleanQuestion caps and rejects junk', () => {
  assert.equal(cleanQuestion('  hi  '), 'hi');
  assert.equal(cleanQuestion('x'), null);
  assert.equal(cleanQuestion(42), null);
  assert.equal(cleanQuestion('a'.repeat(900)).length, 500);
});
test('grounded prompt refuses invention, cites sources', () => {
  const p = groundedPrompt({ question: 'Skills?', lang: 'en', chunks: [{ title: 'Skills', content: 'C#, Angular' }] });
  assert.match(p, /ONLY from the sources/); assert.match(p, /\[1\] Skills/);
});
test('citations dedupe, arabic detect/refuse', () => {
  const c = citationsFrom([{ source: 'project', source_id: '1', title: 'A', url: '/projects/1' },
    { source: 'project', source_id: '1', title: 'A', url: '/projects/1' }], 'Built A [1].');
  assert.equal(c.length, 1);
  // uncited chunks never dumped
  assert.equal(citationsFrom([{ source: 'project', source_id: '1', title: 'A', url: '/projects/1' }], 'No cite.').length, 0);
  assert.ok(isArabic('مهاراته إيه؟')); assert.match(refuseText('ar'), /واتساب/);
});
test('migration is service-only pgvector', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/024_rag_chat.sql', import.meta.url), 'utf8');
  assert.match(sql, /create extension if not exists vector/);
  assert.match(sql, /revoke all on public\.rag_chunks/);
  assert.match(sql, /match_rag_chunks/);
});
const env = (k) => ({ GEMINI_API_KEY: 'g', SUPABASE_SERVICE_ROLE_KEY: 's', VITE_SUPABASE_URL: 'https://x.supabase.co' })[k] || '';
const req = (body) => new Request('https://moatazz.site/.netlify/functions/rag-chat', { method: 'POST', body: JSON.stringify(body) });
test('handler answers grounded with citations', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('embedContent')) return Response.json({ embedding: { values: Array(768).fill(0.1) } });
    if (url.includes('match_rag_chunks')) return Response.json([{ source: 'project', source_id: '1', title: 'Blog', url: '/projects/1', lang: 'en', content: 'A blog', similarity: 0.9 }]);
    if (url.includes('generateContent')) return Response.json({ candidates: [{ content: { parts: [{ text: 'He built a blog [1].' }] } }] });
    return Response.json({}, { status: 201 });
  };
  const res = await createHandler({ fetchImpl, env })(req({ question: 'What built?' }), { ip: '1.1.1.1' });
  const data = await res.json();
  assert.equal(res.status, 200); assert.match(data.answer, /blog/); assert.equal(data.citations[0].url, '/projects/1');
});
test('handler refuses when nothing retrieved, 503 without key', async () => {
  const fetchImpl = async (url) => url.includes('embedContent')
    ? Response.json({ embedding: { values: Array(768).fill(0.1) } }) : Response.json([]);
  const res = await createHandler({ fetchImpl, env })(req({ question: 'Price?' }), { ip: '2.2.2.2' });
  assert.equal((await res.json()).answered, false);
  const noKey = await createHandler({ fetchImpl, env: () => '' })(req({ question: 'Hi there?' }), { ip: '3.3.3.3' });
  assert.equal(noKey.status, 503);
});
