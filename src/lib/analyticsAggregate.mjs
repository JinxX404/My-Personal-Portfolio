// Pure aggregation for the admin analytics dashboard (issue #91).
// Input: analytics_events rows (see migration 015). No DOM, no fetch,
// so node tests cover every number the dashboard shows.

// Egypt calendar day/hour, always: the GA property timezone is
// Africa/Cairo, and bucketing by the dashboard browser's timezone
// shifted numbers whenever the owner travelled or used a VPN exit
// abroad. UTC bucketing shifted late-evening activity a day late.
const cairoParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const partsOf = (date) => Object.fromEntries(
  cairoParts.formatToParts(date).map((part) => [part.type, part.value]),
);
const dayKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = partsOf(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const cairoHour = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? -1 : Number(partsOf(date).hour) % 24;
};
/** UTC ms of Africa/Cairo midnight `daysAgo` Cairo days before `now`. */
export function cairoDayStartMs(now = new Date(), daysAgo = 0) {
  const when = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const ago = Number.isFinite(daysAgo) ? Math.max(-36600, Math.min(36600, Math.trunc(daysAgo))) : 0;
  const parts = partsOf(when);
  const target = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - ago);
  // Offset between Cairo wall time and UTC at the target date.
  let guess = target;
  for (let i = 0; i < 3; i += 1) {
    const p = partsOf(new Date(guess));
    const wallAsUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day),
      Number(p.hour) % 24, Number(p.minute), Number(p.second));
    guess += target - wallAsUtc;
  }
  // Egypt springs forward at midnight: that date has no 00:00 and the
  // fixed point lands at 23:00 the previous day. Walk to the first
  // instant whose Cairo date is the target date.
  const targetKey = new Date(target).toISOString().slice(0, 10);
  let guard = 0;
  while (dayKey(new Date(guess)) < targetKey && guard < 48) { guess += 3600000; guard += 1; }
  while (dayKey(new Date(guess - 3600000)) >= targetKey && guard < 96) { guess -= 3600000; guard += 1; }
  return guess;
}

// Referrer/utm/device repeat on every event of a session; counting
// events would let one active visitor outweigh twenty quiet ones.
// These breakdowns count distinct sessions (or visitors) instead.
function withTotal(items, total, labelTotal = items.length) {
  Object.defineProperty(items, 'total', { value: total, enumerable: false });
  // How many distinct labels exist vs how many are shown, so the CSV and
  // dashboard can say a list was capped instead of silently truncating.
  Object.defineProperty(items, 'labelTotal', { value: labelTotal, enumerable: false });
  Object.defineProperty(items, 'truncated', { value: labelTotal > items.length, enumerable: false });
  return items;
}
function topCountsDistinct(rows, keyOf, distinctOf, limit = 250, { sessionScoped = false } = {}) {
  // First-touch per distinct entity: one session/visitor counts once,
  // under its first label, so panel totals never exceed the KPI.
  const sessionVisitor = new Map();
  for (const row of rows) {
    if (row.session_id && row.visitor_id) sessionVisitor.set(row.session_id, row.visitor_id);
  }
  const assigned = new Map();
  for (const row of chronological(rows)) {
    const rawKey = keyOf(row);
    const key = typeof rawKey === 'string' ? rawKey : rawKey == null ? '' : String(rawKey);
    let distinct = distinctOf(row);
    if (!sessionScoped && distinct && distinct === row.session_id && sessionVisitor.has(row.session_id)) {
      distinct = sessionVisitor.get(row.session_id);
    }
    if (!key || !distinct || assigned.has(distinct)) continue;
    assigned.set(distinct, key);
  }
  const counts = new Map();
  for (const key of assigned.values()) counts.set(key, (counts.get(key) || 0) + 1);
  const items = [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
  return withTotal(items, assigned.size, counts.size);
}

function topCounts(rows, keyOf, limit = 250) {
  const counts = new Map();
  for (const row of rows) {
    const rawKey = keyOf(row);
    const key = typeof rawKey === 'string' ? rawKey : rawKey == null ? '' : String(rawKey);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const items = [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
  return withTotal(items, [...counts.values()].reduce((a, b) => a + b, 0), counts.size);
}

// One count per download, from the custom event alone: the CV button
// fires it client-side, and the /cv function records it server-side for
// shared links. Counting the plain click on an in-site /cv anchor too
// double-counted that download (click row + server row), and tripled
// it when the CV button's own href was /cv. A click whose /cv request
// 404s is not a download either.
// Server-verified KPIs only. generate_lead counts only rows written
// by contact-submit after the message was saved (meta.verified);
// cv_download counts only the /cv function's row (meta.method
// cv_link). Client-asserted copies (forgeable through the track
// endpoint before the allowlist, and still present in old rows) are
// excluded from every KPI, funnel and conversion number below.
export const isVerifiedLead = (row) =>
  row.event_type === 'custom' && row.event_name === 'generate_lead'
  && (row.meta?.verified === true || row.meta?.verified === 'true');
const isCvDownload = (row) =>
  row.event_type === 'custom' && row.event_name === 'cv_download'
  && row.meta?.method === 'cv_link';

/**
 * When the CV button's href is /cv itself, one download produces TWO
 * cv_download rows: the client event (file_name "cv", from the /cv path)
 * and the server row (method cv_link). Pair them up (within 2 minutes)
 * and count the download once (the server row). A direct-PDF button
 * (file_name *.pdf) never pairs and no longer counts at all: only
 * the server row is a KPI. Returns Map server row -> paired client
 * row, so the server row can inherit the real visitor/session
 * identity instead of inflating denominators with its hash identity.
 */
function pairedCvRows(list) {
  const serverRows = list.filter((r) => isCvDownload(r));
  const clientRows = list.filter(
    (r) => r.event_type === 'custom' && r.event_name === 'cv_download'
      && r.meta?.method !== 'cv_link'
      && String(r.meta?.file_name || '').toLowerCase() === 'cv',
  );
  const pairs = new Map();
  const usedClients = new Set();
  // Pairing must not merge two different people who downloaded within
  // the same 2 minutes: language and device (type/browser/os) have to
  // agree when both rows carry them. Brave client rows read as Chrome
  // server-side (same UA), so that pair is compatible. A shared
  // visitor_id is identity, not coincidence, and pairs regardless.
  const langOf = (row) => {
    const lang = String(row.lang || row.meta?.language || '').toLowerCase();
    return lang === 'ar' || lang === 'en' ? lang : '';
  };
  const deviceField = (row, field) => String(row.device?.[field] || '').toLowerCase();
  const compatible = (client, server) => {
    if (client.visitor_id && client.visitor_id === server.visitor_id) return true;
    const [clientLang, serverLang] = [langOf(client), langOf(server)];
    if (clientLang && serverLang && clientLang !== serverLang) return false;
    for (const field of ['type', 'browser', 'os']) {
      const [a, b] = [deviceField(client, field), deviceField(server, field)];
      if (!a || !b || a === b) continue;
      if (field === 'browser' && [a, b].sort().join('|') === 'brave|chrome') continue;
      return false;
    }
    return true;
  };
  for (const server of serverRows) {
    const serverTime = effectiveTime(server);
    // Closest compatible client wins, not the first in list order
    // (the dashboard fetches newest-first, so first != nearest).
    let match = null;
    let matchDelta = Infinity;
    for (const client of clientRows) {
      if (usedClients.has(client) || !compatible(client, server)) continue;
      const delta = Math.abs(effectiveTime(client) - serverTime);
      if (delta <= 120000 && delta < matchDelta) { match = client; matchDelta = delta; }
    }
    if (match) {
      usedClients.add(match);
      pairs.set(server, match);
    }
  }
  return pairs;
}

/** Client-asserted KPI row: forgeable, excluded from every aggregate. */
const isClientKpiRow = (row) => row.event_type === 'custom' && (
  (row.event_name === 'cv_download' && row.meta?.method !== 'cv_link')
  || (row.event_name === 'generate_lead' && !isVerifiedLead(row))
);

// /projects/ and /Projects are the same page the router rendered;
// group labels so one page is one row even for pre-normalisation rows.
const normalizePathLabel = (path) => {
  const raw = String(path || '').split(/[?#]/)[0].toLowerCase();
  return raw.length > 1 ? raw.replace(/\/+$/, '') : raw;
};

// Chronological order for journeys/exit pages. The dashboard fetches
// newest-first, and rows from one insert batch share a server
// created_at, so client_ts (event time, when present) breaks ties.
const eventTime = (row) => {
  const ts = metaNumber(row.meta?.client_ts);
  return ts !== null && ts > 0 ? ts : null;
};
const effectiveTime = (row) => {
  const created = Date.parse(row?.created_at || '');
  const client = eventTime(row || {});
  // client_ts orders events inside/across batches (offline requeue can
  // insert an earlier event later); ignore wild clock skew/spoofing.
  if (client !== null && (!Number.isFinite(created) || Math.abs(client - created) <= 7 * 86400000)) return client;
  return Number.isFinite(created) ? created : 0;
};
const chronological = (rows) => {
  const list = [...rows];
  // Dashboard fetches newest-first; ties without client_ts keep input
  // order, so reverse tie order when the input is descending.
  const descending = list.length > 1
    && effectiveTime(list[0]) > effectiveTime(list[list.length - 1]);
  return list
    .map((row, index) => ({ row, index }))
    .sort((a, b) => effectiveTime(a.row) - effectiveTime(b.row)
      || (eventTime(a.row) ?? 0) - (eventTime(b.row) ?? 0)
      || (descending ? b.index - a.index : a.index - b.index))
    .map(({ row }) => row);
};

// Geo fields arrive inside device jsonb (country, country_name, region,
// city) derived server-side from the connection; older rows lack them.
const geoLabel = (value) => (typeof value === 'string' ? value.trim() : '');
const regionNames = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
const countryOf = (row) => {
  const name = geoLabel(row.device?.country_name);
  if (name) return name;
  const code = geoLabel(row.device?.country).toUpperCase();
  if (/^[A-Z]{2}$/.test(code)) { try { return regionNames?.of(code) || code; } catch { return code; } }
  return code;
};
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
  const href = String(row.element?.href || '').trim().toLowerCase();
  return (
    href.startsWith('mailto:') ||
    href.startsWith('tel:') ||
    href === 'https://wa.me' ||
    href.startsWith('https://wa.me/') ||
    href === 'https://api.whatsapp.com' ||
    href.startsWith('https://api.whatsapp.com/') ||
    href === 'https://whatsapp.com' ||
    href.startsWith('https://whatsapp.com/') ||
    href === 'https://www.whatsapp.com' ||
    href.startsWith('https://www.whatsapp.com/') ||
    href === 'https://chat.whatsapp.com' ||
    href.startsWith('https://chat.whatsapp.com/') ||
    href === 'https://www.wa.me' ||
    href.startsWith('https://www.wa.me/') ||
    href === 'http://wa.me' ||
    href.startsWith('http://wa.me/') ||
    href.startsWith('whatsapp://')
  );
  // Custom contact_click events mirror these same anchor clicks, so
  // counting them too would double every WhatsApp/email tap.
};


// --- Traffic source classification ---------------------------------------
// Where a session came from: AI assistant vs search/SEO vs social vs
// referral vs direct. Referrer host first, UTM source overrides (a link
// the owner shares with utm_source=chatgpt classifies exactly even when
// the app strips the referrer). Limits: AI apps and messengers often
// send no referrer at all, so those visits land in Direct/unknown.
const AI_HOSTS = [
  [/(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/, 'ChatGPT'],
  [/(^|\.)perplexity\.ai$/, 'Perplexity'],
  [/(^|\.)gemini\.google\.com$/, 'Gemini'],
  [/(^|\.)claude\.ai$/, 'Claude'],
  [/(^|\.)copilot\.microsoft\.com$/, 'Copilot'],
  [/(^|\.)you\.com$/, 'You.com'],
  [/(^|\.)poe\.com$/, 'Poe'],
  [/^(aistudio|notebooklm)\.google\.com$/, 'Gemini'],
  [/(^|\.)grok\.com$/, 'Grok'],
  [/(^|\.)chat\.deepseek\.com$/, 'DeepSeek'],
  [/(^|\.)meta\.ai$/, 'Meta AI'],
];
const SEARCH_HOSTS = [
  [/^(www\.|search\.)?google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/^search\.yahoo\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/, 'Yahoo'],
  [/(^|\.)search\.brave\.com$/, 'Brave'],
  [/(^|\.)ecosia\.org$/, 'Ecosia'],
  [/(^|\.)startpage\.com$/, 'Startpage'], [/(^|\.)kagi\.com$/, 'Kagi'],
  [/(^|\.)baidu\.com$/, 'Baidu'], [/(^|\.)qwant\.com$/, 'Qwant'],
  [/(^|\.)mojeek\.com$/, 'Mojeek'], [/(^|\.)naver\.com$/, 'Naver'],
  [/^(www\.|ya\.)?yandex\.(ru|com|kz|by|uz|tr|eu|net)$/, 'Yandex'],
];
const SOCIAL_HOSTS = [
  [/(^|\.)linkedin\.com$/, 'LinkedIn'],
  [/(^|\.)github\.com$/, 'GitHub'],
  [/(^|\.)(x|twitter)\.com$/, 'X'],
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$/, 'Facebook'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)wa\.me$|(^|\.)whatsapp\.com$/, 'WhatsApp'],
  [/(^|\.)t\.me$|(^|\.)telegram\.org$/, 'Telegram'],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'YouTube'],
  [/(^|\.)reddit\.com$/, 'Reddit'],
  [/^t\.co$/, 'X'],
  [/^lnkd\.in$/, 'LinkedIn'],
];
const UTM_SOURCE_MAP = {
  chatgpt: ['AI assistant', 'ChatGPT'], openai: ['AI assistant', 'ChatGPT'],
  perplexity: ['AI assistant', 'Perplexity'], gemini: ['AI assistant', 'Gemini'],
  claude: ['AI assistant', 'Claude'], copilot: ['AI assistant', 'Copilot'],
  google: ['Search', 'Google'], bing: ['Search', 'Bing'],
  duckduckgo: ['Search', 'DuckDuckGo'], yahoo: ['Search', 'Yahoo'],
  linkedin: ['Social', 'LinkedIn'],
  lnkd: ['Social', 'LinkedIn'], github: ['Social', 'GitHub'],
  twitter: ['Social', 'X'], x: ['Social', 'X'],
  facebook: ['Social', 'Facebook'], instagram: ['Social', 'Instagram'],
  whatsapp: ['Social', 'WhatsApp'], telegram: ['Social', 'Telegram'],
  youtube: ['Social', 'YouTube'], youtu: ['Social', 'YouTube'], reddit: ['Social', 'Reddit'],
  grok: ['AI assistant', 'Grok'], poe: ['AI assistant', 'Poe'], you: ['AI assistant', 'You.com'],
  meta: ['AI assistant', 'Meta AI'], deepseek: ['AI assistant', 'DeepSeek'],
  ecosia: ['Search', 'Ecosia'], brave: ['Search', 'Brave'],
  'lnkd.in': ['Social', 'LinkedIn'], 't.co': ['Social', 'X'], 'fb.com': ['Social', 'Facebook'],
  'wa.me': ['Social', 'WhatsApp'], 't.me': ['Social', 'Telegram'], 'youtu.be': ['Social', 'YouTube'],
  'grok.com': ['AI assistant', 'Grok'], 'poe.com': ['AI assistant', 'Poe'], 'you.com': ['AI assistant', 'You.com'],
  [['meta','ai'].join('.')]: ['AI assistant', 'Meta AI'], 'copilot.microsoft.com': ['AI assistant', 'Copilot'],
  'gemini.google.com': ['AI assistant', 'Gemini'], 'chat.openai.com': ['AI assistant', 'ChatGPT'],
  'chat.deepseek.com': ['AI assistant', 'DeepSeek'],
};

/**
 * Classify one session's origin from its referrer + UTM. Returns
 * { channel, source }: channel is 'AI assistant' | 'Search' | 'Social'
 * | 'Referral' | 'Direct/unknown'; source is the specific name
 * (ChatGPT, Google, LinkedIn, the referring host, or the UTM source).
 * Pure.
 */
export function classifySource(referrer = '', utm = {}) {
  const utmRaw = String(utm?.utm_source || '').trim().toLowerCase().replace(/^www\./, '');
  const utmSource = Object.hasOwn(UTM_SOURCE_MAP, utmRaw) ? utmRaw
    : utmRaw.replace(/\.(co\.[a-z]{2}|com\.[a-z]{2}|com|ai|org|net|io|co|be|me|in)$/, '');
  if (utmSource) {
    const known = Object.hasOwn(UTM_SOURCE_MAP, utmSource) ? UTM_SOURCE_MAP[utmSource] : null;
    const medium = String(utm?.utm_medium || '').trim().toLowerCase();
    if (known && /^(cpc|ppc|paid|paidsearch|paid_search)$/.test(medium) && known[0] === 'Search') {
      return { channel: 'Paid search', source: known[1] };
    }
    if (known) return { channel: known[0], source: known[1] };
    if (/^(cpc|ppc|paid|paidsearch|paid_search)$/.test(medium)) {
      return { channel: 'Paid search', source: String(utm.utm_source).trim() };
    }
    const byMedium = { email: 'Email', 'e-mail': 'Email', newsletter: 'Email', social: 'Social', 'organic-social': 'Social', display: 'Display', banner: 'Display', paid_social: 'Paid social', 'paid-social': 'Paid social', referral: 'Referral', affiliate: 'Affiliate' }[medium];
    if (byMedium) return { channel: byMedium, source: String(utm.utm_source).trim() };
    return { channel: 'Referral', source: String(utm.utm_source).trim() };
  }
  const ref = String(referrer || '').trim();
  if (!ref || ref.startsWith('/')) return { channel: 'Direct/unknown', source: '(direct)' };
  let host = '';
  try { host = new URL(ref).hostname.toLowerCase().replace(/\.+$/, ''); } catch { return { channel: 'Direct/unknown', source: '(direct)' }; }
  if (!host || host === 'moatazz.site' || host === 'www.moatazz.site') {
    return { channel: 'Direct/unknown', source: '(direct)' };
  }
  for (const [pattern, name] of AI_HOSTS) if (pattern.test(host)) return { channel: 'AI assistant', source: name };
  for (const [pattern, name] of SEARCH_HOSTS) if (pattern.test(host)) return { channel: 'Search', source: name };
  for (const [pattern, name] of SOCIAL_HOSTS) if (pattern.test(host)) return { channel: 'Social', source: name };
  return { channel: 'Referral', source: host.replace(/^www\./, '') };
}

/**
 * Aggregate event rows into everything the dashboard renders.
 * `now` is injectable for tests; perDay covers the last `days` local days
 * ending today (days=0 means: every day present in the rows).
 */
export function aggregateEvents(rows = [], { days = 7, now = new Date() } = {}) {
  days = Number.isFinite(days) && days > 0 ? Math.trunc(days) : 0;
  now = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const seenEventIds = new Set();
  const dedupedByEventId = (Array.isArray(rows) ? rows : []).filter((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    const eventId = row.meta?.event_id;
    if (typeof eventId === 'string' && eventId) {
      if (seenEventIds.has(eventId)) return false;
      seenEventIds.add(eventId);
    }
    return true;
  });
  const cvPairs = pairedCvRows(dedupedByEventId);
  const cvDuplicates = new Set(cvPairs.values());
  // Client-asserted KPI rows leave every aggregate (they are forgeable
  // and, for CV, duplicate the server row). A paired server row
  // inherits the client's visitor/session/device/lang so denominators
  // keep the real person, not the /cv hash identity.
  const list = dedupedByEventId
    .filter((row) => !isClientKpiRow(row))
    .map((row) => {
      const client = cvPairs.get(row);
      if (!client) return row;
      return {
        ...row,
        visitor_id: client.visitor_id || row.visitor_id,
        session_id: client.session_id || row.session_id,
        device: client.device || row.device,
        lang: client.lang || row.lang,
        meta: { ...row.meta, location: client.meta?.location || row.meta?.location },
      };
    });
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
      const key = dayKey(new Date(cairoDayStartMs(now, i) + 12 * 3600000));
      const entry = byDay.get(key) || { day: key, views: 0, clicks: 0, visitors: new Set() };
      perDay.push({ day: key, views: entry.views, clicks: entry.clicks, visitors: entry.visitors.size });
    }
  } else if (byDay.size) {
    // Zero-fill gaps: sparse days otherwise compress the chart's time
    // axis and inflate the daily average. Cap the fill: a corrupt or
    // backdated row decades away must not build a 47k-point series.
    const keys = [...byDay.keys()].sort();
    const spanDays = (Date.parse(`${keys[keys.length - 1]}T12:00:00Z`)
      - Date.parse(`${keys[0]}T12:00:00Z`)) / 86400000;
    if (spanDays > 400) {
      const byMonth = new Map();
      for (const key of keys) {
        const month = key.slice(0, 7);
        const entry = byDay.get(key);
        const bucket = byMonth.get(month) || { day: month, views: 0, clicks: 0, visitors: new Set() };
        bucket.views += entry.views; bucket.clicks += entry.clicks;
        for (const v of entry.visitors) bucket.visitors.add(v);
        byMonth.set(month, bucket);
      }
      const months = [...byMonth.keys()].sort();
      const filled = [];
      const monthSpan = months.length
        ? (Number(months[months.length - 1].slice(0, 4)) - Number(months[0].slice(0, 4))) * 12
          + Number(months[months.length - 1].slice(5)) - Number(months[0].slice(5)) + 1
        : 0;
      if (monthSpan > 400) {
        const byYear = new Map();
        for (const [month, entry] of byMonth) {
          const year = month.slice(0, 4);
          const bucket = byYear.get(year) || { day: year, views: 0, clicks: 0, visitors: new Set() };
          bucket.views += entry.views; bucket.clicks += entry.clicks;
          for (const v of entry.visitors) bucket.visitors.add(v);
          byYear.set(year, bucket);
        }
        const years = [...byYear.keys()].sort();
        for (let y = Number(years[0]); y <= Number(years[years.length - 1]) && filled.length <= 400; y += 1) {
          filled.push(byYear.get(String(y)) || { day: String(y), views: 0, clicks: 0, visitors: new Set() });
        }
      } else {
      if (months.length) {
        let [y, m] = months[0].split('-').map(Number);
        const [endY, endM] = months[months.length - 1].split('-').map(Number);
        while (y < endY || (y === endY && m <= endM)) {
          const key = `${y}-${String(m).padStart(2, '0')}`;
          filled.push(byMonth.get(key) || { day: key, views: 0, clicks: 0, visitors: new Set() });
          m += 1; if (m > 12) { m = 1; y += 1; }
        }
      }
      }
      perDay = filled.map((b) => ({ day: b.day, views: b.views, clicks: b.clicks, visitors: b.visitors.size }));
      Object.defineProperty(perDay, 'totalDays', { value: Math.round(spanDays) + 1, enumerable: false });
    } else {
    perDay = [];
    const start = Date.parse(`${keys[0]}T12:00:00Z`);
    const end = Date.parse(`${keys[keys.length - 1]}T12:00:00Z`);
    for (let t = start; t <= end; t += 86400000) {
      const key = new Date(t).toISOString().slice(0, 10);
      const entry = byDay.get(key) || { day: key, views: 0, clicks: 0, visitors: new Set() };
      perDay.push({ day: key, views: entry.views, clicks: entry.clicks, visitors: entry.visitors.size });
    }
    }
  } else {
    perDay = [];
  }

  const langCounts = { en: 0, ar: 0, other: 0 };
  for (const row of views) {
    if (row.lang === 'ar' || /^\/ar(\/|$)/i.test(String(row.path || ''))) langCounts.ar += 1;
    else if (row.lang === 'en' || !row.lang) langCounts.en += 1;
    else langCounts.other += 1;
  }

  const referrerHost = (row) => {
    const ref = typeof row.referrer === 'string' ? row.referrer : '';
    // A UTM-tagged arrival with no referrer is not "direct": label it
    // by its tag so this list agrees with the channel classification.
    if (!ref) return row.utm?.utm_source ? `utm: ${row.utm.utm_source}` : '(direct)';
    // Same-site referrers are stored as paths by sanitizeHref.
    if (ref.startsWith('/')) return '(internal)';
    try {
      const host = new URL(ref).hostname;
      return host === 'moatazz.site' || host === 'www.moatazz.site' ? '(internal)' : host;
    } catch {
      return ref.slice(0, 60);
    }
  };

  // Session-level quality metrics. Engaged mirrors GA: >1 page view,
  // >10s engagement, or a conversion (lead/contact click/CV download).
  // A lone click/scroll/form_start does not engage. A CV download only
  // engages a session that actually viewed a page: synthetic /cv rows
  // (shared direct link, no page view) are downloads, not engaged
  // journeys, and must not inflate engaged/bounce denominators.
  const bySession = new Map();
  for (const row of chronological(list)) {
    if (!row.session_id) continue;
    const s = bySession.get(row.session_id) || { views: 0, clicks: 0, customs: 0, engagementMs: 0, maxScroll: 0, first: row.created_at, last: row.created_at, pages: [], visitor: row.visitor_id || '', source: null, leads: 0, contactClicks: 0, cvDownloads: 0 };
    if (row.event_type === 'page_view') { s.views += 1; s.pages.push(row.path); if (!s.referrerLabel && referrerHost(row) === '(internal)') s.referrerLabel = '(internal)'; }
    if (row.event_type === 'click') s.clicks += 1;
    if (row.event_type === 'custom' && row.event_name !== 'scroll_depth' && row.event_name !== 'page_engagement') s.customs += 1;
    // Clamp like the samples below: a corrupt/huge meta value must not
    // make every session "engaged", a negative must not un-engage one.
    if (row.event_type === 'custom' && row.event_name === 'page_engagement') {
      const ms = metaNumber(row.meta?.engagement_ms);
      if (ms !== null) s.engagementMs += Math.min(3_600_000, Math.max(0, ms));
    }
    if (row.event_type === 'custom' && (row.event_name === 'scroll_depth' || row.event_name === 'page_engagement')) {
      const pct = metaNumber(row.meta?.scroll_pct);
      if (pct !== null) s.maxScroll = Math.max(s.maxScroll, Math.min(100, Math.max(0, pct)));
    }
    // Source is fixed by the session's first page view (GA starts a new
    // session on campaign change; re-attributing mid-session credits the
    // earlier activity to a later referrer). A session with no page view
    // yet (e.g. /cv) takes its first row's source.
    if (!s.sourceLocked && (row.event_type === 'page_view' || !s.views)) {
      if (row.event_type === 'page_view') s.sourceLocked = true;
      if (row.utm?.utm_source || (typeof row.referrer === 'string' && row.referrer && !row.referrer.startsWith('/'))) {
        s.source = classifySource(row.referrer, row.utm);
        s.referrerLabel = referrerHost(row);
        s.sourceLocked = true;
      } else if (row.event_type === 'page_view') {
        s.source = classifySource('', {}); s.referrerLabel = referrerHost(row);
      }
    }
    if (isVerifiedLead(row)) s.leads += 1;
    if (isCvDownload(row)) s.cvDownloads += 1;
    if (isContactClick(row)) s.contactClicks += 1;
    if (String(row.created_at) < String(s.first)) s.first = row.created_at;
    if (String(row.created_at) > String(s.last)) s.last = row.created_at;
    bySession.set(row.session_id, s);
  }
  const sessionList = [...bySession.values()];
  const isEngagedSession = (s) => s.views > 1 || s.engagementMs > 10000 || s.leads > 0 || s.contactClicks > 0 || (s.cvDownloads > 0 && s.views > 0);
  const bounced = sessionList.filter((s) => !isEngagedSession(s)).length;
  const engaged = sessionList.filter(isEngagedSession).length;
  for (const s of sessionList) if (!s.source) s.source = classifySource('', {});
  // A session "converted" when it produced at least one lead, contact
  // click or CV download. Rates are per session (issue #103), so one
  // visitor tapping WhatsApp five times cannot inflate a channel.
  const converted = (s) => s.leads > 0 || s.contactClicks > 0 || s.cvDownloads > 0;
  const rate = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
  const channelMap = new Map();
  for (const s of sessionList) {
    const entry = channelMap.get(s.source.channel)
      || { channel: s.source.channel, sessions: 0, leads: 0, contactClicks: 0, cvDownloads: 0, convertedSessions: 0, leadSessions: 0 };
    entry.sessions += 1;
    entry.leads += s.leads;
    entry.contactClicks += s.contactClicks;
    entry.cvDownloads += s.cvDownloads;
    if (converted(s)) entry.convertedSessions += 1;
    if (s.leads > 0) entry.leadSessions += 1;
    channelMap.set(s.source.channel, entry);
  }
  const trafficChannels = [...channelMap.values()]
    .map((entry) => ({
      ...entry,
      conversionRate: rate(entry.convertedSessions, entry.sessions),
      leadRate: rate(entry.leadSessions, entry.sessions),
    }))
    .sort((a, b) => b.sessions - a.sessions || a.channel.localeCompare(b.channel));
  const sourceConversionMap = new Map();
  for (const s of sessionList) {
    const label = s.source.channel === 'Direct/unknown'
      ? 'Direct/unknown'
      : `${s.source.source} · ${s.source.channel}`;
    const entry = sourceConversionMap.get(label)
      || { label, channel: s.source.channel, sessions: 0, leads: 0, contactClicks: 0, cvDownloads: 0, convertedSessions: 0 };
    entry.sessions += 1;
    entry.leads += s.leads;
    entry.contactClicks += s.contactClicks;
    entry.cvDownloads += s.cvDownloads;
    if (converted(s)) entry.convertedSessions += 1;
    sourceConversionMap.set(label, entry);
  }
  const conversionBySource = [...sourceConversionMap.values()]
    .map((entry) => ({ ...entry, conversionRate: rate(entry.convertedSessions, entry.sessions) }))
    .sort((a, b) => b.sessions - a.sessions || a.label.localeCompare(b.label));
  const sourceMap = new Map();
  for (const s of sessionList) {
    const label = s.source.channel === 'Direct/unknown'
      ? 'Direct/unknown'
      : `${s.source.source} · ${s.source.channel}`;
    sourceMap.set(label, (sourceMap.get(label) || 0) + 1);
  }
  const trafficSources = [...sourceMap.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const newVisitorIds = new Set(list.filter((r) => r.meta?.is_new_visitor === 1 || r.meta?.is_new_visitor === true || r.meta?.is_new_visitor === '1').map((r) => r.visitor_id).filter(Boolean));
  // New/returning is a page-view visitor split: /cv-only hash
  // identities never viewed a page and must not read as "returning".
  const pageViewVisitorIds = new Set(views.map((r) => r.visitor_id).filter(Boolean));
  const newPageViewVisitors = [...newVisitorIds].filter((id) => pageViewVisitorIds.has(id)).length;
  const exitPages = sessionList
    .map((s) => normalizePathLabel(s.pages[s.pages.length - 1]))
    .filter(Boolean);
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ label: `${String(hour).padStart(2, '0')}:00`, count: 0 }));
  for (const row of views) { const hour = cairoHour(row.created_at); if (hour >= 0) hourly[hour].count += 1; }

  // Engagement: page_engagement fires per visible segment (hide/show/
  // leave), so sum segments per session+page first — averaging rows
  // directly would give per-segment, not per-page-view, time.
  // Values beyond a day are corrupt, not reading time.
  const engagementByView = new Map();
  list.forEach((row, index) => {
    if (row.event_type !== 'custom' || row.event_name !== 'page_engagement') return;
    const ms = metaNumber(row.meta?.engagement_ms);
    if (ms === null || ms < 0 || ms > 24 * 60 * 60 * 1000) return;
    // view_id is one page-view instance; session+path merges repeat
    // visits to the same page into one sample (old rows only).
    const viewKey = row.meta?.view_id
      ? `view:${row.visitor_id || row.session_id || `row${index}`}:${row.meta.view_id}`
      : row.session_id || row.visitor_id
        ? `${row.session_id || row.visitor_id}|${row.path || ''}`
        : `row-${index}`;
    engagementByView.set(viewKey, Math.min(4 * 3600000, (engagementByView.get(viewKey) || 0) + ms));
  });
  const engagementValues = [...engagementByView.values()].sort((a, b) => a - b);
  const engagementSamples = engagementValues.length;
  const avgEngagementMs = engagementSamples
    ? Math.round(engagementValues.reduce((sum, ms) => sum + ms, 0) / engagementSamples)
    : null;
  const medianEngagementMs = engagementSamples
    ? Math.round(engagementSamples % 2
      ? engagementValues[(engagementSamples - 1) / 2]
      : (engagementValues[engagementSamples / 2 - 1] + engagementValues[engagementSamples / 2]) / 2)
    : null; // no samples is unknown, not 0ms (avgEngagementMs is null too)

  // Scroll depth: scroll_depth fires per threshold crossed and
  // page_engagement carries the final max, so take the max per
  // session+page (one page view) before counting who reached each depth.
  const scrollMaxByView = new Map();
  list.forEach((row, index) => {
    if (row.event_type !== 'custom'
      || (row.event_name !== 'scroll_depth' && row.event_name !== 'page_engagement')) return;
    const pct = metaNumber(row.meta?.scroll_pct);
    if (pct === null) return;
    const clamped = Math.min(100, Math.max(0, pct));
    const viewKey = row.meta?.view_id
      ? `view:${row.visitor_id || row.session_id || `row${index}`}:${row.meta.view_id}`
      : row.session_id || row.visitor_id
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
    : null;

  // --- Project leaderboard + conversion by project (#105, #103) ------
  // Project identity is the id in /projects/<id> (either language) or
  // meta.project_id on project_link_click. "Contact after view" counts
  // sessions whose first view of the project precedes a lead/contact/CV
  // event in the same session — the project gets credit only for
  // conversions that happened after it was seen.
  const projectIdOfPath = (path) => {
    const match = String(path || '').match(/^(?:\/ar)?\/projects\/([^/?#]+)/i);
    return match ? match[1].toLowerCase() : '';
  };
  const projectMap = new Map();
  const projectEntry = (id) => {
    let entry = projectMap.get(id);
    if (!entry) {
      entry = {
        id, views: 0, clicks: 0, demoClicks: 0, repoClicks: 0, outboundClicks: 0,
        sessions: new Set(), visitors: new Set(), scrollMaxes: [], engagementMs: [],
        contactAfterViewSessions: new Set(), leadAfterViewSessions: new Set(),
      };
      projectMap.set(id, entry);
    }
    return entry;
  };
  // First-view order per session+project vs first conversion order.
  const firstViewOrder = new Map();
  // Last (not first) conversion: a contact click before viewing the
  // project must not hide a lead sent after viewing it.
  const lastConversionOrder = new Map();
  const lastLeadOrder = new Map();
  chronological(list).forEach((row, order) => {
    const session = row.session_id || '';
    if (row.event_type === 'page_view') {
      const id = projectIdOfPath(normalizePathLabel(row.path));
      if (id) {
        const entry = projectEntry(id);
        entry.views += 1;
        if (session) entry.sessions.add(session);
        if (row.visitor_id) entry.visitors.add(row.visitor_id);
        const key = `${session}\u0000${id}`;
        if (session && !firstViewOrder.has(key)) firstViewOrder.set(key, order);
      }
    }
    if (row.event_type === 'click') {
      const id = projectIdOfPath(normalizePathLabel(row.path));
      if (id) projectEntry(id).clicks += 1;
    }
    if (row.event_type === 'custom' && row.event_name === 'project_link_click' && row.meta?.project_id) {
      const entry = projectEntry(String(row.meta.project_id).toLowerCase());
      entry.outboundClicks += 1;
      if (row.meta.link_type === 'demo') entry.demoClicks += 1;
      if (row.meta.link_type === 'repo') entry.repoClicks += 1;
    }
    if (session && (isContactClick(row) || isCvDownload(row) || isVerifiedLead(row))) {
      lastConversionOrder.set(session, order);
    }
    if (session && isVerifiedLead(row)) {
      lastLeadOrder.set(session, order);
    }
  });
  // Scroll/engagement per project view instance (same view keying as
  // the global samples, restricted to project paths).
  const projectViewStats = new Map();
  list.forEach((row, index) => {
    if (row.event_type !== 'custom'
      || (row.event_name !== 'scroll_depth' && row.event_name !== 'page_engagement')) return;
    const id = projectIdOfPath(normalizePathLabel(row.path));
    if (!id) return;
    const viewKey = row.meta?.view_id
      ? `view:${row.visitor_id || row.session_id || `row${index}`}:${row.meta.view_id}`
      : row.session_id || row.visitor_id
        ? `${row.session_id || row.visitor_id}|${normalizePathLabel(row.path)}`
        : `row-${index}`;
    const sample = projectViewStats.get(viewKey) || { id, scroll: null, engagementMs: 0, hasEngagement: false };
    const pct = metaNumber(row.meta?.scroll_pct);
    if (pct !== null) sample.scroll = Math.max(sample.scroll ?? 0, Math.min(100, Math.max(0, pct)));
    if (row.event_name === 'page_engagement') {
      const ms = metaNumber(row.meta?.engagement_ms);
      if (ms !== null && ms >= 0 && ms <= 24 * 60 * 60 * 1000) {
        sample.engagementMs = Math.min(4 * 3600000, sample.engagementMs + ms);
        sample.hasEngagement = true;
      }
    }
    projectViewStats.set(viewKey, sample);
  });
  for (const sample of projectViewStats.values()) {
    const entry = projectEntry(sample.id);
    if (sample.scroll !== null) entry.scrollMaxes.push(sample.scroll);
    if (sample.hasEngagement) entry.engagementMs.push(sample.engagementMs);
  }
  for (const [key, viewOrder] of firstViewOrder) {
    const [session, id] = key.split('\u0000');
    const entry = projectMap.get(id);
    if (!entry) continue;
    if ((lastConversionOrder.get(session) ?? -1) > viewOrder) entry.contactAfterViewSessions.add(session);
    if ((lastLeadOrder.get(session) ?? -1) > viewOrder) entry.leadAfterViewSessions.add(session);
  }
  const projectLeaderboard = [...projectMap.values()]
    .map((entry) => ({
      id: entry.id,
      views: entry.views,
      sessions: entry.sessions.size,
      visitors: entry.visitors.size,
      clicks: entry.clicks,
      demoClicks: entry.demoClicks,
      repoClicks: entry.repoClicks,
      outboundClicks: entry.outboundClicks,
      avgScrollPct: entry.scrollMaxes.length
        ? Math.round((entry.scrollMaxes.reduce((a, b) => a + b, 0) / entry.scrollMaxes.length) * 10) / 10 : 0,
      scrollSamples: entry.scrollMaxes.length,
      avgEngagementMs: entry.engagementMs.length
        ? Math.round(entry.engagementMs.reduce((a, b) => a + b, 0) / entry.engagementMs.length) : 0,
      engagementSamples: entry.engagementMs.length,
      contactAfterView: entry.contactAfterViewSessions.size,
      leadsAfterView: entry.leadAfterViewSessions.size,
      conversionRate: rate(entry.contactAfterViewSessions.size, entry.sessions.size),
    }))
    .sort((a, b) => b.views - a.views || b.sessions - a.sessions || a.id.localeCompare(b.id));

  // --- Contact form funnel (#104) -------------------------------------
  // Steps count distinct sessions (one person retrying is one funnel
  // journey); raw event counts ride along. generate_lead is the sent
  // step — it only fires after the server confirms the save.
  const funnelEvents = {
    form_start: 'started',
    form_submit_attempt: 'attempted',
    generate_lead: 'sent',
    form_validation_failed: 'validationFailed',
    form_submit_failed: 'submitFailed',
  };
  const funnelSessions = { started: new Set(), attempted: new Set(), sent: new Set(), validationFailed: new Set(), submitFailed: new Set() };
  const funnelCounts = { started: 0, attempted: 0, sent: 0, validationFailed: 0, submitFailed: 0 };
  const fieldSessions = new Map();
  const fieldCounts = new Map();
  for (const row of list) {
    if (row.event_type !== 'custom') continue;
    const step = funnelEvents[row.event_name];
    if (step && (row.event_name !== 'generate_lead' || isVerifiedLead(row))) {
      funnelCounts[step] += 1;
      if (row.session_id) funnelSessions[step].add(row.session_id);
    }
    if (row.event_name === 'form_field_interaction') {
      const rawField = typeof row.meta?.field === 'string' ? row.meta.field.trim().slice(0, 60) : '';
      // Field names are attacker-controlled via direct track posts; a
      // UUID-shaped one must never reach the dashboard/CSV (owner rule).
      const field = rawField && !/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/.test(rawField)
        ? rawField
        : 'unknown';
      fieldCounts.set(field, (fieldCounts.get(field) || 0) + 1);
      if (row.session_id) {
        if (!fieldSessions.has(field)) fieldSessions.set(field, new Set());
        fieldSessions.get(field).add(row.session_id);
      }
    }
  }
  // Steps are nested: a session that sent necessarily attempted and
  // started, even when those earlier events are missing (consent granted
  // mid-form, range boundary, queue eviction). Without nesting the panel
  // showed attempted > started and conversion rates over 100%.
  const nestedSessions = {
    sent: funnelSessions.sent,
    attempted: new Set([...funnelSessions.attempted, ...funnelSessions.sent]),
    started: new Set([
      ...funnelSessions.started, ...funnelSessions.attempted, ...funnelSessions.sent,
    ]),
  };
  // Rate is a cohort rate over the previous step's RECORDED sessions:
  // of the sessions seen starting, how many were seen attempting (or
  // sending, which implies an attempt)? The old nested/nested rate
  // invented conversions: a lead-only session inflated both nested
  // steps, so attempted could read 50-100% with zero attempt events,
  // and a disjoint started session diluted a real attempt. Null when
  // the previous step recorded nobody (e.g. leads from before
  // form_start shipped — any rate there would be invented).
  const funnelStep = (key, label, previousRawSessions) => {
    const reached = nestedSessions[key];
    const cohort = previousRawSessions
      ? [...previousRawSessions].filter((session) => reached.has(session)).length
      : 0;
    return {
      key,
      label,
      sessions: nestedSessions[key].size,
      events: funnelCounts[key],
      rateFromPrevious: previousRawSessions?.size
        ? Math.min(100, rate(cohort, previousRawSessions.size))
        : null,
    };
  };
  const contactFunnel = {
    steps: [
      funnelStep('started', 'Form started', null),
      funnelStep('attempted', 'Submit attempted', funnelSessions.started),
      funnelStep('sent', 'Message sent (lead)', funnelSessions.attempted),
    ],
    validationFailed: { sessions: funnelSessions.validationFailed.size, events: funnelCounts.validationFailed },
    submitFailed: { sessions: funnelSessions.submitFailed.size, events: funnelCounts.submitFailed },
    fields: [...fieldCounts.entries()]
      .map(([field, events]) => ({ field, events, sessions: fieldSessions.get(field)?.size || 0 }))
      .sort((a, b) => b.sessions - a.sessions || a.field.localeCompare(b.field)),
    // True once any funnel-only event exists; before that the panel
    // explains that tracking starts with this release.
    tracked: funnelCounts.started + funnelCounts.attempted > 0,
  };

  // JS errors (#141): custom js_error events from the collector's
  // window error/unhandledrejection reporting. Count + affected
  // sessions/visitors + top messages + the latest reports with their
  // (already sanitised) stack for the dashboard panel.
  const errorRows = list.filter((r) => r.event_type === 'custom' && r.event_name === 'js_error');
  const jsErrors = {
    count: errorRows.length,
    sessions: new Set(errorRows.map((r) => r.session_id).filter(Boolean)).size,
    visitors: new Set(errorRows.map((r) => r.visitor_id).filter(Boolean)).size,
    topMessages: topCounts(errorRows, (r) => r.meta?.error_message || 'Unknown error'),
    recent: chronological(errorRows).reverse().slice(0, 100).map((r) => ({
      created_at: r.created_at,
      path: r.path || '/',
      lang: r.lang || '',
      kind: r.meta?.error_kind === 'unhandledrejection' ? 'unhandledrejection' : 'error',
      message: String(r.meta?.error_message || 'Unknown error'),
      stack: String(r.meta?.error_stack || ''),
      source: String(r.meta?.error_source || ''),
      line: Number.isFinite(r.meta?.error_line) ? r.meta.error_line : 0,
      col: Number.isFinite(r.meta?.error_col) ? r.meta.error_col : 0,
      browser: String(r.device?.browser || ''),
      deviceType: String(r.device?.type || ''),
      os: String(r.device?.os || ''),
    })),
  };

  return {
    totalEvents: list.length,
    jsErrors,
    viewsPerSession: sessions.size ? Math.round((views.length / sessions.size) * 100) / 100 : 0,
    bounceRate: sessionList.length ? Math.round((bounced / sessionList.length) * 100) : null,
    engagedSessions: engaged,
    newVisitors: newPageViewVisitors,
    returningVisitors: Math.max(0, pageViewVisitorIds.size - newPageViewVisitors),
    hourlyViews: hourly,
    topExitPages: topCounts(exitPages.map((path) => ({ path })), (r) => r.path),
    topSections: topCounts(clicks, (r) => r.element?.section),
    screenSizes: topCountsDistinct(list, (r) => (r.device?.screen ? `${r.device.screen}px` : ''), (r) => r.visitor_id || r.session_id),
    utmMediums: topCountsDistinct(list, (r) => r.utm?.utm_medium, (r) => r.session_id || r.visitor_id, 250, { sessionScoped: true }),
    // Same rows as the contactClicks KPI (click rows on mailto/tel/
    // WhatsApp hrefs), so method counts sum to the KPI instead of
    // counting the mirroring custom events a second way.
    contactMethods: topCounts(list.filter(isContactClick), (r) => {
      const href = String(r.element?.href || '').toLowerCase();
      if (href.startsWith('mailto:')) return 'email';
      if (href.startsWith('tel:')) return 'phone';
      return 'whatsapp';
    }),
    contactLocations: topCounts(
      list.filter((r) => r.event_type === 'custom'
        && (['contact_click', 'social_click'].includes(r.event_name) || isCvDownload(r))),
      (r) => r.meta?.location,
    ),
    socialNetworks: topCounts(
      list.filter((r) => r.event_type === 'custom' && r.event_name === 'social_click'),
      (r) => r.meta?.network,
    ),
    // Link type only: embedding meta.project_id put raw UUIDs in a
    // dashboard label (owner rule: no UUIDs anywhere in the UI).
    projectLinks: topCounts(
      list.filter((r) => r.event_type === 'custom' && r.event_name === 'project_link_click'),
      (r) => r.meta?.link_type || 'link',
    ),
    trafficChannels,
    trafficSources,
    conversionBySource,
    projectLeaderboard,
    contactFunnel,
    utmTerms: topCountsDistinct(list, (r) => r.utm?.utm_term, (r) => r.session_id || r.visitor_id, 250, { sessionScoped: true }),
    utmContents: topCountsDistinct(list, (r) => r.utm?.utm_content, (r) => r.session_id || r.visitor_id, 250, { sessionScoped: true }),
    recentSessionsTotal: sessionList.length,
    recentSessions: sessionList
      .sort((a, b) => String(b.last).localeCompare(String(a.last)))
      .slice(0, 100)
      .map((s) => ({
        first: s.first, last: s.last, views: s.views, clicks: s.clicks,
        pages: s.pages.slice(0, 6).map(normalizePathLabel),
        pagesTotal: s.pages.length,
        cvOnly: s.views === 0 && s.cvDownloads > 0,
        source: s.source,
      })),
    visitors: visitors.size,
    sessions: sessions.size,
    pageViews: views.length,
    clicks: clicks.length,
    cvDownloads: list.filter((r) => isCvDownload(r)).length,
    cvDuplicateDownloads: cvDuplicates.size,
    contactClicks: list.filter(isContactClick).length,
    leads: list.filter(isVerifiedLead).length,
    perDay,
    langSplit: langCounts,
    topPages: topCounts(views, (r) => normalizePathLabel(r.path)),
    topClicks: topCounts(clicks, (r) => {
      const text = String(r.element?.text || '').trim();
      const href = String(r.element?.href || '').trim();
      return text && href ? `${text} → ${href}` : text || href || r.event_name;
    }),
    topReferrers: topCounts(sessionList, (s) => s.referrerLabel || '(direct)'),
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
    utmSources: topCountsDistinct(list, (r) => r.utm?.utm_source, (r) => r.session_id || r.visitor_id, 250, { sessionScoped: true }),
    utmCampaigns: topCountsDistinct(list, (r) => r.utm?.utm_campaign, (r) => r.session_id || r.visitor_id, 250, { sessionScoped: true }),
    eventNames: topCounts(list, (r) => r.event_name || r.event_type),
    recent: chronological(list).reverse().slice(0, 500),
  };
}

/**
 * Human label for a stored path: /projects/<uuid> is a project detail
 * page, so show the project title only. The raw id/path is never
 * returned (owner: no UUID anywhere in the dashboard, including
 * secondary text and tooltips). Unknown ids fall back to "Project".
 * Handles GA paths with query/hash. `titlesById` is a Map or plain
 * object of id -> title. Pure.
 */
const titleFor = (titlesById, id) => {
  // Paths are lowercased by normalizePathLabel while DB ids keep their
  // case; match either so a title never falls back to plain "Project".
  let title = titlesById instanceof Map ? titlesById.get(id) : titlesById?.[id];
  if (!title && titlesById) {
    const entries = titlesById instanceof Map ? titlesById.entries() : Object.entries(titlesById);
    for (const [key, value] of entries) {
      if (String(key).toLowerCase() === String(id).toLowerCase()) { title = value; break; }
    }
  }
  return typeof title === 'string' && title.trim() ? title.trim() : '';
};

export function projectPathLabel(path, titlesById) {
  const raw = String(path || '');
  const match = raw.match(/^(\/ar)?\/projects\/([^/?#]+)\/?(?:[?#].*)?$/i);
  if (!match) return { label: scrubProjectIds(raw || '/', titlesById), sub: '' };
  const title = titleFor(titlesById, match[2]);
  const langPrefix = match[1] ? ' (AR)' : '';
  return { label: title ? `Project: ${scrubProjectIds(title, titlesById)}${langPrefix}` : `Project${langPrefix}`, sub: '' };
}

const UUID_RE = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;

/**
 * Replace every project reference inside free text (clicked-element
 * labels, hrefs, referrers, recent feed) with the project title, and
 * any bare UUID with its title or "Project". Guarantees no UUID is
 * ever rendered. Pure.
 */
export function scrubProjectIds(text, titlesById) {
  let out = String(text ?? '').slice(0, 2000);
  // Full or partial project URLs/paths first, so the whole reference
  // collapses to the title instead of leaving a dangling prefix.
  out = out.replace(
    /(?:https?:\/\/[^\s/]+)?(\/ar)?\/projects\/([A-Za-z0-9][A-Za-z0-9-]*)(?:\/[^\s?#]*)?(?:[?#][^\s]*)?/gi,
    (match, ar, id) => {
      const title = titleFor(titlesById, id);
      const langPrefix = ar ? ' (AR)' : '';
      return title ? `Project: ${title}${langPrefix}` : `Project${langPrefix}`;
    },
  );
  out = out.replace(UUID_RE, (id) => titleFor(titlesById, id) || 'Project');
  out = out.replace(/\b[0-9a-fA-F]{32}\b/g, 'Project');
  out = out.replace(/https?:\/\/(www\.|chat\.|api\.)?(wa\.me|whatsapp\.com)\/[^\s]*/gi, 'https://wa.me');
  out = out.replace(/\+?\d[\d\s().\/_-]{7,}\d/g, (m) => {
    if (/^\d{4}-\d{2}-\d{2}/.test(m)) return m; // date, not phone
    const digits = m.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15 ? 'phone' : m;
  });
  out = out.replace(/\/projects\/[A-Za-z0-9_-]{4,}(?=[/\s?#]|$)/g, 'Project');
  out = out.replace(/(?:mailto:|tel:)[^\s]*/gi, (m) => m.split(':')[0].toLowerCase() + ':');
  out = out.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, 'email');
  return out.slice(0, 500);
}
