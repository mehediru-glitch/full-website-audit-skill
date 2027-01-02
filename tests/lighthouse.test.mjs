import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, repoRoot, startServer, sendHtml, readJson } from './helpers.mjs';
import { summarizeLighthouseRuns, ABSOLUTE_MINIMUMS } from '../scripts/lib/lighthouse-summary.mjs';
import { detectInstalledBrowser, findToolPackage } from '../scripts/lib/tools.mjs';

const fixture = (name) => JSON.parse(readFileSync(join(repoRoot, 'tests', 'fixtures', name), 'utf8'));
const unstableRuns = fixture('lighthouse-unstable.json');
const failedRuns = fixture('lighthouse-failed.json');
const tinyNoiseRuns = fixture('lighthouse-tiny-noise.json');

test('lighthouse summary computes median/min/max and marks >20% spread above absolute minimum unstable (saved sample data)', () => {
  const summary = summarizeLighthouseRuns(unstableRuns);
  assert.equal(summary.status, 'unstable');
  assert.equal(summary.unstable, true);
  assert.equal(summary.thresholds.relativePct, 20);
  assert.deepEqual(ABSOLUTE_MINIMUMS, { lcpMs: 100, cls: 0.02, tbtMs: 50, fcpMs: 100, ttfbMs: 50 });
  assert.deepEqual(summary.thresholds.absoluteMinimum, ABSOLUTE_MINIMUMS);
  assert.match(summary.thresholds.note, /our own choice/i);
  assert.equal(summary.completedRuns, 3);
  assert.equal(summary.failedRuns, 0);
  assert.equal(summary.metrics.lcpMs.median, 2200);
  assert.equal(summary.metrics.lcpMs.min, 2000);
  assert.equal(summary.metrics.lcpMs.max, 3000);
  assert.equal(summary.metrics.lcpMs.spreadPct, 45.5);
  assert.equal(summary.metrics.lcpMs.range, 1000);
  assert.equal(summary.metrics.lcpMs.unstableMetric, true);
  assert.equal(summary.metrics.cls.median, 0.06);
  assert.equal(summary.metrics.tbtMs.median, 120);
  assert.ok(summary.metrics.lcpMs.unstableMetric);
  assert.ok(summary.metrics.tbtMs.unstableMetric);
  assert.equal(summary.benchmarkIndex.median, 980);
  assert.deepEqual(summary.benchmarkIndex.values, [940, 980, 1000]);
  assert.ok(!JSON.stringify(summary).toLowerCase().includes('inp'), 'INP must not be reported');
});

test('lighthouse summary ignores tiny absolute changes even when relative spread is over 20% (our absolute minimums)', () => {
  const summary = summarizeLighthouseRuns(tinyNoiseRuns);
  assert.equal(summary.metrics.ttfbMs.spreadPct, 25);
  assert.ok(summary.metrics.ttfbMs.spreadPct > 20);
  assert.equal(summary.metrics.ttfbMs.range, 5);
  assert.ok(summary.metrics.ttfbMs.range < ABSOLUTE_MINIMUMS.ttfbMs);
  assert.equal(summary.metrics.ttfbMs.unstableMetric, false);
  assert.equal(summary.status, 'stable');
  assert.equal(summary.unstable, false);
});

test('lighthouse summary keeps a failed run as failed and never fills an estimate', () => {
  const summary = summarizeLighthouseRuns(failedRuns);
  assert.equal(summary.status, 'failed');
  assert.equal(summary.completedRuns, 2);
  assert.equal(summary.failedRuns, 1);
  assert.equal(summary.failed.length, 1);
  assert.equal(summary.failed[0].run, 2);
  assert.match(summary.failed[0].error, /Chrome crashed/);
  assert.equal(summary.metrics.lcpMs.samples, 2);
  assert.equal(summary.metrics.lcpMs.median, 2200);
  assert.equal(summary.runsTotal, 3);
  assert.equal(summary.benchmarkIndex.values.length, 2);
  const allFailed = summarizeLighthouseRuns([{ run: 1, ok: false, error: 'boom' }]);
  assert.equal(allFailed.status, 'failed');
  assert.equal(allFailed.metrics.lcpMs, null);
});

function writeFakeLighthouseTools() {
  const dir = makeTempDir('fwa-fake-tools-');
  const mods = join(dir, 'node_modules');
  mkdirSync(join(mods, 'lighthouse'), { recursive: true });
  mkdirSync(join(mods, 'chrome-launcher'), { recursive: true });
  writeFileSync(
    join(mods, 'lighthouse', 'package.json'),
    JSON.stringify({ name: 'lighthouse', version: '0.0.0-fake', main: 'index.js' })
  );
  writeFileSync(
    join(mods, 'lighthouse', 'index.js'),
    `const fs = require('fs');
async function lighthouse(url, flags) {
  const seq = JSON.parse(fs.readFileSync(process.env.FAKE_LH_SEQ, 'utf8'));
  const stateFile = process.env.FAKE_LH_STATE;
  const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { n: 0 };
  const item = seq[state.n] || seq[seq.length - 1];
  state.n += 1;
  fs.writeFileSync(stateFile, JSON.stringify(state));
  if (item.error) throw new Error(item.error);
  const m = item.metrics;
  const a = (v) => ({ numericValue: v });
  const lhr = {
    lighthouseVersion: 'fake-0.0.0',
    fetchTime: '2026-01-01T00:00:00.000Z',
    userAgent: 'fake-ua',
    configSettings: { formFactor: 'mobile', screenEmulation: { mobile: true }, throttlingMethod: 'simulate', throttling: {} },
    environment: { benchmarkIndex: item.benchmarkIndex === undefined ? 900 : item.benchmarkIndex },
    audits: {
      'largest-contentful-paint': a(m.lcpMs),
      'cumulative-layout-shift': a(m.cls),
      'total-blocking-time': a(m.tbtMs),
      'first-contentful-paint': a(m.fcpMs),
      'server-response-time': a(m.ttfbMs)
    }
  };
  return { lhr };
}
module.exports = lighthouse;
module.exports.default = lighthouse;
`
  );
  writeFileSync(
    join(mods, 'chrome-launcher', 'package.json'),
    JSON.stringify({ name: 'chrome-launcher', version: '0.0.0-fake', main: 'index.js' })
  );
  writeFileSync(
    join(mods, 'chrome-launcher', 'index.js'),
    `module.exports = { launch: async () => ({ port: 9333, kill: async () => {} }), Launcher: class {} };\n`
  );
  return dir;
}

const hasChrome = !!detectInstalledBrowser();
async function runFakeLighthouse(seq) {
  const tools = writeFakeLighthouseTools();
  const cfg = makeTempDir();
  const seqFile = join(cfg, 'seq.json');
  const stateFile = join(cfg, 'state.json');
  writeFileSync(seqFile, JSON.stringify(seq), 'utf8');
  const out = makeTempDir();
  const result = await runNode(
    [scriptPath('lighthouse.mjs'), 'https://example.test/', '--out', out, '--tools', tools],
    { env: { FWA_TOOLS_DIR: '', NODE_PATH: '', FAKE_LH_SEQ: seqFile, FAKE_LH_STATE: stateFile }, timeoutMs: 60000 }
  );
  let data = null;
  try {
    data = readJson(join(out, 'lighthouse.json'));
  } catch {
    data = null;
  }
  const calls = JSON.parse(readFileSync(stateFile, 'utf8')).n;
  return { result, data, calls };
}

const baseMetrics = (lcp) => ({ lcpMs: lcp, cls: 0, tbtMs: 100, fcpMs: 1000, ttfbMs: 100 });

test(
  'lighthouse.mjs: unstable measurement triggers 2 extra runs (5 total); exit 0; still unstable becomes "not tested: unstable lab environment"',
  { skip: hasChrome ? false : 'no installed Chrome or Edge' },
  async () => {
    const stableAfter5 = await runFakeLighthouse([
      { metrics: baseMetrics(1000), benchmarkIndex: 901 },
      { metrics: baseMetrics(1000), benchmarkIndex: 902 },
      { metrics: baseMetrics(1250), benchmarkIndex: 903 },
      { metrics: baseMetrics(1250), benchmarkIndex: 904 },
      { metrics: baseMetrics(1250), benchmarkIndex: 905 },
    ]);
    assert.equal(stableAfter5.result.code, 0, stableAfter5.result.stderr + stableAfter5.result.stdout);
    assert.equal(stableAfter5.calls, 5, '3 unstable runs must trigger 2 more runs');
    assert.equal(stableAfter5.data.runs.length, 5);
    assert.equal(stableAfter5.data.summary.status, 'stable');
    assert.equal(stableAfter5.data.summary.metrics.lcpMs.median, 1250);
    assert.equal(stableAfter5.data.resultNote, null);
    assert.deepEqual(stableAfter5.data.meta.benchmarkIndex.values, [901, 902, 903, 904, 905]);
    assert.equal(stableAfter5.data.meta.benchmarkIndex.median, 903);
    assert.match(stableAfter5.result.stdout, /lighthouse: stable/);

    const stillUnstable = await runFakeLighthouse([
      { metrics: baseMetrics(1000), benchmarkIndex: 700 },
      { metrics: baseMetrics(1000), benchmarkIndex: 701 },
      { metrics: baseMetrics(1500), benchmarkIndex: 702 },
      { metrics: baseMetrics(1500), benchmarkIndex: 703 },
      { metrics: baseMetrics(1500), benchmarkIndex: 704 },
    ]);
    assert.equal(stillUnstable.result.code, 0, 'unstable is a measurement property, not a finding or exit 1');
    assert.equal(stillUnstable.calls, 5);
    assert.equal(stillUnstable.data.summary.status, 'unstable');
    assert.equal(stillUnstable.data.resultNote, 'not tested: unstable lab environment');
    assert.match(stillUnstable.result.stdout, /not tested: unstable lab environment/);
  }
);

test(
  'lighthouse.mjs: a failed run stays failed, no extra estimate, exit 1, 3-run path is not retried as 5',
  { skip: hasChrome ? false : 'no installed Chrome or Edge' },
  async () => {
    const failed = await runFakeLighthouse([
      { metrics: baseMetrics(1100), benchmarkIndex: 800 },
      { error: 'Chrome crashed while loading the page' },
      { metrics: baseMetrics(1200), benchmarkIndex: 802 },
    ]);
    assert.equal(failed.result.code, 1);
    assert.equal(failed.calls, 3);
    assert.equal(failed.data.runs.length, 3);
    assert.equal(failed.data.summary.status, 'failed');
    assert.equal(failed.data.summary.failedRuns, 1);
    assert.match(failed.data.summary.failed[0].error, /Chrome crashed/);
    assert.equal(failed.data.runs[1].ok, false);
    assert.equal(failed.data.resultNote, null);
  }
);

test('lighthouse.mjs missing tool: exits 2 with exact name, install command and --tools instruction', async () => {
  const empty = makeTempDir();
  const out = makeTempDir();
  const result = await runNode(
    [scriptPath('lighthouse.mjs'), 'http://127.0.0.1:9/', '--out', out, '--tools', empty],
    { env: { FWA_TOOLS_DIR: '', NODE_PATH: '' } }
  );
  assert.equal(result.code, 2);
  assert.match(result.stderr, /Optional tool "lighthouse" was not found/);
  assert.match(result.stderr, /npm install lighthouse/);
  assert.match(result.stderr, /--tools "<tools-folder>"/);
  assert.match(result.stderr, /never into the audited project or this repo/);
  assert.match(result.stderr, /Nothing was downloaded or installed/);
});

test('lighthouse.mjs --help explains that unstable describes the measurement and never implies exit 1', async () => {
  const help = await runNode([scriptPath('lighthouse.mjs'), '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /lighthouse\.mjs/);
  assert.match(help.stdout, /unstable describes the measurement, not the website/i);
  assert.match(help.stdout, /not tested: unstable lab environment/);
});

const lighthousePkg = findToolPackage('lighthouse', { toolsDir: process.env.FWA_TOOLS_DIR || '' });
test(
  'lighthouse.mjs real run (requires lighthouse installed)',
  { skip: lighthousePkg ? false : 'lighthouse is not installed (optional tool; set FWA_TOOLS_DIR to a tools folder)' },
  async () => {
    const server = await startServer((req, res, { pathname }) => {
      if (pathname === '/') {
        sendHtml(
          res,
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Lighthouse test</title></head><body><main><h1>Lighthouse test</h1><p>Hello world.</p></main></body></html>'
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    const out = makeTempDir();
    try {
      const result = await runNode(
        [scriptPath('lighthouse.mjs'), server.url + '/', '--out', out, '--tools', process.env.FWA_TOOLS_DIR || ''],
        { env: { FWA_TOOLS_DIR: process.env.FWA_TOOLS_DIR || '' }, timeoutMs: 300000 }
      );
      assert.ok([0, 1].includes(result.code), result.stderr + '\n' + result.stdout);
      assert.match(result.stdout, /lighthouse: /);
      const data = readJson(join(out, 'lighthouse.json'));
      assert.equal(data.labData, true);
      assert.ok(data.runs.length === 3 || data.runs.length === 5);
      assert.ok(data.meta.lighthouseVersion, 'lighthouse version recorded');
      assert.ok(data.summary.metrics.lcpMs && typeof data.summary.metrics.lcpMs.median === 'number');
      assert.equal('inp' in data.summary.metrics, false, 'INP must never be reported');
      assert.ok(data.runs.some((r) => r.ok === true), 'at least one real run completed');
      assert.ok('benchmarkIndex' in data.meta, 'benchmarkIndex saved');
    } finally {
      await server.close();
    }
  }
);
