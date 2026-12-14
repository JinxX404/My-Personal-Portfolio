import test from 'node:test';
import assert from 'node:assert/strict';
import { isSvgFile, sanitizeSvgText } from './svgSanitize.mjs';

test('#142 isSvgFile detects by MIME type or extension', () => {
  assert.equal(isSvgFile({ type: 'image/svg+xml', name: 'logo' }), true);
  assert.equal(isSvgFile({ type: '', name: 'logo.SVG' }), true);
  assert.equal(isSvgFile({ type: 'image/png', name: 'logo.png' }), false);
  assert.equal(isSvgFile({ type: 'image/png', name: 'logo.svg.png' }), false);
  assert.equal(isSvgFile(null), false);
});

test('#142 benign logo SVG survives with gradients, text and fragments', () => {
  const clean = sanitizeSvgText(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs>' +
      '<rect width="10" height="10" fill="url(#g)"/>' +
      '<text x="1" y="9" font-size="4">A &amp; B</text>' +
      '<use href="#g"/></svg>',
  );
  assert.match(clean, /<linearGradient id="g">/);
  assert.match(clean, /fill="url\(#g\)"/);
  assert.match(clean, /A &amp; B/);
  assert.match(clean, /<use href="#g"\/>/);
});

test('#142 script, handlers and javascript: hrefs are removed', () => {
  const clean = sanitizeSvgText(
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">' +
      '<script>alert(2)</script>' +
      '<circle r="5" onclick="alert(3)"/>' +
      '<a href="javascript:alert(4)"><rect width="5" height="5"/></a>' +
      '<use href=" &#106;avascript:alert(5)"/>' +
      '<animate onbegin="alert(6)" attributeName="x"/>' +
      '<set attributeName="href" to="javascript:alert(7)"/></svg>',
  );
  assert.doesNotMatch(clean, /script|onload|onclick|onbegin|javascript:|animate|<set/i);
  assert.match(clean, /<circle r="5"\/>/);
  assert.match(clean, /<rect width="5" height="5"\/>/); // <a> unwrapped
});

test('#142 foreignObject / iframe / external references are removed', () => {
  const clean = sanitizeSvgText(
    '<svg xmlns="http://www.w3.org/2000/svg">' +
      '<foreignObject><body xmlns="http://www.w3.org/1999/xhtml">' +
      '<img src="x" onerror="alert(1)"/></body></foreignObject>' +
      '<image href="https://evil.example/track.png" width="10" height="10"/>' +
      '<image href="data:image/png;base64,iVBORw0KGgo=" width="10" height="10"/>' +
      '<use xlink:href="https://evil.example/x.svg#y"/>' +
      '<rect width="5" height="5" fill="url(https://evil.example/p)"/></svg>',
  );
  assert.doesNotMatch(clean, /foreignObject|onerror|evil\.example/i);
  assert.match(clean, /data:image\/png;base64/);
});

test('#142 DOCTYPE entities, PIs and comments cannot smuggle markup', () => {
  const clean = sanitizeSvgText(
    '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>' +
      '<!-- <script>alert(1)</script> -->' +
      '<svg xmlns="http://www.w3.org/2000/svg"><title>&xxe;</title>' +
      '<rect width="5" height="5"/></svg><script>alert(2)</script>',
  );
  assert.doesNotMatch(clean, /DOCTYPE|ENTITY|script|passwd/i);
  assert.match(clean, /<rect width="5" height="5"\/>/);
});

test('#142 style: plain CSS kept, @import / url() exfil dropped', () => {
  const ok = sanitizeSvgText(
    '<svg xmlns="http://www.w3.org/2000/svg"><style>.a{fill:#f00}</style>' +
      '<rect class="a" width="5" height="5"/></svg>',
  );
  assert.match(ok, /\.a\{fill:#f00\}/);
  const bad = sanitizeSvgText(
    '<svg xmlns="http://www.w3.org/2000/svg">' +
      '<style>@import "https://evil.example/x.css";</style>' +
      '<rect width="5" height="5" style="fill:url(https://evil.example/p)"/>' +
      '<circle r="2" style="fill:#0f0"/></svg>',
  );
  assert.doesNotMatch(bad, /@import|evil\.example/i);
  assert.match(bad, /style="fill:#0f0"/);
});

test('#142 non-SVG and empty input are refused, not passed through', () => {
  assert.equal(sanitizeSvgText('<html><script>alert(1)</script></html>'), '');
  assert.equal(sanitizeSvgText('not xml at all'), '');
  assert.equal(sanitizeSvgText(''), '');
  assert.equal(sanitizeSvgText(null), '');
});

test('#142 attribute values are re-escaped (no quote breakout)', () => {
  const clean = sanitizeSvgText(
    `<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5" ` +
      `fill='red" onload="alert(1)'/></svg>`,
  );
  assert.doesNotMatch(clean, /onload="/);
  assert.match(clean, /fill="red&quot; onload=&quot;alert\(1\)"/);
});
