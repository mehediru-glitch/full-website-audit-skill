import { USER_AGENT, DEFAULTS } from './constants.mjs';
import { sanitizeHeaders } from './safety.mjs';

export function isHtmlContentType(contentType) {
  const ct = String(contentType || '').toLowerCase();
  return ct.includes('text/html') || ct.includes('application/xhtml+xml');
}

export async function requestOnce(url, { method = 'GET', timeoutMs = DEFAULTS.timeoutMs, maxBytes = DEFAULTS.maxBytes } = {}) {
  const started = performance.now();
  let res;
  try {
    res = await fetch(url, {
      method,
      redirect: 'manual',
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const isTimeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      error: isTimeout ? 'timeout' : 'network',
      errorMessage: String(err?.message || err).slice(0, 200),
      ttfbMs: Math.round(performance.now() - started),
    };
  }

  const ttfbMs = Math.round(performance.now() - started);
  const headers = sanitizeHeaders(res.headers);
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let buffer = Buffer.alloc(0);
  let bytes = 0;
  let tooLarge = false;

  if (method !== 'HEAD' && res.body) {
    try {
      const reader = res.body.getReader();
      const chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          tooLarge = true;
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(Buffer.from(value));
      }
      buffer = Buffer.concat(chunks);
    } catch (err) {
      const isTimeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return {
        error: isTimeout ? 'timeout' : 'network',
        errorMessage: String(err?.message || err).slice(0, 200),
        status: res.status,
        headers,
        ttfbMs,
      };
    }
  }

  return { status: res.status, headers, contentType, buffer, bytes, tooLarge, ttfbMs };
}

export function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}
