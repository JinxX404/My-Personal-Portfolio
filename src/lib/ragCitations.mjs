// Client-side citation-chip dedupe (defense in depth: the server already
// dedupes by normalized URL, but a cached/older response must never show
// two chips leading to the same place). Keeps first occurrence order,
// caps at 3, drops entries without a usable internal URL.
export function normalizeCitationUrl(url) {
  if (typeof url !== 'string' || !/^\/(?!\/)/.test(url.trim())) return null;
  try {
    const u = new URL(url.trim(), 'https://placeholder.invalid');
    const path = u.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
    const query = [...u.searchParams.entries()].sort().map(([k, v]) => `${k}=${v}`).join('&');
    return path + (query ? `?${query}` : '') + u.hash;
  } catch { return null; }
}

export function dedupeCitations(citations, max = 3) {
  const seen = new Set(); const out = [];
  for (const c of Array.isArray(citations) ? citations : []) {
    const key = normalizeCitationUrl(c?.url);
    if (!key || seen.has(key)) continue;
    seen.add(key); out.push(c);
    if (out.length >= max) break;
  }
  return out;
}
