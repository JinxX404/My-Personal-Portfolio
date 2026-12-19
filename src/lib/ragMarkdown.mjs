// Safe mini-markdown for RAG answers. Parses to a token tree rendered by
// React (never innerHTML), so model output cannot inject markup.
// Supports: paragraphs, # headings, - / * and 1. lists, **bold**, *italic*,
// [text](url) links (internal routes + verified owner hosts only), and [n] citations.

export function isAllowedUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (/^\/(?![/\\])/.test(trimmed)) return true;
  let u;
  try { u = new URL(trimmed); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  const host = u.hostname.replace(/\.+$/, '').toLowerCase();
  const path = u.pathname.toLowerCase();
  if (host === 'moatazz.site' || host === 'www.moatazz.site') return true;
  if (host === 'wa.me') return true;
  if ((host === 'github.com' || host === 'www.github.com') && (path === '/jinxx404' || path.startsWith('/jinxx404/'))) return true;
  if ((host === 'linkedin.com' || host === 'www.linkedin.com') && (path === '/in/moatazxi' || path.startsWith('/in/moatazxi/'))) return true;
  return false;
}

export function indexCitations(deduped) {
  return (Array.isArray(deduped) ? deduped : []).map((c, idx) => ({ ...c, displayN: idx + 1 }));
}

export function parseInline(text) {
  const tokens = [];
  let rest = String(text ?? '');
  const push = (t) => { if (t.value) tokens.push(t); };
  while (rest) {
    const m = rest.match(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|\[\d+\])/);
    if (!m) { push({ type: 'text', value: rest }); break; }
    if (m.index > 0) push({ type: 'text', value: rest.slice(0, m.index) });
    const raw = m[0];
    if (raw.startsWith('**')) push({ type: 'bold', value: raw.slice(2, -2) });
    else if (raw.startsWith('*')) push({ type: 'italic', value: raw.slice(1, -1) });
    else if (raw.startsWith('`')) push({ type: 'code', value: raw.slice(1, -1) });
    else if (/^\[\d+\]$/.test(raw)) tokens.push({ type: 'cite', value: raw.slice(1, -1) });
    else {
      const link = raw.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (link && isAllowedUrl(link[2])) tokens.push({ type: 'link', value: link[1], url: link[2] });
      else push({ type: 'text', value: link ? link[1] : raw });
    }
    rest = rest.slice(m.index + raw.length);
  }
  return tokens;
}

export function parseMarkdown(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let para = [];
  let list = null;
  const flushPara = () => {
    if (para.length) blocks.push({ type: 'p', children: parseInline(para.join(' ')) });
    para = [];
  };
  const flushList = () => { if (list) blocks.push(list); list = null; };
  for (const line of lines) {
    const trimmed = line.trim();
    const heading = trimmed.match(/^#{1,4}\s+(.*)$/);
    const bullet = trimmed.match(/^[-*•]\s+(.*)$/);
    const numbered = trimmed.match(/^\d+[.)]\s+(.*)$/);
    if (!trimmed) { flushPara(); flushList(); }
    else if (heading) { flushPara(); flushList(); blocks.push({ type: 'h', children: parseInline(heading[1]) }); }
    else if (bullet || numbered) {
      flushPara();
      const kind = bullet ? 'ul' : 'ol';
      if (!list || list.type !== kind) { flushList(); list = { type: kind, items: [] }; }
      list.items.push(parseInline((bullet || numbered)[1]));
    } else { flushList(); para.push(trimmed); }
  }
  flushPara(); flushList();
  return blocks;
}
