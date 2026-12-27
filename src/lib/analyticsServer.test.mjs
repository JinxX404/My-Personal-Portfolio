import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanGeoFields,
  clientIpHash,
  createRateLimiter,
  estimateJsonbBytes,
  MAX_JSONB_BYTES,
  parseGeo,
  sanitizeEvents,
} from '../../netlify/functions/track.mjs';
import cvHandler, {
  CV_FILENAME,
  cvDownloadPayload,
  cvFileResponse,
  cvTargetFromProfile,
  isAllowedCvUrl,
  recordCvDownload,
} from '../../netlify/functions/cv.mjs';

const GEO = {
  country: { code: 'EG', name: 'Egypt' },
  subdivision: { code: 'AST', name: 'Asyut' },
  city: 'Assiut',
  latitude: 27.18,
  longitude: 31.18,
  timezone: 'Africa/Cairo',
};
const b64 = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
const EXPECTED = { country: 'EG', country_name: 'Egypt', region: 'Asyut', city: 'Assiut' };

test('geo: x-nf-geo base64 JSON, plain JSON, and context.geo', () => {
  assert.deepEqual(parseGeo(new Headers({ 'x-nf-geo': b64(GEO) })), EXPECTED);
  assert.deepEqual(parseGeo(new Headers({ 'x-nf-geo': JSON.stringify(GEO) })), EXPECTED);
  // base64url, unpadded
  const urlSafe = Buffer.from(JSON.stringify(GEO), 'utf8').toString('base64url');
  assert.deepEqual(parseGeo({ 'x-nf-geo': urlSafe }), EXPECTED);
  assert.deepEqual(parseGeo(new Headers(), { geo: GEO }), EXPECTED);
  assert.deepEqual(parseGeo({ headers: new Headers() }, { geo: GEO, ip: '1.2.3.4' }), EXPECTED);
  assert.deepEqual(parseGeo(GEO), EXPECTED);
  // Coordinates/timezone are never kept.
  const parsed = parseGeo(new Headers({ 'x-nf-geo': b64(GEO) }));
  assert.equal(parsed.latitude, undefined);
  assert.equal(parsed.timezone, undefined);
});

test('geo: context wins per field, header fills the rest, UTF-8 cities survive', () => {
  const sp = { country: { code: 'BR', name: 'Brazil' }, city: 'São Paulo' };
  assert.deepEqual(parseGeo(new Headers({ 'x-nf-geo': b64(sp) })), {
    country: 'BR', country_name: 'Brazil', city: 'São Paulo',
  });
  const merged = parseGeo(
    new Headers({ 'x-nf-geo': b64(GEO) }),
    { geo: { country: { code: 'SA', name: 'Saudi Arabia' } } },
  );
  assert.deepEqual(merged, { country: 'SA', country_name: 'Saudi Arabia', region: 'Asyut', city: 'Assiut' });
  // Subdivision code used when no name; flat variants accepted.
  assert.deepEqual(parseGeo({ geo: { country_code: 'eg', subdivision: { code: 'AST' }, city: 'Assiut' } }), {
    country: 'EG', region: 'AST', city: 'Assiut',
  });
});

test('geo: accept-language region fallback, garbage tolerated', () => {
  assert.deepEqual(parseGeo(new Headers({ 'accept-language': 'ar-EG,ar;q=0.9,en;q=0.8' })), {}, 'language region is not country (#147)');
  assert.deepEqual(parseGeo(new Headers({ 'accept-language': 'en,ar-SA;q=0.9' })), {});
  assert.deepEqual(parseGeo(new Headers({ 'accept-language': 'zh-Hant-TW' })), {});
  assert.deepEqual(parseGeo(new Headers({ 'accept-language': 'es-419' })), {});
  assert.deepEqual(parseGeo(new Headers({ 'accept-language': 'ar' })), {});
  assert.deepEqual(parseGeo(new Headers()), {});
  assert.deepEqual(parseGeo(), {});
  assert.deepEqual(parseGeo(new Headers({ 'x-nf-geo': '!!!not-base64!!!' })), {});
  assert.deepEqual(parseGeo(new Headers({ 'x-nf-geo': b64({ country: { code: 'EGYPT' }, city: 'x'.repeat(200) }) })), {
    city: 'x'.repeat(80),
  });
  // Fallback only fills a missing country; real geo is untouched.
  assert.deepEqual(
    parseGeo(new Headers({ 'x-nf-geo': b64(GEO), 'accept-language': 'en-US' })),
    EXPECTED,
  );
});

test('geo: cleanGeoFields caps and rejects junk', () => {
  assert.deepEqual(cleanGeoFields({ country: ' eg ', country_name: 'Egypt', region: 'a@b.com', city: '' }), {
    country: 'EG', country_name: 'Egypt',
  });
  assert.deepEqual(cleanGeoFields(null), {});
  assert.deepEqual(cleanGeoFields({ country: 123, city: 456 }), {});
});

test('sanitize: server geo lands in device and overrides client geo', () => {
  const rows = sanitizeEvents([{
    event_type: 'page_view',
    path: '/',
    device: { type: 'mobile', browser: 'Chrome', screen: 412, country: 'US', city: 'Fakeville', evil: 'x' },
  }], EXPECTED);
  assert.deepEqual(rows[0].device, {
    type: 'mobile', browser: 'Chrome', screen: 412, ...EXPECTED,
  });
  // No server geo: client-claimed geo is dropped (spoofable).
  const clientOnly = sanitizeEvents([{
    event_type: 'page_view', path: '/',
    device: { country: 'eg', country_name: 'Egypt', city: 'Assiut' },
  }]);
  assert.deepEqual(clientOnly[0].device, {});
  const junk = sanitizeEvents([{
    event_type: 'page_view', path: '/',
    device: { country: 'EGYPT!', city: 'a@b.com' },
  }]);
  assert.deepEqual(junk[0].device, {});
});

test('sanitize: scroll_pct / engagement_ms caps, numeric typing', () => {
  const rows = sanitizeEvents([{
    event_type: 'custom', event_name: 'page_engagement', path: '/',
    meta: { scroll_pct: 87.6, engagement_ms: 245_000, is_new_visitor: true, method: 'x' },
    device: { screen: 1e9, type: 123 },
  }]);
  assert.equal(rows[0].meta.scroll_pct, 88);
  assert.equal(rows[0].meta.engagement_ms, 245_000); // above the old 100000 cap
  assert.equal(rows[0].meta.is_new_visitor, 1);
  assert.equal(rows[0].device.screen, 10000);
  assert.equal(rows[0].device.type, undefined); // non-enum device type dropped
  const capped = sanitizeEvents([{
    event_type: 'custom', event_name: 'page_engagement', path: '/',
    meta: { scroll_pct: 250, engagement_ms: 99_000_000, is_new_visitor: 7 },
  }]);
  assert.deepEqual(capped[0].meta, { scroll_pct: 100, engagement_ms: 3_600_000, is_new_visitor: 1 });
  const negative = sanitizeEvents([{
    event_type: 'custom', event_name: 'scroll_depth', path: '/', meta: { scroll_pct: -5, engagement_ms: 'lots' },
  }]);
  assert.deepEqual(negative[0].meta, { scroll_pct: 0 });
});

test('sanitize audit: admin path variants and non-paths dropped', () => {
  const rows = sanitizeEvents([
    { event_type: 'page_view', path: 'admin/analytics' },
    { event_type: 'page_view', path: '/%61dmin/analytics' },
    { event_type: 'page_view', path: '/ar//admin' },
    { event_type: 'page_view', path: '/login' },
    { event_type: 'page_view', path: 'https://evil.example/phish' },
    { event_type: 'page_view', path: '//evil.example/phish' },
    { event_type: 'page_view' },
    { event_type: 'page_view', path: 'projects' },
    { event_type: 'click', path: '/', element: { href: 'https://notwhatsapp.com/x' } },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].path, '/projects');
  assert.equal(rows[1].element.href, 'https://notwhatsapp.com');
});

test('rate limiter: request and event windows slide and recover', () => {
  let at = 1_000_000;
  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 3, maxEvents: 5, now: () => at });
  assert.equal(limiter.check('a', 2), true);
  assert.equal(limiter.check('a', 2), true);
  assert.equal(limiter.check('a', 2), false); // events: 4 + 2 > 5
  assert.equal(limiter.check('b', 5), true); // other bucket unaffected
  at += 30_000;
  assert.equal(limiter.check('a', 1), true); // 3rd request, 5th event
  assert.equal(limiter.check('a', 1), false); // request cap hit
  at += 31_000; // first two requests/events age out
  assert.equal(limiter.check('a', 4), true);
});

test('rate limiter: rejected attempts are not recorded; prune drops idle keys', () => {
  let at = 0;
  const limiter = createRateLimiter({ windowMs: 1000, maxRequests: 1, maxEvents: 10, now: () => at });
  assert.equal(limiter.check('x'), true);
  at = 500;
  assert.equal(limiter.check('x'), false);
  at = 1001; // only the accepted request counts, so the window has slid past it
  assert.equal(limiter.check('x'), true);
  assert.equal(limiter.size(), 1);
  at = 5000;
  limiter.prune();
  assert.equal(limiter.size(), 0);
});

test('rate limiter: map is hard-capped by evicting oldest keys', () => {
  const limiter = createRateLimiter({ maxRequests: 100, maxEvents: 100, maxKeys: 3, now: () => 0 });
  for (const key of ['k1', 'k2', 'k3', 'k4', 'k5']) limiter.check(key);
  assert.ok(limiter.size() <= 3);
});

test('rate limiter: two-phase request/event accounting', () => {
  const limiter = createRateLimiter({ maxRequests: 2, maxEvents: 3, now: () => 0 });
  assert.equal(limiter.allowRequest('k'), true);
  assert.equal(limiter.allowEvents('k', 3), true);
  assert.equal(limiter.allowRequest('k'), true);
  assert.equal(limiter.allowEvents('k', 1), false);
  assert.equal(limiter.allowRequest('k'), false);
  assert.equal(limiter.allowEvents('k', 0), true);
});

test('clientIpHash: stable per IP/day, rotates daily, never contains the IP', () => {
  const headers = new Headers({ 'x-nf-client-connection-ip': '203.0.113.7' });
  const day1 = new Date('2026-12-12T10:00:00Z');
  const hash = clientIpHash(headers, undefined, day1);
  assert.equal(hash, clientIpHash(headers, undefined, new Date('2026-12-12T23:00:00Z')));
  assert.notEqual(hash, clientIpHash(headers, undefined, new Date('2026-12-13T10:00:00Z')));
  assert.match(hash, /^[0-9a-f]{32}$/); assert.ok(!hash.includes('203.0.113.7'));
  // context.ip and x-forwarded-for first hop agree with the Netlify header.
  assert.equal(hash, clientIpHash(new Headers(), { ip: '203.0.113.7' }, day1));
  assert.equal(
    hash,
    clientIpHash(new Headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }), undefined, day1),
  );
  assert.notEqual(hash, clientIpHash(new Headers({ 'x-nf-client-connection-ip': '203.0.113.8' }), undefined, day1));
});

test('cv row carries geo + language; handler passes context through', async () => {
  const previousNetlify = globalThis.Netlify;
  const previousFetch = globalThis.fetch;
  try {
    globalThis.Netlify = {
      env: {
        get: (name) => ({
          VITE_SUPABASE_URL: 'https://proj.supabase.co',
          VITE_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
        })[name] || '',
      },
    };
    const inserts = [];
    const fetchImpl = async (url, options) => {
      inserts.push({ url: String(url), body: JSON.parse(options.body) });
      return { ok: true, status: 201 };
    };
    const request = new Request('https://moatazz.site/cv', {
      headers: { 'user-agent': 'TestBrowser/1.0', 'accept-language': 'ar-EG', 'x-nf-geo': b64(GEO) },
    });
    assert.equal(await recordCvDownload(request, fetchImpl, new Date('2026-12-12T10:00:00Z')), true);
    assert.deepEqual(inserts[0].body[0].device, { type: 'desktop', browser: 'Other', os: 'Other', ...EXPECTED });
    assert.equal(inserts[0].body[0].lang, 'ar');
    assert.equal(inserts[0].body[0].meta.method, 'cv_link');

    // context.geo also reaches the row via the handler.
    const handlerInserts = [];
    globalThis.fetch = async (url, options) => {
      if (String(url).includes('/rest/v1/portfolio_settings')) {
        return { ok: true, json: async () => [{ profile: { cv_url: 'https://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv.pdf' } }] };
      }
      handlerInserts.push(JSON.parse(options.body));
      return { ok: true, status: 201 };
    };
    const hit = await cvHandler(
      new Request('https://moatazz.site/cv', { headers: { 'accept-language': 'en-US' } }),
      { geo: GEO, ip: '203.0.113.7' },
    );
    assert.equal(hit.status, 302);
    assert.deepEqual(handlerInserts[0][0].device, { type: 'desktop', browser: 'Other', os: 'Other', ...EXPECTED });
    assert.equal(handlerInserts[0][0].lang, 'en');

    // HEAD redirects without counting; POST is rejected.
    handlerInserts.length = 0;
    const head = await cvHandler(new Request('https://moatazz.site/cv', { method: 'HEAD' }), { geo: GEO });
    assert.equal(head.status, 302);
    assert.equal(handlerInserts.length, 0);
    const post = await cvHandler(new Request('https://moatazz.site/cv', { method: 'POST' }), { geo: GEO });
    assert.equal(post.status, 405);
  } finally {
    globalThis.Netlify = previousNetlify;
    globalThis.fetch = previousFetch;
  }
});

test('cv audit: credential-bearing CV URLs are stripped and non-portfolio-assets rejected', () => {
  const base = 'https://proj.supabase.co';
  assert.equal(
    cvTargetFromProfile({ cv_url: 'https://user:pass@proj.supabase.co/storage/v1/object/public/portfolio-assets/cv.pdf' }, base),
    'https://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv.pdf',
  );
  assert.equal(cvTargetFromProfile({ cv_url: 'http://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv.pdf' }, base), '');
  assert.equal(cvTargetFromProfile({ cv_url: 'https://cdn.example.com/cv.pdf' }, base), '');
  assert.equal(cvTargetFromProfile({ cv_url: 'https://169.254.169.254/latest/meta-data/' }, base), '');
  assert.equal(cvTargetFromProfile({ cv_url: 'https://proj.supabase.co/storage/v1/object/public/project-images/cv.pdf' }, base), '');
  assert.equal(cvTargetFromProfile({ cv_url: 'https://proj.supabase.co/storage/v1/object/public/portfolio-assets/../project-images/cv.pdf' }, base), '');
  assert.equal(isAllowedCvUrl('https://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv/a.pdf', base), 'https://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv/a.pdf');
});

test('cv filename: proxied inline as Moataz_Mohammed_CV.pdf with security headers and manual redirect', async () => {
  const base = 'https://proj.supabase.co';
  const target = `${base}/storage/v1/object/public/portfolio-assets/cv/1787124711677_Moataz.pdf`;
  const fetchImpl = async (url, options) => {
    assert.equal(String(url), target);
    assert.equal(options.headers.Range, 'bytes=0-3');
    assert.equal(options.redirect, 'manual');
    return new Response('%PDF', {
      status: 206,
      headers: { 'content-type': 'application/pdf', 'content-range': 'bytes 0-3/100', 'content-length': '4' },
    });
  };
  const res = await cvFileResponse(
    new Request('https://moatazz.site/cv', { headers: { range: 'bytes=0-3' } }),
    target,
    fetchImpl,
    base,
  );
  assert.equal(CV_FILENAME, 'Moataz_Mohammed_CV.pdf');
  assert.equal(res.status, 206);
  assert.match(res.headers.get('content-disposition'), /inline; filename="Moataz_Mohammed_CV\.pdf"/);
  assert.equal(res.headers.get('content-range'), 'bytes 0-3/100');
  assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'; sandbox");
  assert.match(res.headers.get('strict-transport-security'), /includeSubDomains/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(await res.text(), '%PDF');
  // Redirect response (3xx) -> null fallback.
  assert.equal(await cvFileResponse(
    new Request('https://moatazz.site/cv'), target,
    async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/x.pdf' } }),
    base,
  ), null);
  // Upstream failure / non-PDF / disallowed target -> null, handler falls back to redirect.
  assert.equal(await cvFileResponse(new Request('https://moatazz.site/cv'), target, async () => { throw new Error('down'); }, base), null);
  assert.equal(await cvFileResponse(
    new Request('https://moatazz.site/cv'), target,
    async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    base,
  ), null);
  assert.equal(await cvFileResponse(new Request('https://moatazz.site/cv'), 'https://evil.example/cv.pdf', fetchImpl, base), null);
});

test('AUD-033: range request skips tracking, uaIdentity ignores IP, env forwarded, Supabase outage returns 503', async () => {
  const secretA = (k) => ({ CV_IDENTITY_SECRET: 'secret-a' })[k] || '';
  const secretB = (k) => ({ CV_IDENTITY_SECRET: 'secret-b' })[k] || '';
  const reqIp1 = new Request('https://moatazz.site/cv', {
    headers: { 'user-agent': 'TestUA/1.0', 'accept-language': 'en-US', 'x-nf-client-connection-ip': '203.0.113.1' },
  });
  const reqIp2 = new Request('https://moatazz.site/cv', {
    headers: { 'user-agent': 'TestUA/1.0', 'accept-language': 'en-US', 'x-nf-client-connection-ip': '203.0.113.2' },
  });
  const now = new Date('2026-12-12T10:00:00Z');
  const p1 = cvDownloadPayload(reqIp1, now, undefined, undefined, secretA);
  const p2 = cvDownloadPayload(reqIp2, now, undefined, undefined, secretA);
  const p3 = cvDownloadPayload(reqIp1, now, undefined, undefined, secretB);
  // Second component (uaIdentity) matches across different IPs and changes when env secret changes.
  assert.equal(p1.client_id.split('.')[1], p2.client_id.split('.')[1]);
  assert.notEqual(p1.client_id.split('.')[0], p2.client_id.split('.')[0]);
  assert.notEqual(p1.client_id, p3.client_id);

  const prevNetlify = globalThis.Netlify;
  const prevFetch = globalThis.fetch;
  try {
    globalThis.Netlify = {
      env: {
        get: (k) => ({
          VITE_SUPABASE_URL: 'https://proj.supabase.co',
          VITE_SUPABASE_ANON_KEY: 'anon',
          SUPABASE_SERVICE_ROLE_KEY: 'svc',
          GA_MEASUREMENT_ID: 'G-TEST',
          GA_API_SECRET: 'ga-sec',
        })[k] || '',
      },
    };
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (String(url).includes('/rest/v1/portfolio_settings')) {
        return { ok: true, json: async () => [{ profile: { cv_url: 'https://proj.supabase.co/storage/v1/object/public/portfolio-assets/cv.pdf' } }] };
      }
      return { ok: true, status: 204 };
    };
    const ranged = await cvHandler(
      new Request('https://moatazz.site/cv', { headers: { range: 'bytes=100-200', 'user-agent': 'Chrome/120' } }),
      { ip: '198.51.100.1' },
    );
    assert.equal(ranged.status, 302);
    assert.ok(!calls.some((u) => u.includes('mp/collect')), 'no GA ping on Range request');
    assert.ok(!calls.some((u) => u.includes('analytics_events')), 'no collector insert on Range request');

    globalThis.fetch = async () => ({ ok: false, status: 500 });
    const outage = await cvHandler(new Request('https://moatazz.site/cv'), { ip: '198.51.100.2' });
    assert.equal(outage.status, 503);
  } finally {
    globalThis.Netlify = prevNetlify;
    globalThis.fetch = prevFetch;
  }
});

test('AUD-032: jsonb byte budget protects UUIDs and sheds secondary meta keys', () => {
  const viewId = '11111111-1111-4111-8111-111111111111';
  const projectId = '22222222-2222-4222-8222-222222222222';
  const eventId = '33333333-3333-4333-8333-333333333333';
  const [row] = sanitizeEvents([{
    event_type: 'custom',
    event_name: 'js_error',
    path: '/',
    meta: {
      view_id: viewId,
      project_id: projectId,
      event_id: eventId,
      title: 'ت'.repeat(120),
      method: 'م'.repeat(120),
      location: 'ل'.repeat(120),
      error_kind: 'error',
      error_message: 'خ'.repeat(160),
      error_stack: 'at fn (https://moatazz.site/assets/app.js:1:1)\n'.repeat(15),
      error_source: '/assets/app.js',
      error_line: 123,
      error_col: 45,
      client_ts: 1700000000000,
    },
  }]);
  assert.ok(estimateJsonbBytes(row.meta) <= MAX_JSONB_BYTES, `estimated ${estimateJsonbBytes(row.meta)} > ${MAX_JSONB_BYTES}`);
  assert.equal(row.meta.view_id, viewId);
  assert.equal(row.meta.project_id, projectId);
  assert.equal(row.meta.event_id, eventId);
});

test('AUD-024: cvFileResponse sniffs PDF magic bytes on octet-stream responses', async () => {
  const base = 'https://proj.supabase.co';
  const target = `${base}/storage/v1/object/public/portfolio-assets/cv/resume.pdf`;

  const makeStream = (chunks) => {
    const enc = new TextEncoder();
    return new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(enc.encode(chunk));
        controller.close();
      },
    });
  };

  // Valid PDF served as application/octet-stream across multiple small chunks preserves full body.
  const pdfRes = await cvFileResponse(
    new Request('https://moatazz.site/cv'),
    target,
    async () => new Response(makeStream(['%P', 'DF-1.7\n', 'payload-body']), {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    }),
    base,
  );
  assert.ok(pdfRes);
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  assert.equal(await pdfRes.text(), '%PDF-1.7\npayload-body');

  // Non-PDF served as application/octet-stream returns null and cancels the upstream reader.
  let cancelled = false;
  const htmlStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('<html>not a pdf</html>'));
    },
    cancel() {
      cancelled = true;
    },
  });
  const htmlRes = await cvFileResponse(
    new Request('https://moatazz.site/cv'),
    target,
    async () => new Response(htmlStream, {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    }),
    base,
  );
  assert.equal(htmlRes, null);
  assert.equal(cancelled, true);

  // Range starting at byte 0 is also sniffed.
  const rangedHtml = await cvFileResponse(
    new Request('https://moatazz.site/cv', { headers: { range: 'bytes=0-15' } }),
    target,
    async () => new Response('<html>bad</html>', {
      status: 206,
      headers: { 'content-type': 'application/octet-stream', 'content-range': 'bytes 0-15/100' },
    }),
    base,
  );
  assert.equal(rangedHtml, null);
});
