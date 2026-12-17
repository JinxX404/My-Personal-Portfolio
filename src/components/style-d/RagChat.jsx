import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from 'i18n/I18nContext';
import { trackEvent } from 'lib/analytics.js';
import { parseMarkdown } from 'lib/ragMarkdown.mjs';
import { dedupeCitations } from 'lib/ragCitations.mjs';
import 'styles/rag.css';

const COPY = {
  en: { pill: 'Ask about Moataz', title: 'Ask my portfolio', sub: 'Answers from my projects, skills and experience only.',
    placeholder: 'Ask anything…', send: 'Send', typing: 'Thinking', close: 'Close',
    hello: 'Hi! Ask me about Moataz — his projects, skills, or how to hire him.',
    chips: ['What has he built?', 'His strongest skills?', 'How do I hire him?'],
    error: 'Assistant unavailable right now. WhatsApp Moataz instead.' },
  ar: { pill: 'اسأل عن معتز', title: 'اسأل البورتفوليو', sub: 'إجابات من مشاريعي ومهاراتي وخبرتي بس.',
    placeholder: 'اسأل أي حاجة…', send: 'ابعت', typing: 'بيفكر', close: 'اقفل',
    hello: 'أهلاً! اسألني عن معتز — مشاريعه، مهاراته، أو إزاي توظفه.',
    chips: ['عمل مشاريع إيه؟', 'أقوى مهاراته؟', 'أوظفه إزاي؟'],
    error: 'المساعد مش متاح دلوقتي. كلّم معتز واتساب.' },
};

// Owner pick 2026-12-16: reuse the site favicon mark (public/favicon.svg)
// as inline SVG so it can color-swap: orange mark on dark surfaces
// (dark pill), ink mark on light surfaces (paper header/avatars),
// orange slash accent kept from the favicon. Decorative; dir=ltr so RTL
// never mirrors it. The small spark is what twinkles in animation B.
const RAG_TONES = {
  orange: { mark: '#FF6A3D', slash: '#F3E9D2', spark: '#F3E9D2' },
  ink: { mark: '#141310', slash: '#FF6A3D', spark: '#FF6A3D' },
};
export function RagIcon({ size = 26, className = '', tone = 'ink' }) {
  const t = RAG_TONES[tone] || RAG_TONES.ink;
  return (
    <span className={`d-rag-icon ${className}`} style={{ width: size, height: size }} aria-hidden="true" dir="ltr">
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" focusable="false">
        <path d="M12 48V16h8l12 16 12-16h8v24l-9 8V29L32 43 21 29v19z" fill={t.mark} />
        <path d="M43 52 55 40" stroke={t.slash} strokeWidth="3.5" />
        <path className="d-rag-spark" d="M54 4l1.6 4.9L60.5 10.5l-4.9 1.6L54 17l-1.6-4.9L47.5 10.5l4.9-1.6L54 4z" fill={t.spark} />
      </svg>
    </span>
  );
}

function Inline({ tokens, citations, onNavigate }) {
  return tokens.map((t, i) => {
    if (t.type === 'bold') return <strong key={i}>{t.value}</strong>;
    if (t.type === 'italic') return <em key={i}>{t.value}</em>;
    if (t.type === 'code') return <code key={i}>{t.value}</code>;
    if (t.type === 'link') return t.url.startsWith('/')
      ? <Link key={i} to={t.url} onClick={onNavigate}>{t.value}</Link>
      : <a key={i} href={t.url} target="_blank" rel="noreferrer">{t.value}</a>;
    if (t.type === 'cite') {
      const cite = citations?.find((x) => String(x.n) === t.value && x.url);
      return cite
        ? <Link key={i} className="d-rag-cite" to={cite.url} onClick={onNavigate} aria-label={cite.title}>{t.value}</Link>
        : null;
    }
    return <React.Fragment key={i}>{t.value}</React.Fragment>;
  });
}

function Answer({ text, citations, onNavigate }) {
  return (
    <div className="d-rag-md" dir="auto">
      {parseMarkdown(text).map((b, i) => {
        if (b.type === 'h') return <h4 key={i}><Inline tokens={b.children} citations={citations} onNavigate={onNavigate} /></h4>;
        if (b.type === 'ul' || b.type === 'ol') {
          const Tag = b.type;
          return <Tag key={i}>{b.items.map((item, j) => (
            <li key={j}><Inline tokens={item} citations={citations} onNavigate={onNavigate} /></li>))}</Tag>;
        }
        return <p key={i}><Inline tokens={b.children} citations={citations} onNavigate={onNavigate} /></p>;
      })}
    </div>
  );
}

export default function RagChat() {
  const { lang } = useI18n(); const c = COPY[lang] || COPY.en;
  const [open, setOpenState] = useState(false);
  const [closing, setClosing] = useState(false);
  const [hasOpened, setHasOpened] = useState(false); // animation B pauses after first open
  const closeTimer = useRef(null);
  // Ref mirror of open: handlers registered once (Escape below) must not
  // close over the initial open=false — that stale closure made Escape
  // a no-op forever. setOpen reads/writes the ref, so it is safe to call
  // from any render's closure.
  const openRef = useRef(false);
  const setOpen = (next) => {
    const value = typeof next === 'function' ? next(openRef.current) : next;
    clearTimeout(closeTimer.current);
    if (value) { openRef.current = true; setClosing(false); setOpenState(true); setHasOpened(true); return; }
    if (!openRef.current) return;
    openRef.current = false;
    // Play the exit animation, then unmount (instant under reduced motion via CSS).
    setClosing(true);
    closeTimer.current = setTimeout(() => { setOpenState(false); setClosing(false); }, 180);
  };
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const msgsRef = useRef(null); const inputRef = useRef(null); const pillRef = useRef(null);
  useEffect(() => {
    const el = msgsRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [msgs, busy, open]);

  const ask = async (raw) => {
    const question = (raw || '').trim(); if (!question || busy) return;
    setOpen(true); setInput(''); setBusy(true);
    // Last 6 turns so follow-ups ("and its idea?") keep their topic;
    // server re-validates and caps everything.
    const history = msgs.slice(-6).map((m) => ({ role: m.role, text: m.text.slice(0, 500) }));
    setMsgs((m) => [...m, { role: 'user', text: question }]);
    trackEvent('rag_question', { language: lang, location: 'rag_chat' });
    try {
      const r = await fetch('/.netlify/functions/rag-chat', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question, lang, history }),
      });
      const data = await r.json().catch(() => ({}));
      setMsgs((m) => [...m, { role: 'assistant', text: data.answer || data.error || c.error, citations: data.citations || [] }]);
    } catch {
      setMsgs((m) => [...m, { role: 'assistant', text: c.error, citations: [] }]);
    } finally { setBusy(false); inputRef.current?.focus(); }
  };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && openRef.current) { setOpen(false); pillRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); };
  }, []);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  return (
    <>
      <button ref={pillRef} type="button" className={`d-rag-pill${open ? ' is-open' : ''}${hasOpened ? '' : ' is-attn'}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={c.pill}>
        <RagIcon size={28} tone="orange" /> {c.pill}
      </button>
      {open && (
        <div className={`d-rag-panel${closing ? ' is-closing' : ''}`} role="dialog" aria-modal="false" aria-label={c.title}>
          <div className="d-rag-grab" aria-hidden="true" />
          <header>
            <RagIcon size={38} className="d-rag-avatar" />
            <div className="d-rag-head-text"><strong>{c.title}</strong><small>{c.sub}</small></div>
            <button type="button" className="d-rag-close" onClick={() => setOpen(false)} aria-label={c.close}>×</button>
          </header>
          <div className="d-rag-msgs" ref={msgsRef} aria-live="polite">
            {msgs.length === 0 && (
              <>
                <div className="d-rag-row assistant">
                  <RagIcon size={28} className="d-rag-avatar small" />
                  <div className="d-rag-msg assistant"><p dir="auto">{c.hello}</p></div>
                </div>
                <div className="d-rag-chips in-chat">
                  {c.chips.map((chip) => <button key={chip} type="button" disabled={busy} onClick={() => ask(chip)}>{chip}</button>)}
                </div>
              </>)}
            {msgs.map((m, i) => m.role === 'user' ? (
              <div key={i} className="d-rag-row user">
                <div className="d-rag-msg user"><p dir="auto">{m.text}</p></div>
              </div>
            ) : (
              <div key={i} className="d-rag-row assistant">
                <RagIcon size={28} className="d-rag-avatar small" />
                <div className="d-rag-msg assistant">
                  <Answer text={m.text} citations={m.citations} onNavigate={() => setOpen(false)} />
                  {dedupeCitations(m.citations).length > 0 && (
                    <div className="d-rag-sources">
                      {dedupeCitations(m.citations).map((x) => (
                        <Link key={x.n} className="d-rag-source" to={x.url} onClick={() => setOpen(false)}>
                          <span className="d-rag-source-n">{x.n}</span>
                          <span className="d-rag-source-title">{x.title}</span>
                          <span aria-hidden="true">↗</span>
                        </Link>))}
                    </div>)}
                </div>
              </div>))}
            {busy && (
              <div className="d-rag-row assistant">
                <RagIcon size={28} className="d-rag-avatar small" />
                <div className="d-rag-msg assistant d-rag-typing" aria-label={c.typing}>
                  <span /><span /><span />
                </div>
              </div>)}
          </div>
          <form className="d-rag-inputbar" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
            <input ref={inputRef} aria-label={c.placeholder} value={input} onChange={(e) => setInput(e.target.value)} placeholder={c.placeholder} maxLength={500} enterKeyHint="send" />
            <button type="submit" disabled={busy || !input.trim()} aria-label={c.send}>→</button>
          </form>
        </div>)}
    </>
  );
}
