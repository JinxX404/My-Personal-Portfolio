// Remainders batch B: #140 pre-validation + unsaved guard, #141 supabase
// timeout / Work+Skills retry / keepalive alert, #149 SITE_ORIGIN +
// robots + HEAD, #150 share-image cache, #151 netlify-cli note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateProjectPayload } from './validation.js';
import { shouldGuardNavigation } from './unsavedGuard.mjs';
import {
  createTimeoutFetch, supabaseTimeoutFor,
  SUPABASE_FETCH_TIMEOUT_MS, SUPABASE_UPLOAD_TIMEOUT_MS,
} from './fetchTimeout.mjs';
import { resolveSiteOrigin, resolveSiteHost } from '../../netlify/lib/siteOrigin.mjs';
import { buildAlertEmail, sendOpsAlert } from '../../netlify/lib/contactAlert.mjs';
import { createRobotsHandler, buildRobots } from '../../netlify/functions/robots.mjs';
import sitemapHandler from '../../netlify/functions/sitemap.mjs';
import { cvDownloadPayload } from '../../netlify/functions/cv.mjs';
import { defaultSiteUrl } from '../../netlify/functions/search-console.mjs';
import { createKeepaliveHandler } from '../../netlify/functions/supabase-keepalive.mjs';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const envOf = (obj) => (name) => obj[name] || '';

test('#140 payload pre-validation matches the service rules', () => {
  const ok = {
    title: 'Valid title', description: 'A long enough description.',
    category: 'Web', screenshots: [{ url: 'pending-upload' }],
  };
  assert.equal(validateProjectPayload(ok).success, true);
  const badUrl = validateProjectPayload({ ...ok, demo_url: 'not a url' });
  assert.equal(badUrl.success, false);
  assert.match(badUrl.error, /demo URL/i);
  const badOrder = validateProjectPayload({ ...ok, home_order: NaN }, { isEditing: true });
  assert.equal(badOrder.success, false);
  const tooMany = validateProjectPayload({ ...ok, screenshots: Array(16).fill('x') });
  assert.equal(tooMany.success, false);
  assert.match(tooMany.error, /at most 15/);
  // Editor validates before any upload call, service shares the helper.
  const editor = read('src/pages/project-manager/index.jsx');
  assert.ok(editor.indexOf('validateProjectPayload(projectData')
    < editor.indexOf('uploadImages(formData.heroImages'));
  assert.match(read('src/services/projectsService.js'), /validateProjectPayload\(projectData/);
});

test('#140 in-app navigation guard decisions', () => {
  const currentUrl = 'https://moatazz.site/admin/projects/abc';
  assert.equal(shouldGuardNavigation({ href: '/admin/projects', currentUrl }), true);
  assert.equal(shouldGuardNavigation({ href: '/admin', currentUrl }), true);
  assert.equal(shouldGuardNavigation({ href: '/admin/projects/abc', currentUrl }), false);
  assert.equal(shouldGuardNavigation({ href: '#section', currentUrl }), false);
  assert.equal(shouldGuardNavigation({ href: '/', currentUrl, target: '_blank' }), false);
  assert.equal(shouldGuardNavigation({ href: '/admin', currentUrl, modifierKey: true }), false);
  assert.equal(shouldGuardNavigation({ href: '/admin', currentUrl, button: 1 }), false);
  assert.equal(shouldGuardNavigation({ href: 'mailto:a@b.c', currentUrl }), false);
  const editor = read('src/pages/project-manager/index.jsx');
  assert.match(editor, /addEventListener\('click', onClick, true\)/);
  assert.match(editor, /addEventListener\('popstate', onPopState\)/);
  assert.match(read('src/pages/admin-dashboard/components/Sidebar.jsx'), /data-leave-guard/);
});

test('#141 supabase fetch timeout: API 30s, storage upload 120s', async () => {
  assert.equal(supabaseTimeoutFor('https://x.supabase.co/rest/v1/projects', { method: 'POST' }),
    SUPABASE_FETCH_TIMEOUT_MS);
  assert.equal(supabaseTimeoutFor('https://x.supabase.co/storage/v1/object/project-images/a.png', { method: 'POST' }),
    SUPABASE_UPLOAD_TIMEOUT_MS);
  assert.equal(supabaseTimeoutFor('https://x.supabase.co/storage/v1/object/public/a.png', { method: 'GET' }),
    SUPABASE_FETCH_TIMEOUT_MS);
  // The wrapped fetch really aborts at the deadline.
  let seenSignal;
  const wrapped = createTimeoutFetch((input, init) => {
    seenSignal = init.signal;
    return new Promise(() => {});
  }, () => 5);
  wrapped('https://x.supabase.co/rest/v1/projects', {});
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  assert.equal(seenSignal.aborted, true);
  // A caller signal still wins when it fires first.
  const caller = new AbortController();
  const wrapped2 = createTimeoutFetch((input, init) => {
    seenSignal = init.signal;
    return new Promise(() => {});
  }, () => 60000);
  wrapped2('https://x.supabase.co/auth/v1/token', { signal: caller.signal });
  caller.abort();
  assert.equal(seenSignal.aborted, true);
  assert.match(read('src/lib/supabaseClient.js'), /fetch: createTimeoutFetch/);
});

test('#141 Work/Skills show error + retry only when empty', () => {
  const work = read('src/components/style-d/WorkBlock.jsx');
  assert.match(work, /total === 0 && \(loading \|\| error\)/);
  assert.ok(!work.includes('<LoadError'), 'work section shows skeleton, not error');
  const skills = read('src/components/style-d/SkillsBlock.jsx');
  assert.match(skills, /columns\.length === 0 && stack\.nodes\.length === 0 && \(loading \|\| error\)/);
  assert.match(skills, /reloadSkills/);
  assert.match(read('src/context/SkillsContext.jsx'), /reloadSkills: loadData/);
});

test('#141 keepalive failure alerts via the Resend config', async () => {
  const failures = [];
  const handler = createKeepaliveHandler({
    env: envOf({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'k' }),
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => 'down' }),
    alert: async (failure) => { failures.push(failure); },
  });
  const response = await handler();
  assert.equal(response.status, 502);
  assert.deepEqual(failures, ['HTTP 503']);
  // Missing env alerts too; success does not.
  const missing = createKeepaliveHandler({
    env: envOf({}), fetchImpl: async () => { throw new Error('no'); },
    alert: async (failure) => { failures.push(failure); },
  });
  assert.equal((await missing()).status, 500);
  assert.match(failures[1], /missing Supabase env/);
  const okHandler = createKeepaliveHandler({
    env: envOf({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'k' }),
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => [{ id: 1 }] }),
    alert: async (failure) => { failures.push(failure); },
  });
  assert.equal((await okHandler()).status, 200);
  assert.equal(failures.length, 2);
  // sendOpsAlert: skipped without config, sent with it, never throws.
  assert.equal(await sendOpsAlert({ subject: 's', text: 't' }, envOf({})), 'skipped');
  const configured = envOf({
    RESEND_API_KEY: 'k', ALERT_EMAIL_TO: 'me@example.com', ALERT_EMAIL_FROM: 'Site <s@example.com>',
  });
  let sentBody;
  assert.equal(await sendOpsAlert({ subject: 'Keepalive failed', text: 'detail' }, configured, {
    fetchImpl: async (url, init) => { sentBody = JSON.parse(init.body); return { ok: true }; },
  }), 'sent');
  assert.equal(sentBody.subject, 'Keepalive failed');
  assert.equal(await sendOpsAlert({ subject: 's', text: 't' }, configured, {
    fetchImpl: async () => { throw new Error('network'); },
  }), 'failed');
});

test('#149 SITE_ORIGIN resolver: env wins, junk falls back', () => {
  assert.equal(resolveSiteOrigin(envOf({})), 'https://moatazz.site');
  assert.equal(resolveSiteOrigin(envOf({ SITE_ORIGIN: 'https://moataz.page/' })), 'https://moataz.page');
  assert.equal(resolveSiteOrigin(envOf({ SITE_ORIGIN: 'not a url' })), 'https://moatazz.site');
  assert.equal(resolveSiteOrigin(envOf({ SITE_ORIGIN: 'http://evil.example' })), 'https://moatazz.site');
  assert.equal(resolveSiteOrigin(envOf({ SITE_ORIGIN: 'http://localhost:4028' })), 'http://localhost:4028');
  assert.equal(resolveSiteHost(envOf({ SITE_ORIGIN: 'https://moataz.page' })), 'moataz.page');
});

test('#149 robots.txt serves SITE_ORIGIN sitemap, HEAD has no body', async () => {
  const handler = createRobotsHandler({ env: envOf({ SITE_ORIGIN: 'https://moataz.page' }) });
  const get = await handler(new Request('https://moataz.page/robots.txt'));
  const body = await get.text();
  assert.match(body, /Sitemap: https:\/\/moataz\.page\/sitemap\.xml/);
  assert.match(body, /Disallow: \/admin/);
  assert.equal(get.headers.get('content-length'), String(new TextEncoder().encode(body).length));
  const head = await handler(new Request('https://moataz.page/robots.txt', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('content-length'), get.headers.get('content-length'));
  const post = await handler(new Request('https://moataz.page/robots.txt', { method: 'POST' }));
  assert.equal(post.status, 405);
  assert.equal(buildRobots('https://moatazz.site').includes('Sitemap: https://moatazz.site/sitemap.xml'), true);
});

test('#149 sitemap HEAD: headers + content-length, no body', async () => {
  const get = await sitemapHandler(new Request('https://moatazz.site/sitemap.xml'));
  const body = await get.text();
  assert.match(body, /<urlset/);
  const head = await sitemapHandler(new Request('https://moatazz.site/sitemap.xml', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('content-length'), String(new TextEncoder().encode(body).length));
});

test('#149 cv / contact alert / search-console use SITE_ORIGIN', () => {
  const payload = cvDownloadPayload(
    new Request('https://moataz.page/cv?utm_source=x'),
    new Date('2026-12-14T00:00:00Z'), undefined, 'secret',
    envOf({ SITE_ORIGIN: 'https://moataz.page' }),
  );
  assert.match(payload.events[0].params.page_location, /^https:\/\/moataz\.page\/cv/);
  const email = buildAlertEmail(
    { name: 'A', email: 'a@example.com', subject: 'Hi', message: 'hello' },
    { from: 'Site <s@example.com>', to: ['me@example.com'], siteOrigin: 'https://moataz.page' },
  );
  assert.match(email.text, /https:\/\/moataz\.page\/admin\/messages/);
  assert.equal(defaultSiteUrl(envOf({})), 'sc-domain:moatazz.site');
  assert.equal(defaultSiteUrl(envOf({ SITE_ORIGIN: 'https://moataz.page' })), 'sc-domain:moataz.page');
  assert.equal(
    defaultSiteUrl(envOf({ SEARCH_CONSOLE_SITE_URL: 'https://moataz.page/', SITE_ORIGIN: 'https://x.dev' })),
    'https://moataz.page/',
  );
});

test('#150 storage uploads cache a day on unique paths', () => {
  const storage = read('src/services/storageService.js');
  assert.match(storage, /STORAGE_CACHE_CONTROL = '86400'/);
  assert.equal((storage.match(/cacheControl: STORAGE_CACHE_CONTROL/g) || []).length, 2);
  assert.doesNotMatch(storage, /cacheControl: '3600'/);
});

test('#151 netlify-cli stays on-demand, README names the package', () => {
  assert.doesNotMatch(read('package.json'), /netlify-cli/);
  assert.match(read('README.md'), /npx --yes netlify-cli dev/);
});
