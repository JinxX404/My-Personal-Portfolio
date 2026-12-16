import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseMarkdown, parseInline } from './ragMarkdown.mjs';

test('bold, italic, code, links, citations parse inline', () => {
  const t = parseInline('**Mostashar** is *live* with `ASP.NET` [1] see [site](/projects/1)');
  assert.deepEqual(t.map((x) => x.type), ['bold', 'text', 'italic', 'text', 'code', 'text', 'cite', 'text', 'link']);
  assert.equal(t.at(-1).url, '/projects/1');
});

test('unsafe link schemes degrade to plain text', () => {
  const t = parseInline('[click](javascript:alert(1)) and [x](//evil.example)');
  assert.ok(t.every((x) => x.type === 'text'));
});

test('raw HTML stays text, never markup', () => {
  const t = parseInline('<script>alert(1)</script> hello');
  assert.equal(t[0].type, 'text');
  assert.match(t[0].value, /<script>/);
});

test('lists, headings and paragraphs split into blocks', () => {
  const b = parseMarkdown('Intro line.\n\n- **A** one\n- B two\n\n1. first\n2. second');
  assert.deepEqual(b.map((x) => x.type), ['p', 'ul', 'ol']);
  assert.equal(b[1].items.length, 2);
  assert.equal(b[1].items[0][0].type, 'bold');
});

test('arabic answer with numbered list parses', () => {
  const b = parseMarkdown('معتز محمد، مطوّر.\n\n1. **Mostashar** [2]\n2. **JobTracker** [3]');
  assert.equal(b[0].type, 'p');
  assert.equal(b[1].type, 'ol');
  assert.ok(b[1].items[0].some((x) => x.type === 'cite' && x.value === '2'));
});

test('empty and null answers produce no blocks', () => {
  assert.deepEqual(parseMarkdown(''), []);
  assert.deepEqual(parseMarkdown(null), []);
});

test('chat UI wires markdown, source chips, typing dots, mobile bottom sheet', async () => {
  const jsx = await readFile(new URL('../components/style-d/RagChat.jsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../styles/rag.css', import.meta.url), 'utf8');
  assert.match(jsx, /parseMarkdown/);
  assert.match(jsx, /d-rag-source/);
  assert.match(jsx, /d-rag-typing/);
  assert.doesNotMatch(jsx, /dangerouslySetInnerHTML/);
  assert.match(css, /@media\(max-width:640px\)[\s\S]*height:62dvh/);
  assert.doesNotMatch(css, /height:100dvh/);
  assert.doesNotMatch(jsx, /RagSectionTeaser|ragPopup/);
  assert.match(css, /border-radius:18px/);
  assert.match(css, /@media\(min-width:641px\)[\s\S]*inset-inline-end:18px[\s\S]*width:400px/);
});
