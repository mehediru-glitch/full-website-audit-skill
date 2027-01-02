import zlib from 'node:zlib';
import { decodeEntities } from './html.mjs';
import { DEFAULTS } from './constants.mjs';
import { maskUrl } from './safety.mjs';

export function parseSitemapXml(xml) {
  const text = String(xml || '');
  if (!/<(urlset|sitemapindex)\b/i.test(text)) return { type: 'unknown', urls: [], sitemaps: [] };
  const type = /<sitemapindex\b/i.test(text) ? 'sitemapindex' : 'urlset';
  const locs = [];
  const re = /<loc>\s*([\s\S]*?)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const value = decodeEntities(m[1].trim()).replace(/\s+/g, '');
    if (value) locs.push(value);
  }
  if (type === 'sitemapindex') return { type, urls: [], sitemaps: locs };
  return { type, urls: locs, sitemaps: [] };
}

function maybeGunzip(buffer, url) {
  if (buffer.length > 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) {
    return zlib.gunzipSync(buffer);
  }
  if (/\.gz(?:$|\?)/i.test(url)) {
    try {
      return zlib.gunzipSync(buffer);
    } catch {
      return buffer;
    }
  }
  return buffer;
}

export async function collectSitemaps(
  initialUrls,
  { policy, timeoutMs = DEFAULTS.timeoutMs, maxBytes = DEFAULTS.maxBytes, maxSitemaps = DEFAULTS.maxSitemaps } = {}
) {
  const queue = [...new Set(initialUrls)];
  const seen = new Set();
  const urls = new Set();
  const fetched = [];
  const errors = [];

  while (queue.length > 0 && fetched.length < maxSitemaps) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    if (!policy) {
      errors.push({ url: maskUrl(url), error: 'blocked:missing-policy' });
      continue;
    }
    const res = await policy.request(url, { kind: 'sitemap', timeoutMs, maxBytes });
    if (res.blocked) {
      errors.push({ url: maskUrl(url), error: `blocked:${res.reason}` });
      continue;
    }
    if (res.error) {
      errors.push({ url: maskUrl(url), error: res.error });
      continue;
    }
    if (res.status !== 200 || !res.buffer) {
      if (res.status !== 404) errors.push({ url: maskUrl(url), error: `HTTP ${res.status}` });
      continue;
    }
    let xml;
    try {
      xml = maybeGunzip(res.buffer, url).toString('utf8');
    } catch (err) {
      errors.push({ url: maskUrl(url), error: String(err.message || err).slice(0, 120) });
      continue;
    }
    const parsed = parseSitemapXml(xml);
    fetched.push({
      url: maskUrl(url),
      type: parsed.type,
      count: parsed.type === 'sitemapindex' ? parsed.sitemaps.length : parsed.urls.length,
    });
    if (parsed.type === 'sitemapindex') {
      for (const child of parsed.sitemaps) {
        if (!seen.has(child)) queue.push(child);
      }
    } else {
      for (const u of parsed.urls) urls.add(u);
    }
  }

  return { urls: [...urls].sort(), fetched, errors };
}
