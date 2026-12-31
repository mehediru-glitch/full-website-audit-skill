import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, startServer, sendHtml, sendRedirect, runNode, makeTempDir, readJson } from './helpers.mjs';

test('soft404 detects catch-all 200 pages and redirects to the homepage', async () => {
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/') {
      sendHtml(
        res,
        '<html><body><a href="/product/1">p1</a><a href="/product/2">p2</a><a href="/category/books">books</a></body></html>'
      );
      return;
    }
    if (pathname.startsWith('/product/')) {
      sendHtml(res, '<html><body><h1>Generic product</h1></body></html>');
      return;
    }
    if (pathname.startsWith('/category/')) {
      sendRedirect(res, '/');
      return;
    }
    sendHtml(res, 'missing', { status: 404 });
  });
  const out = makeTempDir();
  try {
    const crawl = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0']);
    assert.equal(crawl.code, 0, crawl.stderr);
    const run = await runNode([scriptPath('soft404.mjs'), server.url + '/', '--out', out, '--delay', '0', '--seed', '7']);
    assert.equal(run.code, 1, run.stderr);
    assert.ok(existsSync(join(out, 'soft404.json')));
    const data = readJson(join(out, 'soft404.json'));
    assert.equal(data.script, 'soft404');
    assert.equal(data.settings.usedCrawlEvidence, true);
    assert.ok(data.patterns.length >= 2);
    const patterns = data.patterns.map((p) => p.pattern);
    assert.ok(patterns.includes('/product/:id'));
    assert.ok(patterns.includes('/category/:slug'));
    for (const p of data.patterns) assert.equal(p.probes.length, 2);
    const productFinding = data.findings.find((f) => f.urlPattern === '/product/:id');
    assert.ok(productFinding);
    assert.equal(productFinding.ruleId, 'R07-SOFT404');
    assert.equal(productFinding.fingerprint, 'R07-SOFT404::/product/:id');
    assert.equal(productFinding.reason, 'returns-200');
    const categoryFinding = data.findings.find((f) => f.urlPattern === '/category/:slug');
    assert.ok(categoryFinding);
    assert.equal(categoryFinding.reason, 'redirects-to-homepage');
    // deterministic seed: same tokens on a second run
    const out2 = makeTempDir();
    const run2 = await runNode([scriptPath('soft404.mjs'), server.url + '/', '--out', out, '--delay', '0', '--seed', '7']);
    assert.equal(run2.code, 1);
    const data2 = readJson(join(out, 'soft404.json'));
    assert.deepStrictEqual(data.patterns, data2.patterns);
    assert.ok(out2);
  } finally {
    await server.close();
  }
});

test('soft404 reports no findings on a clean site and works without crawl.json', async () => {
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/') {
      sendHtml(res, '<html><body><a href="/product/1">p1</a><a href="/about">about</a></body></html>');
      return;
    }
    if (pathname === '/product/1' || pathname === '/about') {
      sendHtml(res, '<html><body><h1>ok</h1></body></html>');
      return;
    }
    sendHtml(res, '<html><body>not found</body></html>', { status: 404 });
  });
  const out = makeTempDir();
  try {
    // no crawl.json here: soft404 discovers patterns from the start page
    const run = await runNode([scriptPath('soft404.mjs'), server.url + '/', '--out', out, '--delay', '0']);
    assert.equal(run.code, 0, run.stderr);
    const data = readJson(join(out, 'soft404.json'));
    assert.equal(data.settings.usedCrawlEvidence, false);
    assert.equal(data.summary.soft404Patterns, 0);
    assert.deepEqual(data.findings, []);
    assert.ok(data.patterns.some((p) => p.pattern === '/product/:id'));
    assert.ok(data.patterns.every((p) => p.probes.every((probe) => probe.status === 404)));

    const refused = await runNode([
      scriptPath('soft404.mjs'),
      server.url + '/',
      '--out',
      join(out, 'public_html', 'x'),
      '--delay',
      '0',
    ]);
    assert.equal(refused.code, 2);
    assert.match(refused.stderr, /Refusing to write inside a public web root/);
  } finally {
    await server.close();
  }
});
