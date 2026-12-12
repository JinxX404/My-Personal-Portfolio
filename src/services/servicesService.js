// src/services/servicesService.js
// Services (table from migration 009). Before that migration is applied the
// reads return an empty list with `missingTable: true`, so the public site
// simply hides the section.
import { getSupabase, readRows, formatSupabaseResponse, isSupabaseConfigured } from '../lib/supabase';
import { isMissingTableError } from '../lib/services.mjs';

const TABLES = new Set(['services']);

const notConfigured = { success: false, error: 'Supabase not configured' };

async function list(table, { publishedOnly }) {
  if (!TABLES.has(table)) throw new Error(`Unknown table ${table}`);
  if (!isSupabaseConfigured()) return notConfigured;
  try {
    const params = { select: '*', order: 'order_index.asc' };
    if (publishedOnly) params.published = 'eq.true';
    const { data, error } = await readRows(table, params);
    if (error && isMissingTableError(error)) return { success: true, data: [], missingTable: true };
    return formatSupabaseResponse(data || [], error);
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function write(table, action, payload, id) {
  if (!TABLES.has(table)) throw new Error(`Unknown table ${table}`);
  if (!isSupabaseConfigured()) return notConfigured;
  try {
    const supabase = await getSupabase();
    let query;
    if (action === 'insert') query = supabase.from(table).insert([payload]).select().single();
    else if (action === 'update') query = supabase.from(table).update(payload).eq('id', id).select().single();
    else query = supabase.from(table).delete().eq('id', id);
    const { data, error } = await query;
    if (error && isMissingTableError(error)) {
      return { success: false, missingTable: true, error: 'The services table is not in the database yet (apply migration 009).' };
    }
    return formatSupabaseResponse(action === 'delete' ? null : data, error);
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export const fetchPublishedServices = () => list('services', { publishedOnly: true });
export const fetchAllServices = () => list('services', { publishedOnly: false });

export const createRow = (table, payload) => write(table, 'insert', payload);
export const updateRow = (table, id, payload) => write(table, 'update', payload, id);
export const deleteRow = (table, id) => write(table, 'delete', null, id);
