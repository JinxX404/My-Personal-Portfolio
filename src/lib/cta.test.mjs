import assert from 'node:assert/strict';
import { test } from 'node:test';
import { whatsappCtaHref, whatsappPrefill } from './cta.mjs';

test('whatsapp prefill is natural EN/AR, generic and per project', () => {
  assert.match(whatsappPrefill('en'), /Hi Moataz/);
  assert.match(whatsappPrefill('en', 'Personal Blog'), /Personal Blog/);
  assert.match(whatsappPrefill('ar'), /أهلاً معتز/);
  assert.match(whatsappPrefill('ar', 'مدونة شخصية'), /مدونة شخصية/);
  assert.equal(whatsappPrefill('en', '  A   B  ').includes('A B'), true);
});

test('whatsapp CTA href carries encoded prefill, empty without a number', () => {
  const href = whatsappCtaHref({ whatsapp: '+20 10 4567 8210' }, 'en', 'Takamul');
  assert.match(href, /^https:\/\/wa\.me\/201045678210\?text=/);
  assert.equal(decodeURIComponent(href.split('?text=')[1]), whatsappPrefill('en', 'Takamul'));
  assert.equal(whatsappCtaHref({ whatsapp: '' }, 'en'), '');
  assert.equal(whatsappCtaHref({}, 'ar'), '');
  assert.equal(whatsappCtaHref(null, 'en'), '');
});
