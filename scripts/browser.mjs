#!/usr/bin/env node
import { existsSync, mkdirSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULTS, EXIT, VERSION } from './lib/constants.mjs';
import { UsageError, parseArgs, parsePositiveInt, wantsHelp } from './lib/args.mjs';
import { assertSafeOutputDir, maskUrl, unsafeUrlReason } from './lib/safety.mjs';
import { decodeEntities, decodeHtmlBuffer, parseHtml } from './lib/html.mjs';
import { normalizedDomainHost } from './lib/site.mjs';
import { isHtmlContentType } from './lib/http.mjs';
import { patternForPathname } from './soft404.mjs';
import { detectInstalledBrowser, loadToolPackage, missingToolMessage } from './lib/tools.mjs';
import { auditPages, withBrowser } from './lib/browser-runner.mjs';
import { createRequestPolicy, loadRobotsWithPolicy } from './lib/request-policy.mjs';
import { utcNow, writeEvidence } from './lib/json.mjs';

const VIEWPORTS = [320, 375, 390, 414, 768, 1024, 1280, 1440, 1920];

const HELP = `browser.mjs — optional browser checks (needs Playwright and an installed Chrome or Edge)

Usage:
  node scripts/browser.mjs <url> --out <folder> [--tools <folder>] [--max-pages 10] [--allow-public-out]

Options:
  --out <folder>       Report folder containing crawl.json (and where browser.json + screenshots are written)
  --tools <folder>     Tools folder containing an installed playwright package (or set FWA_TOOLS_DIR)
  --max-pages <n>      Maximum pages chosen from crawl evidence (default 10; Sampled per master-rules)
  --allow-public-out   Allow --out inside public_html/www/htdocs/public (owner agreement only)
  --help               Show this help

Behaviour:
  - Uses <out>/crawl.json to choose pages (Sampling rule; homepage + >=3 per template up to the limit)
  - Viewports from audit 03: ${VIEWPORTS.join(', ')} px
  - Records horizontal overflow in px with the causing element, targets below 24x24 CSS px
    (marked "review" — WCAG 2.5.8 has exceptions), console errors, failed requests (URL masked, resource type,
    status or error, first-party flag), raw vs rendered title / canonical / robots / h1 / main content / internal links,
    and axe-core results when axe-core is available (axe "incomplete" results are "Needs verification", never Confirmed)
  - Aborted requests, third-party requests and small link-count changes are information only
  - Only loads pages: no clicks, typing or form submits; never opens unsafe URLs; fresh context, no saved cookies
  - Does NOT download a browser. Uses installed Chrome or Edge. One browser at a time, always closed (also on error)
  - Screenshots are written to <out>/screenshots/ and may show private data — do not share without review

Exit codes: 0 = no problems found, 1 = problems found, 2 = could not run (missing tools/browser/crawl.json)
`;

function parseBrowserArgs(argv) {
  const { positional, options } = parseArgs(argv, {
    value: ['--out', '--tools', '--max-pages'],
    flags: ['--allow-public-out'],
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
  return {
    start,
    settings: {
      out: options['--out'] || 'audit-reports/evidence',
      toolsDir: options['--tools'] || null,
      maxPages: options['--max-pages'] !== undefined ? parsePositiveInt(options['--max-pages'], '--max-pages') : 10,
      allowPublicOut: !!options['--allow-public-out'],
    },
  };
}

function selectPages(crawlEvidence, maxPages) {
  const usable = (crawlEvidence.pages || []).filter(
    (p) => p.status === 200 && p.html && !p.url.includes('***') && !unsafeUrlReason(p.url)
  );
  const groups = new Map();
  for (const p of usable) {
    let key;
    try {
      const pathname = new URL(p.url).pathname;
      key = patternForPathname(pathname) || pathname;
    } catch {
      key = p.url;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const ordered = [];
  const seen = new Set();
  const home = usable.find((p) => p.clickDepth === 0);
  if (home) {
    ordered.push(home);
    seen.add(home.url);
  }
  let added = true;
  while (ordered.length < maxPages && added) {
    added = false;
    for (const key of groups.keys()) {
      if (ordered.length >= maxPages) break;
      const list = groups.get(key);
      const next = list.find((p) => !seen.has(p.url));
      if (next) {
        ordered.push(next);
        seen.add(next.url);
        added = true;
      }
    }
  }
  return ordered.slice(0, maxPages);
}

function extractRawMainText(html) {
  let scope = html;
  const mainMatch = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html);
  if (mainMatch) scope = mainMatch[1];
  else {
    const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
    if (bodyMatch) scope = bodyMatch[1];
  }
  scope = scope
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(scope).replace(/\s+/g, ' ').trim();
}

async function rawInfoFor(url, policy) {
  const decision = policy.check(url, { kind: 'page' });
  if (!decision.allowed) return null;
  const res = await policy.request(url, { kind: 'page', timeoutMs: DEFAULTS.timeoutMs, maxBytes: DEFAULTS.maxBytes });
  if (res.blocked || res.error || res.status !== 200 || !res.buffer || !isHtmlContentType(res.contentType)) return null;
  const decoded = decodeHtmlBuffer(res.buffer, res.contentType);
  const parsed = parseHtml(decoded.text);
  let base = url;
  if (parsed.baseHref) {
    try {
      base = new URL(parsed.baseHref, url).href;
    } catch {
      base = url;
    }
  }
  let canonical = parsed.canonical;
  if (canonical) {
    try {
      canonical = new URL(canonical, base).href;
    } catch {
      /* keep raw */
    }
  }
  const pageHost = normalizedDomainHost(new URL(url).hostname);
  let internalLinkCount = 0;
  for (const href of parsed.anchors) {
    try {
      const resolved = new URL(String(href || '').trim(), base);
      if ((resolved.protocol === 'http:' || resolved.protocol === 'https:') && normalizedDomainHost(resolved.hostname) === pageHost) {
        internalLinkCount++;
      }
    } catch {
      /* ignore unparsable href */
    }
  }
  return {
    title: parsed.title,
    canonical,
    robots: parsed.metaRobots,
    h1: parsed.headings.h1,
    linkCount: parsed.anchors.length,
    internalLinkCount,
    mainText: extractRawMainText(decoded.text),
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
    parsed = parseBrowserArgs(argv);
  } catch (err) {
    process.stderr.write(`browser: ${err.message}\nRun with --help for usage.\n`);
    return EXIT.ERROR;
  }
  const { start, settings } = parsed;
  if (unsafeUrlReason(start.href)) {
    process.stderr.write(`browser: refusing unsafe URL: ${maskUrl(start.href)}\n`);
    return EXIT.ERROR;
  }
  try {
    assertSafeOutputDir(settings.out, settings.allowPublicOut);
  } catch (err) {
    process.stderr.write(`browser: ${err.message}\n`);
    return EXIT.ERROR;
  }
  const crawlPath = join(settings.out, 'crawl.json');
  if (!existsSync(crawlPath)) {
    process.stderr.write(`browser: crawl.json not found in ${settings.out}. Run crawl.mjs first (same --out).\n`);
    return EXIT.ERROR;
  }
  let crawlEvidence;
  try {
    crawlEvidence = JSON.parse(readFileSync(crawlPath, 'utf8'));
  } catch (err) {
    process.stderr.write(`browser: could not parse crawl.json: ${err.message}\n`);
    return EXIT.ERROR;
  }

  const playwright = loadToolPackage('playwright', { toolsDir: settings.toolsDir });
  if (!playwright || !playwright.mod) {
    process.stderr.write(
      missingToolMessage('playwright', 'browser checks: overflow, targets, console errors, screenshots, axe') + '\n'
    );
    return EXIT.ERROR;
  }
  const browser = detectInstalledBrowser();
  if (!browser) {
    process.stderr.write(
      'browser: no installed Chrome or Edge was found. This script never downloads a browser; install Chrome or Edge and retry.\n'
    );
    return EXIT.ERROR;
  }

  const missingOptionalTools = [];
  let axeSource = null;
  let axeVersion = null;
  const axe = loadToolPackage('axe-core', { toolsDir: settings.toolsDir });
  if (axe && axe.dir) {
    const axeFile = join(axe.dir, 'axe.min.js');
    if (existsSync(axeFile)) {
      axeSource = readFileSync(axeFile, 'utf8');
      axeVersion = axe.version || null;
    } else {
      missingOptionalTools.push({ name: 'axe-core', note: 'package found but axe.min.js is missing' });
    }
  } else {
    missingOptionalTools.push({ name: 'axe-core', note: missingToolMessage('axe-core', 'automated accessibility checks inside browser.mjs') });
  }

  const policy = createRequestPolicy({
    startUrl: start.href,
    timeoutMs: DEFAULTS.timeoutMs,
    maxBytes: DEFAULTS.maxBytes,
  });
  const startPolicy = policy.check(start.href, { kind: 'page' });
  if (!startPolicy.allowed) {
    process.stderr.write(`browser: refusing unsafe or off-site start URL (${startPolicy.reason}): ${maskUrl(start.href)}\n`);
    return EXIT.ERROR;
  }
  try {
    const robotsState = await loadRobotsWithPolicy(policy, start.origin);
    policy.setRobots(robotsState.robots);
  } catch (err) {
    process.stderr.write(`browser: ${err.message}\n`);
    return EXIT.ERROR;
  }
  const startWithRobots = policy.check(start.href, { kind: 'page' });
  if (!startWithRobots.allowed) {
    process.stderr.write(`browser: start URL blocked (${startWithRobots.reason}): ${maskUrl(start.href)}\n`);
    return EXIT.ERROR;
  }

  const selected = selectPages(crawlEvidence, settings.maxPages);
  if (selected.length === 0) {
    process.stderr.write('browser: no usable HTML pages in crawl.json (run crawl.mjs first).\n');
    return EXIT.ERROR;
  }
  const targets = [];
  for (let i = 0; i < selected.length; i++) {
    const page = selected[i];
    let raw = null;
    try {
      raw = await rawInfoFor(page.url, policy);
    } catch {
      raw = null;
    }
    targets.push({ index: i, url: page.url, raw });
  }

  const screenshotsDir = join(settings.out, 'screenshots');
  try {
    mkdirSync(screenshotsDir, { recursive: true });
  } catch {
    /* screenshot failures are non-fatal */
  }

  let pageResults;
  const rawBlockedRequests = [];
  try {
    pageResults = await withBrowser(
      playwright.mod,
      { executablePath: browser.path, headless: true },
      async (b) =>
        auditPages({
          browser: b,
          targets,
          viewports: VIEWPORTS,
          axeSource,
          axeVersion,
          screenshotDir: screenshotsDir,
          policy,
          blockedRequests: rawBlockedRequests,
        })
    );
  } catch (err) {
    process.stderr.write(`browser: audit failed: ${String((err && err.message) || err)}\n`);
    return EXIT.ERROR;
  }
  const blockedRequests = [
    ...new Map(
      rawBlockedRequests.map((b) => [JSON.stringify([b.url, b.method, b.reason, b.resourceType, b.navigation]), b])
    ).values(),
  ];

  let overflowViewports = 0;
  let consoleErrorViewports = 0;
  let failedRequestViewports = 0;
  let infoFailedRequestViewports = 0;
  let diffViewports = 0;
  let blockingDiffViewports = 0;
  let smallTargetCount = 0;
  let axeViolations = 0;
  let axeIncomplete = 0;
  let problemPages = 0;
  for (const p of pageResults) {
    if (p.issues.length > 0) problemPages++;
    for (const vp of Object.values(p.viewports)) {
      if (vp.error) continue;
      if (vp.overflowPx > 0) overflowViewports++;
      if ((vp.consoleErrors || []).length > 0 || (vp.pageErrors || []).length > 0) consoleErrorViewports++;
      const blockingFailed =
        (vp.failedRequests || []).filter((f) => f.firstParty && !f.aborted).length +
        (vp.httpErrors || []).filter((f) => f.firstParty).length;
      const infoFailed =
        (vp.failedRequests || []).filter((f) => !f.firstParty || f.aborted).length +
        (vp.httpErrors || []).filter((f) => !f.firstParty).length;
      if (blockingFailed > 0) failedRequestViewports++;
      if (infoFailed > 0) infoFailedRequestViewports++;
      if ((vp.differences || []).length > 0) diffViewports++;
      if ((vp.differences || []).some((d) => d.blocking)) blockingDiffViewports++;
      smallTargetCount += (vp.smallTargets || []).length;
      if (vp.axe && vp.axe.violations) axeViolations += vp.axe.violations.length;
      if (vp.axe && vp.axe.incomplete) axeIncomplete += vp.axe.incomplete.length;
    }
  }

  const evidence = {
    script: 'browser',
    version: VERSION,
    generatedAt: utcNow(),
    url: maskUrl(start.href),
    labData: true,
    javascriptExecuted: true,
    screenshotWarning: 'Screenshots may show private data. Review before sharing or publishing.',
    settings: {
      out: settings.out,
      maxPages: settings.maxPages,
      viewports: VIEWPORTS,
      browser: browser.name,
      playwrightVersion: playwright.version,
      axe: axeSource ? 'axe-core' : null,
      axeVersion,
      pageLoadsOnly: true,
      freshContext: true,
      noClicksTypingOrSubmits: true,
      policy: 'shared safety/same-host/robots GET-HEAD only',
    },
    missingOptionalTools,
    summary: {
      pagesChecked: pageResults.length,
      viewportsPerPage: VIEWPORTS.length,
      blockedRequests: blockedRequests.length,
      overflowViewports,
      consoleErrorViewports,
      failedRequestViewports,
      infoOnlyFailedRequestViewports: infoFailedRequestViewports,
      diffViewports,
      blockingDiffViewports,
      smallTargetsReview: smallTargetCount,
      axeViolations,
      axeIncompleteNeedsVerification: axeIncomplete,
      problemPages,
    },
    blockedRequests,
    pages: pageResults,
  };

  let outPath;
  try {
    outPath = writeEvidence(settings.out, 'browser.json', evidence, { allowPublicOut: settings.allowPublicOut });
  } catch (err) {
    process.stderr.write(`browser: ${err.message}\n`);
    return EXIT.ERROR;
  }
  process.stdout.write(
    `browser: ${pageResults.length} page(s) x ${VIEWPORTS.length} viewports (${browser.name}) -> ${outPath}\n` +
      `  overflow viewports=${overflowViewports} console/error=${consoleErrorViewports} failed requests (first-party errors)=${failedRequestViewports} info-only (third-party/aborted)=${infoFailedRequestViewports} raw-vs-rendered diffs=${diffViewports} (blocking viewports=${blockingDiffViewports}) small targets (review)=${smallTargetCount}\n` +
      `  axe: ${axeSource ? `violations=${axeViolations}, incomplete (Needs verification)=${axeIncomplete}` : 'axe-core not available (optional)'}\n` +
      `  blocked requests=${blockedRequests.length}\n` +
      blockedRequests.map((b) => `  blocked: ${b.reason} ${b.method} ${b.url}\n`).join('') +
      `  screenshots: ${screenshotsDir} — may contain private data\n`
  );
  return problemPages > 0 ? EXIT.PROBLEMS : EXIT.OK;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
