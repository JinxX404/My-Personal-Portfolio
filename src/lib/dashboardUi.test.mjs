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
  assert.ok(manager.includes('label="Recent activity pages"'));
  assert.ok(manager.includes("aria-current={n === page ? 'page' : undefined}"));
});

test('devices/browsers/OS use share panels with percentages', () => {
  for (const title of ['Devices', 'Browsers', 'Operating systems', 'Countries']) {
    assert.ok(manager.includes(`title="${title}"`), title);
  }
  assert.ok(manager.includes('an-share-avatar'));
  assert.ok(manager.includes('share of total') || manager.includes('share-width'));
  assert.ok(css.includes('.an-share-row') && css.includes('.an-pager-btn'));
});

test('every data list paginates so cards never stretch the page', () => {
  assert.ok(manager.includes('const PANEL_PAGE_SIZE = 5'));
  assert.ok(manager.includes('function usePagination(items, pageSize = PANEL_PAGE_SIZE, resetKey'));
  assert.ok(manager.includes('useEffect(() => { setPage(1); }, [resetKey])'));
  assert.ok(manager.includes('const current = Math.min(page, totalPages)'));
  // BarList + ShareList (all own + GA panels) render pageItems + Pager
  assert.ok((manager.match(/pageItems\.map/g) || []).length >= 4);
  assert.ok(manager.includes('label={`${title} pages`}'));
  // channels, sources, mini clicked/referrers, journeys
  for (const label of ['Traffic channels pages', 'Source conversion pages', 'Clicked elements pages', 'Referrers pages', 'Recent journeys pages']) {
    assert.ok(manager.includes(`label="${label}"`) || manager.includes(`label={\`${label}`) || manager.includes(label), label);
  }
  assert.ok(manager.includes('usePagination(sessions, 6, resetKey)'));
  // no unbounded slice caps left in render
  assert.ok(!manager.includes('.slice(0, 5).map'));
  assert.ok(!manager.includes('recentSessions.slice(0, 6)'));
  // reset keys: range for own lists, GA fetch time for GA lists
  assert.ok(manager.includes('resetKey={range}'));
  assert.ok(manager.includes("resetKey={data.fetchedAt || ''}"));
  // pager numbers windowed
  assert.ok(manager.includes('totalPages <= 7'));
});

test('GA section survives a malformed payload instead of crashing the dashboard', () => {
  // Sibling GA lists already guard Array.isArray + item?.label; top
  // pages dereferenced item.label directly, so one null item (or a
  // non-array topPages from a mangled response) crashed the whole
  // admin page. propertyId rendered raw would crash React the same
  // way if it ever arrived as an object.
  assert.ok(manager.includes('(Array.isArray(data.topPages) ? data.topPages : [])'));
  assert.ok(manager.includes(".filter((item) => item && typeof item === 'object')"));
  assert.ok(!manager.includes('(data.topPages || []).map'));
  assert.ok(manager.includes("typeof data.propertyId === 'string'"));
});

test('AUD-048 and AUD-055: Delta invert, EN share guard, CSV rangeLoaded, Search Console error, responsive breakpoint', () => {
  assert.match(manager, /invert \? 'an-delta-bad' : 'an-delta-good'/);
  assert.match(manager, /enSharePct == null \? '—' : `\$\{enSharePct\}%`/);
  assert.match(manager, /const effectiveRangeId = rangeLoaded \|\| range/);
  assert.match(manager, /analyticsCsvFilename\(effectiveRangeId\)/);
  assert.match(manager, /setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 1000\)/);
  assert.match(manager, /withListTotal\(stats\.projectLinks,/);
  assert.match(manager, /Refresh failed: \{state\.error\} Showing previous data\./);
  assert.match(manager, /AbortSignal\.timeout/);
  assert.match(manager, /an-bento-6/);
  assert.match(manager, /<h1 className="an-title">Analytics<\/h1>/);
  assert.match(css, /@media \(max-width: 1023px\)/);
  assert.match(css, /\.an-bento\.an-bento-6/);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)/);
});
