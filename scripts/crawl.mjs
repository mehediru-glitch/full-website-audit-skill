#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { DEFAULTS, EXIT, VERSION } from './lib/constants.mjs';
import { UsageError, parseArgs, parsePositiveInt, wantsHelp } from './lib/args.mjs';
import { assertSafeOutputDir, maskUrl, unsafeUrlReason } from './lib/safety.mjs';
import { isHtmlContentType, requestOnce, sleep } from './lib/http.mjs';
import { parseHtml } from './lib/html.mjs';
import { parseRobots } from './lib/robots.mjs';
import { collectSitemaps } from './lib/sitemap.mjs';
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
  --allow-public-out        Allow --out inside public_html/www/htdocs/public (only with owner agreement)
  --allow-robots-blocked    Crawl robots.txt-blocked paths on the owner's site (only with explicit owner agreement)
  --help                    Show this help

Behaviour:
  - GET only; same host; respects robots.txt (longest-match, Allow wins ties)
  - Never requests logout, delete, unsubscribe, add-to-cart or payment URLs
  - Stops after ${DEFAULTS.stopAfterServerErrors} consecutive 429/5xx responses
  - Records redirect chains; redirects to another host are recorded, not followed
  - Writes <out>/crawl.json with script version, UTC time, settings, pages and sitemap comparison
  - JavaScript is NOT executed; only server-delivered HTML is parsed

Exit codes: 0 = crawl completed, 1 = crawl stopped early or the start URL failed, 2 = could not run
`;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function stripHash(href) {
  const u = new URL(href);
  u.hash = '';
  return u.href;
}

function parseCrawlArgs(argv) {
  const { positional, options } = parseArgs(argv, {
    value: ['--out', '--delay', '--max-pages', '--timeout', '--max-bytes'],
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
    allowPublicOut: !!options['--allow-public-out'],
    allowRobotsBlocked: !!options['--allow-robots-blocked'],
  };
  if (settings.delayMs === 0 && !LOCAL_HOSTS.has(start.hostname)) {
    throw new UsageError('--delay 0 is allowed only for localhost');
  }
  return { start, settings };
}

export async function crawl({ start, settings }) {
  const startUrl = stripHash(start.href);
  const startOrigin = start.origin;
  const startHost = start.host;
  const sameHost = (href) => {
    try {
      return new URL(href).host === startHost;
    } catch {
      return false;
    }
  };

  // robots.txt
  const robotsUrl = startOrigin + '/robots.txt';
  const robotsRes = await requestOnce(robotsUrl, { timeoutMs: settings.timeoutMs, maxBytes: settings.maxBytes });
  let robots;
  let robotsStatus = robotsRes.status ?? null;
  if (!robotsRes.error && robotsRes.status === 200 && robotsRes.buffer) {
    robots = parseRobots(robotsRes.buffer.toString('utf8'));
  } else {
    robots = parseRobots('');
  }

  // sitemaps
  const sitemapCandidates = [...robots.sitemaps, startOrigin + '/sitemap.xml'];
  const sitemapData = await collectSitemaps([...new Set(sitemapCandidates)], {
    timeoutMs: settings.timeoutMs,
    maxBytes: settings.maxBytes,
  });

  const skippedMap = new Map();
  const noteSkipped = (url, reason) => {
    const key = `${reason}|${url}`;
    if (!skippedMap.has(key)) skippedMap.set(key, { url: maskUrl(url), reason });
  };
  const robotsBlocked = new Map();
  const pages = [];
  let stoppedReason = null;
  let limitReached = false;
  let redirectOffsiteSeen = false;
  let lastRequestDone = 0;
  let consecutiveServerErrors = 0;
  const visited = new Set();
  const crawledKeys = new Set();
  const queue = [];

  const checkGate = (rawUrl) => {
    const unsafe = unsafeUrlReason(rawUrl);
    if (unsafe) {
      noteSkipped(rawUrl, unsafe);
      return false;
    }
    const u = new URL(rawUrl);
    if (u.host !== startHost) return false;
    const pathAndQuery = u.pathname + u.search;
    if (!robots.isAllowed(pathAndQuery)) {
      robotsBlocked.set(stripHash(rawUrl), maskUrl(stripHash(rawUrl)));
      if (!settings.allowRobotsBlocked) {
        noteSkipped(rawUrl, 'robots.txt');
        return false;
      }
    }
    return true;
  };

  const startKey = stripHash(start.href);
  if (unsafeUrlReason(startKey)) {
    throw new UsageError(`Refused: unsafe URL pattern (logout/delete/cart/payment etc.): ${maskUrl(startKey)}`);
  }
  visited.add(startKey);
  if (checkGate(startKey)) queue.push({ url: startKey, depth: 0 });

  const delayWait = async () => {
    if (settings.delayMs <= 0) return;
    const wait = settings.delayMs - (Date.now() - lastRequestDone);
    if (wait > 0) await sleep(wait);
  };

  let startFailed = false;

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
      await delayWait();
      response = await requestOnce(current, { timeoutMs: settings.timeoutMs, maxBytes: settings.maxBytes });
      lastRequestDone = Date.now();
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
        chain.push({ url: maskUrl(current), status: response.status, location: maskUrl(nextUrl) });
        if (seenChain.has(nextKey) || hops >= DEFAULTS.redirectLimit) {
          loop = true;
          finalUrl = current;
          break;
        }
        if (!sameHost(nextKey)) {
          offsite = nextKey;
          redirectOffsiteSeen = true;
          finalUrl = current;
          break;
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
      if (response.status === 429 || response.status >= 500) {
        consecutiveServerErrors++;
      } else {
        consecutiveServerErrors = 0;
      }
    }

    if (
      !response.error &&
      !response.tooLarge &&
      response.status >= 200 &&
      response.status < 300 &&
      isHtmlContentType(response.contentType) &&
      response.buffer
    ) {
      const parsed = parseHtml(response.buffer.toString('utf8'));
      const internalSeen = new Set();
      const internalLinks = [];
      let externalCount = 0;
      for (const href of parsed.anchors) {
        const trimmed = String(href || '').trim();
        if (!trimmed) continue;
        let resolved;
        try {
          resolved = new URL(trimmed, finalUrl);
        } catch {
          continue;
        }
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
        const hrefKey = stripHash(resolved.href);
        if (!sameHost(hrefKey)) {
          externalCount++;
          continue;
        }
        if (!internalSeen.has(hrefKey)) {
          internalSeen.add(hrefKey);
          internalLinks.push(maskUrl(hrefKey));
        }
        if (visited.has(hrefKey)) continue;
        visited.add(hrefKey);
        if (checkGate(hrefKey)) queue.push({ url: hrefKey, depth: item.depth + 1 });
      }

      const hreflang = parsed.hreflang.map((entry) => {
        let resolved = entry.href;
        try {
          resolved = new URL(entry.href, finalUrl).href;
        } catch {
          /* keep raw */
        }
        return { lang: entry.lang, href: maskUrl(resolved) };
      });
      let canonical = parsed.canonical;
      if (canonical) {
        try {
          canonical = new URL(canonical, finalUrl).href;
        } catch {
          /* keep raw */
        }
        canonical = maskUrl(canonical);
      }
      page.html = {
        lang: parsed.lang,
        title: parsed.title,
        description: parsed.description,
        canonical,
        metaRobots: parsed.metaRobots,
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
    if (item.depth === 0 && (response.error || (response.status !== null && response.status >= 400))) {
      startFailed = true;
    }
  }

  const sitemapUrlSet = new Set(sitemapData.urls.map((u) => stripHash(u)));
  const missingFromCrawl = [...sitemapUrlSet]
    .filter((u) => !crawledKeys.has(u))
    .sort()
    .map((u) => maskUrl(u));
  const orphanMode = limitReached || stoppedReason ? 'possible' : 'definite';

  const skipped = [...skippedMap.values()].sort((a, b) => (a.url + a.reason).localeCompare(b.url + b.reason));
  const blockedOwnSite = [...robotsBlocked.values()].sort();
  const sitemapUrlsMasked = sitemapData.urls.map((u) => maskUrl(u)).sort();

  const evidence = {
    script: 'crawl',
    version: VERSION,
    generatedAt: utcNow(),
    url: maskUrl(startUrl),
    javascriptExecuted: false,
    settings: {
      delayMs: settings.delayMs,
      maxPages: settings.maxPages,
      timeoutMs: settings.timeoutMs,
      maxBytes: settings.maxBytes,
      allowRobotsBlocked: settings.allowRobotsBlocked,
      sameHostOnly: true,
      robotsRespected: !settings.allowRobotsBlocked,
    },
    summary: {
      pagesCrawled: pages.length,
      limitReached,
      stoppedReason,
      javascriptExecuted: false,
      skippedCount: skipped.length,
      robotsBlockedOwnSiteCount: blockedOwnSite.length,
      startFailed,
    },
    robots: {
      url: robotsUrl,
      status: robotsStatus,
      exists: robotsStatus === 200 && !robotsRes.error,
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
    skipped,
    pages,
  };

  return { evidence, exitCode: stoppedReason || startFailed ? EXIT.PROBLEMS : EXIT.OK };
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
      `  limitReached=${s.limitReached} stoppedReason=${s.stoppedReason || 'none'} skipped=${s.skippedCount} robotsBlockedOwnSite=${s.robotsBlockedOwnSiteCount}\n` +
      `  orphanComparison=${result.evidence.orphanComparison.mode} (${result.evidence.orphanComparison.urls.length} URL(s)); JavaScript is not executed\n`
  );
  return result.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
