import { getSupabase, isSupabaseConfigured } from '../lib/supabase';

// Contact form messages. Admin-only under RLS (see 006_restrict_admin_access.sql):
// visitors can insert, only admins can read, update, or delete.
export const MESSAGES_CHANGED_EVENT = 'portfolio:messages-changed';

export const MESSAGE_STATUSES = ['new', 'read', 'replied', 'archived'];

const notifyChanged = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(MESSAGES_CHANGED_EVENT));
  }
};

const PAGE_SIZE = 1000; // PostgREST default cap: page past it, never truncate silently.

export async function listMessages() {
  if (!isSupabaseConfigured()) return { success: true, data: [] };
  const supabase = await getSupabase();
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('contact_submissions')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { success: false, error: error.message, data: [] };
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return { success: true, data: rows };
}

export async function countNewMessages() {
  if (!isSupabaseConfigured()) return 0;
  const supabase = await getSupabase();
  const { count, error } = await supabase
    .from('contact_submissions')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'new');
  if (error) return 0;
  return count || 0;
}

export async function setMessageStatus(id, status) {
  if (!MESSAGE_STATUSES.includes(status)) {
    return { success: false, error: 'Unknown status' };
  }
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('contact_submissions')
    .update({ status })
    .eq('id', id)
    .select('id');
  if (error) return { success: false, error: error.message };
  if (!data?.length) return { success: false, error: 'Message not found or not updated.' };
  notifyChanged();
  return { success: true };
}

export async function deleteMessage(id) {
  const supabase = await getSupabase();
  const { data, error } = await supabase.from('contact_submissions').delete().eq('id', id).select('id');
  if (error) return { success: false, error: error.message };
  if (!data?.length) return { success: false, error: 'Message not found or not deleted.' };
  notifyChanged();
  return { success: true };
}

export async function listReplies(messageId) {
  const supabase = await getSupabase();
  const { data, error } = await supabase.from('contact_replies').select('*')
    .eq('message_id', messageId).order('created_at', { ascending: true });
  if (error) return { success: false, error: error.message, data: [] };
  return { success: true, data: data || [] };
}

export async function sendReply(messageId, subject, body) {
  const supabase = await getSupabase();
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  let response;
  try {
    response = await fetch('/.netlify/functions/contact-reply', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ messageId, subject, body }),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15_000) : undefined,
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return { success: false, error: 'Request timed out. Draft kept.' };
    }
    return { success: false, error: 'Network error. Draft kept.' };
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      success: false,
      error: data.error || 'Reply could not be sent.',
      reply: data.reply || null,
      sent: Boolean(data.sent),
    };
  }
  notifyChanged();
  return { success: true, reply: data.reply, statusUpdated: data.statusUpdated !== false };
}

export async function saveInternalNote(id, note) {
  if (note?.trim() && note.trim().length > 2000) {
    return { success: false, error: 'Internal note is too long — use at most 2000 characters.' };
  }
  const supabase = await getSupabase();
  const { data, error } = await supabase.from('contact_submissions')
    .update({ internal_note: note?.trim() ? note.trim() : null })
    .eq('id', id).select('id');
  if (error) return { success: false, error: error.message };
  if (!data?.length) return { success: false, error: 'Message not found.' };
  return { success: true };
}
