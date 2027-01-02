#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULTS, EXIT, RULE_IDS, VERSION } from './lib/constants.mjs';
import { UsageError, parseArgs, parsePositiveInt, wantsHelp } from './lib/args.mjs';
import { assertSafeOutputDir, maskUrl, unsafeUrlReason } from './lib/safety.mjs';
import { isHtmlContentType } from './lib/http.mjs';
import { parseHtml } from './lib/html.mjs';
import { utcNow, writeEvidence } from './lib/json.mjs';
import { createRequestPolicy, loadRobotsWithPolicy } from './lib/request-policy.mjs';

const HELP = `soft404.mjs — detect soft-404 responses and homepage redirects for missing URLs

Usage:
  node scripts/soft404.mjs <url> --out <folder> [options]

Options:
  --out <folder>            Report folder containing crawl.json when present (default: audit-reports/evidence)
  --delay <ms>              Delay between requests in ms (default: ${DEFAULTS.delayMs}; 0 allowed only for localhost)
  --timeout <ms>            Per-request timeout in ms (default: ${DEFAULTS.timeoutMs})
  --max-pages <n>           Maximum probe requests this run (optional; extra probes are recorded as skipped)
  --seed <n>                Seed for deterministic missing-URL tokens (default: 1)
  --allow-public-out        Allow --out inside public_html/www/htdocs/public (with owner agreement only)
  --help                    Show this help

Behaviour:
  - Uses <out>/crawl.json to derive URL path patterns when present; otherwise inspects the start page
  - Requests 2 deterministic missing URLs per path pattern
  - Reports "likely soft 404" findings: returns-200, redirects-to-homepage, redirects-to-other-page
    (the search engine makes the final decision). Redirects report the first status and final URL.
  - Writes <out>/soft404.json; never requests logout/delete/cart/payment URLs
  - robots.txt: 4xx means no restrictions; 5xx/timeout/network error exits 2 without probing

Exit codes: 0 = no soft-404s, 1 = soft-404s found (or stopped early), 2 = could not run
`;

function localOnlyHost(hostname) {
  return new Set(['localhost', '127.0.0.1', '::1', '[::1]']).has(hostname);
}

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seedText) {
  let state = hashString(seedText) || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

function tokenFromRng(rng, length = 8) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[Math.floor(rng() * alphabet.length)];
  return out;
}

export function patternForPathname(pathname) {
  const segs = String(pathname || '/')
    .split('/')
    .filter(Boolean);
  if (segs.length === 0) return null;
  const mapped = segs.map((seg, idx) => {
    if (/^\d+$/.test(seg)) return ':id';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ':uuid';
    if (/^[0-9a-f]{16,}$/i.test(seg)) return ':hex';
    const last = idx === segs.length - 1;
    if (last && idx > 0 && !/\.(?:html?|php|aspx?|jsp|xml|json)$/i.test(seg) && /[a-z]/i.test(seg)) return ':slug';
    return seg;
  });
  if (!mapped.some((s) => s.startsWith(':'))) return null;
  return '/' + mapped.join('/');
}

function fillPattern(pattern, rng) {
  return pattern
    .split('/')
    .map((seg) => {
      if (seg === ':id') return String(900000000 + Math.floor(rng() * 99999999));
      if (seg === ':uuid') {
        const h = () => tokenFromRng(rng, 8);
        const hex = tokenFromRng(rng, 8);
        return `${hex.slice(0, 8)}-${hex.slice(0, 4)}-4${hex.slice(1, 4)}-a${hex.slice(0, 3)}-${h().slice(0, 12).padEnd(12, '0')}`;
      }
      if (seg === ':hex') return tokenFromRng(rng, 24);
      if (seg === ':slug') return `zz-missing-${tokenFromRng(rng, 8)}`;
      return seg;
    })
    .join('/');
}

function patternIsUnsafe(pattern) {
  return !!unsafeUrlReason('http://pattern.invalid' + pattern);
}

function readCrawlPatterns(outDir, origin, startUrl) {
  const crawlPath = join(outDir, 'crawl.json');
  if (!existsSync(crawlPath)) return { patterns: [], skippedPatterns: [], usedCrawlEvidence: false };
  let data;
  try {
    data = JSON.parse(readFileSync(crawlPath, 'utf8'));
  } catch {
    return { patterns: [], skippedPatterns: [], usedCrawlEvidence: false };
  }
  const pages = Array.isArray(data.pages) ? data.pages : [];
  const patterns = new Set();
  const skippedPatterns = new Set();
  const addPattern = (u) => {
    const p = patternForPathname(u.pathname);
    if (!p) return;
    if (patternIsUnsafe(p) || unsafeUrlReason(u.href)) {
      skippedPatterns.add(p);
      return;
    }
    patterns.add(p);
  };
  for (const page of pages) {
    for (const candidate of [page.url, page.finalUrl]) {
      if (!candidate) continue;
      try {
        const u = new URL(candidate, startUrl);
        if (u.origin !== origin) continue;
        addPattern(u);
      } catch {
        /* skip */
      }
    }
    const links = page.html && Array.isArray(page.html.internalLinks) ? page.html.internalLinks : [];
    for (const link of links) {
      try {
        const u = new URL(link, origin);
        addPattern(u);
      } catch {
        /* skip */
      }
    }
  }
  return { patterns: [...patterns].sort(), skippedPatterns: [...skippedPatterns].sort(), usedCrawlEvidence: true };
}

async function discoverPatterns(startUrl, outDir, policy) {
  const origin = new URL(startUrl).origin;
  const fromCrawl = readCrawlPatterns(outDir, origin, startUrl);
  const patterns = new Set(fromCrawl.patterns);
  const skippedPatterns = new Set(fromCrawl.skippedPatterns);
  const addPattern = (u) => {
    const p = patternForPathname(u.pathname);
    if (!p) return;
    if (patternIsUnsafe(p) || unsafeUrlReason(u.href)) {
      skippedPatterns.add(p);
      return;
    }
    patterns.add(p);
  };
  if (!fromCrawl.usedCrawlEvidence) {
    const startPath = new URL(startUrl).pathname;
    const own = patternForPathname(startPath);
    if (own) {
      if (patternIsUnsafe(own)) skippedPatterns.add(own);
      else patterns.add(own);
    }
    const res = await policy.request(startUrl, { kind: 'page' });
    if (!res.blocked && !res.error && res.status === 200 && res.buffer && isHtmlContentType(res.contentType)) {
      const parsed = parseHtml(res.buffer.toString('utf8'));
      for (const href of parsed.anchors) {
        try {
          const u = new URL(href, startUrl);
          if (u.origin !== origin) continue;
          addPattern(u);
        } catch {
          /* skip */
        }
      }
    }
  }
  if (patterns.size === 0 && skippedPatterns.size === 0) patterns.add('/:slug');
  return {
    patterns: [...patterns].sort(),
    skippedPatterns: [...skippedPatterns].sort(),
    usedCrawlEvidence: fromCrawl.usedCrawlEvidence,
  };
}

function parseArgsSoft404(argv) {
  const { positional, options } = parseArgs(argv, {
    value: ['--out', '--delay', '--timeout', '--seed', '--max-pages'],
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
  const settings = {
    out: options['--out'] || 'audit-reports/evidence',
    delayMs: options['--delay'] !== undefined ? parsePositiveInt(options['--delay'], '--delay', { min: 0 }) : DEFAULTS.delayMs,
    timeoutMs: options['--timeout'] !== undefined ? parsePositiveInt(options['--timeout'], '--timeout') : DEFAULTS.timeoutMs,
    seed: options['--seed'] !== undefined ? parsePositiveInt(options['--seed'], '--seed') : 1,
    maxPages:
      options['--max-pages'] !== undefined ? parsePositiveInt(options['--max-pages'], '--max-pages') : null,
    maxBytes: DEFAULTS.maxBytes,
    allowPublicOut: !!options['--allow-public-out'],
  };
  if (settings.delayMs === 0 && !localOnlyHost(start.hostname)) {
    throw new UsageError('--delay 0 is allowed only for localhost');
  }
  return { start, settings };
}

async function main() {
  const argv = process.argv.slice(2);
  if (wantsHelp(argv)) {
    process.stdout.write(HELP);
    return EXIT.OK;
  }
  let parsed;
  try {
    parsed = parseArgsSoft404(argv);
  } catch (err) {
    process.stderr.write(`soft404: ${err.message}\nRun with --help for usage.\n`);
    return EXIT.ERROR;
  }
  const { start, settings } = parsed;
  try {
    assertSafeOutputDir(settings.out, settings.allowPublicOut);
  } catch (err) {
    process.stderr.write(`soft404: ${err.message}\n`);
    return EXIT.ERROR;
  }

  const origin = start.origin;
  const policy = createRequestPolicy({
    startUrl: start.href,
    delayMs: settings.delayMs,
    timeoutMs: settings.timeoutMs,
    maxBytes: settings.maxBytes,
  });
  const startDecision = policy.check(start.href, { kind: 'page' });
  if (!startDecision.allowed) {
    process.stderr.write(`soft404: refusing start URL (${startDecision.reason}): ${maskUrl(start.href)}\n`);
    return EXIT.ERROR;
  }
  let robotsState;
  try {
    robotsState = await loadRobotsWithPolicy(policy, origin);
  } catch (err) {
    process.stderr.write(`soft404: ${err.message}\n`);
    return EXIT.ERROR;
  }
  policy.setRobots(robotsState.robots);
  const robots = robotsState.robots;

  let discovered;
  try {
    discovered = await discoverPatterns(start.href.replace(/#.*$/, ''), settings.out, policy);
  } catch (err) {
    process.stderr.write(`soft404: ${err.message}\n`);
    return EXIT.ERROR;
  }

  const patternResults = [];
  const findings = [];
  let consecutiveErrors = 0;
  let stoppedReason = null;
  let probesRequested = 0;

  outer: for (const pattern of discovered.patterns) {
    const probes = [];
    for (let n = 1; n <= 2; n++) {
      const rng = makeRng(`${settings.seed}:${pattern}:${n}`);
      const pathname = fillPattern(pattern, rng);
      const probeUrl = origin + pathname;
      let skipReason = null;
      const decision = policy.check(probeUrl, { kind: 'page' });
      if (!decision.allowed) skipReason = decision.reason;
      else if (settings.maxPages !== null && probesRequested >= settings.maxPages) skipReason = 'max-pages';
      if (skipReason) {
        probes.push({
          url: maskUrl(probeUrl),
          status: null,
          firstStatus: null,
          error: null,
          reason: null,
          skipped: skipReason,
          finalUrl: maskUrl(probeUrl),
          redirectChain: [],
        });
        continue;
      }
      probesRequested++;
      let current = probeUrl;
      let status = null;
      let firstStatus = null;
      let error = null;
      let homepageRedirect = false;
      const chain = [];
      let finalUrl = current;
      for (let hop = 0; hop < 5; hop++) {
        const hopDecision = policy.check(current, { kind: 'page' });
        if (!hopDecision.allowed) {
          error = `blocked:${hopDecision.reason}`;
          break;
        }
        const res = await policy.request(current, { kind: 'page' });
        if (res.blocked) {
          error = `blocked:${res.reason}`;
          break;
        }
        if (res.error) {
          error = res.error;
          break;
        }
        if (firstStatus === null) firstStatus = res.status;
        status = res.status;
        if (res.status === 429 || res.status >= 500) consecutiveErrors++;
        else consecutiveErrors = 0;
        if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
          let next;
          try {
            next = new URL(res.headers.location, current);
          } catch {
            break;
          }
          chain.push({ url: maskUrl(current), status: res.status, location: maskUrl(next.href) });
          if (next.origin !== origin) {
            finalUrl = current;
            break;
          }
          if (next.pathname === '/' && next.search === '') {
            homepageRedirect = true;
            finalUrl = next.href;
            break;
          }
          const nextDecision = policy.check(next.href, { kind: 'page' });
          if (!nextDecision.allowed) {
            finalUrl = current;
            break;
          }
          current = next.href;
          finalUrl = current;
          continue;
        }
        finalUrl = current;
        break;
      }
      let reason = null;
      if (!error) {
        if (homepageRedirect) reason = 'redirects-to-homepage';
        else if (chain.length > 0 && status === 200) reason = 'redirects-to-other-page';
        else if (status === 200) reason = 'returns-200';
      }
      const probe = {
        url: maskUrl(probeUrl),
        status,
        firstStatus,
        error,
        reason,
        skipped: null,
        finalUrl: maskUrl(finalUrl),
        redirectChain: chain,
      };
      probes.push(probe);
      if (consecutiveErrors >= DEFAULTS.stopAfterServerErrors) {
        stoppedReason = 'repeated-429-or-5xx';
        patternResults.push({ pattern, probes });
        break outer;
      }
    }
    patternResults.push({ pattern, probes });
    const matched = probes.filter((p) => p.reason);
    if (matched.length > 0) {
      const first = matched[0];
      findings.push({
        ruleId: RULE_IDS.soft404,
        label: 'likely soft 404',
        fingerprint: `${RULE_IDS.soft404}::${pattern}`,
        urlPattern: pattern,
        reason: first.reason,
        firstStatus: first.firstStatus,
        finalUrl: first.finalUrl,
        probes: matched.map((p) => ({
          url: p.url,
          status: p.status,
          firstStatus: p.firstStatus,
          finalUrl: p.finalUrl,
          reason: p.reason,
        })),
        severity: first.reason === 'redirects-to-homepage' ? 'P1' : 'P2',
      });
    }
  }

  const evidence = {
    script: 'soft404',
    version: VERSION,
    generatedAt: utcNow(),
    url: maskUrl(start.href),
    findingLabel: 'likely soft 404',
    settings: {
      delayMs: settings.delayMs,
      timeoutMs: settings.timeoutMs,
      seed: settings.seed,
      maxPages: settings.maxPages,
      usedCrawlEvidence: discovered.usedCrawlEvidence,
    },
    summary: {
      patternsTested: patternResults.length,
      probesRequested: patternResults.reduce((acc, p) => acc + p.probes.length, 0),
      soft404Patterns: findings.length,
      stoppedReason,
    },
    skippedPatterns: discovered.skippedPatterns,
    patterns: patternResults,
    findings,
  };

  let outPath;
  try {
    outPath = writeEvidence(settings.out, 'soft404.json', evidence, { allowPublicOut: settings.allowPublicOut });
  } catch (err) {
    process.stderr.write(`soft404: ${err.message}\n`);
    return EXIT.ERROR;
  }
  const skippedProbeLines = patternResults
    .flatMap((p) => p.probes.filter((probe) => probe.skipped).map((probe) => `  skipped: ${probe.skipped} ${probe.url}\n`))
    .join('');
  const skippedPatternLines = discovered.skippedPatterns.map((p) => `  skipped pattern: unsafe-url ${p}\n`).join('');
  process.stdout.write(
    `soft404: ${patternResults.length} pattern(s), ${evidence.summary.probesRequested} probe(s), ${findings.length} likely soft 404 pattern(s) -> ${outPath}\n` +
      skippedPatternLines +
      skippedProbeLines
  );
  return findings.length > 0 || stoppedReason ? EXIT.PROBLEMS : EXIT.OK;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
