// Safe mini-markdown for RAG answers. Parses to a token tree rendered by
// React (never innerHTML), so model output cannot inject markup.
// Supports: paragraphs, # headings, - / * and 1. lists, **bold**, *italic*,
// `code`, [text](url) links (http/https/internal only), and [n] citations.

const SAFE_URL = /^(https?:\/\/|\/(?!\/))/i;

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
      if (link && SAFE_URL.test(link[2])) tokens.push({ type: 'link', value: link[1], url: link[2] });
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
