import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from 'components/AppIcon';
import LoadError from 'components/ui/LoadError';
import {
  AdminEmpty,
  ConfirmSheet,
  SectionHeader,
  StatusMark,
} from 'components/admin/AdminPrimitives';
import { useToast } from 'context/ToastContext';
import { formatAdminWhen } from 'lib/adminTime.mjs';
import { whatsappNumber } from 'lib/whatsapp.mjs';
import {
  deleteMessage,
  listMessages,
  listReplies,
  saveInternalNote,
  sendReply,
  setMessageStatus,
} from 'services/messagesService';

const TEMPLATES = [
  { id:'thanks-en', label:'Thanks (EN)', body:(m)=>`Hi ${m.name},\n\nThanks for reaching out — I got your message and I'll get back to you shortly.\n\nBest regards,\nMoataz` },
  { id:'project-en', label:'Project inquiry (EN)', body:(m)=>`Hi ${m.name},\n\nThanks for your interest. Could you share a bit more about the project — goals, timeline, and budget range? Then I can suggest the best next step.\n\nBest regards,\nMoataz` },
  { id:'details-en', label:'Need details (EN)', body:(m)=>`Hi ${m.name},\n\nThanks for your message. To help properly, could you add a few details about what you need?\n\nBest regards,\nMoataz` },
  { id:'thanks-ar', label:'شكر (AR)', body:(m)=>`أهلاً ${m.name}،\n\nشكراً لتواصلك — وصلتني رسالتك وسأرد عليك قريباً.\n\nتحياتي،\nمعتز` },
  { id:'project-ar', label:'استفسار مشروع (AR)', body:(m)=>`أهلاً ${m.name}،\n\nشكراً لاهتمامك. هل يمكنك مشاركة تفاصيل أكثر عن المشروع — الهدف، الجدول الزمني، والميزانية التقريبية؟ بعدها أقترح عليك الخطوة التالية المناسبة.\n\nتحياتي،\nمعتز` },
  { id:'details-ar', label:'طلب تفاصيل (AR)', body:(m)=>`أهلاً ${m.name}،\n\nشكراً لرسالتك. حتى أساعدك بشكل صحيح، هل يمكنك إضافة بعض التفاصيل عمّا تحتاجه؟\n\nتحياتي،\nمعتز` },
];
const QUICK = ['Thanks, received ✓','شكراً، وصلت ✓','I will reply today.','سأرد اليوم.'];

const FILTERS = [
  { id: 'inbox', label: 'Inbox', match: (m) => m.status !== 'archived' },
  { id: 'new', label: 'New', match: (m) => (m.status || 'new') === 'new' },
  { id: 'replied', label: 'Replied', match: (m) => m.status === 'replied' },
  { id: 'archived', label: 'Archived', match: (m) => m.status === 'archived' },
];

const formatWhen = formatAdminWhen; // Africa/Cairo, like analytics

const replyHref = (message) => {
  const subject = message.subject ? `Re: ${message.subject}` : 'Re: your message';
  return `mailto:${encodeURIComponent(message.email)}?subject=${encodeURIComponent(subject)}`;
};

const MessagesManager = () => {
  const { addToast } = useToast();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('inbox');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [replies, setReplies] = useState([]);
  const [repliesLoading, setRepliesLoading] = useState(false);
  const [repliesError, setRepliesError] = useState(null);
  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState(false);
  const [note, setNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const latestMessageRef = useRef(null);
  const openSeqRef = useRef(0);

  const selectId = (id) => {
    latestMessageRef.current = id;
    setSelectedId(id);
  };

  const load = useCallback(async () => {
    setLoading(true);
    const result = await listMessages();
    if (result.success) {
      setMessages(result.data);
      setError(null);
    } else {
      setError(result.error || 'Messages could not be loaded.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.id, messages.filter(f.match).length])),
    [messages]
  );

  const visible = useMemo(() => {
    const active = FILTERS.find((f) => f.id === filter) || FILTERS[0];
    const q = query.trim().toLowerCase();
    return messages.filter((m) => {
      if (!active.match(m)) return false;
      if (!q) return true;
      return [m.name, m.email, m.subject, m.message]
        .filter(Boolean)
        .some((field) => field.toLowerCase().includes(q));
    });
  }, [messages, filter, query]);

  const selected = messages.find((m) => m.id === selectedId) || null;

  const updateLocal = (id, patch) =>
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  const changeStatus = async (message, status, successText) => {
    const previous = message.status;
    updateLocal(message.id, { status });
    const result = await setMessageStatus(message.id, status);
    if (!result.success) {
      updateLocal(message.id, { status: previous });
      addToast(`Could not update message: ${result.error}`, 'error');
      return;
    }
    if (successText) addToast(successText, 'success', 2500);
  };

  const loadRepliesFor = async (messageId, seq) => {
    setReplies([]);
    setRepliesError(null);
    setRepliesLoading(true);
    try {
      const thread = await listReplies(messageId);
      if (openSeqRef.current !== seq || latestMessageRef.current !== messageId) return;
      if (thread.success) {
        setReplies(thread.data);
      } else {
        setRepliesError(thread.error || 'Could not load previous replies.');
      }
    } catch (err) {
      if (openSeqRef.current !== seq || latestMessageRef.current !== messageId) return;
      setRepliesError(err?.message || 'Could not load previous replies.');
    } finally {
      if (openSeqRef.current === seq && latestMessageRef.current === messageId) {
        setRepliesLoading(false);
      }
    }
  };

  const openMessage = async (message) => {
    const seq = ++openSeqRef.current;
    selectId(message.id);
    setPreview(false);
    setNote(message.internal_note || '');
    try {
      const draft = JSON.parse(localStorage.getItem(`reply-draft-${message.id}`) || 'null');
      setReplySubject(draft?.subject || (message.subject ? `Re: ${message.subject}` : 'Re: your message'));
      setReplyBody(draft?.body || '');
    } catch { setReplySubject(message.subject ? `Re: ${message.subject}` : 'Re: your message'); setReplyBody(''); }
    const repliesPromise = loadRepliesFor(message.id, seq);
    if ((message.status || 'new') === 'new') {
      changeStatus(message, 'read');
    }
    await repliesPromise;
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const result = await deleteMessage(deleteTarget.id);
    setDeleting(false);
    if (!result.success) {
      addToast(`Could not delete message: ${result.error}`, 'error');
      return;
    }
    setMessages((prev) => prev.filter((m) => m.id !== deleteTarget.id));
    if (selectedId === deleteTarget.id) {
      openSeqRef.current += 1;
      selectId(null);
      setReplies([]);
      setRepliesError(null);
      setRepliesLoading(false);
    }
    setDeleteTarget(null);
    addToast('Message deleted.', 'success', 2500);
  };

  const copyEmail = async (email) => {
    try {
      await navigator.clipboard.writeText(email);
      addToast('Email address copied.', 'success', 2000);
    } catch {
      addToast('Copy failed. Select the address manually.', 'error', 3000);
    }
  };

  const saveDraft = (subject, body) => {
    if (!selected) return;
    try { localStorage.setItem(`reply-draft-${selected.id}`, JSON.stringify({ subject, body })); } catch {}
  };
  const submitReply = async () => {
    if (!selected || sending || !replyBody.trim() || !replySubject.trim()) return;
    const target = selected;
    const subject = replySubject;
    const body = replyBody;
    setSending(true);
    const result = await sendReply(target.id, subject, body);
    setSending(false);
    if (result.reply && latestMessageRef.current === target.id) {
      setReplies((prev) => [...prev, result.reply]);
    }
    if (!result.success) {
      if (result.sent) {
        try { localStorage.removeItem(`reply-draft-${target.id}`); } catch {}
        if (latestMessageRef.current === target.id) setReplyBody('');
        addToast(`${result.error} Avoid resending to prevent duplicate emails.`, 'warning', 7000);
      } else {
        addToast(result.error, 'error', 5000);
      }
      return;
    }
    try { localStorage.removeItem(`reply-draft-${target.id}`); } catch {}
    if (latestMessageRef.current === target.id) setReplyBody('');
    if (!result.statusUpdated) {
      addToast('Reply sent and saved. Mark the message as replied manually.', 'warning', 7000);
      return;
    }
    updateLocal(target.id, { status: 'replied' });
    addToast('Reply sent.', 'success', 3000);
  };

  const saveNote = async () => {
    if (!selected || savingNote) return;
    const targetId = selected.id;
    const noteValue = note;
    setSavingNote(true);
    try {
      const r = await saveInternalNote(targetId, noteValue);
      if (r.success) {
        updateLocal(targetId, { internal_note: noteValue });
        addToast('Note saved.', 'success', 2000);
      } else {
        addToast(`Note failed: ${r.error}`, 'error');
      }
    } finally {
      setSavingNote(false);
    }
  };

  const waDigits = selected?.phone ? whatsappNumber(selected.phone) : '';
  const whatsappHref = waDigits ? `https://wa.me/${waDigits}` : null;

  return (
    <div>
      <SectionHeader
        title="Messages"
        placement="/#contact"
        placementLabel="CONTACT FORM"
        right={
          <button type="button" onClick={load} className="a-btn a-btn-secondary">
            <Icon name="RefreshCw" size={14} />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div className="a-tabs !mb-0 !border-b-0" role="group" aria-label="Message folders">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`a-tab ${filter === f.id ? 'is-active' : ''}`}
            >
              <span>{f.label}</span>
              <span className="a-mono">({counts[f.id] || 0})</span>
            </button>
          ))}
        </div>

        <div className="w-full md:w-72">
          <input
            type="search"
            placeholder="Search name, email, text…"
            aria-label="Search messages"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {error && <LoadError title="Messages could not be loaded" message={error} onRetry={load} />}

      {loading ? (
        <div className="py-20 text-center">
          <p className="a-mono">Loading messages…</p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-5 gap-6 items-start">
          {/* Inbox list */}
          <div className={`lg:col-span-2 ${selected ? 'hidden lg:block' : ''}`}>
            {visible.length === 0 ? (
              <AdminEmpty
                title={messages.length === 0 ? 'NO MESSAGES YET' : 'NO MATCHES'}
                description={
                  messages.length === 0
                    ? 'Submissions from the contact form will appear here.'
                    : 'No messages matched the active folder or search.'
                }
              />
            ) : (
              <div className="a-panel !p-0 overflow-hidden">
                <ul>
                  {visible.map((m) => {
                    const isNew = (m.status || 'new') === 'new';
                    const isActive = m.id === selectedId;
                    return (
                      <li key={m.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--line)' }}>
                        <button
                          type="button"
                          onClick={() => openMessage(m)}
                          aria-current={isActive ? 'true' : undefined}
                          className="w-full text-start px-4 py-3.5 transition-colors"
                          style={{
                            background: isActive ? 'var(--bg)' : 'transparent',
                            borderInlineStart: isActive ? '2px solid var(--acc)' : '2px solid transparent',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 min-w-0">
                              {isNew && (
                                <span
                                  className="a-status-dot"
                                  style={{ background: 'var(--acc)' }}
                                  aria-label="New"
                                />
                              )}
                              <span
                                dir="auto"
                                className="truncate text-sm"
                                style={{
                                  color: 'var(--ink)',
                                  fontWeight: isNew ? 700 : 500,
                                }}
                              >
                                {m.name}
                              </span>
                            </span>
                            <span className="a-mono shrink-0">{formatWhen(m.created_at)}</span>
                          </div>
                          <p dir="auto" className="text-sm mt-1 truncate" style={{ color: 'var(--ink)', fontWeight: isNew ? 600 : 400 }}>
                            {m.subject || 'Untitled inquiry'}
                          </p>
                          <p dir="auto" className="text-xs mt-0.5 line-clamp-1">
                            {m.message}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          {/* Detail pane */}
          <div className={`lg:col-span-3 ${selected ? '' : 'hidden lg:block'}`}>
            {selected ? (
              <article className="a-panel">
                <button
                  type="button"
                  onClick={() => {
                    openSeqRef.current += 1;
                    selectId(null);
                    setReplies([]);
                    setRepliesError(null);
                    setRepliesLoading(false);
                  }}
                  className="lg:hidden a-btn a-btn-ghost !px-0 mb-4"
                >
                  ← Back to messages
                </button>

                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b" style={{ borderColor: 'var(--line)' }}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3 mb-2">
                      <StatusMark
                        tone={(selected.status || 'new') === 'new' ? 'acc' : selected.status === 'archived' ? 'muted' : 'live'}
                        label={(selected.status || 'new') === 'new' ? 'Unread' : selected.status === 'archived' ? 'Archived' : selected.status === 'replied' ? 'Replied' : 'Read'}
                      />
                      <span className="a-mono">
                        {formatWhen(selected.created_at)}
                      </span>
                    </div>
                    <h2 dir="auto" className="a-cond text-xl">
                      {selected.subject || 'No subject'}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a href={replyHref(selected)} className="a-btn a-btn-ghost" title="Open in email app instead">
                      Email app
                    </a>
                    {whatsappHref && <a href={whatsappHref} target="_blank" rel="noreferrer" className="a-btn a-btn-secondary">WhatsApp</a>}
                    {selected.status === 'archived' ? (
                      <button
                        type="button"
                        disabled={repliesLoading}
                        onClick={() => {
                          const hasSentReply = replies.some((r) => r.status !== 'failed');
                          changeStatus(selected, hasSentReply ? 'replied' : 'read', 'Moved back to inbox.');
                        }}
                        className="a-btn a-btn-secondary"
                      >
                        Restore
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => changeStatus(selected, 'archived', 'Message archived.')}
                        className="a-btn a-btn-secondary"
                      >
                        Archive
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => changeStatus(selected, 'new', 'Marked as unread.')}
                      className="a-btn a-btn-ghost"
                      title="Mark unread"
                    >
                      Mark Unread
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(selected)}
                      className="a-btn a-btn-danger !px-3 !py-2"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {/* Hairline Definition List Metadata */}
                <dl className="grid sm:grid-cols-2 gap-4 py-5 border-b text-sm" style={{ borderColor: 'var(--line)' }}>
                  <div>
                    <dt className="a-mono">From</dt>
                    <dd className="font-semibold mt-0.5" style={{ color: 'var(--ink)' }}>
                      <bdi>{selected.name}</bdi>
                    </dd>
                  </div>
                  <div>
                    <dt className="a-mono">Email</dt>
                    <dd className="flex items-center gap-2 mt-0.5 min-w-0">
                      <a href={`mailto:${encodeURIComponent(selected.email)}`} className="font-semibold truncate underline" style={{ color: 'var(--acc)' }}>
                        {selected.email}
                      </a>
                      <button
                        type="button"
                        onClick={() => copyEmail(selected.email)}
                        className="a-btn a-btn-ghost !p-1"
                        aria-label="Copy email address"
                        title="Copy email address"
                      >
                        <Icon name="Copy" size={13} />
                      </button>
                    </dd>
                  </div>
                  {selected.phone && (
                    <div>
                      <dt className="a-mono">Phone</dt>
                      <dd className="mt-0.5" style={{ color: 'var(--ink)' }}>
                        <a href={`tel:${selected.phone.replace(/\s+/g, '')}`} dir="ltr">{selected.phone}</a>
                      </dd>
                    </div>
                  )}
                </dl>

                <div dir="auto" className="pt-5 whitespace-pre-wrap leading-relaxed text-sm" style={{ color: 'var(--ink)' }}>
                  {selected.message}
                </div>

                {repliesLoading && (
                  <p className="a-mono mt-6" role="status">Loading replies…</p>
                )}

                {repliesError && (
                  <div className="mt-6 p-3 border text-sm flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--a-bad)', color: 'var(--a-bad)' }} role="alert">
                    <span>Could not load reply history: {repliesError}</span>
                    <button
                      type="button"
                      className="a-btn a-btn-ghost !py-1 !px-2 text-xs"
                      onClick={() => loadRepliesFor(selected.id, ++openSeqRef.current)}
                    >
                      Retry
                    </button>
                  </div>
                )}

                {replies.length > 0 && (
                  <div className="mt-6 space-y-3">
                    <p className="a-mono">THREAD · {replies.length} {replies.length === 1 ? 'REPLY' : 'REPLIES'}</p>
                    {replies.map((r) => (
                      <div key={r.id} className="border rounded p-3" style={{ borderColor: 'var(--line)' }}>
                        <div className="flex flex-wrap gap-2 items-center text-xs">
                          <StatusMark tone={r.status === 'failed' ? 'acc' : 'live'} label={r.status === 'failed' ? `Failed${r.error ? ` · ${r.error}` : ''}` : 'Sent'} />
                          <span className="a-mono">{formatWhen(r.created_at)}</span>
                          <span dir="auto" className="font-semibold">{r.subject}</span>
                        </div>
                        <div dir="auto" className="whitespace-pre-wrap text-sm mt-2">{r.body}</div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-6 border-t pt-5" style={{ borderColor: 'var(--line)' }}>
                  <p className="a-mono mb-3">REPLY FROM DASHBOARD</p>
                  <div className="flex flex-wrap gap-2 mb-3">
                    {TEMPLATES.map((t) => (
                      <button key={t.id} type="button" className="a-btn a-btn-ghost !py-1 !px-2 text-xs"
                        onClick={() => { const b = t.body(selected); setReplyBody(b); saveDraft(replySubject, b); }}>{t.label}</button>
                    ))}
                    {QUICK.map((q) => (
                      <button key={q} type="button" className="a-btn a-btn-ghost !py-1 !px-2 text-xs"
                        onClick={() => { const b = replyBody ? `${replyBody}\n${q}` : q; setReplyBody(b); saveDraft(replySubject, b); }}>{q}</button>
                    ))}
                  </div>
                  <input aria-label="Reply subject" value={replySubject} maxLength={200}
                    onChange={(e) => { setReplySubject(e.target.value); saveDraft(e.target.value, replyBody); }} className="w-full mb-2" />
                  <textarea aria-label="Reply text" dir="auto" rows={7} value={replyBody} maxLength={10000}
                    placeholder="Write your reply… (draft autosaves)"
                    onChange={(e) => { setReplyBody(e.target.value); saveDraft(replySubject, e.target.value); }} className="w-full" />
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <button type="button" className="a-btn a-btn-primary" disabled={sending || !replyBody.trim() || !replySubject.trim()} onClick={submitReply}>
                      {sending ? 'Sending…' : 'Send reply'}
                    </button>
                    <button type="button" className="a-btn a-btn-secondary" onClick={() => setPreview(!preview)}>{preview ? 'Hide preview' : 'Preview'}</button>
                    <span className="a-mono">{replyBody.length}/10000</span>
                    <span className="text-xs">To {selected.email} · replies come to your inbox</span>
                  </div>
                  {preview && (
                    <div className="border rounded p-4 mt-3" style={{ borderColor: 'var(--line)' }}>
                      <p className="a-mono">PREVIEW</p>
                      <p dir="auto" className="font-semibold mt-1">{replySubject}</p>
                      <div dir="auto" className="whitespace-pre-wrap text-sm mt-2">{replyBody || '…'}</div>
                      <div dir="auto" className="whitespace-pre-wrap text-xs mt-4" style={{ color: 'var(--muted, #777)' }}>{`---\n${selected.name} wrote:\n${selected.message}`}</div>
                    </div>
                  )}
                </div>

                <div className="mt-6 border-t pt-5" style={{ borderColor: 'var(--line)' }}>
                  <p className="a-mono mb-2">INTERNAL NOTE (ONLY YOU)</p>
                  <textarea aria-label="Internal note" dir="auto" rows={2} value={note} maxLength={2000} className="w-full"
                    onChange={(e) => setNote(e.target.value)} placeholder="Private note about this lead…" />
                  <button
                    type="button"
                    className="a-btn a-btn-secondary mt-2"
                    disabled={savingNote}
                    onClick={saveNote}
                  >
                    {savingNote ? 'Saving…' : 'Save note'}
                  </button>
                </div>
              </article>
            ) : (
              <div className="a-panel py-16 text-center">
                <p className="a-mono">Select a message to read</p>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmSheet
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Message"
        description={deleteTarget ? `Permanently delete the message from "${deleteTarget.name}"? This cannot be undone.` : ''}
        confirmLabel="Delete Message"
        busy={deleting}
      />
    </div>
  );
};

export default MessagesManager;
