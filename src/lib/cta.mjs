// CTA hierarchy: WhatsApp is the primary one-tap action (prefilled so the
// visitor never faces a blank chat), the send-a-message form is the quiet
// secondary. Prefills are natural, short, and contextual per project.

import { whatsappUrl } from './whatsapp.mjs';

const cleanTitle = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 80);

/** Prefilled WhatsApp opener. Arabic reads like a person, not a template. */
export function whatsappPrefill(lang = 'en', projectTitle = '') {
  const title = cleanTitle(projectTitle);
  if (lang === 'ar') {
    return title
      ? `أهلاً معتز، شفت مشروع «${title}» وعندي مشروع شبيه حابب أتكلم معاك عنه.`
      : 'أهلاً معتز، شفت موقعك وعندي مشروع حابب أتكلم معاك عنه.';
  }
  return title
    ? `Hi Moataz, I saw your ${title} project and I'd like something similar. Can we talk?`
    : "Hi Moataz, I saw your portfolio and I have a project I'd like to discuss.";
}

/** wa.me href with the prefill, or '' when no usable WhatsApp number is saved. */
export function whatsappCtaHref(profile, lang = 'en', projectTitle = '') {
  return whatsappUrl(profile?.whatsapp || '', whatsappPrefill(lang, projectTitle));
}
