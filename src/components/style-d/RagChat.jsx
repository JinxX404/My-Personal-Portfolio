import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from 'i18n/I18nContext';
import { trackEvent } from 'lib/analytics.js';
import 'styles/rag.css';

const COPY = {
  en: { pill: 'Ask about Moataz', title: 'Ask my portfolio', sub: 'Answers from my projects, skills and experience only.',
    placeholder: 'Ask anything…', send: 'Send', typing: 'Thinking…', close: 'Close',
    chips: ['What has he built?', 'His strongest skills?', 'How do I hire him?'],
    error: 'Assistant unavailable right now. WhatsApp Moataz instead.' },
  ar: { pill: 'اسأل عن معتز', title: 'اسأل البورتفوليو', sub: 'إجابات من مشاريعي ومهاراتي وخبرتي بس.',
    placeholder: 'اسأل أي حاجة…', send: 'ابعت', typing: 'بيفكر…', close: 'اقفل',
    chips: ['عمل مشاريع إيه؟', 'أقوى مهاراته؟', 'أوظفه إزاي؟'],
    error: 'المساعد مش متاح دلوقتي. كلّم معتز واتساب.' },
};
export const openRagChat = (question) =>
  window.dispatchEvent(new CustomEvent('rag:open', { detail: { question } }));

export function RagSectionTeaser() {
  const { lang } = useI18n(); const c = COPY[lang] || COPY.en;
  const [q, setQ] = useState('');
  return (
    <section className="d-rag-teaser" aria-label={c.title}>
      <p className="d-rag-eyebrow">AI · RAG</p>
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
  const endRef = useRef(null); const inputRef = useRef(null); const pillRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, busy, open]);

  const ask = async (raw) => {
    const question = (raw || '').trim(); if (!question || busy) return;
    setOpen(true); setInput(''); setBusy(true);
    setMsgs((m) => [...m, { role: 'user', text: question }]);
    trackEvent('rag_question', { language: lang, location: 'rag_chat' });
    try {
      const r = await fetch('/.netlify/functions/rag-chat', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question, lang }),
      });
      const data = await r.json().catch(() => ({}));
      setMsgs((m) => [...m, { role: 'assistant', text: data.answer || data.error || c.error, citations: data.citations || [] }]);
    } catch {
      setMsgs((m) => [...m, { role: 'assistant', text: c.error, citations: [] }]);
    } finally { setBusy(false); }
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
      <button ref={pillRef} type="button" className="d-rag-pill" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span aria-hidden="true">✦</span> {c.pill}
      </button>
      {open && (
        <div className="d-rag-panel" role="dialog" aria-label={c.title}>
          <header><div><strong>{c.title}</strong><small>{c.sub}</small></div>
            <button type="button" onClick={() => setOpen(false)} aria-label={c.close}>×</button></header>
          <div className="d-rag-msgs" aria-live="polite">
            {msgs.length === 0 && (
              <div className="d-rag-chips">
                {c.chips.map((chip) => <button key={chip} type="button" disabled={busy} onClick={() => ask(chip)}>{chip}</button>)}
              </div>)}
            {msgs.map((m, i) => (
              <div key={i} className={`d-rag-msg ${m.role}`}>
                <p dir="auto">{m.text}</p>
                {m.citations?.length > 0 && (
                  <ul>{m.citations.filter((x) => x.url).map((x) => (
                    <li key={x.n}><Link to={x.url} onClick={() => setOpen(false)}>[{x.n}] {x.title}</Link></li>))}
                  </ul>)}
              </div>))}
            {busy && <div className="d-rag-msg assistant"><p className="d-rag-typing">{c.typing}</p></div>}
            <div ref={endRef} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); ask(input); }}>
            <input ref={inputRef} aria-label={c.placeholder} value={input} onChange={(e) => setInput(e.target.value)} placeholder={c.placeholder} maxLength={500} />
            <button type="submit" disabled={busy} aria-label={c.send}>→</button>
          </form>
        </div>)}
    </>
  );
}
