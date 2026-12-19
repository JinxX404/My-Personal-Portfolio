import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildReplyEmail, createHandler } from '../../netlify/functions/contact-reply.mjs';

const env = (n) => ({ VITE_SUPABASE_URL:'https://x.supabase.co', VITE_SUPABASE_ANON_KEY:'anon',
  SUPABASE_SERVICE_ROLE_KEY:'svc', RESEND_API_KEY:'re', ALERT_EMAIL_FROM:'Moataz <hi@moatazz.site>',
  ALERT_EMAIL_TO:'owner@example.com' }[n] || '');
const jwt = (aal) => `h.${Buffer.from(JSON.stringify({aal})).toString('base64url')}.s`;
function mockFetch(calls, { aal='aal2', resendOk=true }={}) {
  return async (url, opts={}) => {
    calls.push({url, opts});
    const j = (body, ok=true, status=200) => ({ ok, status, json: async () => body });
    if (url.includes('/auth/v1/user')) return j({ id:'u1', factors:[{status:'verified'}] });
    if (url.includes('/rpc/is_admin')) return j(true);
    if (url.includes('api.resend.com')) return resendOk ? j({id:'re_1'}) : j({}, false, 422);
    if (url.includes('/rest/v1/contact_replies')) return j([{ id:'r1', status: JSON.parse(opts.body).status }], true, 201);
    if (opts.method === 'PATCH') return j([{ id: '11111111-1111-1111-1111-111111111111' }]);
    if (url.includes('/rest/v1/contact_submissions')) return j([{ id:'11111111-1111-1111-1111-111111111111', name:'<Sara>', email:'sara@example.com', subject:'Hi', message:'Hello <b>', created_at:'2026-12-14' }]);
    return j({});
  };
}
const req = (aal='aal2', body={}) => new Request('https://moatazz.site/.netlify/functions/contact-reply', {
  method:'POST', headers:{ authorization:`Bearer ${jwt(aal)}`, 'content-type':'application/json' },
  body: JSON.stringify({ messageId:'11111111-1111-1111-1111-111111111111', subject:'Re: Hi', body:'Thanks!', ...body }) });

test('reply email: to visitor, reply-to owner, escaped html, quoted original', () => {
  const e = buildReplyEmail({ message:{name:'<Sara>',email:'s@x.com',message:'<script>',created_at:'d'}, subject:'Re\nHi', body:'<b>yo</b>', from:'f', replyTo:'o@x.com' });
  assert.deepEqual(e.to, ['s@x.com']); assert.equal(e.reply_to, 'o@x.com');
  assert.equal(e.subject, 'Re Hi'); assert.ok(!e.html.includes('<script>')); assert.ok(e.text.includes('> <script>'));
});
test('AAL1 blocked, AAL2 sends + stores + marks replied', async () => {
  const calls=[]; const h=createHandler({fetchImpl:mockFetch(calls), env});
  assert.equal((await h(req('aal1'), {ip:'1'})).status, 403);
  const res = await h(req(), {ip:'2'}); assert.equal(res.status, 201);
  assert.notEqual((await res.json()).statusUpdated, false);
  assert.ok(calls.some(c=>c.url.includes('api.resend.com')));
  assert.ok(calls.some(c=>c.opts.method==='PATCH' && c.opts.body.includes('replied')));
});
test('validation + failed delivery recorded', async () => {
  const calls=[]; const h=createHandler({fetchImpl:mockFetch(calls,{resendOk:false}), env});
  assert.equal((await h(req('aal2',{body:''}), {ip:'3'})).status, 400);
  const res = await h(req(), {ip:'4'}); assert.equal(res.status, 502);
  const stored = calls.find(c=>c.url.includes('contact_replies'));
  assert.equal(JSON.parse(stored.opts.body).status, 'failed');
});
test('UI + migration wiring', async () => {
  const ui = await readFile(new URL('../pages/admin-dashboard/components/MessagesManager.jsx', import.meta.url), 'utf8');
  for (const s of ['REPLY FROM DASHBOARD','TEMPLATES','reply-draft-','INTERNAL NOTE','WhatsApp','Preview','/10000']) assert.ok(ui.includes(s), s);
  const mig = await readFile(new URL('../../supabase/migrations/023_contact_replies.sql', import.meta.url), 'utf8');
  assert.ok(mig.includes('contact_replies') && mig.includes("'replied'") && mig.includes('internal_note'));
});

test('AUD-042: reply timeout, race guards, whatsapp normalization, and restore status', async () => {
  const ui = await readFile(new URL('../pages/admin-dashboard/components/MessagesManager.jsx', import.meta.url), 'utf8');
  const svc = await readFile(new URL('../services/messagesService.js', import.meta.url), 'utf8');
  assert.match(svc, /AbortSignal\.timeout\(15_000\)/);
  assert.match(svc, /sent: Boolean\(data\.sent\)/);
  assert.match(ui, /latestMessageRef/);
  assert.match(ui, /openSeqRef/);
  assert.match(ui, /whatsappNumber\(selected\.phone\)/);
  assert.match(ui, /Could not load reply history/);
  assert.match(ui, /hasSentReply \? 'replied' : 'read'/);
  assert.match(ui, /savingNote/);
});

test('a zero-row status update keeps the sent reply and warns the inbox', async () => {
  const calls = [];
  const send = mockFetch(calls);
  const handle = createHandler({ env, fetchImpl: (url, opts) =>
    opts.method === 'PATCH' ? Response.json([]) : send(url, opts) });
  const res = await handle(req(), { ip: '5' });
  const result = await res.json();
  assert.equal(res.status, 201);
  assert.equal(result.reply.status, 'sent');
  assert.equal(result.statusUpdated, false);
  assert.equal(calls.filter(c => c.url.includes('api.resend.com')).length, 1);
});
