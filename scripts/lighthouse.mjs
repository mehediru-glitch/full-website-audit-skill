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
  - If the 3 runs are unstable, runs 2 more (5 total) to check whether the measurement settles
  - Reports median, minimum, maximum and range for LCP, CLS, TBT, FCP and server response time (TTFB)
  - Records tool versions, device settings and Lighthouse benchmarkIndex; labels everything "lab data"
  - NEVER reports INP (INP requires field data or a scripted interaction)
  - unstable describes the measurement, not the website; it is never a finding and never exit 1
  - Unstable means BOTH a relative spread over 20% AND an absolute range at least our own minimums
    (lcpMs 100, cls 0.02, tbtMs 50, fcpMs 100, ttfbMs 50; our own choice, not a Google rule)
  - If still unstable after 5 runs, the result is "not tested: unstable lab environment"
  - A failed run is reported as failed, never replaced with an estimate
  - Never run tests or other heavy jobs at the same time as these runs
  - Does NOT download a browser; uses installed Chrome or Edge (CHROME_PATH)

Exit codes: 0 = runs completed (stable or unstable measurement), 1 = one or more runs failed, 2 = could not run (missing tools/browser)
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
  const extractBenchmarkIndex = (lhr) => {
    const value = lhr && lhr.environment && lhr.environment.benchmarkIndex;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  const runOnce = async (runNumber, launcher) => {
    try {
      const result = await runLighthouse(url, { ...flags, port: launcher.port });
      if (!result || !result.lhr) throw new Error('lighthouse returned no lhr');
      if (!firstLhr) firstLhr = result.lhr;
      runs.push({
        run: runNumber,
        ok: true,
        metrics: extractMetricsFromLhr(result.lhr),
        benchmarkIndex: extractBenchmarkIndex(result.lhr),
        fetchTime: result.lhr.fetchTime || null,
      });
    } catch (err) {
      runs.push({ run: runNumber, ok: false, error: String((err && err.message) || err).slice(0, 300) });
    }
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
      for (let i = 1; i <= 3; i++) await runOnce(i, launcher);
      const firstSummary = summarizeLighthouseRuns(runs);
      if (firstSummary.status === 'unstable') {
        for (let i = 4; i <= 5; i++) await runOnce(i, launcher);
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
  const resultNote = summary.status === 'unstable' ? 'not tested: unstable lab environment' : null;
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
    note:
      'All values are lab data from 3 sequential page-load runs (5 when the first 3 are unstable). ' +
      'INP is not measured (needs field data or scripted interaction). "unstable" describes the measurement, not the website.',
    resultNote,
    settings: {
      out: settings.out,
      runs: runs.length,
      baseRuns: 3,
      maxRuns: 5,
      browser: browser.name,
      formFactor: flags.formFactor,
      onlyCategories: flags.onlyCategories,
    },
    meta: {
      lighthouseVersion: (lighthousePkg.version || (firstLhr && firstLhr.lighthouseVersion)) || null,
      userAgent: (firstLhr && firstLhr.userAgent) || null,
      device: pickDeviceSettings(firstLhr),
      benchmarkIndex: summary.benchmarkIndex,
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
  const completedNote = `${summary.completedRuns}/${runs.length}`;
  process.stdout.write(
    `lighthouse: ${summary.status} (${completedNote} completed, ${summary.failedRuns} failed) -> ${outPath}\n` +
      (resultNote ? `  ${resultNote}\n` : '') +
      `  metrics (lab data): ${JSON.stringify(summary.metrics)}\n` +
      `  benchmarkIndex median=${summary.benchmarkIndex.median} stable=${evidence.stable} unstable=${evidence.unstable} failedRuns=${evidence.failedRuns}\n`
  );
  return summary.status === 'failed' ? EXIT.PROBLEMS : EXIT.OK;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
