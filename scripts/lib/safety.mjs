import path from 'node:path';
import { createHash } from 'node:crypto';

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

// Broad action-word list: blocking too much is safer than requesting a destructive URL.
// Tokens are split on path/query punctuation (so delete-user, sign_out, delete.php are covered).
const UNSAFE_COMPACT = /(?:logout|signout|delete|remove|destroy|cancel|unsubscribe|checkout|pay|payment|purchase|refund|approve|reset|install|addtocart|removefromcart|removetocart|cartadd|cartremove|cartbuy)/i;

function decodeForSafety(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function unsafeUrlReason(urlString) {
  let u;
  try {
    u = new URL(urlString);
  } catch {
    return null;
  }
  const decodedPath = decodeForSafety(u.pathname);
  const decodedQuery = decodeForSafety(u.search);
  const tokens = `${decodedPath} ${decodedQuery}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (UNSAFE_COMPACT.test(tokens.join(''))) return 'unsafe-url';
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
  const maskedSecrets = [];
  const masked = rest
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      const rawKey = eq === -1 ? pair : pair.slice(0, eq);
      const rawValue = eq === -1 ? '' : pair.slice(eq + 1);
      let key = rawKey;
      try {
        key = decodeURIComponent(rawKey);
      } catch {
        /* keep raw */
      }
      if (SENSITIVE_QUERY_KEY.test(key)) {
        maskedSecrets.push(rawValue);
        return `${rawKey}=***`;
      }
      return pair;
    })
    .join('&');
  if (maskedSecrets.length === 0) return urlString;
  // Stable short ID for the masked URL so /post?code=aa and /post?code=bb do not collapse to one page.
  // Only a non-reversible digest of the sensitive value(s) is emitted; the value itself is never stored.
  const id = createHash('sha256').update(maskedSecrets.join('\u0000')).digest('hex').slice(0, 8).toUpperCase();
  return `${before}?${masked}${masked ? '&' : ''}_mid=${id}${hash}`;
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
