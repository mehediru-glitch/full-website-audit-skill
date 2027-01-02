const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122',
  laquo: '\u00ab',
  raquo: '\u00bb',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
  middot: '\u00b7',
  bull: '\u2022',
  times: '\u00d7',
  euro: '\u20ac',
  pound: '\u00a3',
  yen: '\u00a5',
};

export function decodeEntities(input) {
  if (!input || !input.includes('&')) return input || '';
  return input.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, body) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      try {
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
      } catch {
        return match;
      }
      return match;
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named !== undefined ? named : match;
  });
}

function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

const RAW_TEXT_TAGS = new Set(['script', 'style', 'title', 'textarea']);

export function detectCharset(buffer, contentType) {
  const fromHeader = /charset\s*=\s*["']?([a-zA-Z0-9_\-]+)/i.exec(String(contentType || ''));
  if (fromHeader) return fromHeader[1].toLowerCase();
  if (buffer && buffer.length) {
    const head = buffer.subarray(0, 2048).toString('latin1');
    const fromMeta = /<meta[^>]+charset\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i.exec(head);
    if (fromMeta) return fromMeta[1].toLowerCase();
  }
  return 'utf-8';
}

export function decodeHtmlBuffer(buffer, contentType) {
  const charset = detectCharset(buffer, contentType);
  try {
    const decoder = new TextDecoder(charset, { fatal: false });
    return { text: decoder.decode(buffer), charset: (decoder.encoding || charset).toLowerCase() };
  } catch {
    return { text: Buffer.from(buffer).toString('utf8'), charset: 'utf-8' };
  }
}

export function parseHtml(html) {
  const out = {
    title: null,
    description: null,
    canonical: null,
    metaRobots: null,
    lang: null,
    baseHref: null,
    headings: { h1: [], h2: [], h3: [], h4: [], h5: [], h6: [] },
    hreflang: [],
    anchors: [],
    imagesTotal: 0,
    imagesWithoutAlt: [],
    jsonLdErrors: [],
    jsonLdCount: 0,
    openGraph: {},
  };
  if (typeof html !== 'string' || html.length === 0) return out;

  const n = html.length;
  let i = 0;
  let headingTag = null;
  let headingBuf = '';
  let templateDepth = 0;

  const appendText = (text) => {
    if (headingTag && templateDepth === 0) headingBuf += text;
  };

  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      appendText(decodeEntities(html.slice(i)));
      break;
    }
    if (lt > i) appendText(decodeEntities(html.slice(i, lt)));

    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (html.startsWith('<![CDATA[', lt)) {
      const end = html.indexOf(']]>', lt + 9);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const end = html.indexOf('>', lt + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }

    if (html[lt + 1] === '/') {
      let j = lt + 2;
      while (j < n && /\s/.test(html[j])) j++;
      let closeName = '';
      while (j < n && /[a-zA-Z0-9:-]/.test(html[j])) {
        closeName += html[j];
        j++;
      }
      closeName = closeName.toLowerCase();
      if (closeName === 'template' && templateDepth > 0) {
        templateDepth--;
      } else if (headingTag && templateDepth === 0 && closeName === headingTag) {
        out.headings[headingTag].push(cleanText(headingBuf));
        headingTag = null;
        headingBuf = '';
      }
      const gt = html.indexOf('>', lt + 2);
      i = gt === -1 ? n : gt + 1;
      continue;
    }

    if (!/[a-zA-Z]/.test(html[lt + 1] || '')) {
      appendText('<');
      i = lt + 1;
      continue;
    }

    let j = lt + 1;
    let name = '';
    while (j < n && /[a-zA-Z0-9:-]/.test(html[j])) {
      name += html[j];
      j++;
    }
    name = name.toLowerCase();

    const attrs = {};
    let closed = false;
    let selfClose = false;
    while (j < n) {
      while (j < n && /\s/.test(html[j])) j++;
      if (j >= n) break;
      if (html[j] === '>') {
        closed = true;
        j++;
        break;
      }
      if (html[j] === '/') {
        if (html[j + 1] === '>') {
          selfClose = true;
          closed = true;
          j += 2;
          break;
        }
        j++;
        continue;
      }
      if (html[j] === '<') break;
      let attrName = '';
      while (j < n && !/[\s=/>]/.test(html[j])) {
        attrName += html[j];
        j++;
      }
      if (!attrName) {
        j++;
        continue;
      }
      attrName = attrName.toLowerCase();
      while (j < n && /\s/.test(html[j])) j++;
      let attrValue = '';
      if (html[j] === '=') {
        j++;
        while (j < n && /\s/.test(html[j])) j++;
        if (html[j] === '"' || html[j] === "'") {
          const quote = html[j];
          j++;
          const start = j;
          while (j < n && html[j] !== quote) j++;
          attrValue = html.slice(start, j);
          if (j < n) j++;
        } else {
          const start = j;
          while (j < n && !/[\s>]/.test(html[j])) j++;
          attrValue = html.slice(start, j);
        }
      }
      attrs[attrName] = decodeEntities(attrValue);
    }
    i = j;
    if (!closed && !selfClose && j >= n) break;

    if (RAW_TEXT_TAGS.has(name)) {
      const closeRe = new RegExp('</\\s*' + name + '\\b', 'i');
      const rest = html.slice(i);
      const m = closeRe.exec(rest);
      const raw = m ? rest.slice(0, m.index) : rest;
      if (m) {
        const closeTagStart = i + m.index;
        const gt = html.indexOf('>', closeTagStart);
        i = gt === -1 ? n : gt + 1;
      } else {
        i = n;
      }
      if (name === 'title') {
        if (out.title === null) out.title = cleanText(decodeEntities(raw));
      } else if (name === 'script') {
        const type = (attrs.type || '').toLowerCase();
        if (type.includes('ld+json')) {
          out.jsonLdCount++;
          const index = out.jsonLdCount - 1;
          try {
            JSON.parse(raw.trim());
          } catch (err) {
            out.jsonLdErrors.push({ index, error: String(err.message || err).split('\n')[0].slice(0, 140) });
          }
        }
      }
      continue;
    }

    if (name === 'template' && !selfClose) {
      templateDepth++;
      continue;
    }
    if (templateDepth > 0) continue;

    if (name === 'base') {
      if (attrs.href !== undefined && out.baseHref === null) out.baseHref = attrs.href.trim() || null;
    } else if (name === 'html' && attrs.lang !== undefined) {
      out.lang = attrs.lang.trim() || null;
    } else if (name === 'meta') {
      const key = (attrs.name || attrs.property || '').toLowerCase();
      const content = attrs.content !== undefined ? attrs.content : '';
      if (key === 'description' && out.description === null) out.description = content;
      else if (key === 'robots') out.metaRobots = content;
      else if (key.startsWith('og:')) out.openGraph[key] = content;
    } else if (name === 'link') {
      const rel = (attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
      if (rel.includes('canonical') && attrs.href && out.canonical === null) out.canonical = attrs.href;
      if (rel.includes('alternate') && attrs.hreflang && attrs.href) {
        out.hreflang.push({ lang: attrs.hreflang, href: attrs.href });
      }
    } else if (/^h[1-6]$/.test(name)) {
      headingTag = name;
      headingBuf = '';
    } else if (name === 'a') {
      if (attrs.href !== undefined) out.anchors.push(attrs.href);
    } else if (name === 'img') {
      out.imagesTotal++;
      if (!('alt' in attrs)) out.imagesWithoutAlt.push(attrs.src || '');
    }
  }

  return out;
}
