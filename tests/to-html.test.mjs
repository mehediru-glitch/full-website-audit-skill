import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, repoRoot } from './helpers.mjs';

const SAMPLE = readFileSync(join(repoRoot, 'examples', 'sample-report.md'), 'utf8');

function reportWithAttackFinding() {
  const malicious = SAMPLE.replace(
    '- **Problem:** Unknown product slugs render the product template with HTTP 200 instead of 404.',
    '- **Problem:** Injected <script>alert(1)</script> and an <img src=x onerror="alert(2)"> attribute plus a [bad link](javascript:alert(3)) and a [good link](http://example.com/docs) and https://example.org/plain.'
  ).replace(
    '- **Impact:** Soft-404 pages may be indexed and dilute crawl budget; users reach empty pages.',
    '- **Impact:** বাংলা লেখা এবং نص عربي للاختبار — mixed direction.'
  );
  return malicious;
}

test('to-html builds one escaped, self-contained HTML report', async () => {
  const folder = makeTempDir();
  const outFile = join(folder, 'client', 'report.html');
  writeFileSync(join(folder, '07-technical-seo.md'), reportWithAttackFinding(), 'utf8');
  const result = await runNode([scriptPath('to-html.mjs'), folder, '--out', outFile]);
  assert.equal(result.code, 0, result.stderr);
  const html = readFileSync(outFile, 'utf8');

  // escaped attack content — never executable/attributes
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!/<script\b/i.test(html), 'no script tags in output');
  assert.ok(!/<[^>]*\sonerror\s*=/i.test(html), 'no onerror attribute in any tag');
  assert.ok(html.includes('onerror=&quot;alert(2)&quot;') || html.includes('onerror="alert(2)"'));
  assert.ok(!/href\s*=\s*["']javascript:/i.test(html), 'javascript: links must not be clickable');
  assert.ok(!/<script>alert\(1\)<\/script>/.test(html));
  // http(s) link clickable
  assert.ok(html.includes('<a href="http://example.com/docs" rel="noopener noreferrer">http://example.com/docs</a>'));
  assert.ok(html.includes('href="https://example.org/plain"'));

  // self-contained: no external requests/scripts
  assert.ok(!/<link\b/i.test(html));
  assert.ok(!/<img\b/i.test(html));
  assert.ok(!/\ssrc\s*=\s*["']https?:/i.test(html));
  assert.ok(html.includes('<style>'));
  assert.ok(!/https?:\/\/[^"'\s]*\.(?:css|js)\b/i.test(html));

  // mobile + print + direction support
  assert.ok(/<meta name="viewport" content="width=device-width, initial-scale=1">/.test(html));
  assert.ok(html.includes('@media print'));
  assert.ok(html.includes('@media (max-width: 640px)'));
  assert.ok(html.includes('unicode-bidi: plaintext'));
  assert.ok(html.includes('dir="auto"'));
  assert.ok(html.includes('বাংলা লেখা'));
  assert.ok(html.includes('نص عربي'));
  assert.ok(html.includes('<meta charset="utf-8">'));

  // content sections
  assert.ok(html.includes('Severity summary'));
  assert.ok(html.includes('Coverage'));
  assert.ok(html.includes('Findings'));
  assert.ok(html.includes('Fixes'));
  assert.ok(html.includes('Tests not performed'));
  assert.ok(html.includes('A07-001'));
  assert.ok(html.includes('R07-SOFT404'));
  assert.ok(html.includes('P1'));
  assert.ok(html.includes('P2'));
});

test('to-html uses the default output name, handles empty folders, and supports --help', async () => {
  const folder = makeTempDir();
  const empty = await runNode([scriptPath('to-html.mjs'), folder]);
  assert.equal(empty.code, 1, 'no reports found -> problems');
  const missing = await runNode([scriptPath('to-html.mjs'), join(folder, 'nope')]);
  assert.equal(missing.code, 2);
  const help = await runNode([scriptPath('to-html.mjs'), '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /to-html\.mjs/);

  const outDir = makeTempDir();
  mkdirSync(join(outDir, 'reports'));
  writeFileSync(join(outDir, 'reports', '07-technical-seo.md'), SAMPLE, 'utf8');
  // default output: <report-folder>/report.html
  const runDefault = await runNode([scriptPath('to-html.mjs'), join(outDir, 'reports')]);
  assert.equal(runDefault.code, 0, runDefault.stderr);
  const html = readFileSync(join(outDir, 'reports', 'report.html'), 'utf8');
  assert.ok(html.includes('Website audit report'));
  assert.ok(html.includes('A07-001'));
});
