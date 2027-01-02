#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DEFAULTS, EXIT, VERSION } from './lib/constants.mjs';
import { UsageError, parseArgs, parsePositiveInt, wantsHelp } from './lib/args.mjs';
import { assertSafeOutputDir, maskUrl, unsafeUrlReason } from './lib/safety.mjs';
import { isHtmlContentType } from './lib/http.mjs';
import { decodeHtmlBuffer, parseHtml } from './lib/html.mjs';
import { collectSitemaps } from './lib/sitemap.mjs';
import { isSameSiteVariant } from './lib/site.mjs';
import { createRequestPolicy, loadRobotsWithPolicy } from './lib/request-policy.mjs';
import { utcNow, writeEvidence } from './lib/json.mjs';

const HELP = `crawl.mjs — collect crawl evidence for a website

Usage:
  node scripts/crawl.mjs <url> --out <folder> [options]

Options:
  --out <folder>            Report folder for evidence (default: audit-reports/evidence)
  --delay <ms>              Delay between requests in ms (default: ${DEFAULTS.delayMs}; 0 allowed only for localhost)
  --max-pages <n>           Maximum pages to fetch (default: ${DEFAULTS.maxPages})
  --timeout <ms>            Per-request timeout in ms (default: ${DEFAULTS.timeoutMs})
  --max-bytes <n>           Max page size in bytes (default: ${DEFAULTS.maxBytes})
  --urls <file>             Seed-only crawl in file order: one URL per line (or JSON array), # comments allowed.
                            Only the start URL and these URLs are fetched (no link discovery); same-site,
                            robots.txt and unsafe-URL rules still apply. Use for a repeatable template sample.
  --allow-public-out        Allow --out inside public_html/www/htdocs/public (only with owner agreement)
  --allow-robots-blocked    Crawl robots.txt-blocked paths on the owner's site (only with explicit owner agreement)
  --help                    Show this help

Behaviour:
  - GET only; respects robots.txt (longest-match, Allow wins ties)
  - Same-site crawl: the start URL may redirect between http/https or www/non-www of the same domain —
    the final host is used and the redirect is recorded. Redirects to any other host are recorded, not followed.
  - Never requests logout, delete, unsubscribe, add-to-cart or payment URLs
  - Stops after ${DEFAULTS.stopAfterServerErrors} consecutive 429/5xx responses
  - Writes <out>/crawl.json with script version, UTC time, settings, pages and sitemap comparison
  - JavaScript is NOT executed; only server-delivered HTML is parsed (charset from header or <meta>)

Exit codes: 0 = crawl completed with no problems, 1 = problems found (404/5xx, redirect loop/offsite, page error, invalid JSON-LD) or crawl stopped, 2 = could not run
`;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function stripHash(href) {
  const u = new URL(href);
  u.hash = '';
  return u.href;
}

function readUrlsFile(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    throw new UsageError(`Could not read --urls file: ${err.message}`);
  }
  let rawList;
  const trimmed = text.trim();
  if (trimmed.startsWith('[')) {
    try {
      rawList = JSON.parse(trimmed);
    } catch {
      throw new UsageError('--urls file is not a valid JSON array or newline-separated URL list');
    }
    if (!Array.isArray(rawList)) throw new UsageError('--urls JSON file must contain an array of URLs');
  } else {
    rawList = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
  }
  const urls = [];
  const seen = new Set();
  for (const item of rawList) {
    if (typeof item !== 'string' || !item.trim()) throw new UsageError('--urls file contains an empty or non-string URL');
    let parsed;
    try {
      parsed = new URL(item.trim());
    } catch {
      throw new UsageError(`--urls file contains an invalid URL: ${item}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new UsageError(`--urls file contains a non-http(s) URL: ${item}`);
    }
    const key = stripHash(parsed.href);
    if (seen.has(key)) continue;
    seen.add(key);
    urls.push(key);
  }
  if (urls.length === 0) throw new UsageError('--urls file contains no URLs');
  return urls;
}

function parseCrawlArgs(argv) {
  const { positional, options } = parseArgs(argv, {
    value: ['--out', '--delay', '--max-pages', '--timeout', '--max-bytes', '--urls'],
    flags: ['--allow-public-out', '--allow-robots-blocked'],
  });
  if (positional.length !== 1) throw new UsageError('Expected exactly one URL');
  let start;
  try {
    start = new URL(positional[0]);
  } catch {
    throw new UsageError(`Invalid URL: ${positional[0]}`);
  }
  if (start.protocol !== 'http:' && start.protocol !== 'https:') {
    throw new UsageError('Only http and https URLs are supported');
  }
  const settings = {
    out: options['--out'] || 'audit-reports/evidence',
    delayMs: options['--delay'] !== undefined ? parsePositiveInt(options['--delay'], '--delay', { min: 0 }) : DEFAULTS.delayMs,
    maxPages: options['--max-pages'] !== undefined ? parsePositiveInt(options['--max-pages'], '--max-pages') : DEFAULTS.maxPages,
    timeoutMs: options['--timeout'] !== undefined ? parsePositiveInt(options['--timeout'], '--timeout') : DEFAULTS.timeoutMs,
    maxBytes: options['--max-bytes'] !== undefined ? parsePositiveInt(options['--max-bytes'], '--max-bytes') : DEFAULTS.maxBytes,
    urls: options['--urls'] ? readUrlsFile(options['--urls']) : null,
    allowPublicOut: !!options['--allow-public-out'],
    allowRobotsBlocked: !!options['--allow-robots-blocked'],
  };
  if (settings.delayMs === 0 && !LOCAL_HOSTS.has(start.hostname)) {
    throw new UsageError('--delay 0 is allowed only for localhost');
  }
  return { start, settings };
}

export async function crawl({ start, settings }) {
  const requestedUrl = stripHash(start.href);
  if (unsafeUrlReason(requestedUrl)) {
    throw new UsageError(`Refused: unsafe URL pattern (logout/delete/cart/payment etc.): ${maskUrl(requestedUrl)}`);
  }

  const policy = createRequestPolicy({
    startUrl: requestedUrl,
    delayMs: settings.delayMs,
    timeoutMs: settings.timeoutMs,
    maxBytes: settings.maxBytes,
    allowRobotsBlocked: settings.allowRobotsBlocked,
  });

  const skippedMap = new Map();
  const noteSkipped = (url, reason) => {
    const key = `${reason}|${url}`;
    if (!skippedMap.has(key)) skippedMap.set(key, { url: maskUrl(url), reason });
  };
  const robotsBlocked = new Map();

  // robots.txt and the start URL go through the same shared safety/same-host/robots policy.
  let robotsState = await loadRobotsWithPolicy(policy, start.origin);
  policy.setRobots(robotsState.robots);
  const startCheck = policy.check(requestedUrl, { kind: 'page' });
  if (!startCheck.allowed) {
    if (startCheck.reason === 'robots.txt') robotsBlocked.set(stripHash(requestedUrl), maskUrl(stripHash(requestedUrl)));
    throw new UsageError(`Refused start URL (${startCheck.reason}): ${maskUrl(requestedUrl)}`);
  }

  // Resolve the start URL first: same-domain variants (http/https, www/non-www) are followed and recorded.
  const prefetched = new Map();
  const startChain = [];
  let startOffsite = null;
  let startLoop = false;
  let startFinalKey = requestedUrl;
  let startResponse = null;
  {
    let cur = requestedUrl;
    const seen = new Set([cur]);
    for (let hop = 0; hop <= DEFAULTS.redirectLimit; hop++) {
      const decision = policy.check(cur, { kind: 'page' });
      if (!decision.allowed) {
        noteSkipped(cur, decision.reason);
        break;
      }
      const res = await policy.request(cur, { kind: 'page' });
      startFinalKey = cur;
      startResponse = res;
      if (res.error) break;
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
        let nextUrl;
        try {
          nextUrl = stripHash(new URL(res.headers.location, cur).href);
        } catch {
          break;
        }
        startChain.push({ url: maskUrl(cur), status: res.status, location: maskUrl(nextUrl) });
        if (seen.has(nextUrl) || hop >= DEFAULTS.redirectLimit) {
          startLoop = true;
          break;
        }
        if (!isSameSiteVariant(cur, nextUrl)) {
          startOffsite = nextUrl;
          break;
        }
        const nextDecision = policy.check(nextUrl, { kind: 'page' });
        if (!nextDecision.allowed) {
          noteSkipped(nextUrl, nextDecision.reason);
          break;
        }
        seen.add(nextUrl);
        cur = nextUrl;
        startFinalKey = cur;
        startResponse = null;
        continue;
      }
      break;
    }
  }
  if (startResponse && !prefetched.has(startFinalKey)) prefetched.set(startFinalKey, startResponse);

  const startRedirect =
    startChain.length > 0
      ? {
          requestedUrl: maskUrl(requestedUrl),
          finalUrl: maskUrl(startFinalKey),
          chain: startChain,
          offsiteHost: startOffsite ? new URL(startOffsite).host : null,
          loop: startLoop,
        }
      : null;

  const finalStart = new URL(startFinalKey);
  const crawlOrigin = finalStart.origin;
  const sameSiteHref = (href) => isSameSiteVariant(href, startFinalKey);

  // If the start redirect changed origin (http/https or www/non-www), re-read robots.txt on the final origin.
  if (crawlOrigin !== start.origin) {
    policy.setBaseUrl(startFinalKey);
    robotsState = await loadRobotsWithPolicy(policy, crawlOrigin);
    policy.setRobots(robotsState.robots);
  }
  const robotsUrl = robotsState.url;
  const robots = robotsState.robots;
  const robotsStatus = robotsState.status;
  const robotsRes = robotsState.res;

  // sitemaps (from the final origin) use the same safety/same-host/robots/delay policy.
  const sitemapCandidates = [...robots.sitemaps, crawlOrigin + '/sitemap.xml'];
  const sitemapData = await collectSitemaps([...new Set(sitemapCandidates)], { policy });

  const internalRedirects = new Map();
  const noteInternalRedirect = (from, to, status) => {
    const entry = { from: maskUrl(from), to: maskUrl(to), status };
    internalRedirects.set(`${entry.from}|${entry.to}`, entry);
  };
  const pages = [];
  let stoppedReason = null;
  let limitReached = false;
  let consecutiveServerErrors = 0;
  const visited = new Set();
  const crawledKeys = new Set();
  const queue = [];

  const checkGate = (rawUrl) => {
    const u = new URL(rawUrl);
    if (!sameSiteHref(u.href)) return false;
    const decision = policy.check(rawUrl, { kind: 'page' });
    if (!decision.allowed) {
      if (decision.reason === 'robots.txt') {
        robotsBlocked.set(stripHash(rawUrl), maskUrl(stripHash(rawUrl)));
      }
      noteSkipped(rawUrl, decision.reason);
      return false;
    }
    return true;
  };

  visited.add(startFinalKey);
  if (checkGate(startFinalKey)) queue.push({ url: startFinalKey, depth: 0 });
  const seedOnly = Array.isArray(settings.urls) && settings.urls.length > 0;
  if (seedOnly) {
    for (const seedUrl of settings.urls) {
      if (seedUrl === startFinalKey || visited.has(seedUrl)) continue;
      visited.add(seedUrl);
      if (checkGate(seedUrl)) queue.push({ url: seedUrl, depth: 1 });
    }
  }
  if (startRedirect && startChain.length > 0) {
    const lastHop = startChain[startChain.length - 1];
    if (!startOffsite && !startLoop) noteInternalRedirect(lastHop.url, lastHop.location, lastHop.status);
  }

  while (queue.length > 0) {
    if (pages.length >= settings.maxPages) {
      limitReached = true;
      break;
    }
    const item = queue.shift();
    const rawUrl = item.url;

    let current = rawUrl;
    const chain = [];
    const seenChain = new Set([rawUrl]);
    let loop = false;
    let offsite = null;
    let response = null;
    let finalUrl = rawUrl;
    let hops = 0;

    while (true) {
      const cached = prefetched.get(current);
      if (cached) {
        prefetched.delete(current);
        response = cached;
      } else {
        const decision = policy.check(current, { kind: 'page' });
        if (!decision.allowed) {
          noteSkipped(current, decision.reason);
          if (decision.reason === 'robots.txt') robotsBlocked.set(stripHash(current), maskUrl(stripHash(current)));
          response = {
            blocked: true,
            reason: decision.reason,
            status: null,
            headers: {},
            error: 'blocked',
            errorMessage: `blocked: ${decision.reason}`,
            ttfbMs: null,
            contentType: null,
            bytes: null,
            tooLarge: false,
          };
          finalUrl = current;
          break;
        }
        response = await policy.request(current, { kind: 'page' });
      }
      if (response.error) {
        finalUrl = current;
        break;
      }
      if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.location) {
        let nextUrl;
        try {
          nextUrl = new URL(response.headers.location, current).href;
        } catch {
          finalUrl = current;
          break;
        }
        const nextKey = stripHash(nextUrl);
        chain.push({ url: maskUrl(current), status: response.status, location: maskUrl(nextKey) });
        if (seenChain.has(nextKey) || hops >= DEFAULTS.redirectLimit) {
          loop = true;
          finalUrl = current;
          break;
        }
        if (!sameSiteHref(nextKey)) {
          offsite = nextKey;
          finalUrl = current;
          break;
        }
        const nextDecision = policy.check(nextKey, { kind: 'page' });
        if (!nextDecision.allowed) {
          if (nextDecision.reason === 'robots.txt') {
            robotsBlocked.set(stripHash(nextKey), maskUrl(stripHash(nextKey)));
          }
          noteSkipped(nextKey, nextDecision.reason);
          finalUrl = current;
          break;
        }
        if (new URL(nextKey).host !== new URL(current).host || new URL(nextKey).protocol !== new URL(current).protocol) {
          noteInternalRedirect(current, nextKey, response.status);
        }
        seenChain.add(nextKey);
        current = nextKey;
        hops++;
        continue;
      }
      finalUrl = current;
      break;
    }

    const finalKey = stripHash(finalUrl);
    crawledKeys.add(stripHash(rawUrl));
    crawledKeys.add(finalKey);

    const page = {
      url: maskUrl(rawUrl),
      clickDepth: item.depth,
      status: response.error ? null : response.status,
      finalUrl: maskUrl(finalUrl),
      redirectChain: chain,
      redirectLoop: loop,
      redirectOffsite: offsite ? maskUrl(offsite) : null,
      ttfbMs: response.ttfbMs ?? null,
      headers: response.headers || {},
      contentType: response.contentType || null,
      xRobotsTag: (response.headers && response.headers['x-robots-tag']) || null,
      bytes: response.bytes ?? null,
      tooLarge: !!response.tooLarge,
      error: response.error || null,
      errorMessage: response.errorMessage || null,
      html: null,
    };

    if (!response.error) {
      if (response.status === 429 || response.status >= 500) consecutiveServerErrors++;
      else consecutiveServerErrors = 0;
    }

    if (
      !response.error &&
      !response.tooLarge &&
      response.status >= 200 &&
      response.status < 300 &&
      isHtmlContentType(response.contentType) &&
      response.buffer
    ) {
      const decoded = decodeHtmlBuffer(response.buffer, response.contentType);
      const parsed = parseHtml(decoded.text);
      let effectiveBase = finalUrl;
      if (parsed.baseHref) {
        try {
          effectiveBase = new URL(parsed.baseHref, finalUrl).href;
        } catch {
          effectiveBase = finalUrl;
        }
      }
      const internalSeen = new Set();
      const internalLinks = [];
      let externalCount = 0;
      for (const href of parsed.anchors) {
        const trimmed = String(href || '').trim();
        if (!trimmed) continue;
        let resolved;
        try {
          resolved = new URL(trimmed, effectiveBase);
        } catch {
          continue;
        }
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
        const hrefKey = stripHash(resolved.href);
        if (!sameSiteHref(hrefKey)) {
          externalCount++;
          continue;
        }
        if (!internalSeen.has(hrefKey)) {
          internalSeen.add(hrefKey);
          internalLinks.push(maskUrl(hrefKey));
        }
        if (visited.has(hrefKey)) continue;
        visited.add(hrefKey);
        if (seedOnly) continue;
        if (checkGate(hrefKey)) queue.push({ url: hrefKey, depth: item.depth + 1 });
      }

      const hreflang = parsed.hreflang.map((entry) => {
        let resolved = entry.href;
        try {
          resolved = new URL(entry.href, effectiveBase).href;
        } catch {
          /* keep raw */
        }
        return { lang: entry.lang, href: maskUrl(resolved) };
      });
      let canonical = parsed.canonical;
      if (canonical) {
        try {
          canonical = new URL(canonical, effectiveBase).href;
        } catch {
          /* keep raw */
        }
        canonical = maskUrl(canonical);
      }
      page.html = {
        charset: decoded.charset,
        lang: parsed.lang,
        title: parsed.title,
        description: parsed.description,
        canonical,
        metaRobots: parsed.metaRobots,
        baseHref: parsed.baseHref ? maskUrl(effectiveBase) : null,
        headings: parsed.headings,
        hreflang,
        openGraph: parsed.openGraph,
        imagesTotal: parsed.imagesTotal,
        imagesWithoutAlt: parsed.imagesWithoutAlt.map((src) => maskUrl(src)),
        jsonLdErrors: parsed.jsonLdErrors,
        internalLinks: [...internalLinks].sort(),
        externalLinksCount: externalCount,
      };
    }

    pages.push(page);

    if (consecutiveServerErrors >= DEFAULTS.stopAfterServerErrors) {
      stoppedReason = 'repeated-429-or-5xx';
      break;
    }
  }

  const sitemapUrlSet = new Set(sitemapData.urls.map((u) => stripHash(u)));
  const missingFromCrawl = [...sitemapUrlSet]
    .filter((u) => !crawledKeys.has(u))
    .sort()
    .map((u) => maskUrl(u));
  const orphanMode = limitReached || stoppedReason || seedOnly ? 'possible' : 'definite';

  const skipped = [...skippedMap.values()].sort((a, b) => (a.url + a.reason).localeCompare(b.url + b.reason));
  const blockedOwnSite = [...robotsBlocked.values()].sort();
  const sitemapUrlsMasked = sitemapData.urls.map((u) => maskUrl(u)).sort();
  const internalRedirectList = [...internalRedirects.values()].sort((a, b) =>
    (a.from + a.to).localeCompare(b.from + b.to)
  );

  const problemPages = pages.filter(
    (p) =>
      p.error ||
      (p.status !== null && (p.status >= 400 || p.redirectLoop || p.redirectOffsite)) ||
      (p.html && p.html.jsonLdErrors.length > 0)
  );
  const startPage = pages.find((p) => p.url === maskUrl(startFinalKey));
  const startFailed = !startPage || !!startPage.error || (startPage.status !== null && startPage.status >= 400);

  const evidence = {
    script: 'crawl',
    version: VERSION,
    generatedAt: utcNow(),
    url: maskUrl(startFinalKey),
    requestedUrl: maskUrl(requestedUrl),
    startRedirect,
    indexableOrigin: crawlOrigin,
    javascriptExecuted: false,
    settings: {
      delayMs: settings.delayMs,
      maxPages: settings.maxPages,
      timeoutMs: settings.timeoutMs,
      maxBytes: settings.maxBytes,
      seededUrls: seedOnly ? settings.urls.length : 0,
      seedOnly,
      allowRobotsBlocked: settings.allowRobotsBlocked,
      sameHostOnly: true,
      robotsRespected: !settings.allowRobotsBlocked,
    },
    summary: {
      pagesCrawled: pages.length,
      limitReached,
      stoppedReason,
      seededUrls: seedOnly ? settings.urls.length : 0,
      javascriptExecuted: false,
      skippedCount: skipped.length,
      robotsBlockedOwnSiteCount: blockedOwnSite.length,
      startFailed,
      problemCount: problemPages.length,
    },
    robots: {
      url: maskUrl(robotsUrl),
      status: robotsStatus,
      exists: robotsState.exists,
      crawlDelay: robots.crawlDelay,
      sitemaps: robots.sitemaps.map((u) => maskUrl(u)).sort(),
      blockedOwnSiteUrls: blockedOwnSite,
      ownerAgreedToBlockedPaths: settings.allowRobotsBlocked,
    },
    sitemaps: {
      fetched: sitemapData.fetched.sort((a, b) => a.url.localeCompare(b.url)),
      urls: sitemapUrlsMasked,
      errors: sitemapData.errors.sort((a, b) => a.url.localeCompare(b.url)),
    },
    orphanComparison: { mode: orphanMode, urls: missingFromCrawl },
    internalRedirects: internalRedirectList,
    skipped,
    pages,
  };

  return {
    evidence,
    exitCode: stoppedReason || problemPages.length > 0 ? EXIT.PROBLEMS : EXIT.OK,
  };
}

async function main() {
  const argv = process.argv.slice(2);
  if (wantsHelp(argv)) {
    process.stdout.write(HELP);
    return EXIT.OK;
  }
  let parsed;
  try {
    parsed = parseCrawlArgs(argv);
  } catch (err) {
    process.stderr.write(`crawl: ${err.message}\nRun with --help for usage.\n`);
    return EXIT.ERROR;
  }
  try {
    assertSafeOutputDir(parsed.settings.out, parsed.settings.allowPublicOut);
  } catch (err) {
    process.stderr.write(`crawl: ${err.message}\n`);
    return EXIT.ERROR;
  }
  let result;
  try {
    result = await crawl(parsed);
  } catch (err) {
    process.stderr.write(`crawl: ${err.message}\n`);
    return EXIT.ERROR;
  }
  let outPath;
  try {
    outPath = writeEvidence(parsed.settings.out, 'crawl.json', result.evidence, {
      allowPublicOut: parsed.settings.allowPublicOut,
    });
  } catch (err) {
    process.stderr.write(`crawl: ${err.message}\n`);
    return EXIT.ERROR;
  }
  const s = result.evidence.summary;
  process.stdout.write(
    `crawl: ${s.pagesCrawled} page(s) -> ${outPath}\n` +
      `  limitReached=${s.limitReached} stoppedReason=${s.stoppedReason || 'none'} skipped=${s.skippedCount} robotsBlockedOwnSite=${s.robotsBlockedOwnSiteCount} problems=${s.problemCount}\n` +
      `  orphanComparison=${result.evidence.orphanComparison.mode} (${result.evidence.orphanComparison.urls.length} URL(s)); JavaScript is not executed\n` +
      result.evidence.skipped.map((sk) => `  skipped: ${sk.reason} ${sk.url}\n`).join('')
  );
  return result.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
