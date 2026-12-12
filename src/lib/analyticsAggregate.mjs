// Pure aggregation for the admin analytics dashboard (issue #91).
// Input: analytics_events rows (see migration 015). No DOM, no fetch,
// so node tests cover every number the dashboard shows.

// Local calendar day (owner reads the dashboard in Egypt time; UTC
// bucketing shifted late-evening activity into the next day).
const dayKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// Referrer/utm/device repeat on every event of a session; counting
// events would let one active visitor outweigh twenty quiet ones.
// These breakdowns count distinct sessions (or visitors) instead.
function topCountsDistinct(rows, keyOf, distinctOf, limit = 10) {
  const seen = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    const distinct = distinctOf(row);
    if (!key || !distinct) continue;
    if (!seen.has(key)) seen.set(key, new Set());
    seen.get(key).add(distinct);
  }
  return [...seen.entries()]
    .map(([label, set]) => ({ label, count: set.size }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
}

function topCounts(rows, keyOf, limit = 10) {
  const counts = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
}

// CV button fires custom cv_download (its href is the PDF, not /cv);
// shared /cv links are plain clicks. Counting both, once each.
const isCvClick = (row) =>
  (row.event_type === 'custom' && row.event_name === 'cv_download') ||
  (row.event_type === 'click' &&
    (row.element?.href || '').split(/[?#]/)[0].endsWith('/cv'));

const isContactClick = (row) => {
  if (row.event_type !== 'click') return false;
  const href = row.element?.href || '';
  return (
    href.startsWith('mailto:') ||
    href.startsWith('tel:') ||
    href.includes('wa.me') ||
    href.includes('whatsapp')
  );
  // Custom contact_click events mirror these same anchor clicks, so
  // counting them too would double every WhatsApp/email tap.
};

/**
 * Aggregate event rows into everything the dashboard renders.
 * `now` is injectable for tests; perDay covers the last `days` local days
 * ending today (days=0 means: every day present in the rows).
 */
export function aggregateEvents(rows = [], { days = 7, now = new Date() } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const views = list.filter((r) => r.event_type === 'page_view');
  const clicks = list.filter((r) => r.event_type === 'click');

  const visitors = new Set(list.map((r) => r.visitor_id).filter(Boolean));
  const sessions = new Set(list.map((r) => r.session_id).filter(Boolean));

  // Per-day series, oldest first, zero-filled inside the window.
  const byDay = new Map();
  for (const row of list) {
    const key = dayKey(row.created_at);
    if (!key) continue;
    const entry = byDay.get(key) || { day: key, views: 0, clicks: 0, visitors: new Set() };
    if (row.event_type === 'page_view') entry.views += 1;
    if (row.event_type === 'click') entry.clicks += 1;
    if (row.visitor_id) entry.visitors.add(row.visitor_id);
    byDay.set(key, entry);
  }
  let perDay;
  if (days > 0) {
    perDay = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = dayKey(date);
      const entry = byDay.get(key) || { day: key, views: 0, clicks: 0, visitors: new Set() };
      perDay.push({ day: key, views: entry.views, clicks: entry.clicks, visitors: entry.visitors.size });
    }
  } else {
    perDay = [...byDay.values()]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((e) => ({ day: e.day, views: e.views, clicks: e.clicks, visitors: e.visitors.size }));
  }

  const langCounts = { en: 0, ar: 0, other: 0 };
  for (const row of views) {
    if (row.lang === 'ar' || /^\/ar(\/|$)/.test(row.path || '')) langCounts.ar += 1;
    else if (row.lang === 'en' || row.path) langCounts.en += 1;
    else langCounts.other += 1;
  }

  const referrerHost = (row) => {
    const ref = row.referrer || '';
    if (!ref) return '(direct)';
    // Same-site referrers are stored as paths by sanitizeHref.
    if (ref.startsWith('/')) return '(internal)';
    try {
      const host = new URL(ref).hostname;
      return host === 'moatazz.site' ? '(internal)' : host;
    } catch {
      return ref.slice(0, 60);
    }
  };

  // Session-level quality metrics (GA-comparable definitions).
  const bySession = new Map();
  for (const row of list) {
    if (!row.session_id) continue;
    const s = bySession.get(row.session_id) || { views: 0, clicks: 0, customs: 0, first: row.created_at, last: row.created_at, pages: [], visitor: row.visitor_id || '' };
    if (row.event_type === 'page_view') { s.views += 1; s.pages.push(row.path); }
    if (row.event_type === 'click') s.clicks += 1;
    if (row.event_type === 'custom') s.customs += 1;
    if (String(row.created_at) < String(s.first)) s.first = row.created_at;
    if (String(row.created_at) > String(s.last)) s.last = row.created_at;
    bySession.set(row.session_id, s);
  }
  const sessionList = [...bySession.values()];
  const bounced = sessionList.filter((s) => s.views <= 1 && s.clicks === 0 && s.customs === 0).length;
  const engaged = sessionList.filter((s) => s.views > 1 || s.clicks > 0 || s.customs > 0).length;
  const newVisitorIds = new Set(list.filter((r) => r.meta?.is_new_visitor).map((r) => r.visitor_id).filter(Boolean));
  const exitPages = sessionList.map((s) => s.pages[s.pages.length - 1]).filter(Boolean);
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ label: `${String(hour).padStart(2, '0')}:00`, count: 0 }));
  for (const row of views) { const d = new Date(row.created_at); if (!Number.isNaN(d.getTime())) hourly[d.getHours()].count += 1; }

  return {
    totalEvents: list.length,
    viewsPerSession: sessions.size ? Math.round((views.length / sessions.size) * 100) / 100 : 0,
    bounceRate: sessionList.length ? Math.round((bounced / sessionList.length) * 100) : 0,
    engagedSessions: engaged,
    newVisitors: newVisitorIds.size,
    returningVisitors: Math.max(0, visitors.size - newVisitorIds.size),
    hourlyViews: hourly,
    topExitPages: topCounts(exitPages.map((path) => ({ path })), (r) => r.path),
    topSections: topCounts(clicks, (r) => r.element?.section),
    screenSizes: topCountsDistinct(list, (r) => (r.device?.screen ? `${r.device.screen}px` : ''), (r) => r.visitor_id || r.session_id),
    utmMediums: topCountsDistinct(list, (r) => r.utm?.utm_medium, (r) => r.session_id || r.visitor_id),
    contactMethods: topCounts(list.filter((r) => r.event_name === 'contact_click'), (r) => r.meta?.method || 'unknown'),
    recentSessions: sessionList
      .sort((a, b) => String(b.last).localeCompare(String(a.last)))
      .slice(0, 10)
      .map((s) => ({ first: s.first, last: s.last, views: s.views, clicks: s.clicks, pages: s.pages.slice(0, 6) })),
    visitors: visitors.size,
    sessions: sessions.size,
    pageViews: views.length,
    clicks: clicks.length,
    cvDownloads: list.filter(isCvClick).length,
    contactClicks: list.filter(isContactClick).length,
    leads: list.filter((r) => r.event_name === 'generate_lead').length,
    perDay,
    langSplit: langCounts,
    topPages: topCounts(views, (r) => r.path),
    topClicks: topCounts(clicks, (r) => {
      const text = (r.element?.text || '').trim();
      const href = (r.element?.href || '').trim();
      return text && href ? `${text} → ${href}` : text || href || r.event_name;
    }, 15),
    topReferrers: topCountsDistinct(views, referrerHost, (r) => r.session_id || r.visitor_id),
    devices: topCountsDistinct(list, (r) => r.device?.type, (r) => r.visitor_id || r.session_id),
    browsers: topCountsDistinct(list, (r) => r.device?.browser, (r) => r.visitor_id || r.session_id),
    operatingSystems: topCountsDistinct(list, (r) => r.device?.os, (r) => r.visitor_id || r.session_id),
    utmSources: topCountsDistinct(list, (r) => r.utm?.utm_source, (r) => r.session_id || r.visitor_id),
    utmCampaigns: topCountsDistinct(list, (r) => r.utm?.utm_campaign, (r) => r.session_id || r.visitor_id),
    eventNames: topCounts(list, (r) => r.event_name || r.event_type),
    recent: [...list]
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .slice(0, 50),
  };
}
