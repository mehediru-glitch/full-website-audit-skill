import path from 'node:path';

export const PUBLIC_ROOT_SEGMENTS = ['public_html', 'www', 'htdocs', 'public'];

const PUBLIC_SET = new Set(PUBLIC_ROOT_SEGMENTS);

export function hasPublicRootSegment(target) {
  const parts = String(target)
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  return parts.some((seg) => PUBLIC_SET.has(seg));
}

export function assertSafeOutputDir(dir, allowPublicOut) {
  const resolved = path.resolve(dir);
  if (!allowPublicOut && hasPublicRootSegment(resolved)) {
    throw new Error(
      `Refusing to write inside a public web root (${PUBLIC_ROOT_SEGMENTS.join(', ')}): ${resolved}. ` +
        'Pick a folder outside the web root, or pass --allow-public-out only with explicit owner agreement.'
    );
  }
}

const UNSAFE_PATH = [
  /(?:^|\/)(?:logout|log-out|signout|sign-out|delete)(?:\/|$)/i,
  /unsubscribe/i,
  /add-?to-?cart|addtocart/i,
  /(?:^|\/)(?:cart|basket)\/(?:add|buy)/i,
  /(?:^|\/)(?:checkout|pay|payment|purchase)(?:\/|$)/i,
];

const UNSAFE_QUERY = [
  /[?&](?:action|do|op|a)=(?:delete|remove|logout|unsubscribe|pay|checkout|add)(?:&|$)/i,
  /[?&](?:delete|logout|unsubscribe)(?:=|&|$)/i,
];

export function unsafeUrlReason(urlString) {
  let u;
  try {
    u = new URL(urlString);
  } catch {
    return null;
  }
  const pathAndQuery = u.pathname + u.search;
  for (const re of UNSAFE_PATH) if (re.test(u.pathname)) return 'unsafe-url';
  for (const re of UNSAFE_QUERY) if (re.test(pathAndQuery)) return 'unsafe-url';
  return null;
}

const SENSITIVE_QUERY_KEY =
  /^(?:token|access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|apikey|key|password|passwd|pwd|secret|email|e-?mail|mail|phone|tel|telephone|mobile|session|sessionid|session_id|sid|auth|authorization|jwt|code|user|user[_-]?id|userid|uid|account[_-]?id|account|customer[_-]?id|member[_-]?id|conversation[_-]?id|chat[_-]?id|device[_-]?id)$/i;

export function maskUrl(urlString) {
  if (typeof urlString !== 'string') return urlString;
  const q = urlString.indexOf('?');
  if (q === -1) return urlString;
  const before = urlString.slice(0, q);
  let rest = urlString.slice(q + 1);
  let hash = '';
  const hashIdx = rest.indexOf('#');
  if (hashIdx !== -1) {
    hash = rest.slice(hashIdx);
    rest = rest.slice(0, hashIdx);
  }
  let changed = false;
  const masked = rest
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      const rawKey = eq === -1 ? pair : pair.slice(0, eq);
      let key = rawKey;
      try {
        key = decodeURIComponent(rawKey);
      } catch {
        /* keep raw */
      }
      if (SENSITIVE_QUERY_KEY.test(key)) {
        changed = true;
        return `${rawKey}=***`;
      }
      return pair;
    })
    .join('&');
  return changed ? `${before}?${masked}${hash}` : urlString;
}

const DROPPED_HEADERS = new Set([
  'set-cookie',
  'set-cookie2',
  'cookie',
  'authorization',
  'proxy-authorization',
]);

export function sanitizeHeaders(headers) {
  const out = {};
  const entries =
    headers && typeof headers.entries === 'function' ? [...headers.entries()] : Object.entries(headers || {});
  for (let [key, value] of entries) {
    key = String(key).toLowerCase();
    if (DROPPED_HEADERS.has(key)) continue;
    const text = Array.isArray(value) ? value.join('; ') : String(value);
    out[key] = key === 'location' || key === 'content-location' ? maskUrl(text) : text;
  }
  return out;
}
