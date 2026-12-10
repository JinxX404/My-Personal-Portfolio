// Service helpers shared by the public page, the admin and tests.
import { localize, SERVICE_SPEC } from '../i18n/content.mjs';

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

/** Visible, sorted, localized services; deliverables without text are dropped. */
export function prepareServices(rows = [], lang = 'en') {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && row.published !== false && hasText(row.title))
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
    .map((row) => {
      const local = localize({ ...row, deliverables: Array.isArray(row.deliverables) ? row.deliverables : [] }, SERVICE_SPEC, lang);
      return { ...local, deliverables: local.deliverables.map((d) => d?.text).filter(hasText) };
    });
}

/** PostgREST / Postgres "table does not exist" (migration 009 not applied yet). */
export function isMissingTableError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return code === '42P01' || code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(message);
}
