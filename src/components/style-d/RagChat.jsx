import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from 'i18n/I18nContext';
import { trackEvent } from 'lib/analytics.js';
import { parseMarkdown } from 'lib/ragMarkdown.mjs';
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

// Owner-picked design 6 "M + Spark": orange disc, white M, ink spark top-right.
// Decorative (label text sits beside it); dir=ltr so RTL never mirrors the spark.
export function RagIcon({ size = 26, className = '' }) {
  return (
    <span className={`d-rag-icon ${className}`} style={{ width: size, height: size }} aria-hidden="true" dir="ltr">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" focusable="false">
        <circle cx="12" cy="12" r="12" fill="#FF6A3D" />
        <path d="M5 19V6l7 8 7-8v13" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M18.5 3l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7.7-2.1z" fill="#141310" />
      </svg>
    </span>
  );
}

export const openRagChat = (question) =>
  window.dispatchEvent(new CustomEvent('rag:open', { detail: { question } }));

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

export function RagSectionTeaser() {
  const { lang } = useI18n(); const c = COPY[lang] || COPY.en;
  const [q, setQ] = useState('');
  return (
    <section className="d-rag-teaser" aria-label={c.title}>
      <p className="d-rag-eyebrow"><RagIcon size={26} /> AI · RAG</p>
      <h2>{c.title}</h2><p>{c.sub}</p>
      <form onSubmit={(e) => { e.preventDefault(); openRagChat(q.trim() || undefined); }}>
        <input aria-label={c.placeholder} value={q} onChange={(e) => setQ(e.target.value)} placeholder={c.placeholder} maxLength={500} />
        <button type="submit" aria-label={c.send}>→</button>
      </form>
      <div className="d-rag-chips">
        {c.chips.map((chip) => <button key={chip} type="button" onClick={() => openRagChat(chip)}>{chip}</button>)}
      </div>
    </section>
  );
}

export default function RagChat() {
  const { lang } = useI18n(); const c = COPY[lang] || COPY.en;
  const [open, setOpen] = useState(false);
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
  const askRef = useRef(ask); askRef.current = ask;
  useEffect(() => {
    const onOpen = (e) => { setOpen(true); if (e.detail?.question) askRef.current(e.detail.question); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); pillRef.current?.focus(); } };
    window.addEventListener('rag:open', onOpen); window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('rag:open', onOpen); window.removeEventListener('keydown', onKey); };
  }, []);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  return (
    <>
      <button ref={pillRef} type="button" className={`d-rag-pill${open ? ' is-open' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <RagIcon size={26} /> {c.pill}
      </button>
      {open && (
        <div className="d-rag-panel" role="dialog" aria-modal="false" aria-label={c.title}>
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
                  {m.citations?.some((x) => x.url) && (
                    <div className="d-rag-sources">
                      {m.citations.filter((x) => x.url).map((x) => (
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
