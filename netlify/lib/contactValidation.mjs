// One contact-field contract for the browser form, the contact-submit
// function and the database checks (migration 033). Lengths count
// Unicode code points, matching Postgres char_length — String.length
// counts UTF-16 units and rejected emoji-heavy messages the DB would
// have accepted (and vice versa at the boundary).

export const CONTACT_LIMITS = {
  name: { min: 2, max: 100 },
  email: { max: 254 },
  subject: { max: 200 },
  message: { min: 10, max: 5000 },
  phone: { max: 30 },
};

export const codePointLength = (value) => [...String(value ?? '')].length;

/**
 * Practical email check, stricter than "something@something.something":
 * one @, local part <=64 with no leading/trailing/consecutive dots,
 * domain labels alphanumeric+hyphen (no leading/trailing hyphen),
 * final label at least two letters, whole address <=254.
 */
export function isValidEmail(value) {
  const email = String(value ?? '').trim();
  if (!email || codePointLength(email) > CONTACT_LIMITS.email.max) return false;
  if (/[\s<>()[\]\\,;:"']/.test(email)) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || codePointLength(local) > 64) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!/^[A-Za-z0-9.!#$%&'*+\-/=?^_`{|}~]+$/.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!label || label.length > 63) return false;
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label)) return false;
  }
  return /^[A-Za-z]{2,}$/.test(labels[labels.length - 1]);
}

/** mailto: href with the address encoded (a raw ?/&/# in a stored
 * address must not become mailto parameters). @ stays readable. */
export function mailtoHref(email) {
  const value = String(email ?? '').trim();
  const at = value.lastIndexOf('@');
  if (at <= 0) return `mailto:${encodeURIComponent(value)}`;
  return `mailto:${encodeURIComponent(value.slice(0, at))}@${encodeURIComponent(value.slice(at + 1))}`;
}

/**
 * Validate trimmed contact fields. Returns { field: errorKey } with
 * i18n keys the form translates; the server maps the same keys to a
 * field list. Empty object = valid. Subject/phone are optional.
 */
export function contactFieldErrors(fields = {}) {
  const errors = {};
  const name = String(fields.name ?? '').trim();
  const email = String(fields.email ?? '').trim();
  const subject = String(fields.subject ?? '').trim();
  const message = String(fields.message ?? '').trim();
  const phone = String(fields.phone ?? '').trim();

  if (!name) errors.name = 'contact.form.errName';
  else if (codePointLength(name) < CONTACT_LIMITS.name.min) errors.name = 'contact.form.errNameShort';
  else if (codePointLength(name) > CONTACT_LIMITS.name.max) errors.name = 'contact.form.errNameLong';

  if (!email) errors.email = 'contact.form.errEmail';
  else if (codePointLength(email) > CONTACT_LIMITS.email.max) errors.email = 'contact.form.errEmailLong';
  else if (!isValidEmail(email)) errors.email = 'contact.form.errEmailInvalid';

  if (codePointLength(subject) > CONTACT_LIMITS.subject.max) errors.subject = 'contact.form.errSubjectLong';

  if (!message) errors.message = 'contact.form.errMessage';
  else if (codePointLength(message) < CONTACT_LIMITS.message.min) errors.message = 'contact.form.errMessageShort';
  else if (codePointLength(message) > CONTACT_LIMITS.message.max) errors.message = 'contact.form.errMessageLong';

  if (phone && codePointLength(phone) > CONTACT_LIMITS.phone.max) errors.phone = 'contact.form.errPhoneLong';
  return errors;
}
