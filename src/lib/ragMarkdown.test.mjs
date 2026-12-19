import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseMarkdown, parseInline, isAllowedUrl, indexCitations } from './ragMarkdown.mjs';
import { dedupeCitations } from './ragCitations.mjs';

test('bold, italic, code, links, citations parse inline', () => {
  const t = parseInline('**Mostashar** is *live* with `ASP.NET` [1] see [site](/projects/1)');
  assert.deepEqual(t.map((x) => x.type), ['bold', 'text', 'italic', 'text', 'code', 'text', 'cite', 'text', 'link']);
  assert.equal(t.at(-1).url, '/projects/1');
});

test('unsafe link schemes degrade to plain text', () => {
  const t = parseInline('[click](javascript:alert(1)) and [x](//evil.example)');
  assert.ok(t.every((x) => x.type === 'text'));
});

test('markdown link allowlist allows internal and owner hosts only', () => {
  for (const ok of [
    '/projects/1',
    '/ar/about-story',
    '/#contact',
    'https://moatazz.site/cv',
    'https://www.moatazz.site/',
    'https://github.com/JinxX404',
    'https://github.com/JinxX404/repo',
    'https://linkedin.com/in/moatazxi',
    'https://www.linkedin.com/in/moatazxi/',
    'https://wa.me/201001234567',
  ]) assert.equal(isAllowedUrl(ok), true, ok);

  for (const bad of [
    'https://evil.example',
    'http://evil.example',
    'https://moatazz.site.evil.example',
    'https://github.com/other/repo',
    'https://github.com/JinxX404evil',
    'https://github.com/JinxX404/../other',
    'https://linkedin.com/in/other',
    'https://moatazz.site@evil.example',
    '/\\evil.example',
    '//evil.example',
    'javascript:alert(1)',
  ]) {
    assert.equal(isAllowedUrl(bad), false, bad);
    const parsed = parseInline(`[label](${bad})`);
    assert.ok(parsed.every((x) => x.type === 'text'), bad);
    assert.equal(parsed[0].value, 'label', bad);
  }
});

test('indexCitations keeps numbering contiguous after null-URL citations are filtered', () => {
  const indexed = indexCitations(dedupeCitations([
    { n: 1, title: 'Bad', url: null },
    { n: 2, title: 'P2', url: '/projects/2' },
    { n: 3, title: 'P3', url: '/projects/3' },
  ]));
  assert.deepEqual(indexed.map((c) => c.n), [2, 3]);
  assert.deepEqual(indexed.map((c) => c.displayN), [1, 2]);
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
