import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, repoRoot, startServer, sendHtml, readJson } from './helpers.mjs';
import { summarizeLighthouseRuns } from '../scripts/lib/lighthouse-summary.mjs';
import { findToolPackage } from '../scripts/lib/tools.mjs';

const unstableRuns = JSON.parse(readFileSync(join(repoRoot, 'tests', 'fixtures', 'lighthouse-unstable.json'), 'utf8'));
const failedRuns = JSON.parse(readFileSync(join(repoRoot, 'tests', 'fixtures', 'lighthouse-failed.json'), 'utf8'));

test('lighthouse summary computes median/min/max and marks >20% spread unstable (saved sample data)', () => {
  const summary = summarizeLighthouseRuns(unstableRuns);
  assert.equal(summary.status, 'unstable');
  assert.equal(summary.unstable, true);
  assert.equal(summary.thresholdPct, 20);
  assert.equal(summary.completedRuns, 3);
  assert.equal(summary.failedRuns, 0);
  assert.equal(summary.metrics.lcpMs.median, 2200);
  assert.equal(summary.metrics.lcpMs.min, 2000);
  assert.equal(summary.metrics.lcpMs.max, 3000);
  assert.equal(summary.metrics.lcpMs.spreadPct, 45.5);
  assert.equal(summary.metrics.cls.median, 0.06);
  assert.equal(summary.metrics.tbtMs.median, 120);
  assert.equal(summary.metrics.fcpMs.median, 1600);
  assert.equal(summary.metrics.ttfbMs.median, 220);
  assert.ok(summary.metrics.lcpMs.spreadPct > summary.thresholdPct);
  assert.ok(!JSON.stringify(summary).toLowerCase().includes('inp'), 'INP must not be reported');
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
  assert.ok(!JSON.stringify(summary).toLowerCase().includes('inp'));

  const allFailed = summarizeLighthouseRuns([{ run: 1, ok: false, error: 'boom' }]);
  assert.equal(allFailed.status, 'failed');
  assert.equal(allFailed.metrics.lcpMs, null);
});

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
  assert.match(result.stderr, /never.*downloaded|Nothing was downloaded or installed/i);
});

test('lighthouse.mjs --help works', async () => {
  const help = await runNode([scriptPath('lighthouse.mjs'), '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /lighthouse\.mjs/);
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
      assert.equal(data.runs.length, 3);
      assert.ok(data.meta.lighthouseVersion, 'lighthouse version recorded');
      assert.ok(data.summary.metrics.lcpMs && typeof data.summary.metrics.lcpMs.median === 'number');
      assert.equal('inp' in data.summary.metrics, false, 'INP must never be reported');
      assert.ok(data.runs.some((r) => r.ok === true), 'at least one real run completed');
    } finally {
      await server.close();
    }
  }
);
