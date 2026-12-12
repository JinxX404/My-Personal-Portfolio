import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminEmpty, SectionHeader } from 'components/admin/AdminPrimitives';
import { getSupabase, isSupabaseConfigured } from 'lib/supabase';
import { aggregateEvents } from 'lib/analyticsAggregate.mjs';

// Admin analytics (issue #91): phase 1 is everything the own collector
// recorded — visits, views, every click, sources, devices — aggregated
// client-side from analytics_events (migration 015). Phase 2 adds the
// Google Analytics history section below, served admin-only by
// /.netlify/functions/ga-history. Admin copy is English, matching the
// rest of the admin CMS.

const RANGES = [
  { id: 'today', label: 'Today', days: 1 },
  { id: '7d', label: '7 days', days: 7 },
  { id: '28d', label: '28 days', days: 28 },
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

// Engagement time: 45s, 2m 05s, 1h 02m. No samples yet reads as a dash,
// not a misleading 0s average.
const formatDuration = (ms, samples) => {
  if (!samples) return '—';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
};

const Kpi = ({ label, value, hint }) => (
  <div className="a-panel" style={{ padding: '14px 16px' }}>
    <p className="a-mono" style={{ fontSize: 11, opacity: 0.7 }}>{label}</p>
    <p className="a-cond" style={{ fontSize: 30, lineHeight: 1.1 }}>{value}</p>
    {hint ? <p style={{ fontSize: 12, opacity: 0.7 }}>{hint}</p> : null}
  </div>
);

const BarList = ({ title, items = [], empty = 'Nothing yet' }) => {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <div className="a-panel" style={{ padding: '14px 16px' }}>
      <p className="a-mono" style={{ fontSize: 11, opacity: 0.7, marginBottom: 10 }}>{title}</p>
      {items.length === 0 ? <p style={{ fontSize: 13, opacity: 0.7 }}>{empty}</p> : items.map((item, i) => (
        <div key={`${item.label}-${i}`} style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.label}>{item.label}</span>
            <strong>{item.count}</strong>
          </div>
          <div style={{ height: 6, background: 'color-mix(in srgb, var(--ink) 12%, transparent)', borderRadius: 3 }}>
            <div style={{ height: 6, width: `${Math.round((item.count / max) * 100)}%`, background: 'var(--ink)', borderRadius: 3 }} />
          </div>
        </div>
      ))}
    </div>
  );
};

// Scroll funnel: bar width is the share of measured page views that
// reached each depth (not scaled to the largest bar like BarList).
const ScrollDepthList = ({ scrollDepth = [], samples = 0, avgScrollPct = 0 }) => (
  <div className="a-panel" style={{ padding: '14px 16px' }}>
    <p className="a-mono" style={{ fontSize: 11, opacity: 0.7, marginBottom: 10 }}>
      Scroll depth (page views reaching)
    </p>
    {samples === 0 ? (
      <p style={{ fontSize: 13, opacity: 0.7 }}>No scroll data yet</p>
    ) : (
      <>
        {scrollDepth.map((item) => (
          <div key={item.threshold} style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
              <span>{item.threshold}% of page</span>
              <strong>{item.count} · {item.pct}%</strong>
            </div>
            <div style={{ height: 6, background: 'color-mix(in srgb, var(--ink) 12%, transparent)', borderRadius: 3 }}>
              <div style={{ height: 6, width: `${item.pct}%`, background: 'var(--ink)', borderRadius: 3 }} />
            </div>
          </div>
        ))}
        <p style={{ fontSize: 12, opacity: 0.7 }}>
          Average deepest scroll {avgScrollPct}% across {samples} measured page view{samples === 1 ? '' : 's'}
        </p>
      </>
    )}
  </div>
);

const DayChart = ({ perDay, title = 'Views (solid) + clicks (dashed) per day', dashedLabel = 'clicks' }) => {
  const width = 720;
  const height = 180;
  const max = Math.max(1, ...perDay.map((d) => Math.max(d.views, d.clicks)));
  const step = perDay.length > 1 ? width / (perDay.length - 1) : width;
  const x = (i) => (perDay.length === 1 ? width / 2 : i * step);
  const y = (value) => height - (value / max) * (height - 24);
  const points = (key) => perDay
    .map((d, i) => `${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`)
    .join(' ');
  return (
    <div className="a-panel" style={{ padding: '14px 16px' }}>
      <p className="a-mono" style={{ fontSize: 11, opacity: 0.7, marginBottom: 10 }}>
        {title}
      </p>
      {perDay.length === 0 ? <p style={{ fontSize: 13, opacity: 0.7 }}>Nothing yet</p> : (
        <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label={`Views and ${dashedLabel} per day`}>
          <polyline fill="none" stroke="var(--ink)" strokeWidth="2.5" points={points('views')} />
          <polyline fill="none" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="5 4" opacity="0.55" points={points('clicks')} />
          {perDay.map((d, i) => (
            <g key={`pt-${d.day}`}>
              <circle cx={x(i)} cy={y(d.views)} r="3" fill="var(--ink)" />
              <circle cx={x(i)} cy={y(d.clicks)} r="2.5" fill="var(--ink)" opacity="0.55" />
            </g>
          ))}
          {perDay.map((d, i) => (
            <text key={`${d.day}-${i}`} x={x(i)} y={height - 4} fontSize="10" fill="currentColor" opacity="0.6" textAnchor={i === 0 ? 'start' : i === perDay.length - 1 ? 'end' : 'middle'}>
              {perDay.length <= 14 || i % Math.ceil(perDay.length / 14) === 0 ? d.day.slice(5) : ''}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
};

// Phase 2: GA4 history via the admin-only ga-history function. Shows a
// setup note until GA_SERVICE_ACCOUNT_JSON is set in Netlify.
const GaHistorySection = () => {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const loadSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setState({ status: 'loading', data: null, error: null });
    try {
      const supabase = await getSupabase();
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      const response = await fetch('/.netlify/functions/ga-history', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const body = await response.json().catch(() => ({}));
      if (seq !== loadSeqRef.current) return;
      if (!response.ok) throw new Error(body.error || 'Google Analytics history could not be loaded.');
      if (!body.configured) {
        setState({ status: 'unconfigured', data: null, error: null });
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
    <div style={{ marginTop: 28 }}>
      <SectionHeader
        title="Google Analytics history"
        right={(
          <button type="button" className="a-btn a-btn-secondary" onClick={load}>Refresh GA</button>
        )}
      />
      {state.status === 'loading' ? <p className="a-mono">Loading Google Analytics…</p> : null}
      {state.status === 'unconfigured' ? (
        <AdminEmpty
          title="Google Analytics history not connected yet"
          description="Create a Google Cloud service account, add its email as a Viewer on the GA4 property, then set GA_SERVICE_ACCOUNT_JSON in Netlify environment variables (Functions scope) and redeploy. Your own collector numbers above keep working without it."
        />
      ) : null}
      {state.status === 'error' ? (
        <AdminEmpty title="Google Analytics history unavailable" description={state.error} />
      ) : null}
      {state.status === 'ready' && data ? (
        <>
          <p style={{ fontSize: 13, opacity: 0.7, marginBottom: 12 }}>
            Last 28 days from GA4 property {data.propertyId}
            {data.fetchedAt ? ` · fetched ${formatWhen(data.fetchedAt)}` : ''}
            {' '}· today: {data.summaries?.today?.users ?? 0} users / {data.summaries?.today?.views ?? 0} views
            {' '}· 7 days: {data.summaries?.last7Days?.users ?? 0} users / {data.summaries?.last7Days?.views ?? 0} views
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 12 }}>
            <Kpi label="GA users (28d)" value={summary28.users} />
            <Kpi label="GA sessions (28d)" value={summary28.sessions} />
            <Kpi label="GA views (28d)" value={summary28.views} />
            <Kpi label="GA events (28d)" value={summary28.events} />
          </div>
          <DayChart perDay={perDay} title="GA views (solid) + events (dashed) per day" dashedLabel="events" />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginTop: 12 }}>
            <BarList title="GA top pages (views)" items={data.topPages || []} empty="No GA page data yet" />
            <BarList title="GA sources (sessions)" items={data.topSources || []} empty="No GA source data yet" />
            <BarList title="GA countries (users)" items={data.topCountries || []} empty="No GA country data yet" />
            <BarList title="GA devices (users)" items={data.devices || []} empty="No GA device data yet" />
            <BarList title="GA events" items={eventItems} empty="No GA events yet" />
          </div>
        </>
      ) : null}
    </div>
  );
};

// One-line detail for the recent-activity feed.
const recentDetail = (row) => {
  if (row.event_type === 'click') {
    return `${row.element?.text || row.element?.href || 'click'}${row.element?.href ? ` → ${row.element.href}` : ''} · ${row.path}`;
  }
  if (row.event_type === 'custom') {
    const bits = [row.event_name];
    if (row.meta?.method) bits.push(row.meta.method);
    if (row.event_name === 'scroll_depth' && row.meta?.scroll_pct != null) bits.push(`${row.meta.scroll_pct}%`);
    if (row.event_name === 'page_engagement') {
      if (row.meta?.engagement_ms != null) bits.push(formatDuration(row.meta.engagement_ms, 1));
      if (row.meta?.scroll_pct != null) bits.push(`scroll ${row.meta.scroll_pct}%`);
    }
    return `${bits.join(' · ')} · ${row.path}`;
  }
  return `${row.path}${row.meta?.title ? ` · ${row.meta.title}` : ''}`;
};

const AnalyticsManager = () => {
  const [range, setRange] = useState('7d');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [truncated, setTruncated] = useState(false);

  const activeRange = RANGES.find((r) => r.id === range) || RANGES[1];
  const loadSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    if (!isSupabaseConfigured()) {
      setRows([]);
      setError('Supabase is not configured, so analytics events cannot be loaded.');
      setLoading(false);
      return;
    }
    try {
      const supabase = await getSupabase();
      let query = supabase
        .from('analytics_events')
        .select('created_at,event_type,event_name,path,lang,session_id,visitor_id,referrer,utm,device,element,meta')
        .order('created_at', { ascending: false })
        .limit(MAX_ROWS + 1);
      if (activeRange.days > 0) {
        const since = new Date();
        since.setHours(0, 0, 0, 0);
        since.setDate(since.getDate() - (activeRange.days - 1));
        query = query.gte('created_at', since.toISOString());
      }
      const { data, error: queryError } = await query;
      if (queryError) throw queryError;
      // A slower earlier range query must not overwrite a newer one.
      if (seq !== loadSeqRef.current) return;
      const fetched = data || [];
      setTruncated(fetched.length > MAX_ROWS);
      setRows(fetched.slice(0, MAX_ROWS));
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err?.message || 'Could not load analytics. Has migration 015 been applied?');
      setRows([]);
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [activeRange.days]);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(
    () => aggregateEvents(rows, { days: activeRange.days }),
    [rows, activeRange.days],
  );
  const langTotal = Math.max(1, stats.langSplit.en + stats.langSplit.ar + stats.langSplit.other);

  return (
    <div>
      <SectionHeader
        title="Analytics"
        right={(
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`a-btn ${range === r.id ? 'a-btn-primary' : 'a-btn-ghost'}`}
                onClick={() => setRange(r.id)}
              >
                {r.label}
              </button>
            ))}
            <button type="button" className="a-btn a-btn-secondary" onClick={load}>Refresh</button>
          </div>
        )}
      />

      {error ? (
        <AdminEmpty title="Analytics not available yet" description={error} />
      ) : loading ? (
        <p className="a-mono">Loading…</p>
      ) : (
        <>
          {truncated ? (
            <p style={{ fontSize: 13, marginBottom: 12 }}>
              Showing the latest {MAX_ROWS.toLocaleString()} events in this range; older events are not counted here.
            </p>
          ) : null}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 12 }}>
            <Kpi label="Visitors" value={stats.visitors} hint="distinct browsers" />
            <Kpi label="Sessions" value={stats.sessions} />
            <Kpi label="Page views" value={stats.pageViews} />
            <Kpi label="Clicks" value={stats.clicks} hint="every link/button" />
            <Kpi label="CV downloads" value={stats.cvDownloads} hint="/cv + CV buttons" />
            <Kpi label="Contact clicks" value={stats.contactClicks} hint="WhatsApp / email / phone" />
            <Kpi label="Leads" value={stats.leads} hint="form sends" />
            <Kpi label="EN / AR views" value={`${stats.langSplit.en} / ${stats.langSplit.ar}`}
              hint={`${Math.round((stats.langSplit.ar / langTotal) * 100)}% Arabic`} />
            <Kpi label="Views / session" value={stats.viewsPerSession} />
            <Kpi label="Bounce rate" value={`${stats.bounceRate}%`} hint="1 view, no click" />
            <Kpi label="Engaged sessions" value={stats.engagedSessions} />
            <Kpi label="New / returning" value={`${stats.newVisitors} / ${stats.returningVisitors}`} hint="visitors" />
            <Kpi label="Avg time on page" value={formatDuration(stats.avgEngagementMs, stats.engagementSamples)}
              hint={stats.engagementSamples ? `${stats.engagementSamples} measured views` : 'no engagement data yet'} />
            <Kpi label="Median time on page" value={formatDuration(stats.medianEngagementMs, stats.engagementSamples)}
              hint="half of views stay longer" />
            <Kpi label="Avg scroll depth" value={stats.scrollSamples ? `${stats.avgScrollPct}%` : '—'}
              hint={stats.scrollSamples ? `${stats.scrollSamples} measured views` : 'no scroll data yet'} />
          </div>

          <DayChart perDay={stats.perDay} />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginTop: 12 }}>
            <BarList title="Top pages" items={stats.topPages} />
            <BarList title="Top clicked elements" items={stats.topClicks} />
            <BarList title="Referrers (sessions)" items={stats.topReferrers} />
            <BarList title="Devices (visitors)" items={stats.devices} />
            <BarList title="Browsers" items={stats.browsers} />
            <BarList title="Operating systems" items={stats.operatingSystems} />
            <BarList title="UTM sources (sessions)" items={stats.utmSources} empty="No campaign visits yet" />
            <BarList title="UTM campaigns" items={stats.utmCampaigns} empty="No campaign visits yet" />
            <BarList title="Events" items={stats.eventNames} />
            <BarList title="Contact methods" items={stats.contactMethods} empty="No contact clicks yet" />
            <BarList title="Top exit pages" items={stats.topExitPages} />
            <BarList title="Clicked sections" items={stats.topSections} />
            <BarList title="UTM mediums (sessions)" items={stats.utmMediums} empty="No campaign visits yet" />
            <BarList title="Screen widths (visitors)" items={stats.screenSizes} />
            <BarList title="Views by hour" items={stats.hourlyViews.filter((h) => h.count > 0)} />
            <BarList title="Countries (visitors)" items={stats.topCountries} empty="No location data yet" />
            <BarList title="Regions (visitors)" items={stats.topRegions} empty="No location data yet" />
            <BarList title="Cities (visitors)" items={stats.topCities} empty="No location data yet" />
            <ScrollDepthList scrollDepth={stats.scrollDepth} samples={stats.scrollSamples} avgScrollPct={stats.avgScrollPct} />
          </div>

          <div className="a-panel" style={{ padding: '14px 16px', marginTop: 12 }}>
            <p className="a-mono" style={{ fontSize: 11, opacity: 0.7, marginBottom: 10 }}>
              Recent activity (latest {stats.recent.length})
            </p>
            {stats.recent.length === 0 ? (
              <p style={{ fontSize: 13, opacity: 0.7 }}>
                No events in this range yet. Events start arriving after migration 015 is applied and visitors browse the site.
              </p>
            ) : stats.recent.map((row, i) => (
              <div key={`${row.created_at}-${i}`} style={{ display: 'flex', gap: 12, fontSize: 13, padding: '5px 0', borderTop: i ? '1px solid color-mix(in srgb, var(--ink) 10%, transparent)' : 'none' }}>
                <span className="a-mono" style={{ whiteSpace: 'nowrap', opacity: 0.7 }}>{formatWhen(row.created_at)}</span>
                <strong style={{ whiteSpace: 'nowrap' }}>{row.event_type === 'page_view' ? 'view' : row.event_type}</strong>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {recentDetail(row)}
                </span>
                <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap', opacity: 0.7 }}>
                  {row.lang} · {row.device?.type || ''}
                  {row.device?.city || row.device?.country_name || row.device?.country
                    ? ` · ${row.device.city || row.device.country_name || row.device.country}` : ''}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      {!loading && !error && stats.recentSessions.length > 0 ? (
        <div className="a-panel" style={{ padding: '14px 16px', marginTop: 12 }}>
          <p className="a-mono" style={{ fontSize: 11, opacity: 0.7, marginBottom: 10 }}>Recent sessions (journeys)</p>
          {stats.recentSessions.map((s, i) => (
            <div key={`${s.first}-${i}`} style={{ fontSize: 13, padding: '5px 0', borderTop: i ? '1px solid color-mix(in srgb, var(--ink) 10%, transparent)' : 'none' }}>
              <span className="a-mono" style={{ opacity: 0.7 }}>{formatWhen(s.first)}</span>
              {' · '}{s.views} views · {s.clicks} clicks · {s.pages.join(' → ') || '(no page view)'}
            </div>
          ))}
        </div>
      ) : null}
      <GaHistorySection />
    </div>
  );
};

export default AnalyticsManager;
