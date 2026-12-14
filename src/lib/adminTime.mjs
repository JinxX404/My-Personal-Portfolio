// One timezone for every admin timestamp, matching the analytics Cairo-day
// buckets, so the same moment never shows two times across admin screens.
export const ADMIN_TIME_ZONE = 'Africa/Cairo';
export function formatAdminWhen(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: ADMIN_TIME_ZONE,
  }).format(date);
}
export function formatAdminDay(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: ADMIN_TIME_ZONE,
  }).format(date);
}
