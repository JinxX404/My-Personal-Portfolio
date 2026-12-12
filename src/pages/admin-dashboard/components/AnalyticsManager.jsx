import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminEmpty, SectionHeader } from 'components/admin/AdminPrimitives';
import { getSupabase, isSupabaseConfigured } from 'lib/supabase';
import { aggregateEvents, projectPathLabel, scrubProjectIds } from 'lib/analyticsAggregate.mjs';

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
  }).format(date);
};

const formatDuration = (ms, samples) => {
  if (!samples) return '—';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
};

const num = (value) => (typeof value === 'number' ? value.toLocaleString('en-GB') : value);

/** Previous-period delta: ▲ +12% vs previous. `invert` when down is good. */
const Delta = ({ current, previous, invert = false, suffix = '% vs previous', points = false }) => {
  if (previous == null) return null;
  if (previous === 0 && current === 0) return <p className="an-delta an-delta-flat">— vs previous</p>;
  if (previous === 0 && !points) return <p className="an-delta an-delta-good">▲ new vs previous</p>;
  // points: percentage-point / second difference, not percent change.
  const delta = points ? Math.round(current - previous) : Math.round(((current - previous) / previous) * 100);
  if (delta === 0) return <p className="an-delta an-delta-flat">— 0{suffix}</p>;
  const good = invert ? delta < 0 : delta > 0;
  return (
    <p className={`an-delta ${good ? 'an-delta-good' : 'an-delta-bad'}`}>
      {delta > 0 ? '▲' : '▼'} {delta > 0 ? '+' : ''}{delta}{suffix}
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

const BarList = ({ title, items = [], empty = 'Nothing yet' }) => {
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((sum, i) => sum + (i.count || 0), 0);
  return (
    <div className="an-panel">
      <p className="an-panel-title">{title}</p>
      {items.length === 0 ? <p style={{ fontSize: 13, opacity: 0.7 }}>{empty}</p> : items.map((item, i) => (
        <div key={`${item.label}-${i}`} className="an-bar-row">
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

const ShareList = ({ title, items = [], empty = 'Nothing yet', unit = 'visitors', glyphs = false }) => {
  const total = items.reduce((sum, i) => sum + (i.count || 0), 0);
  return (
    <div className="an-panel">
      <p className="an-panel-title">
        <span>{title}</span>
        {total > 0 ? <span className="an-chip">{num(total)} {unit}</span> : null}
      </p>
      {items.length === 0 ? <p style={{ fontSize: 13, opacity: 0.7 }}>{empty}</p> : items.map((item, i) => {
        const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
        const color = SHARE_COLORS[i % SHARE_COLORS.length];
        return (
          <div key={`${item.label}-${i}`} className="an-share-row">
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
    </div>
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
  const avg = perDay.length ? perDay.reduce((sum, d) => sum + d.views, 0) / perDay.length : 0;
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
          aria-label={`${title}: ${totalViews} views over ${perDay.length} days, average ${avg.toFixed(1)} per day`}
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

const SplitTile = ({ label, aLabel, aValue, bLabel, bValue }) => {
  const total = Math.max(1, aValue + bValue);
  const aPct = Math.round((aValue / total) * 100);
  return (
    <div className="an-tile">
      <p className="an-tile-label">{label}</p>
      <div className="an-tile-value">{aPct}%</div>
      <div className="an-split" role="img" aria-label={`${aLabel} ${aPct}%, ${bLabel} ${100 - aPct}%`}>
        <div className="an-split-a" style={{ width: `${aPct}%` }} />
        <div className="an-split-b" style={{ width: `${100 - aPct}%` }} />
      </div>
      <p className="an-tile-hint">{aLabel} {num(aValue)} · {bLabel} {num(bValue)}</p>
    </div>
  );
};

// Phase 2: GA4 history via the admin-only ga-history function.
const GaHistorySection = ({ titlesById }) => {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const loadSeqRef = useRef(0);

  const load = useCallback(async (refresh = false) => {
    const seq = ++loadSeqRef.current;
    setState({ status: 'loading', data: null, error: null });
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
      setState({ status: 'ready', data: body, error: null });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setState({ status: 'error', data: null, error: err?.message || 'Google Analytics history could not be loaded.' });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const data = state.data;
  const summary28 = data?.summaries?.last28Days || { users: 0, sessions: 0, views: 0, events: 0 };
  const eventItems = (data?.events || []).map((item) => ({
    label: item.method ? `${item.label} · ${item.method}` : item.label,
    count: item.count,
  }));
  const perDay = (data?.daily || []).map((d) => ({ day: d.date, views: d.views, clicks: d.events }));

  return (
    <div style={{ marginTop: 10 }}>
      <SectionHeader
        title="Google Analytics history"
        right={(
          <button type="button" className="a-btn a-btn-secondary" onClick={() => load(true)}>Refresh GA</button>
        )}
      />
      {state.status === 'loading' ? <p className="a-mono">Loading Google Analytics…</p> : null}
      {state.status === 'unconfigured' ? (
        <AdminEmpty
          title="Google Analytics history not connected yet"
          description={`Create a Google Cloud service account, add its email as a Viewer on the GA4 property, then set GA_SERVICE_ACCOUNT_JSON in Netlify environment variables (Functions scope) and redeploy. Your own collector numbers above keep working without it.${state.diagnostics ? ` Server diagnostic: ${{
            missing: 'the variable is empty in Production',
            too_short: 'the variable value is too short to be a service account key',
            missing_email: 'no service account email found in the variable',
            missing_key: 'no private key found in the variable',
            parse_failed: 'email and key are present but could not be parsed',
          }[state.diagnostics.reason] || state.diagnostics.reason} (length ${state.diagnostics.lengthBucket}, starts ${state.diagnostics.firstChar}, ends ${state.diagnostics.lastChar}).` : ''}`}
        />
      ) : null}
      {state.status === 'error' ? (
        <AdminEmpty title="Google Analytics history unavailable" description={state.error} />
      ) : null}
      {state.status === 'ready' && data ? (
        <div className="an-wrap">
          <p className="an-tile-hint">
            Last 28 days from GA4 property {data.propertyId}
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
            <BarList title="GA top pages (views)" items={(data.topPages || []).map((item) => ({ ...item, ...projectPathLabel(item.label, titlesById) }))} empty="No GA page data yet" />
            <BarList title="GA sources (sessions)" items={data.topSources || []} empty="No GA source data yet" />
            <BarList title="GA countries (users)" items={data.topCountries || []} empty="No GA country data yet" />
            <BarList title="GA devices (users)" items={data.devices || []} empty="No GA device data yet" />
            <BarList title="GA events" items={eventItems} empty="No GA events yet" />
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
    const bits = [row.event_name];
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
  const [loadedAt, setLoadedAt] = useState(null);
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
            if (!titlesError && Array.isArray(data) && data.length) {
              return new Map(data.map((p) => [p.id, p.title || p.title_ar || '']));
            }
          } catch { /* retry below */ }
          if (attempt < 2) await new Promise((resolve) => { setTimeout(resolve, 400 * (attempt + 1)); });
        }
        return null;
      };
      const titlesPromise = loadTitles();
      let query = supabase
        .from('analytics_events')
        .select('created_at,event_type,event_name,path,lang,session_id,visitor_id,referrer,utm,device,element,meta')
        .order('created_at', { ascending: false })
        .limit(MAX_ROWS + 1);
      let currentStart = null;
      if (activeRange.days > 0) {
        currentStart = new Date();
        currentStart.setHours(0, 0, 0, 0);
        currentStart.setDate(currentStart.getDate() - (activeRange.days - 1));
        // Fetch the previous period too, for the funnel/bento deltas.
        const fetchStart = new Date(currentStart);
        fetchStart.setDate(fetchStart.getDate() - activeRange.days);
        query = query.gte('created_at', fetchStart.toISOString());
      }
      const [{ data, error: queryError }, titles] = await Promise.all([query, titlesPromise]);
      if (queryError) throw queryError;
      if (seq !== loadSeqRef.current) return;
      if (titles) setTitlesById(titles);
      const fetched = data || [];
      const isTruncated = fetched.length > MAX_ROWS;
      setTruncated(isTruncated);
      const capped = fetched.slice(0, MAX_ROWS);
      if (currentStart && !isTruncated) {
        const startMs = currentStart.getTime();
        setRows(capped.filter((r) => new Date(r.created_at).getTime() >= startMs));
        setPrevRows(capped.filter((r) => new Date(r.created_at).getTime() < startMs));
      } else {
        // All time, or truncated: no honest previous period, no deltas.
        setRows(currentStart
          ? capped.filter((r) => new Date(r.created_at).getTime() >= currentStart.getTime())
          : capped);
        setPrevRows(null);
      }
      setLoadedAt(new Date());
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err?.message || 'Could not load analytics. Has migration 015 been applied?');
      setRows([]);
      setPrevRows(null);
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [activeRange.days]);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(
    () => aggregateEvents(rows, { days: activeRange.days }),
    [rows, activeRange.days],
  );
  const prev = useMemo(
    () => (prevRows ? aggregateEvents(prevRows, { days: activeRange.days }) : null),
    [prevRows, activeRange.days],
  );
  const labelClicks = useCallback(
    (items) => items.map((item) => ({ ...item, label: scrubProjectIds(item.label, titlesById) })),
    [titlesById],
  );
  const labelItems = useCallback(
    (items) => items.map((item) => ({ ...item, ...projectPathLabel(item.label, titlesById) })),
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

      {error ? (
        <AdminEmpty title="Analytics not available yet" description={error} />
      ) : loading ? (
        <p className="a-mono">Loading…</p>
      ) : (
        <>
          {truncated ? (
            <p className="an-tile-hint">
              Showing the latest {MAX_ROWS.toLocaleString()} events in this range; older events are not counted here.
            </p>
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
              delta={<Delta current={stats.bounceRate} previous={prev?.bounceRate} invert suffix="pp vs previous" points />}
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
            <SplitTile label="EN / AR split" aLabel="EN" aValue={stats.langSplit.en} bLabel="AR" bValue={stats.langSplit.ar} />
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
                  {stats.trafficChannels.map((c) => (
                    <div key={c.channel} className="an-bar-row">
                      <div className="an-bar-head">
                        <span className="an-bar-label">{c.channel}</span>
                        <strong>{num(c.sessions)}</strong>
                      </div>
                      <div className="an-bar-track">
                        <div
                          className="an-bar-fill"
                          style={{ width: `${Math.round((c.sessions / Math.max(1, stats.sessions)) * 100)}%` }}
                        />
                      </div>
                      <p className="an-tile-hint">
                        {num(c.contactClicks)} contact · {num(c.leads)} leads · {num(c.cvDownloads)} CV
                      </p>
                    </div>
                  ))}
                </div>
                <div>
                  <p className="an-tile-label">Specific sources (sessions)</p>
                  {labelClicks(stats.trafficSources).map((item, i) => (
                    <div key={`${item.label}-${i}`} className="an-bar-head" style={{ marginBottom: 6 }}>
                      <span className="an-bar-label" title={item.label}>{item.label}</span>
                      <strong>{num(item.count)}</strong>
                    </div>
                  ))}
                  <p className="an-tile-hint" style={{ marginTop: 10 }}>
                    AI apps and messengers often send no referrer, so those visits
                    land in Direct/unknown. Links shared with UTM tags classify exactly.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="an-grid">
            <BarList title="Top pages" items={labelItems(stats.topPages)} />
            <div className="an-panel">
              <p className="an-panel-title">Clicked elements · Referrers</p>
              <p className="an-tile-label">Clicked elements</p>
              {stats.topClicks.length === 0 ? <p className="an-tile-hint">Nothing yet</p>
                : labelClicks(stats.topClicks).slice(0, 5).map((item, i) => (
                  <div key={`${item.label}-${i}`} className="an-bar-head" style={{ marginBottom: 6 }}>
                    <span className="an-bar-label" title={item.label}>{item.label}</span>
                    <strong>{num(item.count)}</strong>
                  </div>
                ))}
              <p className="an-tile-label" style={{ marginTop: 14 }}>Referrers (sessions)</p>
              {stats.topReferrers.length === 0 ? <p className="an-tile-hint">Nothing yet</p>
                : labelClicks(stats.topReferrers).slice(0, 5).map((item, i) => (
                  <div key={`${item.label}-${i}`} className="an-bar-head" style={{ marginBottom: 6 }}>
                    <span className="an-bar-label" title={item.label}>{item.label}</span>
                    <strong>{num(item.count)}</strong>
                  </div>
                ))}
            </div>
            <HourlyHeatmap hourlyViews={stats.hourlyViews} />
          </div>

          {!loading && !error && stats.recentSessions.length > 0 ? (
            <div className="an-panel">
              <p className="an-panel-title">Recent journeys</p>
              <div className="an-journeys">
                {stats.recentSessions.slice(0, 6).map((s, i) => (
                  <div key={`${s.first}-${i}`} className="an-journey">
                    <p className="an-tile-label">
                      {formatWhen(s.first)}
                      {s.source ? ` · ${s.source.channel === 'Direct/unknown' ? 'Direct/unknown' : `${scrubProjectIds(s.source.source, titlesById)} · ${s.source.channel}`}` : ''}
                    </p>
                    <p className="an-journey-path">
                      {s.pages.map((path) => projectPathLabel(path, titlesById).label).join(' → ') || '(no page view)'}
                    </p>
                    <p className="an-tile-hint">{num(s.views)} views · {num(s.clicks)} clicks</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="an-grid">
            <BarList title="Top clicked elements" items={labelClicks(stats.topClicks)} />
            <BarList title="Referrers (sessions)" items={labelClicks(stats.topReferrers)} />
            <ShareList title="Devices" items={stats.devices} glyphs />
            <ShareList title="Browsers" items={stats.browsers} />
            <ShareList title="Operating systems" items={stats.operatingSystems} />
            <BarList title="UTM sources (sessions)" items={stats.utmSources} empty="No campaign visits yet" />
            <BarList title="UTM campaigns" items={stats.utmCampaigns} empty="No campaign visits yet" />
            <BarList title="Events" items={stats.eventNames} />
            <BarList title="Contact methods" items={stats.contactMethods} empty="No contact clicks yet" />
            <BarList title="Contact / social / CV locations" items={stats.contactLocations} empty="No contact clicks yet" />
            <BarList title="Social networks" items={stats.socialNetworks} empty="No social clicks yet" />
            <BarList
              title="Project link clicks"
              items={stats.projectLinks.map((item) => {
                const [kind, id] = item.label.split(' · ');
                return id
                  ? { ...item, label: `${kind} · ${projectPathLabel(`/projects/${id}`, titlesById).label.replace(/^Project: /, '')}` }
                  : item;
              })}
              empty="No demo/repo clicks yet"
            />
            <BarList title="UTM terms (sessions)" items={stats.utmTerms} empty="No campaign visits yet" />
            <BarList title="UTM contents (sessions)" items={stats.utmContents} empty="No campaign visits yet" />
            <BarList title="Top exit pages" items={labelItems(stats.topExitPages)} />
            <BarList title="Clicked sections" items={stats.topSections} />
            <BarList title="UTM mediums (sessions)" items={stats.utmMediums} empty="No campaign visits yet" />
            <ShareList title="Screen widths" items={stats.screenSizes} />
            <BarList title="Views by hour" items={stats.hourlyViews.filter((h) => h.count > 0)} />
            <ShareList title="Countries" items={stats.topCountries} empty="No location data yet" />
            <ShareList title="Regions" items={stats.topRegions} empty="No location data yet" />
            <ShareList title="Cities" items={stats.topCities} empty="No location data yet" />
            <ScrollDepthList scrollDepth={stats.scrollDepth} samples={stats.scrollSamples} avgScrollPct={stats.avgScrollPct} />
          </div>

          <div className="an-panel">
            <p className="an-panel-title">
              <span>Recent activity</span>
              {stats.recent.length > 0 ? (
                <span className="an-chip">
                  Showing {(Math.min(recentPage, Math.max(1, Math.ceil(stats.recent.length / 15))) - 1) * 15 + 1}
                  –{Math.min(stats.recent.length, Math.min(recentPage, Math.max(1, Math.ceil(stats.recent.length / 15))) * 15)}
                  {' '}of {stats.recent.length}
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
                      <strong style={{ whiteSpace: 'nowrap' }}>{row.event_type === 'page_view' ? 'view' : row.event_type}</strong>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {recentDetail(row, titlesById)}
                      </span>
                      <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap', opacity: 0.7 }}>
                        {row.lang} · {row.device?.type || ''}
                        {row.device?.city || row.device?.country_name || row.device?.country
                          ? ` · ${row.device.city || row.device.country_name || row.device.country}` : ''}
                      </span>
                    </div>
                  ))}
                {stats.recent.length > 15 ? (
                  <nav className="an-pager" aria-label="Recent activity pages">
                    <button
                      type="button" className="an-pager-btn"
                      disabled={recentPage <= 1}
                      onClick={() => setRecentPage((page) => Math.max(1, page - 1))}
                    >
                      ← Prev
                    </button>
                    {Array.from({ length: Math.ceil(stats.recent.length / 15) }, (_, i) => i + 1).map((page) => (
                      <button
                        key={page} type="button"
                        className={`an-pager-btn${page === Math.min(recentPage, Math.ceil(stats.recent.length / 15)) ? ' an-pager-current' : ''}`}
                        aria-current={page === recentPage ? 'page' : undefined}
                        aria-label={`Page ${page}`}
                        onClick={() => setRecentPage(page)}
                      >
                        {page}
                      </button>
                    ))}
                    <button
                      type="button" className="an-pager-btn"
                      disabled={recentPage >= Math.ceil(stats.recent.length / 15)}
                      onClick={() => setRecentPage((page) => Math.min(Math.ceil(stats.recent.length / 15), page + 1))}
                    >
                      Next →
                    </button>
                  </nav>
                ) : null}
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
