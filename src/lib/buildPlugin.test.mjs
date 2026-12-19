import assert from 'node:assert/strict';
import test from 'node:test';
import { onPostBuild, onPreBuild } from '../../netlify/plugins/cache-build-assets/index.js';

test('local Netlify asset cache plugin loads as ESM and calls the cache API', async () => {
  const calls = [];
  const logs = [];
  const originalLog = console.log;
  console.log = (...args) => logs.push(args.join(' '));
  try {
    const utils = {
      cache: {
        restore: async (path) => { calls.push(['restore', path]); return true; },
        save: async (path) => { calls.push(['save', path]); return false; },
      },
    };
    await onPreBuild({ utils });
    await onPostBuild({ utils });
  } finally {
    console.log = originalLog;
  }

  assert.deepEqual(calls, [['restore', '.assets-cache'], ['save', '.assets-cache']]);
  assert.match(logs[0], /restored \.assets-cache/);
  assert.match(logs[1], /nothing to save/);
});
