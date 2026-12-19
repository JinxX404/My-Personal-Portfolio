// CSV export for the admin analytics dashboard (issue #107).
// Pure: takes the aggregateEvents() result plus label resolvers from
// the dashboard (project titles, UUID scrubbing) so no raw project id
// or PII-shaped text reaches the file. One file, labelled sections —
// spreadsheets open it directly and each section keeps its own header.

const cell = (value) => {
  let text = value == null ? '' : String(value);
  // Spreadsheet formula injection: a label starting with = + - @ | (or a
  // tab/CR/LF before one, or starting with a control whitespace) would execute
  // when opened. Prefix with '.
  if (/^(?:[\t\r\n ]*[=+\-@|]|[\t\r\n])/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const row = (values) => values.map(cell).join(',');
const section = (lines, title, header, rows) => {
  lines.push('', row([`# ${title}`]), row(header), ...rows.map(row));
};

const listRows = (items, scrub) => (Array.isArray(items) ? items : [])
  .filter((item) => item && typeof item === 'object')
  .map((item) => [scrub(String(item.label ?? '')), item.count ?? 0]);

/**
 * Build the export. `scrub` cleans free-text labels (UUIDs, phones,
 * emails); `projectLabel(id)` returns the display title for a project
 * id. Both default to identity-ish fallbacks that still hide ids.
 */
export function buildAnalyticsCsv(stats = {}, {
  rangeLabel = '', generatedAt = '', scrub = (text) => text,
  projectLabel = () => 'Project', truncated = false, maxRows = 0,
} = {}) {
  const s = stats && typeof stats === 'object' ? stats : {};
  const lines = [
    row(['# Portfolio analytics export']),
    row(['Range', rangeLabel]),
    row(['Generated', generatedAt]),
  ];
  if (truncated) {
    lines.push(row([
      'Warning',
      `Truncated: only the latest ${maxRows || 'capped'} events in this range are counted; older events are missing from every number below.`,
    ]));
  }

  section(lines, 'Key numbers', ['Metric', 'Value'], [
    ['Visitors', s.visitors ?? 0],
    ['New visitors', s.newVisitors ?? 0],
    ['Returning visitors', s.returningVisitors ?? 0],
    ['Sessions', s.sessions ?? 0],
    ['Engaged sessions', s.engagedSessions ?? 0],
    ['Bounce rate %', s.bounceRate ?? ''],
    ['Page views', s.pageViews ?? 0],
    ['Views per session', s.viewsPerSession ?? 0],
    ['Clicks', s.clicks ?? 0],
    ['Contact clicks', s.contactClicks ?? 0],
    ['Leads (form sends)', s.leads ?? 0],
    ['CV downloads', s.cvDownloads ?? 0],
    ['CV duplicate downloads (deduped)', s.cvDuplicateDownloads ?? 0],
    ['Avg engagement ms', s.avgEngagementMs ?? ''],
    ['Median engagement ms', s.medianEngagementMs ?? ''],
    ['Avg scroll %', s.avgScrollPct ?? ''],
    ['English views', s.langSplit?.en ?? 0],
    ['Arabic views', s.langSplit?.ar ?? 0],
    ['Other-language views', s.langSplit?.other ?? 0],
    ['Total events', s.totalEvents ?? 0],
    ['Engagement samples', s.engagementSamples ?? 0],
    ['Scroll samples', s.scrollSamples ?? 0],
    ['JS errors', s.jsErrors?.count ?? 0],
    ['JS error sessions', s.jsErrors?.sessions ?? 0],
  ]);

  section(lines, 'Daily', ['Day', 'Views', 'Clicks', 'Visitors'],
    (Array.isArray(s.perDay) ? s.perDay : []).map((d) => [d.day, d.views ?? 0, d.clicks ?? 0, d.visitors ?? 0]));

  section(lines, 'Conversion by channel',
    ['Channel', 'Sessions', 'Converted sessions', 'Conversion rate %', 'Lead sessions', 'Lead rate %', 'Leads', 'Contact clicks', 'CV downloads'],
    (Array.isArray(s.trafficChannels) ? s.trafficChannels : []).map((c) => [
      c.channel, c.sessions ?? 0, c.convertedSessions ?? 0, c.conversionRate ?? 0,
      c.leadSessions ?? 0, c.leadRate ?? 0, c.leads ?? 0, c.contactClicks ?? 0, c.cvDownloads ?? 0,
    ]));

  section(lines, 'Conversion by source',
    ['Source', 'Channel', 'Sessions', 'Converted sessions', 'Conversion rate %', 'Leads', 'Contact clicks', 'CV downloads'],
    (Array.isArray(s.conversionBySource) ? s.conversionBySource : []).map((c) => [
      scrub(String(c.label ?? '')), c.channel ?? '', c.sessions ?? 0,
      c.convertedSessions ?? 0, c.conversionRate ?? 0, c.leads ?? 0,
      c.contactClicks ?? 0, c.cvDownloads ?? 0,
    ]));

  section(lines, 'Project leaderboard',
    ['Project', 'Views', 'Sessions', 'Visitors', 'Clicks', 'Demo clicks', 'Repo clicks', 'Avg scroll %', 'Avg engagement ms', 'Contact after view (sessions)', 'Leads after view (sessions)', 'Conversion rate %'],
    (Array.isArray(s.projectLeaderboard) ? s.projectLeaderboard : []).map((p) => [
      projectLabel(p.id), p.views ?? 0, p.sessions ?? 0, p.visitors ?? 0,
      p.clicks ?? 0, p.demoClicks ?? 0, p.repoClicks ?? 0, p.avgScrollPct ?? 0,
      p.avgEngagementMs ?? 0, p.contactAfterView ?? 0, p.leadsAfterView ?? 0,
      p.conversionRate ?? 0,
    ]));

  const funnel = s.contactFunnel || {};
  section(lines, 'Contact form funnel', ['Step', 'Sessions', 'Events', 'Rate from previous %'], [
    ...(Array.isArray(funnel.steps) ? funnel.steps : []).map((step) => [
      step.label, step.sessions ?? 0, step.events ?? 0,
      step.rateFromPrevious == null ? '' : step.rateFromPrevious,
    ]),
    ['Validation failed', funnel.validationFailed?.sessions ?? 0, funnel.validationFailed?.events ?? 0, ''],
    ['Submit failed', funnel.submitFailed?.sessions ?? 0, funnel.submitFailed?.events ?? 0, ''],
    ...(Array.isArray(funnel.fields) ? funnel.fields : []).map((f) => [
      `Field touched: ${scrub(String(f.field ?? ''))}`, f.sessions ?? 0, f.events ?? 0, '',
    ]),
  ]);

  section(lines, 'Scroll depth', ['Threshold %', 'Views', 'Pct'],
    (Array.isArray(s.scrollDepth) ? s.scrollDepth : []).map((d) => [d.threshold, d.count ?? 0, d.pct ?? 0]));
  const lists = [
    ['Top pages', s.topPages], ['Clicked elements', s.topClicks],
    ['Referrers (sessions)', s.topReferrers], ['Traffic sources (sessions)', s.trafficSources],
    ['Devices (visitors)', s.devices], ['Browsers (visitors)', s.browsers],
    ['Operating systems (visitors)', s.operatingSystems],
    ['Countries (visitors)', s.topCountries], ['Regions (visitors)', s.topRegions],
    ['Cities (visitors)', s.topCities], ['Events', s.eventNames],
    ['Contact methods', s.contactMethods], ['Social networks', s.socialNetworks],
    ['UTM sources (sessions)', s.utmSources], ['UTM campaigns (sessions)', s.utmCampaigns],
    ['UTM mediums (sessions)', s.utmMediums], ['UTM terms (sessions)', s.utmTerms],
    ['UTM contents (sessions)', s.utmContents], ['Screen sizes', s.screenSizes],
    ['Contact locations', s.contactLocations], ['Project links', s.projectLinks],
    ['Hourly views', s.hourlyViews],
    ['Top exit pages', s.topExitPages], ['Clicked sections', s.topSections],
    ['JS error messages', s.jsErrors?.topMessages],
  ];
  for (const [title, items] of lists) {
    const rows = listRows(items, scrub);
    // A capped list must say so in the file, not just in the dashboard:
    // 300 distinct pages used to export as a silent top-250.
    if (items?.truncated || (Number.isFinite(items?.labelTotal) && items.labelTotal > rows.length)) {
      rows.push([`Warning: showing top ${rows.length} of ${items.labelTotal} labels; the rest are omitted.`, '']);
    }
    section(lines, title, ['Label', 'Count'], rows);
  }

  // CRLF + BOM so Excel reads UTF-8 (Arabic titles) correctly.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function analyticsCsvFilename(rangeId = 'range', date = new Date()) {
  const safeRange = String(rangeId).replace(/[^A-Za-z0-9_-]/g, '') || 'range';
  const day = Number.isNaN(date.getTime()) ? 'export' : date.toISOString().slice(0, 10);
  return `analytics-${safeRange}-${day}.csv`;
}
