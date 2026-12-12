import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const manager = await readFile(
  new URL('../pages/admin-dashboard/components/AnalyticsManager.jsx', import.meta.url), 'utf8',
);
const css = await readFile(new URL('../styles/admin-d.css', import.meta.url), 'utf8');

test('recent activity paginates 15 per page and resets on range change', () => {
  assert.ok(manager.includes('useEffect(() => { setRecentPage(1); }, [range])'));
  assert.ok(manager.includes('Math.ceil(stats.recent.length / 15)'));
  assert.ok(manager.includes('← Prev') && manager.includes('Next →'));
  assert.ok(manager.includes('aria-label="Recent activity pages"'));
  assert.ok(manager.includes('aria-current={page === recentPage'));
});

test('devices/browsers/OS use share panels with percentages', () => {
  for (const title of ['Devices', 'Browsers', 'Operating systems', 'Countries']) {
    assert.ok(manager.includes(`<ShareList title="${title}"`), title);
  }
  assert.ok(manager.includes('an-share-avatar'));
  assert.ok(manager.includes('share of total') || manager.includes('share-width'));
  assert.ok(css.includes('.an-share-row') && css.includes('.an-pager-btn'));
});
