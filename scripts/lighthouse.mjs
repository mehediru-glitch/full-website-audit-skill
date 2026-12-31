#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { EXIT, VERSION } from './lib/constants.mjs';
import { UsageError, parseArgs, wantsHelp } from './lib/args.mjs';
import { assertSafeOutputDir, maskUrl } from './lib/safety.mjs';
import { detectInstalledBrowser, loadToolPackage, missingToolMessage } from './lib/tools.mjs';
import { summarizeLighthouseRuns } from './lib/lighthouse-summary.mjs';
import { utcNow, writeEvidence } from './lib/json.mjs';

const HELP = `lighthouse.mjs — optional lab performance runs (needs lighthouse and an installed Chrome or Edge)

Usage:
  node scripts/lighthouse.mjs <url> --out <folder> [--tools <folder>] [--allow-public-out]

Options:
  --out <folder>       Report folder for lighthouse.json
  --tools <folder>     Tools folder containing an installed lighthouse package (or set FWA_TOOLS_DIR)
  --allow-public-out   Allow --out inside public_html/www/htdocs/public (owner agreement only)
  --help               Show this help

Behaviour:
  - Runs Lighthouse 3 times, one after another (single page-load run; lab data only)
  - Reports median, minimum and maximum for LCP, CLS, TBT, FCP and server response time (TTFB)
  - Records tool versions and device settings; labels everything "lab data"
  - NEVER reports INP (INP requires field data or a scripted interaction)
  - If runs differ by more than 20% the result is marked "unstable"
  - A failed run is reported as failed, never replaced with an estimate
  - Does NOT download a browser; uses installed Chrome or Edge (CHROME_PATH)

Exit codes: 0 = stable, 1 = unstable or failed runs, 2 = could not run (missing tools/browser)
`;

function parseLighthouseArgs(argv) {
  const { positional, options } = parseArgs(argv, {
    value: ['--out', '--tools'],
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
      allowPublicOut: !!options['--allow-public-out'],
    },
  };
}

export function extractMetricsFromLhr(lhr) {
  const audit = (id) => (lhr && lhr.audits && lhr.audits[id] ? lhr.audits[id].numericValue : undefined);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    lcpMs: num(audit('largest-contentful-paint')),
    cls: num(audit('cumulative-layout-shift')),
    tbtMs: num(audit('total-blocking-time')),
    fcpMs: num(audit('first-contentful-paint')),
    ttfbMs: num(audit('server-response-time')),
  };
}

export function pickDeviceSettings(lhr) {
  const cs = (lhr && lhr.configSettings) || {};
  return {
    formFactor: cs.formFactor || null,
    screenEmulation: cs.screenEmulation || null,
    throttlingMethod: cs.throttlingMethod || null,
    throttling: cs.throttling || null,
    emulatedUserAgent: cs.emulatedUserAgent || null,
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
    parsed = parseLighthouseArgs(argv);
  } catch (err) {
    process.stderr.write(`lighthouse: ${err.message}\nRun with --help for usage.\n`);
    return EXIT.ERROR;
  }
  const { start, settings } = parsed;
  try {
    assertSafeOutputDir(settings.out, settings.allowPublicOut);
  } catch (err) {
    process.stderr.write(`lighthouse: ${err.message}\n`);
    return EXIT.ERROR;
  }

  const lighthousePkg = loadToolPackage('lighthouse', { toolsDir: settings.toolsDir });
  if (!lighthousePkg || !lighthousePkg.mod) {
    process.stderr.write(
      missingToolMessage('lighthouse', 'lab performance runs: LCP, CLS, TBT, FCP, TTFB (3 runs, median/min/max)') + '\n'
    );
    return EXIT.ERROR;
  }
  const browser = detectInstalledBrowser();
  if (!browser) {
    process.stderr.write(
      'lighthouse: no installed Chrome or Edge was found. This script never downloads a browser; install Chrome or Edge and retry.\n'
    );
    return EXIT.ERROR;
  }
  process.env.CHROME_PATH = browser.path;

  const chromeLauncher = loadToolPackage('chrome-launcher', { toolsDir: settings.toolsDir });
  if (!chromeLauncher || !chromeLauncher.mod || !chromeLauncher.mod.launch) {
    process.stderr.write(
      missingToolMessage('chrome-launcher', 'launching installed Chrome/Edge for Lighthouse (comes with lighthouse)') + '\n'
    );
    return EXIT.ERROR;
  }

  const runLighthouse = lighthousePkg.mod.default || lighthousePkg.mod;
  const url = start.href;
  const runs = [];
  let firstLhr = null;
  const flags = {
    output: 'json',
    logLevel: 'error',
    onlyCategories: ['performance'],
    formFactor: 'mobile',
  };
  let launcher = null;
  try {
    try {
      launcher = await chromeLauncher.mod.launch({
        chromePath: browser.path,
        chromeFlags: ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check'],
      });
    } catch (err) {
      const message = `Chrome launch failed: ${String((err && err.message) || err).slice(0, 240)}`;
      for (let i = 1; i <= 3; i++) runs.push({ run: i, ok: false, error: message });
    }
    if (launcher) {
      for (let i = 1; i <= 3; i++) {
        try {
          const result = await runLighthouse(url, { ...flags, port: launcher.port });
          if (!result || !result.lhr) throw new Error('lighthouse returned no lhr');
          if (!firstLhr) firstLhr = result.lhr;
          runs.push({
            run: i,
            ok: true,
            metrics: extractMetricsFromLhr(result.lhr),
            fetchTime: result.lhr.fetchTime || null,
          });
        } catch (err) {
          runs.push({ run: i, ok: false, error: String((err && err.message) || err).slice(0, 300) });
        }
      }
    }
  } finally {
    if (launcher) {
      try {
        await launcher.kill();
      } catch {
        /* already closed */
      }
    }
  }

  const summary = summarizeLighthouseRuns(runs);
  try {
    mkdirSync(settings.out, { recursive: true });
  } catch {
    /* writeEvidence also ensures the folder */
  }
  const evidence = {
    script: 'lighthouse',
    version: VERSION,
    generatedAt: utcNow(),
    url: maskUrl(url),
    labData: true,
    note: 'All values are lab data from 3 sequential page-load runs. INP is not measured (needs field data or scripted interaction).',
    settings: {
      out: settings.out,
      runs: 3,
      browser: browser.name,
      formFactor: flags.formFactor,
      onlyCategories: flags.onlyCategories,
    },
    meta: {
      lighthouseVersion: (lighthousePkg.version || (firstLhr && firstLhr.lighthouseVersion)) || null,
      userAgent: (firstLhr && firstLhr.userAgent) || null,
      device: pickDeviceSettings(firstLhr),
    },
    stable: summary.status === 'stable',
    unstable: summary.status === 'unstable',
    failedRuns: summary.failedRuns,
    summary,
    runs,
  };
  let outPath;
  try {
    outPath = writeEvidence(settings.out, 'lighthouse.json', evidence, { allowPublicOut: settings.allowPublicOut });
  } catch (err) {
    process.stderr.write(`lighthouse: ${err.message}\n`);
    return EXIT.ERROR;
  }
  process.stdout.write(
    `lighthouse: ${summary.status} (${summary.completedRuns}/3 completed, ${summary.failedRuns} failed) -> ${outPath}\n` +
      `  metrics (lab data): ${JSON.stringify(summary.metrics)}\n` +
      `  stable=${evidence.stable} unstable=${evidence.unstable} failedRuns=${evidence.failedRuns}\n`
  );
  return summary.status === 'stable' ? EXIT.OK : EXIT.PROBLEMS;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
