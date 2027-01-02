import { requestOnce, sleep } from './http.mjs';
import { maskUrl, unsafeUrlReason } from './safety.mjs';
import { isSameSiteVariant } from './site.mjs';
import { parseRobots } from './robots.mjs';

const ALLOWED_METHODS = new Set(['GET', 'HEAD']);

export function createRequestPolicy({
  startUrl,
  delayMs = 0,
  timeoutMs,
  maxBytes,
  allowRobotsBlocked = false,
  robots = null,
} = {}) {
  let baseUrl = startUrl;
  let robotsPolicy = robots;
  let lastRequestDone = 0;

  function check(rawUrl, { method = 'GET', kind = 'page', allowOffsite = false, skipRobots = false } = {}) {
    const upperMethod = String(method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(upperMethod)) {
      return { allowed: false, reason: 'method-not-allowed' };
    }
    let u;
    try {
      u = new URL(rawUrl, baseUrl);
    } catch {
      return { allowed: false, reason: 'invalid-url' };
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { allowed: false, reason: 'unsupported-protocol' };
    }
    if (unsafeUrlReason(u.href)) {
      return { allowed: false, reason: 'unsafe-url' };
    }
    if (!allowOffsite && !isSameSiteVariant(u.href, baseUrl)) {
      return { allowed: false, reason: 'offsite-host' };
    }
    if (kind !== 'robots' && !skipRobots && robotsPolicy && !allowRobotsBlocked && !robotsPolicy.isAllowed(u.pathname + u.search)) {
      return { allowed: false, reason: 'robots.txt' };
    }
    return { allowed: true, url: u.href, method: upperMethod, kind };
  }

  async function waitForDelay() {
    if (!delayMs || delayMs <= 0) return;
    const remaining = delayMs - (Date.now() - lastRequestDone);
    if (remaining > 0) await sleep(remaining);
  }

  async function request(rawUrl, opts = {}) {
    const decision = check(rawUrl, opts);
    if (!decision.allowed) {
      return {
        blocked: true,
        reason: decision.reason,
        status: null,
        headers: {},
        contentType: null,
        buffer: null,
        bytes: null,
        tooLarge: false,
        error: null,
        errorMessage: `blocked: ${decision.reason}`,
        ttfbMs: null,
      };
    }
    await waitForDelay();
    const res = await requestOnce(decision.url, {
      method: decision.method,
      timeoutMs: opts.timeoutMs ?? timeoutMs,
      maxBytes: opts.maxBytes ?? maxBytes,
    });
    lastRequestDone = Date.now();
    return res;
  }

  return {
    check,
    request,
    setRobots(parsed) {
      robotsPolicy = parsed || null;
    },
    setBaseUrl(url) {
      if (url) baseUrl = url;
    },
    get baseUrl() {
      return baseUrl;
    },
  };
}

export async function loadRobotsWithPolicy(policy, origin) {
  const url = origin.replace(/\/$/, '') + '/robots.txt';
  const res = await policy.request(url, { kind: 'robots', method: 'GET' });
  if (res.blocked) {
    throw new Error(`robots.txt blocked (${res.reason}) at ${url} — refusing to crawl.`);
  }
  if (res.error) {
    throw new Error(`robots.txt unavailable (${res.error}) at ${url} — refusing to crawl (robots.txt must be readable).`);
  }
  if (res.status >= 500) {
    throw new Error(`robots.txt returned HTTP ${res.status} at ${url} — refusing to crawl (5xx, timeout or network error means do not crawl).`);
  }
  if (res.status >= 400) {
    return { url, status: res.status, exists: false, robots: parseRobots(''), res };
  }
  if (res.status >= 200 && res.status < 300 && res.buffer) {
    return { url, status: res.status, exists: true, robots: parseRobots(res.buffer.toString('utf8')), res };
  }
  throw new Error(`robots.txt returned unexpected HTTP ${res.status} at ${url} — refusing to crawl.`);
}

export function blockedReasonFor(url) {
  return unsafeUrlReason(url) || maskUrl(url);
}
