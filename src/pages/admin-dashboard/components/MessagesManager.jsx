import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from 'components/AppIcon';
import LoadError from 'components/ui/LoadError';
import {
  AdminEmpty,
  ConfirmSheet,
  SectionHeader,
  StatusMark,
} from 'components/admin/AdminPrimitives';
import { useToast } from 'context/ToastContext';
import { budgetLabel } from 'lib/budget.mjs';
import {
  deleteMessage,
  listMessages,
  setMessageStatus,
} from 'services/messagesService';
import { SHOW_SERVICES_AND_CONTACT_ROUTES } from 'i18n/paths.mjs';

const FILTERS = [
  { id: 'inbox', label: 'Inbox', match: (m) => m.status !== 'archived' },
  { id: 'new', label: 'New', match: (m) => (m.status || 'new') === 'new' },
  { id: 'archived', label: 'Archived', match: (m) => m.status === 'archived' },
];

const INQUIRY_LABELS = {
  project: 'Project inquiry',
  general: 'General question',
};

const formatWhen = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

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
      return [m.name, m.email, m.subject, m.message, m.company]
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

  const openMessage = (message) => {
    setSelectedId(message.id);
    if ((message.status || 'new') === 'new') {
      changeStatus(message, 'read');
    }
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
    if (selectedId === deleteTarget.id) setSelectedId(null);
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

  return (
    <div>
      <SectionHeader
        num="02"
        title="Messages"
        placement={SHOW_SERVICES_AND_CONTACT_ROUTES ? '/contact-hub' : '/#contact'}
        placementLabel="CONTACT FORM"
        right={
          <button type="button" onClick={load} className="a-btn a-btn-secondary">
            <Icon name="RefreshCw" size={14} />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div className="a-tabs !mb-0 !border-b-0" role="tablist" aria-label="Message folders">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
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
                    ? (SHOW_SERVICES_AND_CONTACT_ROUTES
                        ? 'Submissions from /contact-hub will appear here.'
                        : 'Submissions from the contact form will appear here.')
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
                  onClick={() => setSelectedId(null)}
                  className="lg:hidden a-btn a-btn-ghost !px-0 mb-4"
                >
                  ← Back to messages
                </button>

                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b" style={{ borderColor: 'var(--line)' }}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3 mb-2">
                      <StatusMark
                        tone={(selected.status || 'new') === 'new' ? 'acc' : selected.status === 'archived' ? 'muted' : 'live'}
                        label={(selected.status || 'new') === 'new' ? 'Unread' : selected.status === 'archived' ? 'Archived' : 'Read'}
                      />
                      <span className="a-mono">
                        {INQUIRY_LABELS[selected.inquiry_type] || selected.inquiry_type || 'Message'} · {formatWhen(selected.created_at)}
                      </span>
                    </div>
                    <h2 dir="auto" className="a-cond text-xl">
                      {selected.subject || 'No subject'}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a href={replyHref(selected)} className="a-btn a-btn-primary">
                      Reply
                    </a>
                    {selected.status === 'archived' ? (
                      <button
                        type="button"
                        onClick={() => changeStatus(selected, 'read', 'Moved back to inbox.')}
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
                      <a href={`mailto:${selected.email}`} className="font-semibold truncate underline" style={{ color: 'var(--acc)' }}>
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
                  {selected.company && (
                    <div>
                      <dt className="a-mono">Company</dt>
                      <dd className="mt-0.5" style={{ color: 'var(--ink)' }}><bdi>{selected.company}</bdi></dd>
                    </div>
                  )}
                  {selected.phone && (
                    <div>
                      <dt className="a-mono">Phone</dt>
                      <dd className="mt-0.5" style={{ color: 'var(--ink)' }}>
                        <a href={`tel:${selected.phone.replace(/\s+/g, '')}`} dir="ltr">{selected.phone}</a>
                      </dd>
                    </div>
                  )}
                  {selected.budget && (
                    <div>
                      <dt className="a-mono">Budget</dt>
                      <dd className="mt-0.5" style={{ color: 'var(--ink)' }}><bdi>{budgetLabel(selected.budget)}</bdi></dd>
                    </div>
                  )}
                  {selected.timeline && (
                    <div>
                      <dt className="a-mono">Timeline</dt>
                      <dd className="mt-0.5" style={{ color: 'var(--ink)' }}><bdi>{selected.timeline}</bdi></dd>
                    </div>
                  )}
                </dl>

                <div dir="auto" className="pt-5 whitespace-pre-wrap leading-relaxed text-sm" style={{ color: 'var(--ink)' }}>
                  {selected.message}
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
