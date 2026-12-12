import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminEmpty, SectionHeader } from 'components/admin/AdminPrimitives';
import { getSupabase, isSupabaseConfigured } from 'lib/supabase';
import { aggregateEvents, cairoDayStartMs, projectPathLabel, scrubProjectIds } from 'lib/analyticsAggregate.mjs';

// Admin analytics (issue #91): phase 1 is everything the own collector
// recorded — visits, views, every click, sources, devices — aggregated
// client-side from analytics_events (migration 015). Phase 2 adds the
// Google Analytics history section below, served admin-only by
// /.netlify/functions/ga-history. Admin copy is English, matching the
// rest of the admin CMS.
//
// Layout (owner-chosen Variant 2): story headline + funnel tiles with
// previous-period deltas, daily chart, bento KPI tiles, top pages /
// clicked / referrers, journey cards, hourly heatmap, then every
// remaining breakdown. Nothing from the old dashboard is dropped.
// Project detail paths (/projects/<uuid>) are labelled with the
// project title only; no UUID is ever rendered anywhere (owner rule),
// including secondary text and tooltips.

const RANGES = [
  { id: 'today', label: 'Today', days: 1 },
  { id: '7d', label: '7d', days: 7 },
  { id: '28d', label: '28d', days: 28 },
  { id: 'all', label: 'All time', days: 0 },
];
const MAX_ROWS = 10000;

const formatWhen = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    timeZone: 'Africa/Cairo', // buckets are Cairo days; times must agree
  }).format(date);
};

const formatDuration = (ms, samples) => {
  if (!samples || !Number.isFinite(ms) || ms < 0) return '—';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
};

const num = (value) => (typeof value === 'number' && Number.isFinite(value)
  ? value.toLocaleString('en-GB')
  : typeof value === 'string' ? value : '0');
const safeCount = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
const safeItems = (items) => {
  const merged = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label ?? '');
    const existing = merged.get(label);
    if (existing) existing.count += safeCount(item.count);
    else merged.set(label, { ...item, label, count: safeCount(item.count) });
  }
  return [...merged.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

// Every data list paginates (owner rule): panels show 5 rows, recent
// activity 15, so no card stretches the page as data grows. Page resets
// when resetKey changes (range / GA refresh) and clamps when data shrinks.
const PANEL_PAGE_SIZE = 5;
function usePagination(items, pageSize = PANEL_PAGE_SIZE, resetKey = '') {
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [resetKey]);
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, totalPages);
  // Clamp the stored page too, or regrowing data jumps back to a
  // stale page the user never chose for this dataset.
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);
  const start = (current - 1) * pageSize;
  return { page: current, setPage, totalPages, start, pageItems: items.slice(start, start + pageSize) };
}

const Pager = ({ page, totalPages, onPage, label }) => {
  if (totalPages <= 1) return null;
  // Windowed page numbers so the pager itself never stretches.
  const windowPages = totalPages <= 7
    ? Array.from({ length: totalPages }, (_, i) => i + 1)
    : [...new Set([1, page - 1, page, page + 1, totalPages].filter((n) => n >= 1 && n <= totalPages))]
      .sort((a, b) => a - b)
      .flatMap((n, i, arr) => (i > 0 && n - arr[i - 1] > 1 ? ['…', n] : [n]));
  return (
    <nav className="an-pager" aria-label={label}>
      <button type="button" className="an-pager-btn" disabled={page <= 1} onClick={() => onPage(Math.max(1, page - 1))}>
        ← Prev
      </button>
      {windowPages.map((n, i) => (n === '…' ? (
        <span key={`gap-${i}`} className="an-pager-gap" aria-hidden="true">…</span>
      ) : (
        <button
          key={n} type="button"
          className={`an-pager-btn${n === page ? ' an-pager-current' : ''}`}
          aria-current={n === page ? 'page' : undefined}
          aria-label={`Page ${n}`}
          onClick={() => onPage(n)}
        >
          {n}
        </button>
      )))}
      <button type="button" className="an-pager-btn" disabled={page >= totalPages} onClick={() => onPage(Math.min(totalPages, page + 1))}>
        Next →
      </button>
    </nav>
  );
};

/** Previous-period delta: ▲ +12% vs previous. `invert` when down is good. */
const Delta = ({ current, previous, invert = false, suffix = '% vs previous', points = false }) => {
  if (previous == null) return null;
  if (previous === 0 && current === 0) return <p className="an-delta an-delta-flat">— vs previous</p>;
  if (previous === 0 && !points) return <p className="an-delta an-delta-good">▲ new vs previous</p>;
  // points: percentage-point / second difference, not percent change.
  const rawDelta = points ? current - previous : ((current - previous) / previous) * 100;
  const delta = Math.abs(rawDelta) < 1 && rawDelta !== 0 ? Math.round(rawDelta * 10) / 10 : Math.round(rawDelta);
  if (delta === 0) return <p className="an-delta an-delta-flat">— 0{suffix}</p>;
  const good = invert ? delta < 0 : delta > 0;
  return (
    <p className={`an-delta ${good ? 'an-delta-good' : 'an-delta-bad'}`}>
      {delta > 0 ? '▲' : '▼'} {delta > 0 ? '+' : ''}{num(delta)}{suffix}
    </p>
  );
};

const Tile = ({ label, value, hint, delta }) => (
  <div className="an-tile">
    <p className="an-tile-label">{label}</p>
    <div className="an-tile-value">{num(value)}</div>
    {hint ? <p className="an-tile-hint">{hint}</p> : null}
    {delta}
  </div>
);

const BarList = ({ title, items: rawItems = [], empty = 'Nothing yet', pageSize = PANEL_PAGE_SIZE, resetKey = '', total: totalProp }) => {
  const items = safeItems(rawItems);
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = Number.isFinite(totalProp) ? totalProp : Number.isFinite(rawItems?.total) ? rawItems.total : items.reduce((sum, i) => sum + (i.count || 0), 0);
  const { page, setPage, totalPages, start, pageItems } = usePagination(items, pageSize, resetKey);
  return (
    <div className="an-panel">
      <p className="an-panel-title">
        <span>{title}</span>
        {items.length > pageSize ? <span className="an-chip">{start + 1}–{start + pageItems.length} of {items.length}</span> : null}
      </p>
      {items.length === 0 ? <p style={{ fontSize: 13, opacity: 0.7 }}>{empty}</p> : pageItems.map((item, i) => (
        <div key={`${item.label}-${start + i}`} className="an-bar-row">
          <div className="an-bar-head">
            <span className="an-bar-label" title={item.label}>
              {item.label}
            </span>
            <strong>{num(item.count)}{total > 0 ? <span className="an-bar-pct"> · {Math.round((item.count / total) * 100)}%</span> : null}</strong>
          </div>
          <div className="an-bar-track">
            <div className="an-bar-fill" style={{ width: `${Math.round((item.count / max) * 100)}%` }} />
          </div>
        </div>
      ))}
      <Pager page={page} totalPages={totalPages} onPage={setPage} label={`${title} pages`} />
    </div>
  );
};

// Categorical share panel (devices / browsers / OS / places): initials
// avatar in a categorical colour, distinct-visitor count, share % and a
// share-width bar (width = share of total, so lengths compare honestly).
const SHARE_COLORS = ['#FF6A3D', '#1F8A8A', '#D9A441', '#8A5BA6', '#3D6BFF', '#4C9A52', '#D95D7A', '#7A7568'];
const shareInitials = (label) => String(label || '?')
  .replace(/\(in-app\)/i, '')
  .trim()
  .split(/\s+/)
  .slice(0, 2)
  .map((word) => word[0]?.toUpperCase() || '')
  .join('') || '?';
const DEVICE_GLYPHS = { mobile: '▯', tablet: '▭', desktop: '▢' };

const ShareList = ({ title, items: rawItems = [], empty = 'Nothing yet', unit = 'visitors', glyphs = false, pageSize = PANEL_PAGE_SIZE, resetKey = '', total: totalProp }) => {
  const items = safeItems(rawItems);
  const total = Number.isFinite(totalProp) ? totalProp : Number.isFinite(rawItems?.total) ? rawItems.total : items.reduce((sum, i) => sum + (i.count || 0), 0);
  const { page, setPage, totalPages, start, pageItems } = usePagination(items, pageSize, resetKey);
  return (
    <div className="an-panel">
      <p className="an-panel-title">
        <span>{title}</span>
        {total > 0 ? <span className="an-chip">{num(total)} {unit}</span> : null}
      </p>
      {items.length === 0 ? <p style={{ fontSize: 13, opacity: 0.7 }}>{empty}</p> : pageItems.map((item, i) => {
        const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
        const color = SHARE_COLORS[(start + i) % SHARE_COLORS.length];
        return (
          <div key={`${item.label}-${start + i}`} className="an-share-row">
            <span className="an-share-avatar" style={{ background: color }} aria-hidden="true">
              {glyphs ? (DEVICE_GLYPHS[String(item.label).toLowerCase()] || shareInitials(item.label)) : shareInitials(item.label)}
            </span>
            <div className="an-share-main">
              <div className="an-bar-head">
                <span className="an-bar-label" title={item.label}>{item.label}</span>
                <strong>{num(item.count)} <span className="an-bar-pct">· {pct}%</span></strong>
              </div>
              <div
                className="an-bar-track" role="img"
                aria-label={`${item.label}: ${item.count} ${unit}, ${pct}%`}
              >
                <div className="an-bar-fill" style={{ width: `${pct}%`, background: color }} />
              </div>
            </div>
          </div>
        );
      })}
      <Pager page={page} totalPages={totalPages} onPage={setPage} label={`${title} pages`} />
    </div>
  );
};

// Compact label/count rows (traffic sources, mini clicked/referrers).
const MiniList = ({ items: rawItems = [], empty = 'Nothing yet', label, resetKey = '' }) => {
  const items = safeItems(rawItems);
  const { page, setPage, totalPages, start, pageItems } = usePagination(items, PANEL_PAGE_SIZE, resetKey);
  if (items.length === 0) return <p className="an-tile-hint">{empty}</p>;
  return (
    <>
      {items.length > PANEL_PAGE_SIZE ? <p className="an-tile-hint">{start + 1}–{start + pageItems.length} of {items.length}</p> : null}
      {pageItems.map((item, i) => (
        <div key={`${item.label}-${start + i}`} className="an-bar-head" style={{ marginBottom: 6 }}>
          <span className="an-bar-label" title={item.label}>{item.label}</span>
          <strong>{num(item.count)}</strong>
        </div>
      ))}
      <Pager page={page} totalPages={totalPages} onPage={setPage} label={label} />
    </>
  );
};

const ChannelList = ({ channels = [], sessions = 0, resetKey = '' }) => {
  const { page, setPage, totalPages, pageItems } = usePagination(channels, PANEL_PAGE_SIZE, resetKey);
  return (
    <>
      {pageItems.map((c) => (
        <div key={c.channel} className="an-bar-row">
          <div className="an-bar-head">
            <span className="an-bar-label">{c.channel}</span>
            <strong>{num(c.sessions)}</strong>
          </div>
          <div className="an-bar-track">
            <div
              className="an-bar-fill"
              style={{ width: `${Math.round((c.sessions / Math.max(1, sessions)) * 100)}%` }}
            />
          </div>
          <p className="an-tile-hint">
            {num(c.contactClicks)} contact · {num(c.leads)} leads · {num(c.cvDownloads)} CV
          </p>
        </div>
      ))}
      <Pager page={page} totalPages={totalPages} onPage={setPage} label="Traffic channels pages" />
    </>
  );
};

const Journeys = ({ sessions = [], titlesById, resetKey = '' }) => {
  const { page, setPage, totalPages, start, pageItems } = usePagination(sessions, 6, resetKey);
  return (
    <>
      <div className="an-journeys">
        {pageItems.map((s, i) => (
          <div key={`${s.first}-${start + i}`} className="an-journey">
            <p className="an-tile-label">
              {formatWhen(s.first)}
              {s.source ? ` · ${s.source.channel === 'Direct/unknown' ? 'Direct/unknown' : `${scrubProjectIds(s.source.source, titlesById)} · ${s.source.channel}`}` : ''}
            </p>
            <p className="an-journey-path">
              {s.pages.map((path) => projectPathLabel(path, titlesById).label).join(' → ') || '(no page view)'}
              {s.pagesTotal > s.pages.length ? ` → +${s.pagesTotal - s.pages.length} more` : ''}
            </p>
            <p className="an-tile-hint">{num(s.views)} views · {num(s.clicks)} clicks</p>
          </div>
        ))}
      </div>
      <Pager page={page} totalPages={totalPages} onPage={setPage} label="Recent journeys pages" />
    </>
  );
};

const ScrollDepthList = ({ scrollDepth = [], samples = 0, avgScrollPct = 0 }) => (
  <div className="an-panel">
    <p className="an-panel-title">Scroll depth (page views reaching)</p>
    {samples === 0 ? (
      <p style={{ fontSize: 13, opacity: 0.7 }}>No scroll data yet</p>
    ) : (
      <>
        {scrollDepth.map((item) => (
          <div key={item.threshold} className="an-bar-row">
            <div className="an-bar-head">
              <span>{item.threshold}% of page</span>
              <strong>{num(item.count)} · {item.pct}%</strong>
            </div>
            <div className="an-bar-track">
              <div className="an-bar-fill" style={{ width: `${item.pct}%` }} />
            </div>
          </div>
        ))}
        <p className="an-tile-hint">
          Average deepest scroll {avgScrollPct}% across {num(samples)} measured page view{samples === 1 ? '' : 's'}
        </p>
      </>
    )}
  </div>
);

const DayChart = ({ perDay, title = 'Daily views', dashedLabel = 'clicks' }) => {
  const width = 720;
  const height = 180;
  const max = Math.max(1, ...perDay.map((d) => Math.max(d.views, d.clicks)));
  const step = perDay.length > 1 ? width / (perDay.length - 1) : width;
  const x = (i) => (perDay.length === 1 ? width / 2 : i * step);
  const y = (value) => height - 18 - (value / max) * (height - 42);
  const points = (key) => perDay.map((d, i) => `${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
  const area = perDay.length
    ? `M${x(0).toFixed(1)},${height - 18} ${perDay.map((d, i) => `L${x(i).toFixed(1)},${y(d.views).toFixed(1)}`).join(' ')} L${x(perDay.length - 1).toFixed(1)},${height - 18} Z`
    : '';
  const avg = perDay.length ? perDay.reduce((sum, d) => sum + d.views, 0) / (perDay.totalDays || perDay.length) : 0;
  const totalViews = perDay.reduce((sum, d) => sum + d.views, 0);
  return (
    <div className="an-panel">
      <p className="an-panel-title">
        <span>{title}</span>
        {perDay.length > 1 ? <span className="an-chip">Avg {avg.toFixed(1)} / day</span> : null}
      </p>
      {perDay.length === 0 ? <p style={{ fontSize: 13, opacity: 0.7 }}>Nothing yet</p> : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label={`${title}: ${totalViews} views over ${perDay.totalDays || perDay.length} days, average ${avg.toFixed(1)} per day`}
        >
          <path d={area} fill="#FF6A3D" opacity="0.16" />
          <polyline fill="none" stroke="#FF6A3D" strokeWidth="2.5" points={points('views')} />
          <polyline fill="none" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="5 4" opacity="0.45" points={points('clicks')} />
          {perDay.map((d, i) => (
            <circle key={`pt-${d.day}`} cx={x(i)} cy={y(d.views)} r="3" fill="#FF6A3D" />
          ))}
          {perDay.map((d, i) => (
            <text
              key={`${d.day}-${i}`} x={x(i)} y={height - 4} fontSize="10" fill="currentColor" opacity="0.6"
              textAnchor={i === 0 ? 'start' : i === perDay.length - 1 ? 'end' : 'middle'}
            >
              {perDay.length <= 14 || i % Math.ceil(perDay.length / 14) === 0 ? d.day.slice(5) : ''}
            </text>
          ))}
        </svg>
      )}
      <p className="an-tile-hint">Views (orange) + {dashedLabel} (dashed)</p>
    </div>
  );
};

const HourlyHeatmap = ({ hourlyViews = [] }) => {
  const max = Math.max(1, ...hourlyViews.map((h) => h.count));
  return (
    <div className="an-panel">
      <p className="an-panel-title">Hourly activity (views by hour)</p>
      <div
        className="an-heat" role="img"
        aria-label={`Views by hour: ${hourlyViews.filter((h) => h.count > 0).map((h) => `${h.label} ${h.count}`).join(', ') || 'none yet'}`}
      >
        {hourlyViews.map((h) => (
          <div
            key={h.label} className="an-heat-cell" title={`${h.label} — ${h.count} views`}
            style={h.count ? { background: `rgba(255, 106, 61, ${0.18 + 0.82 * (h.count / max)})` } : undefined}
          />
        ))}
      </div>
      <div className="an-heat-labels" aria-hidden="true">
        {hourlyViews.filter((_, i) => i % 2 === 0).map((h) => <span key={h.label}>{h.label.slice(0, 2)}</span>)}
      </div>
    </div>
  );
};

const SplitTile = ({ label, aLabel, aValue, bLabel, bValue, otherValue = 0 }) => {
  const total = aValue + bValue + otherValue;
  const aPct = total > 0 ? Math.round((aValue / total) * 100) : 0;
  const bPct = total > 0 ? Math.round((bValue / total) * 100) : 0;
  return (
    <div className="an-tile">
      <p className="an-tile-label">{label}</p>
      <div className="an-tile-value">{total > 0 ? `${aPct}%` : '—'}</div>
      <div className="an-split" role="img" aria-label={total > 0 ? `${aLabel} ${aPct}%, ${bLabel} ${bPct}%${otherValue > 0 ? `, Other ${Math.round((otherValue / total) * 100)}%` : ''}` : 'No data yet'}>
        <div className="an-split-a" style={{ width: `${total > 0 ? aPct : 0}%` }} />
        <div className="an-split-b" style={{ width: `${total > 0 ? bPct : 0}%` }} />
      </div>
      <p className="an-tile-hint">
        {aLabel} {num(aValue)} · {bLabel} {num(bValue)}
        {otherValue > 0 ? ` · Other ${num(otherValue)}` : ''}
      </p>
    </div>
  );
};

// Phase 2: GA4 history via the admin-only ga-history function.
const GaHistorySection = ({ titlesById }) => {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const loadSeqRef = useRef(0);

  const load = useCallback(async (refresh = false) => {
    const seq = ++loadSeqRef.current;
    setState((prev) => ({ status: 'loading', data: prev.data, error: null }));
    try {
      const supabase = await getSupabase();
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      const response = await fetch(`/.netlify/functions/ga-history${refresh ? '?refresh=1' : ''}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const body = await response.json().catch(() => ({}));
      if (seq !== loadSeqRef.current) return;
      if (!response.ok) throw new Error(body.error || 'Google Analytics history could not be loaded.');
      if (!body.configured) {
        setState({ status: 'unconfigured', data: null, error: null, diagnostics: body.diagnostics || null });
        return;
      }
      setState({ status: 'ready', data: body && typeof body === 'object' ? body : {}, error: null });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setState((prev) => ({
        status: prev.data ? 'ready' : 'error',
        data: prev.data,
        error: err?.message || 'Google Analytics history could not be loaded.',
      }));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const data = state.data;
  const summary28 = data?.summaries?.last28Days || { users: 0, sessions: 0, views: 0, events: 0 };
  const eventItems = (Array.isArray(data?.events) ? data.events : [])
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      label: scrubProjectIds(item.method ? `${item.label} · ${item.method}` : String(item.label ?? ''), titlesById),
      count: safeCount(item.count),
    }));
  const perDay = (Array.isArray(data?.daily) ? data.daily : [])
    .filter((d) => d && typeof d === 'object' && typeof d.date === 'string')
    .map((d) => ({ day: d.date, views: safeCount(d.views), clicks: safeCount(d.events) }));

  return (
    <div style={{ marginTop: 10 }}>
      <SectionHeader
        title="Google Analytics history"
        right={(
          <button type="button" className="a-btn a-btn-secondary" onClick={() => load(true)}>Refresh GA</button>
        )}
      />
      {state.status === 'loading' && !data ? <p className="a-mono" role="status">Loading Google Analytics…</p> : null}
      {state.error && data ? <p className="an-tile-hint" role="alert">Refresh failed: {state.error} Showing previous data.</p> : null}
      {data?.stale ? <p className="an-tile-hint" role="alert">Google Analytics data is stale (last fetched {formatWhen(data.fetchedAt)}).</p> : null}
      {Array.isArray(data?.warnings) && data.warnings.length ? <p className="an-tile-hint" role="alert">Some GA panels could not load: {data.warnings.join(', ')}.</p> : null}
      {state.status === 'unconfigured' ? (
        <AdminEmpty
          title="Google Analytics history not connected yet"
          description={`Create a Google Cloud service account, add its email as a Viewer on the GA4 property, then set GA_SERVICE_ACCOUNT_JSON in Netlify environment variables (Functions scope) and redeploy. Your own collector numbers above keep working without it.${state.diagnostics ? ` Server diagnostic: ${{
            missing: 'the variable is empty in Production',
            too_short: 'the variable value is too short to be a service account key',
            missing_email: 'no service account email found in the variable',
            missing_key: 'no private key found in the variable',
            parse_failed: 'email and key are present but could not be parsed',
          }[state.diagnostics.reason] || 'unknown'} (length ${state.diagnostics.lengthBucket || '?'}, starts ${state.diagnostics.firstChar || '?'}, ends ${state.diagnostics.lastChar || '?'}).` : ''}`}
        />
      ) : null}
      {state.status === 'error' ? (
        <AdminEmpty title="Google Analytics history unavailable" description={state.error} />
      ) : null}
      {(state.status === 'ready' || state.status === 'loading') && data ? (
        <div className="an-wrap">
          <p className="an-tile-hint">
            Last 28 days from GA4 property {typeof data.propertyId === 'string' || typeof data.propertyId === 'number' ? data.propertyId : ''}
            {data.fetchedAt ? ` · fetched ${formatWhen(data.fetchedAt)}` : ''}
            {' '}· today: {num(data.summaries?.today?.users ?? 0)} users / {num(data.summaries?.today?.views ?? 0)} views
            {' '}· 7 days: {num(data.summaries?.last7Days?.users ?? 0)} users / {num(data.summaries?.last7Days?.views ?? 0)} views
          </p>
          <div className="an-kpis">
            <Tile label="GA users (28d)" value={summary28.users} />
            <Tile label="GA sessions (28d)" value={summary28.sessions} />
            <Tile label="GA views (28d)" value={summary28.views} />
            <Tile label="GA events (28d)" value={summary28.events} />
          </div>
          <DayChart perDay={perDay} title="GA daily views" dashedLabel="events" />
          <div className="an-grid">
            <BarList resetKey={data.fetchedAt || ''} title="GA top pages (views)" total={data.totals?.topPages} items={(Array.isArray(data.topPages) ? data.topPages : []).filter((item) => item && typeof item === 'object').map((item) => ({ ...item, ...projectPathLabel(item.label, titlesById) }))} empty="No GA page data yet" />
            <BarList resetKey={data.fetchedAt || ''} title="GA sources (sessions)" total={data.totals?.topSources} items={(Array.isArray(data.topSources) ? data.topSources : []).map((item) => ({ ...item, label: scrubProjectIds(item?.label ?? '', titlesById) }))} empty="No GA source data yet" />
            <BarList resetKey={data.fetchedAt || ''} title="GA countries (users)" total={data.totals?.topCountries} items={(Array.isArray(data.topCountries) ? data.topCountries : []).map((item) => ({ ...item, label: scrubProjectIds(item?.label ?? '', titlesById) }))} empty="No GA country data yet" />
            <BarList resetKey={data.fetchedAt || ''} title="GA devices (users)" total={data.totals?.devices} items={(Array.isArray(data.devices) ? data.devices : []).map((item) => ({ ...item, label: scrubProjectIds(item?.label ?? '', titlesById) }))} empty="No GA device data yet" />
            <BarList resetKey={data.fetchedAt || ''} title="GA events" items={eventItems} empty="No GA events yet" />
          </div>
        </div>
      ) : null}
    </div>
  );
};

const recentDetail = (row, titlesById) => scrubProjectIds(recentDetailRaw(row, titlesById), titlesById);

const recentDetailRaw = (row, titlesById) => {
  const pathLabel = projectPathLabel(row.path, titlesById).label;
  if (row.event_type === 'click') {
    return `${row.element?.text || row.element?.href || 'click'}${row.element?.href ? ` → ${row.element.href}` : ''} · ${pathLabel}`;
  }
  if (row.event_type === 'custom') {
    const bits = [row.event_name || 'custom'];
    if (row.meta?.method) bits.push(row.meta.method);
    if (row.meta?.network) bits.push(row.meta.network);
    if (row.meta?.link_type) bits.push(row.meta.link_type);
    if (row.meta?.project_id) bits.push(projectPathLabel(`/projects/${row.meta.project_id}`, titlesById).label);
    if (row.meta?.location) bits.push(row.meta.location);
    if (row.meta?.file_name) bits.push(row.meta.file_name);
    if (row.event_name === 'scroll_depth' && row.meta?.scroll_pct != null) bits.push(`${row.meta.scroll_pct}%`);
    if (row.event_name === 'page_engagement') {
      if (row.meta?.engagement_ms != null) bits.push(formatDuration(row.meta.engagement_ms, 1));
      if (row.meta?.scroll_pct != null) bits.push(`scroll ${row.meta.scroll_pct}%`);
    }
    return `${bits.join(' · ')} · ${pathLabel}`;
  }
  return `${pathLabel}${row.meta?.title ? ` · ${row.meta.title}` : ''}`;
};

const AnalyticsManager = () => {
  const [range, setRange] = useState('7d');
  const [rows, setRows] = useState([]);
  const [prevRows, setPrevRows] = useState(null);
  const [titlesById, setTitlesById] = useState(() => new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [truncated, setTruncated] = useState(false);
  const [prevTruncated, setPrevTruncated] = useState(false);
  const [rangeLoaded, setRangeLoaded] = useState('');
  const [loadedAt, setLoadedAt] = useState(null);
  const loadedAtRef = useRef(null);
  const [recentPage, setRecentPage] = useState(1);
  useEffect(() => { setRecentPage(1); }, [range]);

  const activeRange = RANGES.find((r) => r.id === range) || RANGES[1];
  const loadSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    if (!isSupabaseConfigured()) {
      setRows([]);
      setPrevRows(null);
      setError('Supabase is not configured, so analytics events cannot be loaded.');
      setLoading(false);
      return;
    }
    try {
      const supabase = await getSupabase();
      // Project titles for /projects/<id> labels. Awaited with retries
      // so names are present before rows render; total failure falls
      // back to plain "Project" labels, never UUIDs.
      const loadTitles = async () => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const { data, error: titlesError } = await supabase
              .from('projects').select('id,title,title_ar');
            if (!titlesError && Array.isArray(data)) {
              return new Map(data.map((p) => [p.id, p.title || p.title_ar || '']));
            }
          } catch { /* retry below */ }
          if (attempt < 2) await new Promise((resolve) => { setTimeout(resolve, 400 * (attempt + 1)); });
        }
        return null;
      };
      const titlesLoad = loadTitles();
      const titlesPromise = Promise.race([
        titlesLoad,
        new Promise((resolve) => { setTimeout(() => resolve(null), 2500); }),
      ]);
      titlesLoad.then((titles) => { if (titles && seq === loadSeqRef.current) setTitlesById(titles); });
      // Current and previous periods fetched separately (Cairo
      // boundaries, matching the aggregate buckets): one combined
      // newest-first cap silently ate the previous period first and
      // killed every delta once total volume passed MAX_ROWS.
      const select = 'created_at,event_type,event_name,path,lang,session_id,visitor_id,referrer,utm,device,element,meta';
      const baseQuery = () => supabase
        .from('analytics_events').select(select)
        .order('created_at', { ascending: false }).limit(MAX_ROWS + 1);
      let currentQuery = baseQuery();
      let prevQuery = null;
      const loadNow = new Date();
      if (activeRange.days > 0) {
        const currentStartMs = cairoDayStartMs(loadNow, activeRange.days - 1);
        const fetchStartMs = cairoDayStartMs(loadNow, activeRange.days * 2 - 1);
        currentQuery = currentQuery.gte('created_at', new Date(currentStartMs).toISOString());
        prevQuery = baseQuery()
          .gte('created_at', new Date(fetchStartMs).toISOString())
          .lt('created_at', new Date(currentStartMs).toISOString());
      }
      const [currentResult, prevResult, titles] = await Promise.all([
        currentQuery, prevQuery || Promise.resolve({ data: null, error: null }), titlesPromise,
      ]);
      if (currentResult.error) throw currentResult.error;
      if (prevResult?.error) throw prevResult.error;
      if (seq !== loadSeqRef.current) return;
      if (titles) setTitlesById(titles);
      const fetched = currentResult.data || [];
      const prevFetched = prevResult?.data || null;
      setTruncated(fetched.length > MAX_ROWS);
      setPrevTruncated((prevFetched?.length || 0) > MAX_ROWS);
      setRangeLoaded(range);
      setRows(fetched.slice(0, MAX_ROWS));
      // A truncated previous period would understate every delta base;
      // drop deltas rather than show wrong ones.
      setPrevRows(prevFetched && prevFetched.length <= MAX_ROWS ? prevFetched : null);
      loadedAtRef.current = new Date(); setLoadedAt(loadedAtRef.current);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err?.message || 'Could not load analytics. Has migration 015 been applied?');
      if (!loadedAtRef.current) { setRows([]); setPrevRows(null); }
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [activeRange.days, range]);

  useEffect(() => { load(); }, [load]);

  const loadedDays = RANGES.find((r) => r.id === rangeLoaded)?.days ?? activeRange.days;
  const stats = useMemo(
    () => aggregateEvents(rows, { days: loadedDays }),
    [rows, loadedDays],
  );
  const prev = useMemo(
    () => (prevRows && !truncated && !prevTruncated
      ? aggregateEvents(prevRows, { days: loadedDays }) : null),
    [prevRows, loadedDays, truncated, prevTruncated],
  );
  const withListTotal = (source, mapped) => {
    if (Number.isFinite(source?.total)) {
      Object.defineProperty(mapped, 'total', { value: source.total, enumerable: false });
    }
    return mapped;
  };
  const labelClicks = useCallback(
    (items) => withListTotal(items, (items || []).map((item) => ({ ...item, label: scrubProjectIds(item.label, titlesById) }))),
    [titlesById],
  );
  const labelItems = useCallback(
    (items) => withListTotal(items, (items || []).map((item) => ({ ...item, ...projectPathLabel(item.label, titlesById) }))),
    [titlesById],
  );
  const scroll50 = stats.scrollDepth.find((s) => s.threshold === 50);
  const prevScroll50 = prev?.scrollDepth.find((s) => s.threshold === 50);
  const rangeLabel = activeRange.days === 1 ? 'Today'
    : activeRange.days > 0 ? `Last ${activeRange.days} days` : 'All time';

  return (
    <div className="an-wrap">
      <div className="an-head">
        <h2 className="an-title">Analytics</h2>
        <div className="an-pills" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <button
              key={r.id} type="button" className="an-pill"
              aria-pressed={range === r.id} onClick={() => setRange(r.id)}
            >
              {r.label}
            </button>
          ))}
          <button type="button" className="an-pill" onClick={load} aria-label="Refresh analytics">↻</button>
        </div>
      </div>

      {error && !loadedAt ? (
        <AdminEmpty title="Analytics not available yet" description={error} />
      ) : loading && !loadedAt ? (
        <p className="a-mono">Loading…</p>
      ) : (
        <>
          {loading && loadedAt ? <p className="an-tile-hint" role="status">Refreshing…{rangeLoaded && rangeLoaded !== range ? ' showing previous range until the new one loads.' : ''}</p> : null}
          {error && loadedAt ? <p className="an-tile-hint" role="alert">Refresh failed: {error} Showing previous data{rangeLoaded && rangeLoaded !== range ? ' from the previous range' : ''}.</p> : null}
          {truncated ? (
            <p className="an-tile-hint">
              Showing the latest {MAX_ROWS.toLocaleString()} events in this range; older events are not counted here.
            </p>
          ) : null}
          {prevTruncated && !truncated ? (
            <p className="an-tile-hint">Previous period was too large to compare, so deltas are hidden; current numbers are complete.</p>
          ) : null}

          <div className="an-story-grid">
            <div>
              <p className="an-story">
                {num(stats.visitors)} visitors came.<br />
                {num(stats.engagedSessions)} engaged sessions. {num(stats.contactClicks)}{' '}
                <span className="an-dim">reached out.</span>
              </p>
              <p className="an-sub">
                {rangeLabel}
                {loadedAt ? ` · Updated ${formatWhen(loadedAt)}` : ''}
                {prev ? ' · deltas vs previous period' : ''}
              </p>
            </div>
            <div className="an-funnel" aria-label="Visitor funnel">
              <Tile label="Visitors" value={stats.visitors} delta={<Delta current={stats.visitors} previous={prev?.visitors} />} />
              <Tile label="Engaged" value={stats.engagedSessions} hint="sessions" delta={<Delta current={stats.engagedSessions} previous={prev?.engagedSessions} />} />
              <Tile label="Contact" value={stats.contactClicks} hint="WhatsApp / email / phone" delta={<Delta current={stats.contactClicks} previous={prev?.contactClicks} />} />
              <Tile label="Leads" value={stats.leads} hint="form sends" delta={<Delta current={stats.leads} previous={prev?.leads} />} />
            </div>
          </div>

          <DayChart perDay={stats.perDay} title={`Daily views — ${rangeLabel.toLowerCase()}`} />

          <div className="an-bento">
            <Tile
              label="Bounce" value={`${stats.bounceRate}%`} hint="sessions not engaged"
              delta={prev && prev.sessions > 0 ? <Delta current={stats.bounceRate} previous={prev.bounceRate} invert suffix="pp vs previous" points /> : null}
            />
            <Tile
              label="Avg time" value={formatDuration(stats.avgEngagementMs, stats.engagementSamples)}
              hint={stats.engagementSamples
                ? `median ${formatDuration(stats.medianEngagementMs, stats.engagementSamples)} · ${num(stats.engagementSamples)} views`
                : 'no engagement data yet'}
              delta={prev && stats.engagementSamples && prev.engagementSamples
                ? <Delta current={Math.round(stats.avgEngagementMs / 1000)} previous={Math.round(prev.avgEngagementMs / 1000)} suffix="s vs previous" points />
                : null}
            />
            <Tile
              label="Scroll depth" value={stats.scrollSamples ? `${scroll50?.pct ?? 0}%` : '—'}
              hint={stats.scrollSamples ? `reached halfway · avg ${stats.avgScrollPct}%` : 'no scroll data yet'}
              delta={prev && stats.scrollSamples && prev.scrollSamples
                ? <Delta current={scroll50?.pct ?? 0} previous={prevScroll50?.pct ?? 0} suffix="pp vs previous" points />
                : null}
            />
            <SplitTile label="EN / AR split" aLabel="EN" aValue={stats.langSplit.en} bLabel="AR" bValue={stats.langSplit.ar} otherValue={stats.langSplit.other} />
            <SplitTile label="New vs returning" aLabel="New" aValue={stats.newVisitors} bLabel="Returning" bValue={stats.returningVisitors} />
          </div>

          <div className="an-kpis">
            <Tile label="Sessions" value={stats.sessions} delta={<Delta current={stats.sessions} previous={prev?.sessions} />} />
            <Tile label="Page views" value={stats.pageViews} delta={<Delta current={stats.pageViews} previous={prev?.pageViews} />} />
            <Tile label="Clicks" value={stats.clicks} hint="every link/button" delta={<Delta current={stats.clicks} previous={prev?.clicks} />} />
            <Tile label="CV downloads" value={stats.cvDownloads} hint="/cv + CV buttons" delta={<Delta current={stats.cvDownloads} previous={prev?.cvDownloads} />} />
            <Tile label="Views / session" value={stats.viewsPerSession} />
          </div>

          <div className="an-panel">
            <p className="an-panel-title">
              <span>Where visitors come from</span>
              <span className="an-chip">sessions by channel · conversions</span>
            </p>
            {stats.trafficChannels.length === 0 ? (
              <p style={{ fontSize: 13, opacity: 0.7 }}>No sessions yet</p>
            ) : (
              <div className="an-grid">
                <div>
                  <ChannelList channels={stats.trafficChannels} sessions={stats.sessions} resetKey={range} />
                </div>
                <div>
                  <p className="an-tile-label">Specific sources (sessions)</p>
                  <MiniList items={labelClicks(stats.trafficSources)} label="Traffic sources pages" resetKey={range} />
                  <p className="an-tile-hint" style={{ marginTop: 10 }}>
                    AI apps and messengers often send no referrer, so those visits
                    land in Direct/unknown. Links shared with UTM tags classify exactly.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="an-grid">
            <BarList resetKey={range} title="Top pages" items={labelItems(stats.topPages)} />
            <div className="an-panel">
              <p className="an-panel-title">Clicked elements · Referrers</p>
              <p className="an-tile-label">Clicked elements</p>
              <MiniList items={labelClicks(stats.topClicks)} label="Clicked elements pages" resetKey={range} />
              <p className="an-tile-label" style={{ marginTop: 14 }}>Referrers (sessions)</p>
              <MiniList items={labelClicks(stats.topReferrers)} label="Referrers pages" resetKey={range} />
            </div>
            <HourlyHeatmap hourlyViews={stats.hourlyViews} />
          </div>

          {!loading && !error && stats.recentSessions.length > 0 ? (
            <div className="an-panel">
              <p className="an-panel-title">Recent journeys</p>
              <Journeys sessions={stats.recentSessions} titlesById={titlesById} resetKey={range} />
            </div>
          ) : null}

          <div className="an-grid">
            <BarList resetKey={range} title="Top clicked elements" items={labelClicks(stats.topClicks)} />
            <BarList resetKey={range} title="Referrers (sessions)" items={labelClicks(stats.topReferrers)} />
            <ShareList resetKey={range} title="Devices" items={labelClicks(stats.devices)} glyphs />
            <ShareList resetKey={range} title="Browsers" items={labelClicks(stats.browsers)} />
            <ShareList resetKey={range} title="Operating systems" items={labelClicks(stats.operatingSystems)} />
            <BarList resetKey={range} title="UTM sources (sessions)" items={labelClicks(stats.utmSources)} empty="No campaign visits yet" />
            <BarList resetKey={range} title="UTM campaigns" items={labelClicks(stats.utmCampaigns)} empty="No campaign visits yet" />
            <BarList resetKey={range} title="Events" items={labelClicks(stats.eventNames)} />
            <BarList resetKey={range} title="Contact methods" items={labelClicks(stats.contactMethods)} empty="No contact clicks yet" />
            <BarList resetKey={range} title="Contact / social / CV locations" items={labelClicks(stats.contactLocations)} empty="No contact clicks yet" />
            <BarList resetKey={range} title="Social networks" items={labelClicks(stats.socialNetworks)} empty="No social clicks yet" />
            <BarList
              resetKey={range}
              title="Project link clicks"
              items={stats.projectLinks.map((item) => {
                const [kind, id] = item.label.split(' · ');
                return id
                  ? { ...item, label: `${scrubProjectIds(kind, titlesById)} · ${projectPathLabel(`/projects/${id}`, titlesById).label.replace(/^Project: /, '')}` }
                  : { ...item, label: scrubProjectIds(item.label, titlesById) };
              })}
              empty="No demo/repo clicks yet"
            />
            <BarList resetKey={range} title="UTM terms (sessions)" items={labelClicks(stats.utmTerms)} empty="No campaign visits yet" />
            <BarList resetKey={range} title="UTM contents (sessions)" items={labelClicks(stats.utmContents)} empty="No campaign visits yet" />
            <BarList resetKey={range} title="Top exit pages" items={labelItems(stats.topExitPages)} />
            <BarList resetKey={range} title="Clicked sections" items={labelClicks(stats.topSections)} />
            <BarList resetKey={range} title="UTM mediums (sessions)" items={labelClicks(stats.utmMediums)} empty="No campaign visits yet" />
            <ShareList resetKey={range} title="Screen widths" items={labelClicks(stats.screenSizes)} />
            <BarList resetKey={range} title="Views by hour" items={stats.hourlyViews.filter((h) => h.count > 0)} />
            <ShareList resetKey={range} title="Countries" items={labelClicks(stats.topCountries)} empty="No location data yet" />
            <ShareList resetKey={range} title="Regions" items={labelClicks(stats.topRegions)} empty="No location data yet" />
            <ShareList resetKey={range} title="Cities" items={labelClicks(stats.topCities)} empty="No location data yet" />
            <ScrollDepthList scrollDepth={stats.scrollDepth} samples={stats.scrollSamples} avgScrollPct={stats.avgScrollPct} />
          </div>

          <div className="an-panel">
            <p className="an-panel-title">
              <span>Recent activity</span>
              {stats.recent.length > 0 ? (
                <span className="an-chip">
                  Showing {(Math.min(recentPage, Math.max(1, Math.ceil(stats.recent.length / 15))) - 1) * 15 + 1}
                  –{Math.min(stats.recent.length, Math.min(recentPage, Math.max(1, Math.ceil(stats.recent.length / 15))) * 15)}
                  {' '}of {stats.recent.length}{stats.totalEvents > stats.recent.length ? ` latest · ${num(stats.totalEvents)} in range` : ''}
                </span>
              ) : null}
            </p>
            {stats.recent.length === 0 ? (
              <p style={{ fontSize: 13, opacity: 0.7 }}>
                No events in this range yet. Events start arriving after migration 015 is applied and visitors browse the site.
              </p>
            ) : (
              <>
                {stats.recent
                  .slice(
                    (Math.min(recentPage, Math.ceil(stats.recent.length / 15)) - 1) * 15,
                    Math.min(recentPage, Math.ceil(stats.recent.length / 15)) * 15,
                  )
                  .map((row, i) => (
                    <div key={`${row.created_at}-${i}`} className="an-recent-row">
                      <span className="a-mono" style={{ whiteSpace: 'nowrap', opacity: 0.7 }}>{formatWhen(row.created_at)}</span>
                      <strong style={{ whiteSpace: 'nowrap' }}>{row.event_type === 'page_view' ? 'view' : scrubProjectIds(String(row.event_type || ''), titlesById)}</strong>
                      <span title={recentDetail(row, titlesById)} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {recentDetail(row, titlesById)}
                      </span>
                      <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap', opacity: 0.7 }}>
                        {scrubProjectIds(String(row.lang || ''), titlesById)} · {scrubProjectIds(String(row.device?.type || ''), titlesById)}
                        {row.device?.city || row.device?.country_name || row.device?.country
                          ? ` · ${scrubProjectIds(String(row.device.city || row.device.country_name || row.device.country), titlesById)}` : ''}
                      </span>
                    </div>
                  ))}
                <Pager
                  page={Math.min(recentPage, Math.ceil(stats.recent.length / 15))}
                  totalPages={Math.ceil(stats.recent.length / 15)}
                  onPage={setRecentPage}
                  label="Recent activity pages"
                />
              </>
            )}
          </div>
        </>
      )}
      <GaHistorySection titlesById={titlesById} />
    </div>
  );
};

export default AnalyticsManager;
