// svgSanitize.mjs -- neutralize script-bearing SVG before upload (#142).
//
// Why: the public project-images bucket allows image/svg+xml (migration
// 002) and uploads are admin-only (is_admin(), AAL2 since 017), so the
// realistic threat is not an anonymous attacker -- it is the owner
// uploading an untrusted SVG (a client logo, an icon pack file) whose
// <script>/onload/javascript: href then executes on the Supabase storage
// origin when someone navigates to the file directly or embeds it as a
// document. Rendered through <img> it cannot script, but the public URL
// is a document URL too.
//
// Approach: rebuild-from-allowlist. The input is tokenized and a new
// document is emitted containing only allowlisted elements/attributes,
// with every value re-escaped. Anything not understood -- script,
// foreignObject, event handlers, external references, DOCTYPE/ENTITY,
// processing instructions, comments, CDATA outside text -- is dropped,
// so parser differentials fail closed instead of passing markup through.
// Pure string code (no DOMParser) so it is unit-testable in node and
// behaves identically in the admin browser.
//
// Limits, honestly: this runs in the admin upload path
// (services/storageService.js). It is defense against untrusted file
// content, not a boundary against the admin, who could still upload a
// raw SVG directly through the Storage API with their own token. A hard
// guarantee would need the bucket MIME removed or a server-side upload
// proxy; see README "Supabase hygiene".

const ALLOWED_ELEMENTS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc',
  'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textPath',
  'linearGradient', 'radialGradient', 'stop',
  'clipPath', 'mask', 'pattern', 'marker', 'image', 'style',
  'filter', 'feBlend', 'feColorMatrix', 'feComponentTransfer',
  'feComposite', 'feConvolveMatrix', 'feDiffuseLighting',
  'feDisplacementMap', 'feDistantLight', 'feDropShadow', 'feFlood',
  'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur',
  'feImage', 'feMerge', 'feMergeNode', 'feMorphology', 'feOffset',
  'fePointLight', 'feSpecularLighting', 'feSpotLight', 'feTile',
  'feTurbulence',
]);

// Elements whose whole subtree is dropped (not just unwrapped), because
// their children are active/foreign content rather than drawing.
const DROP_SUBTREE = new Set([
  'script', 'foreignobject', 'iframe', 'object', 'embed', 'form',
  'input', 'button', 'select', 'textarea', 'link', 'meta', 'base',
  'audio', 'video', 'canvas', 'math', 'annotation-xml', 'handler',
  'listener', 'animate', 'animatetransform', 'animatemotion', 'set',
  'mpath',
  // note: <a> is unwrapped, not dropped -- its drawing children survive,
  // its href does not.
]);

const ALLOWED_ATTRIBUTES = new Set([
  'id', 'class', 'transform', 'opacity', 'visibility', 'display',
  'color', 'fill', 'fill-opacity', 'fill-rule', 'clip-rule', 'clip-path',
  'mask', 'filter', 'flood-color', 'flood-opacity', 'lighting-color',
  'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset',
  'stroke-opacity', 'color-interpolation', 'color-interpolation-filters',
  'shape-rendering', 'text-rendering', 'image-rendering',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'viewBox', 'preserveAspectRatio', 'version',
  'xmlns', 'xmlns:xlink', 'd', 'points', 'pathLength',
  'gradientUnits', 'gradientTransform', 'spreadMethod',
  'offset', 'stop-color', 'stop-opacity',
  'patternUnits', 'patternContentUnits', 'patternTransform',
  'clipPathUnits', 'maskUnits', 'maskContentUnits', 'mask-type',
  'markerWidth', 'markerHeight', 'markerUnits', 'refX', 'refY', 'orient',
  'text-anchor', 'dominant-baseline', 'alignment-baseline',
  'font-family', 'font-size', 'font-weight', 'font-style',
  'letter-spacing', 'word-spacing', 'text-decoration', 'direction',
  'unicode-bidi', 'writing-mode', 'startOffset', 'method', 'spacing',
  'side', 'lengthAdjust', 'textLength', 'rotate', 'dx', 'dy',
  'href', 'xlink:href', 'style',
  // filter primitive attributes
  'in', 'in2', 'result', 'mode', 'type', 'values', 'operator', 'k1',
  'k2', 'k3', 'k4', 'order', 'kernelMatrix', 'kernelUnitLength',
  'preserveAlpha', 'surfaceScale', 'diffuseConstant', 'specularConstant',
  'specularExponent', 'scale', 'xChannelSelector', 'yChannelSelector',
  'stdDeviation', 'baseFrequency', 'numOctaves', 'seed', 'stitchTiles',
  'edgeMode', 'azimuth', 'elevation', 'pointsAtX', 'pointsAtY',
  'pointsAtZ', 'limitingConeAngle', 'tableValues', 'slope', 'intercept',
  'amplitude', 'exponent',
]);

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  Tab: '\t', NewLine: '\n', colon: ':',
};

const decodeEntities = (value) =>
  value.replace(/&(#x?[0-9a-fA-F]+|[A-Za-z]+);?/g, (match, body) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    }
    if (body.startsWith('#')) {
      const code = parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    }
    return Object.hasOwn(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : '';
  });

const escapeText = (value) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const escapeAttr = (value) =>
  escapeText(value).replace(/"/g, '&quot;');

/** Lowercase MIME type without parameters (e.g. "image/svg+xml;charset=utf-8" -> "image/svg+xml"). */
export const normalizeMime = (type) =>
  typeof type === 'string' ? type.split(';')[0].trim().toLowerCase() : '';

// Decode CSS backslash escapes and strip CSS comments (including unclosed ones)
// across two passes so decoded escapes that form /* ... */ are neutralized too.
const normalizeCssForCheck = (value) => {
  let out = String(value || '');
  for (let pass = 0; pass < 2; pass += 1) {
    out = out
      .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '')
      .replace(/\\(?:\r\n|[\n\r\f])/g, '')
      .replace(/\\([0-9a-fA-F]{1,6})(?:\r\n|[\t\n\f\r ])?/g, (_, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : '\uFFFD';
      })
      .replace(/\\([\s\S])/g, '$1');
  }
  return out;
};

// url(...) references are only ever same-document fragments: url(#id).
const hasOnlyFragmentUrls = (value) => {
  const normalized = normalizeCssForCheck(value);
  const allOpen = normalized.match(/url\s*\(/gi) || [];
  const urls = normalized.match(/url\s*\(([^)]*)\)/gi) || [];
  if (urls.length !== allOpen.length) return false;
  return urls.every((u) => /^url\(\s*(['"]?)#[A-Za-z_][\w:.-]*\1\s*\)$/i.test(u));
};

// href / xlink:href: same-document fragment, or an embedded raster image
// for <image>. Never javascript:, data:text/html, http(s):, //, etc. --
// external references are tracking/exfil surface in a document context.
const isSafeHref = (value) => {
  const compact = value.replace(/[\s\u0000-\u0020]+/g, '');
  if (/^#[A-Za-z_][\w:.-]*$/.test(compact)) return true;
  return /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(compact);
};

// <style> text and style attributes: plain declarations only. No
// @import/@font-face (external fetch), no url() except fragments, no
// expression()/javascript:/behavior/-moz-binding.
const isSafeStyle = (value) => {
  const normalized = normalizeCssForCheck(value);
  if (/@(import|font-face|charset|namespace)/i.test(normalized)) return false;
  if (/expression\s*\(|javascript\s*:|vbscript\s*:|behavior\s*:|-moz-binding/i.test(normalized)) {
    return false;
  }
  if (/<|&lt;/i.test(normalized)) return false;
  return hasOnlyFragmentUrls(normalized);
};

const sanitizeAttributes = (rawAttrs) => {
  const out = [];
  const seen = new Set();
  const attrRe = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`/]+)))?/g;
  let m;
  while ((m = attrRe.exec(rawAttrs)) !== null) {
    const name = m[1];
    const lower = name.toLowerCase();
    if (seen.has(lower)) continue; // duplicate attributes: first wins
    seen.add(lower);
    if (lower.startsWith('on')) continue; // event handlers
    if (!ALLOWED_ATTRIBUTES.has(name)) continue;
    const value = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
    if (lower === 'href' || lower === 'xlink:href') {
      if (!isSafeHref(value)) continue;
    } else if (lower === 'style') {
      if (!isSafeStyle(value)) continue;
    } else if (/url\s*\(/i.test(normalizeCssForCheck(value)) && !hasOnlyFragmentUrls(value)) {
      continue;
    }
    out.push(`${name}="${escapeAttr(value)}"`);
  }
  return out.length ? ` ${out.join(' ')}` : '';
};

/** True when a File/Blob looks like SVG by MIME type or extension. */
export const isSvgFile = (file) => {
  if (!file) return false;
  if (normalizeMime(file.type) === 'image/svg+xml') {
    return true;
  }
  return typeof file.name === 'string' && /\.svg$/i.test(file.name.trim());
};

const findSvgRoot = (input) => {
  const re =
    /<!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|<!DOCTYPE[^>]*(\[[\s\S]*?\])?\s*>|<svg(?=[\s/>])/gi;
  let m;
  while ((m = re.exec(input)) !== null) {
    if (m[0].slice(0, 4).toLowerCase() === '<svg') {
      return m.index;
    }
  }
  return -1;
};

/**
 * Return a sanitized SVG document string, or '' when the input is not a
 * recognizable SVG (no <svg> root survives). Callers must refuse to
 * upload on '' rather than fall back to the raw file.
 */
export const sanitizeSvgText = (input) => {
  if (typeof input !== 'string') return '';
  // Start at the root <svg>: anything before it (XML prolog, DOCTYPE,
  // comments, stray markup) is skipped and discarded, and parsing stops
  // when the root closes, so the output is one well-formed document.
  const rootAt = findSvgRoot(input);
  if (rootAt === -1) return '';
  const source = input.slice(rootAt);

  let out = '';
  // Stack of open elements: { name, emit } -- emit=false inside a dropped
  // subtree or a non-allowlisted wrapper (children still processed for
  // wrappers, suppressed for dropped subtrees).
  const stack = [];
  const suppressed = () => stack.some((el) => el.drop);

  const tokenRe =
    /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*(\[[\s\S]*?\])?\s*>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`/]+))?)*)\s*(\/?)>|([^<]+)|</g;

  let m;
  while ((m = tokenRe.exec(source)) !== null) {
    const [token, cdata, , closing, rawName, rawAttrs, selfClosing, text] = m;

    if (text !== undefined) {
      if (!suppressed()) out += escapeText(decodeEntities(text));
      continue;
    }
    if (cdata !== undefined) {
      // CDATA only as inert text (e.g. inside <style>/<title>); it is
      // re-escaped, never passed through as markup.
      if (!suppressed()) {
        const parent = stack[stack.length - 1]?.name;
        if (parent === 'style') {
          if (isSafeStyle(cdata)) out += escapeText(cdata);
        } else {
          out += escapeText(cdata);
        }
      }
      continue;
    }
    if (rawName === undefined) continue; // comment / DOCTYPE / PI / stray '<'

    const name = rawName;
    const lower = name.toLowerCase();

    if (closing) {
      // Pop to the matching open element, closing anything left open
      // inside it; unmatched closers are ignored.
      const idx = stack.map((el) => el.lower).lastIndexOf(lower);
      if (idx === -1) continue;
      while (stack.length > idx) {
        const el = stack.pop();
        if (el.emit) out += `</${el.name}>`;
      }
      if (stack.length === 0) break; // root closed; ignore trailing junk
      continue;
    }

    const parent = stack[stack.length - 1];
    const inStyle = parent?.name === 'style';
    const drop = suppressed() || DROP_SUBTREE.has(lower) || inStyle;
    const emit = !drop && ALLOWED_ELEMENTS.has(name);

    if (emit) {
      let attrs = sanitizeAttributes(rawAttrs || '');
      if (name === 'svg' && stack.length === 0 && !/xmlns=/.test(attrs)) {
        attrs += ' xmlns="http://www.w3.org/2000/svg"';
      }
      out += `<${name}${attrs}${selfClosing ? '/>' : '>'}`;
    }
    if (!selfClosing) {
      stack.push({ name, lower, emit, drop });
    } else if (stack.length === 0) {
      break;
    }
  }

  while (stack.length) {
    const el = stack.pop();
    if (el.emit) out += `</${el.name}>`;
  }

  // A <style> element whose text failed isSafeStyle keeps its (escaped,
  // inert) text only when it came via CDATA screening above; plain-text
  // style content is screened here by dropping unsafe style blocks.
  out = out.replace(/<style([^>]*)>([\s\S]*?)<\/style>/g, (whole, attrs, body) =>
    isSafeStyle(decodeEntities(body)) ? whole : '',
  );

  return /<svg[\s>]/.test(out) ? out : '';
};

/**
 * Sanitize an SVG File/Blob for upload. Returns a Blob of
 * image/svg+xml, or null when the content is not a usable SVG.
 */
export const sanitizeSvgBlob = async (file) => {
  const text = await file.text();
  const clean = sanitizeSvgText(text);
  if (!clean) return null;
  return new Blob([clean], { type: 'image/svg+xml' });
};
