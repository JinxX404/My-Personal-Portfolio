import test from 'node:test';
import assert from 'node:assert/strict';
import { browserFromUserAgent as clientBrowser, deviceInfo } from './collector.js';
import { browserFromUserAgent as serverBrowser, deviceFromUserAgent } from '../../netlify/functions/track.mjs';
import { projectPathLabel, scrubProjectIds } from './analyticsAggregate.mjs';

// Real-world UA shapes (trimmed). Order matters: in-app webviews and
// Chromium variants embed Chrome/Safari tokens and must win.
const CASES = [
  ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36', 'Samsung Internet'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1', 'Safari'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/124.0 Mobile/15E148 Safari/605.1.15', 'Firefox'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 EdgA/124.0.0.0', 'Edge'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/124.0.0.0 Mobile/15E148 Safari/605.1.15', 'Edge'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0', 'Edge'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 OPR/110.0.0.0', 'Opera'],
  ['Opera/9.80 (Android; Opera Mini/82.0.2254/191.253; U; en) Presto/2.12.423 Version/12.16', 'Opera Mini'],
  ['Mozilla/5.0 (Linux; Android 13; 2211133G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36 XiaoMi/MiuiBrowser/17.0.0', 'Mi Browser'],
  ['Mozilla/5.0 (Linux; Android 12; ELS-NX9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/99.0.4844.88 HuaweiBrowser/14.0.0.302 Mobile Safari/537.36', 'Huawei Browser'],
  ['Mozilla/5.0 (Linux; U; Android 13; en-US) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 UCBrowser/15.0.0.0 Mobile Safari/537.36', 'UC Browser'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Vivaldi/6.7.3329.35', 'Vivaldi'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Arc/1.40.0', 'Arc'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 YaBrowser/24.4.0.0 Safari/537.36', 'Yandex'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 Ddg/5', 'DuckDuckGo'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 DuckDuckGo/7', 'DuckDuckGo'],
  ['Mozilla/5.0 (Windows NT 10.0; rv:115.0) Gecko/20100101 Firefox/115.0 TorBrowser/13.0', 'Tor'],
  ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chromium/124.0.0.0 Safari/537.36', 'Chromium'],
  ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/460.0.0.0;]', 'Facebook (in-app)'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 324.0.0.0', 'Instagram (in-app)'],
  ['Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.0.0', 'WhatsApp (in-app)'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 Telegram-Android/10.0', 'Telegram (in-app)'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_34.0.0 BytedanceWebview/d8a21c6', 'TikTok (in-app)'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 LinkedInApp/9.1.0', 'LinkedIn (in-app)'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.0', 'X (in-app)'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36', 'Chrome'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:124.0) Gecko/20100101 Firefox/124.0', 'Firefox'],
  ['SomeUnknownAgent/1.0', 'Other'],
  ['', 'Other'],
];

test('browser detection: all named browsers, client and server mirror', () => {
  for (const [ua, expected] of CASES) {
    assert.equal(clientBrowser(ua), expected, ua);
    assert.equal(serverBrowser(ua), expected, `server mirror: ${ua}`);
    assert.equal(deviceFromUserAgent(ua).browser, expected, `deviceFromUserAgent: ${ua}`);
  }
});

test('browser detection: Brave via client hint, Chrome UA fallback', () => {
  const chromeUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
  assert.equal(deviceInfo(chromeUa, 1920, { brave: true }).browser, 'Brave');
  assert.equal(deviceInfo(chromeUa, 1920).browser, 'Chrome');
  assert.equal(deviceInfo(chromeUa, 1920, { brave: false }).browser, 'Chrome');
});

test('project labels never expose a UUID anywhere', () => {
  const id = 'f2827b86-4d58-4c8b-9a39-6991d11dc167';
  const titles = new Map([[id, 'Mostashar']]);
  const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  for (const path of [
    `/projects/${id}`, `/ar/projects/${id}`, `/projects/${id}?utm_source=x`,
    `/projects/${id}#gallery`, '/projects/99999999-9999-4999-8999-999999999999',
  ]) {
    const { label, sub } = projectPathLabel(path, titles);
    assert.doesNotMatch(label, uuidRe, path);
    assert.equal(sub, '', `no sub text for ${path}`);
  }
  assert.equal(projectPathLabel(`/projects/${id}`, titles).label, 'Project: Mostashar');
  assert.equal(projectPathLabel(`/ar/projects/${id}`, titles).label, 'Project: Mostashar (AR)');
  assert.equal(projectPathLabel('/projects/99999999-9999-4999-8999-999999999999', titles).label, 'Project');
  assert.equal(projectPathLabel(`/projects/${id}`, new Map()).label, 'Project', 'titles not loaded yet');
  // Free text surfaces: clicked elements, hrefs, referrers, recent feed.
  const scrubbed = [
    scrubProjectIds(`Mostashar → https://moatazz.site/projects/${id}`, titles),
    scrubProjectIds(`/projects/${id}`, titles),
    scrubProjectIds(`repo · ${id}`, titles),
    scrubProjectIds('demo · 99999999-9999-4999-8999-999999999999', titles),
    scrubProjectIds(`https://moatazz.site/ar/projects/${id}?x=1`, titles),
  ];
  for (const text of scrubbed) assert.doesNotMatch(text, uuidRe, text);
  assert.match(scrubbed[0], /Project: Mostashar/);
  assert.match(scrubbed[4], /Project: Mostashar \(AR\)/);
});
