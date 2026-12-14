import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  safeGetItem,
  safeSetItem,
  safeRemoveItem,
  parseSkillCategories,
  decodeHashId,
} from './safeStorage.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const throwingStorage = {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('SecurityError'); },
  removeItem() { throw new Error('SecurityError'); },
};

test('storage access never throws, even when localStorage itself is blocked (#130)', () => {
  assert.equal(safeGetItem('k', throwingStorage), null);
  assert.equal(safeSetItem('k', 'v', throwingStorage), false);
  assert.doesNotThrow(() => safeRemoveItem('k', throwingStorage));
  assert.equal(safeGetItem('k', null), null);
  assert.equal(safeSetItem('k', 'v', null), false);

  const memory = new Map();
  const storage = {
    getItem: (k) => memory.get(k) ?? null,
    setItem: (k, v) => memory.set(k, v),
    removeItem: (k) => memory.delete(k),
  };
  assert.equal(safeSetItem('k', 'v', storage), true);
  assert.equal(safeGetItem('k', storage), 'v');
  safeRemoveItem('k', storage);
  assert.equal(safeGetItem('k', storage), null);
});

test('corrupt skillCategories cache parses to a safe shape (#130)', () => {
  for (const bad of ['{bad', '', null, undefined, 'null', '"x"', '[]', '42', '{"a":null}']) {
    assert.deepEqual(parseSkillCategories(bad), {}, JSON.stringify(bad));
  }
  // Wrong-shaped skills are dropped, valid entries survive.
  assert.deepEqual(
    parseSkillCategories('{"a":{"title":"A","skills":"no"},"b":{"title":"B","skills":[{"name":"C#"},null,"x"]}}'),
    {
      a: { title: 'A', skills: [] },
      b: { title: 'B', skills: [{ name: 'C#' }] },
    },
  );
  const good = { backend: { title: 'Backend', skills: [{ id: 1, name: '.NET' }] } };
  assert.deepEqual(parseSkillCategories(JSON.stringify(good)), good);
});

test('malformed hash does not throw (#130)', () => {
  assert.equal(decodeHashId('#%E0%A4%A'), '%E0%A4%A');
  assert.equal(decodeHashId('#work'), 'work');
  assert.equal(decodeHashId('#caf%C3%A9'), 'café');
  assert.equal(decodeHashId(''), '');
  assert.equal(decodeHashId('#'), '');
  assert.equal(decodeHashId(null), '');
});

test('providers and ScrollToTop use the safe helpers (#130)', async () => {
  const skills = await readFile(join(root, 'src/context/SkillsContext.jsx'), 'utf8');
  assert.match(skills, /parseSkillCategories\(safeGetItem\('skillCategories'\)\)/);
  assert.doesNotMatch(skills, /localStorage\./);

  const theme = await readFile(join(root, 'src/context/ThemeContext.jsx'), 'utf8');
  assert.match(theme, /safeGetItem\(THEME_STORAGE_KEY\)/);
  assert.doesNotMatch(theme, /localStorage\./);

  const scroll = await readFile(join(root, 'src/components/ScrollToTop.jsx'), 'utf8');
  assert.match(scroll, /decodeHashId\(hash\)/);
  assert.doesNotMatch(scroll, /decodeURIComponent/);
});
