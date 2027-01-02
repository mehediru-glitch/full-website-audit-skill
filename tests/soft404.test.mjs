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
    assert.equal(productFinding.firstStatus, 200);
    assert.match(productFinding.finalUrl, /\/product\//);
    const categoryFinding = data.findings.find((f) => f.urlPattern === '/category/:slug');
    assert.ok(categoryFinding);
    assert.equal(categoryFinding.reason, 'redirects-to-homepage');
    assert.equal(categoryFinding.firstStatus, 302);
    assert.match(categoryFinding.finalUrl, /\/(\?.*)?$/);
    assert.match(run.stdout, /likely soft 404/i);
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

test('soft404 uses redirects-to-other-page with first status and final URL, and refuses 5xx robots.txt', async () => {
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (pathname === '/') {
      sendHtml(res, '<html><body><a href="/item/1">item</a></body></html>');
      return;
    }
    if (pathname === '/item/1') {
      sendHtml(res, '<html><body><h1>Item</h1></body></html>');
      return;
    }
    if (pathname.startsWith('/item/')) {
      sendRedirect(res, '/listing/?type=item', 301);
      return;
    }
    if (pathname === '/listing/') {
      sendHtml(res, '<html><body><h1>Listing</h1></body></html>');
      return;
    }
    sendHtml(res, 'missing', { status: 404 });
  });
  const out = makeTempDir();
  try {
    await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0']).catch(() => {});
    const run = await runNode([scriptPath('soft404.mjs'), server.url + '/', '--out', out, '--delay', '0']);
    assert.equal(run.code, 1, run.stderr);
    assert.match(run.stdout, /likely soft 404/i);
    const data = readJson(join(out, 'soft404.json'));
    const item = data.findings.find((f) => f.urlPattern === '/item/:id');
    assert.ok(item, 'item pattern should be a likely soft 404: ' + JSON.stringify(data.findings));
    assert.equal(item.reason, 'redirects-to-other-page');
    assert.equal(item.firstStatus, 301);
    assert.match(item.finalUrl, /\/listing\/\?type=item$/);
    const probe = data.patterns.find((p) => p.pattern === '/item/:id').probes.find((p) => p.reason);
    assert.equal(probe.firstStatus, 301);
    assert.equal(probe.status, 200);
    assert.match(probe.finalUrl, /\/listing\/\?type=item$/);
  } finally {
    await server.close();
  }

  const down = await startServer((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('bad gateway');
      return;
    }
    sendHtml(res, '<html><body>should not be requested</body></html>');
  });
  const outDown = makeTempDir();
  try {
    const res = await runNode([scriptPath('soft404.mjs'), down.url + '/', '--out', outDown, '--delay', '0']);
    assert.equal(res.code, 2, 'soft404 must exit 2 when robots.txt is 5xx');
    assert.match(res.stderr, /robots\.txt/i);
    assert.deepEqual(down.requests.map((r) => r.url), ['/robots.txt']);
  } finally {
    await down.close();
  }
});

test('soft404 probes obey robots.txt and unsafe-URL rules', async () => {
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('User-agent: *\nDisallow: /admin/\n');
      return;
    }
    if (pathname === '/') {
      sendHtml(
        res,
        '<html><body><a href="/admin/1">admin</a><a href="/delete/1">delete</a><a href="/product/1">product</a></body></html>'
      );
      return;
    }
    if (pathname === '/product/1' || pathname === '/admin/1' || pathname === '/delete/1') {
      sendHtml(res, '<html><body><h1>ok</h1></body></html>');
      return;
    }
    sendHtml(res, 'missing', { status: 404 });
  });
  const out = makeTempDir();
  try {
    const crawl = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0']);
    assert.ok([0, 1].includes(crawl.code), crawl.stderr);
    const logAfterCrawl = server.requests.length;
    assert.ok(!server.requests.some((r) => r.url.startsWith('/admin')));
    assert.ok(!server.requests.some((r) => r.url.startsWith('/delete')));
    const run = await runNode([scriptPath('soft404.mjs'), server.url + '/', '--out', out, '--delay', '0']);
    assert.equal(run.code, 0, run.stderr);
    const data = readJson(join(out, 'soft404.json'));
    const pattern = (name) => data.patterns.find((p) => p.pattern === name);
    const admin = pattern('/admin/:id');
    const del = pattern('/delete/:id');
    assert.ok(admin, 'safe patterns derived from links: ' + JSON.stringify(data.patterns.map((p) => p.pattern)));
    assert.equal(del, undefined, 'unsafe patterns must never be probed');
    assert.ok((data.skippedPatterns || []).includes('/delete/:id'), 'unsafe pattern must be recorded as skipped');
    assert.ok(admin.probes.every((p) => p.skipped === 'robots.txt'), JSON.stringify(admin.probes));
    assert.equal(admin.probes.some((p) => p.status !== null && p.status !== undefined), false);
    const soft404Requests = server.requests.slice(logAfterCrawl).map((r) => r.url);
    assert.ok(!soft404Requests.some((u) => u.startsWith('/admin')), 'robots-blocked probe must not be requested');
    assert.ok(!soft404Requests.some((u) => u.startsWith('/delete')), 'unsafe probe must not be requested');
    assert.deepEqual(data.findings, []);
  } finally {
    await server.close();
  }
});
