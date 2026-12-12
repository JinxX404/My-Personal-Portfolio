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

// Geo fields arrive inside device jsonb (country, country_name, region,
// city) derived server-side from the connection; older rows lack them.
const geoLabel = (value) => (typeof value === 'string' ? value.trim() : '');
const countryOf = (row) => geoLabel(row.device?.country_name) || geoLabel(row.device?.country);
// Region/city names repeat across countries, so qualify with the country.
const placeOf = (row, field) => {
  const place = geoLabel(row.device?.[field]);
  if (!place) return '';
  const country = countryOf(row);
  return country && country !== place ? `${place}, ${country}` : place;
};

// meta numbers come from jsonb; accept numeric strings, reject the rest.
const metaNumber = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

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
    const s = bySession.get(row.session_id) || { views: 0, clicks: 0, customs: 0, engagementMs: 0, maxScroll: 0, first: row.created_at, last: row.created_at, pages: [], visitor: row.visitor_id || '' };
    if (row.event_type === 'page_view') { s.views += 1; s.pages.push(row.path); }
    if (row.event_type === 'click') s.clicks += 1;
    if (row.event_type === 'custom' && row.event_name !== 'scroll_depth' && row.event_name !== 'page_engagement') s.customs += 1;
    if (row.event_name === 'page_engagement') s.engagementMs += Number(row.meta?.engagement_ms) || 0;
    if (row.event_name === 'scroll_depth' || row.event_name === 'page_engagement') s.maxScroll = Math.max(s.maxScroll, Number(row.meta?.scroll_pct) || 0);
    if (String(row.created_at) < String(s.first)) s.first = row.created_at;
    if (String(row.created_at) > String(s.last)) s.last = row.created_at;
    bySession.set(row.session_id, s);
  }
  const sessionList = [...bySession.values()];
  const isEngagedSession = (s) => s.views > 1 || s.clicks > 0 || s.customs > 0 || s.engagementMs >= 10000 || s.maxScroll >= 50;
  const bounced = sessionList.filter((s) => !isEngagedSession(s)).length;
  const engaged = sessionList.filter(isEngagedSession).length;
  const newVisitorIds = new Set(list.filter((r) => r.meta?.is_new_visitor).map((r) => r.visitor_id).filter(Boolean));
  const exitPages = sessionList.map((s) => s.pages[s.pages.length - 1]).filter(Boolean);
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ label: `${String(hour).padStart(2, '0')}:00`, count: 0 }));
  for (const row of views) { const d = new Date(row.created_at); if (!Number.isNaN(d.getTime())) hourly[d.getHours()].count += 1; }

  // Engagement: page_engagement fires per visible segment (hide/show/
  // leave), so sum segments per session+page first — averaging rows
  // directly would give per-segment, not per-page-view, time.
  // Values beyond a day are corrupt, not reading time.
  const engagementByView = new Map();
  list.forEach((row, index) => {
    if (row.event_name !== 'page_engagement') return;
    const ms = metaNumber(row.meta?.engagement_ms);
    if (ms === null || ms < 0 || ms > 24 * 60 * 60 * 1000) return;
    const viewKey = row.session_id || row.visitor_id
      ? `${row.session_id || row.visitor_id}|${row.path || ''}`
      : `row-${index}`;
    engagementByView.set(viewKey, (engagementByView.get(viewKey) || 0) + ms);
  });
  const engagementValues = [...engagementByView.values()].sort((a, b) => a - b);
  const engagementSamples = engagementValues.length;
  const avgEngagementMs = engagementSamples
    ? Math.round(engagementValues.reduce((sum, ms) => sum + ms, 0) / engagementSamples)
    : 0;
  const medianEngagementMs = engagementSamples
    ? Math.round(engagementSamples % 2
      ? engagementValues[(engagementSamples - 1) / 2]
      : (engagementValues[engagementSamples / 2 - 1] + engagementValues[engagementSamples / 2]) / 2)
    : 0;

  // Scroll depth: scroll_depth fires per threshold crossed and
  // page_engagement carries the final max, so take the max per
  // session+page (one page view) before counting who reached each depth.
  const scrollMaxByView = new Map();
  list.forEach((row, index) => {
    if (row.event_name !== 'scroll_depth' && row.event_name !== 'page_engagement') return;
    const pct = metaNumber(row.meta?.scroll_pct);
    if (pct === null) return;
    const clamped = Math.min(100, Math.max(0, pct));
    const viewKey = row.session_id || row.visitor_id
      ? `${row.session_id || row.visitor_id}|${row.path || ''}`
      : `row-${index}`;
    if (clamped > (scrollMaxByView.get(viewKey) ?? -1)) scrollMaxByView.set(viewKey, clamped);
  });
  const scrollMaxes = [...scrollMaxByView.values()];
  const scrollSamples = scrollMaxes.length;
  const scrollDepth = [25, 50, 75, 90].map((threshold) => {
    const count = scrollMaxes.filter((pct) => pct >= threshold).length;
    return { threshold, count, pct: scrollSamples ? Math.round((count / scrollSamples) * 100) : 0 };
  });
  const avgScrollPct = scrollSamples
    ? Math.round((scrollMaxes.reduce((sum, pct) => sum + pct, 0) / scrollSamples) * 10) / 10
    : 0;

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
    topCountries: topCountsDistinct(list, countryOf, (r) => r.visitor_id || r.session_id),
    topRegions: topCountsDistinct(list, (r) => placeOf(r, 'region'), (r) => r.visitor_id || r.session_id),
    topCities: topCountsDistinct(list, (r) => placeOf(r, 'city'), (r) => r.visitor_id || r.session_id),
    avgEngagementMs,
    medianEngagementMs,
    engagementSamples,
    scrollDepth,
    avgScrollPct,
    scrollSamples,
    utmSources: topCountsDistinct(list, (r) => r.utm?.utm_source, (r) => r.session_id || r.visitor_id),
    utmCampaigns: topCountsDistinct(list, (r) => r.utm?.utm_campaign, (r) => r.session_id || r.visitor_id),
    eventNames: topCounts(list, (r) => r.event_name || r.event_type),
    recent: [...list]
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .slice(0, 50),
  };
}
