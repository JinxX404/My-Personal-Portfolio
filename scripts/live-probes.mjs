// Live HTTP/edge probes for issue #222. Read-only; prints JSON only.
const BASE = process.env.PROBE_BASE || 'https://moatazz.site';
async function probe(name, path, init = {}) {
  const res = await fetch(BASE + path, { redirect: 'manual', ...init });
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString('utf8');
  let jsonKeys = null;
  try { const j = JSON.parse(text); jsonKeys = Array.isArray(j) ? j.length : Object.keys(j).length; } catch {}
  return { name, status: res.status, location: res.headers.get('location'),
    content_type: res.headers.get('content-type'),
    cache_control: res.headers.get('cache-control'),
    x_robots_tag: res.headers.get('x-robots-tag'),
    content_security_policy: res.headers.get('content-security-policy'),
    x_content_type_options: res.headers.get('x-content-type-options'),
    referrer_policy: res.headers.get('referrer-policy'),
    strict_transport_security: res.headers.get('strict-transport-security'),
    content_range: res.headers.get('content-range'),
    bytes: buf.length, json_top_level_count: jsonKeys,
    is_urlset: text.includes('<urlset'), is_html: /<html/i.test(text),
    head: text.slice(0, 120).replace(/\s+/g, ' ') };
}
const out = [];
out.push(await probe('missing_asset', '/assets/missing.html'));
out.push(await probe('open_redirect_post', '///example.org/test', { method: 'POST' }));
out.push(await probe('cv_range', '/cv', { headers: { Range: 'bytes=0-63' } }));
out.push(await probe('image_variants', '/image-variants.json'));
out.push(await probe('screenshot_slices', '/screenshot-slices.json'));
out.push(await probe('home', '/'));
out.push(await probe('ar_home', '/ar/'));
out.push(await probe('sitemap', '/sitemap.xml'));
out.push(await probe('llms', '/llms.txt'));
console.log(JSON.stringify({ base: BASE, at: new Date().toISOString(), probes: out }, null, 2));
