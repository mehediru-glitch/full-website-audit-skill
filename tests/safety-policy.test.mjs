import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, readJson, startServer, sendHtml, sendRedirect } from './helpers.mjs';
import { detectInstalledBrowser, findToolPackage } from '../scripts/lib/tools.mjs';

const toolsDir = process.env.FWA_TOOLS_DIR || '';
const hasPlaywright = !!findToolPackage('playwright', { toolsDir });
const installedBrowser = detectInstalledBrowser();
const browserSkip = !hasPlaywright
  ? 'Playwright is not installed (optional; set FWA_TOOLS_DIR to a tools folder with playwright)'
  : !installedBrowser
    ? 'No installed Chrome or Edge found'
    : false;

const DIRECT_UNSAFE = [
  '/logout',
  '/logout.php',
  '/signout.html',
  '/sign-out.asp',
  '/sign_out',
  '/delete',
  '/delete.php?id=7',
  '/account/delete-user/5',
  '/remove-user',
  '/destroy_item',
  '/cancel-order',
  '/unsubscribe',
  '/unsubscribe.aspx',
  '/cart/add',
  '/cart/remove',
  '/shop?add-to-cart=12',
  '/shop?remove-from-cart=3',
  '/shop?action=delete',
  '/shop?do=remove',
  '/shop?op=pay',
  '/shop?task=checkout',
  '/checkout.php',
  '/pay.php',
  '/payment',
  '/purchase',
  '/refund',
  '/approve-user',
  '/reset-password',
  '/install.php',
];
const REDIRECT_UNSAFE = {
  '/go-logout': '/logout.php',
  '/go-delete': '/delete.php?id=7',
  '/go-checkout': '/checkout.php',
  '/step1-delete': '/step2-delete',
  '/step2-delete': '/delete.php',
  '/step1-pay': '/step2-pay',
  '/step2-pay': '/pay.php',
  '/go': '/logout.php',
};

function safeHtml(title, body = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`;
}

test('crawl never requests unsafe URLs (30 direct, 1-hop and 2-hop redirects) and lists skipped URLs in output', async () => {
  const links = [...DIRECT_UNSAFE, ...Object.keys(REDIRECT_UNSAFE)].map((u) => `<a href="${u}">x</a>`).join('');
  const server = await startServer((req, res, { pathname, rawUrl }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('User-agent: *\nAllow: /\n');
      return;
    }
    if (pathname === '/sitemap.xml') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (rawUrl === '/' || pathname === '/') {
      sendHtml(res, safeHtml('Safe start', `${links}<a href="/safe">safe</a>`));
      return;
    }
    if (Object.prototype.hasOwnProperty.call(REDIRECT_UNSAFE, rawUrl)) {
      sendRedirect(res, REDIRECT_UNSAFE[rawUrl], 302);
      return;
    }
    if (DIRECT_UNSAFE.includes(rawUrl) || pathname === '/safe') {
      sendHtml(res, safeHtml('Response'));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const out = makeTempDir();
  try {
    const run = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0', '--max-pages', '100']);
    assert.ok([0, 1].includes(run.code), run.stderr);
    const hostile = server.requests.filter((r) => r.url !== '/go' && (r.url === '/logout.php' || /delete|remove|destroy|cancel|unsubscribe|cart|checkout|pay|purchase|refund|approve|reset|install|logout|signout|sign-out|sign_out/i.test(r.url)));
    assert.deepEqual(hostile, [], `unsafe URLs must not be requested: ${JSON.stringify(hostile)}`);
    assert.equal(server.requests.some((r) => r.url === '/logout.php'), false, 'redirect target /logout.php must not be requested');
    const data = readJson(join(out, 'crawl.json'));
    for (const u of ['/logout', '/delete.php?id=7', '/shop?add-to-cart=12', '/destroy_item', '/account/delete-user/5', '/signout.html']) {
      assert.ok(data.skipped.some((s) => s.reason === 'unsafe-url' && s.url.endsWith(u)), `skipped must list ${u}: ${JSON.stringify(data.skipped.filter((s) => s.reason === 'unsafe-url'))}`);
      assert.match(run.stdout, new RegExp(u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `output must show skipped ${u}`);
    }
  } finally {
    await server.close();
  }
});

test('soft404 never builds probes from unsafe patterns', async () => {
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('User-agent: *\nAllow: /\n');
      return;
    }
    if (pathname === '/safe') {
      sendHtml(res, safeHtml('Safe'));
      return;
    }
    if (pathname === '/') {
      sendHtml(res, safeHtml('Home'));
      return;
    }
    sendHtml(res, safeHtml('Response'));
  });
  const out = makeTempDir();
  writeFileSync(
    join(out, 'crawl.json'),
    JSON.stringify({
      pages: [
        {
          url: server.url + '/',
          status: 200,
          html: {
            internalLinks: [
              server.url + '/account/delete-user/5',
              server.url + '/remove-user/10',
              server.url + '/delete.php',
              server.url + '/sign_out/7',
              server.url + '/safe',
            ],
          },
        },
      ],
    }),
    'utf8'
  );
  try {
    const run = await runNode([scriptPath('soft404.mjs'), server.url + '/', '--out', out, '--delay', '0']);
    assert.ok([0, 1].includes(run.code), run.stderr);
    const bad = server.requests.filter((r) => /delete-user|remove-user|delete\.php|sign_out/i.test(r.url));
    assert.deepEqual(bad, [], `unsafe probe URLs must not be requested: ${JSON.stringify(bad)}`);
    const data = readJson(join(out, 'soft404.json'));
    assert.ok(!JSON.stringify(data.patterns).match(/delete-user|remove-user|delete\.php|sign_out/), 'unsafe patterns must not be probed');
  } finally {
    await server.close();
  }
});

test('browser blocks direct unsafe subresources, redirect hops and non-GET requests', { skip: browserSkip }, async () => {
  const server = await startServer((req, res, { pathname, rawUrl }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('User-agent: *\nAllow: /\n');
      return;
    }
    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (pathname === '/') {
      sendHtml(
        res,
        safeHtml(
          'Browser safety',
          '<img src="/delete.php" alt="x"><script>fetch("/api/submit",{method:"POST",body:"x"}).catch(function(){});</script>'
        )
      );
      return;
    }
    if (pathname === '/go') {
      sendRedirect(res, '/logout.php', 302);
      return;
    }
    if (pathname === '/api/submit' || pathname === '/delete.php' || pathname === '/logout.php') {
      sendHtml(res, safeHtml('Should not be requested'));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const out = makeTempDir();
  writeFileSync(
    join(out, 'crawl.json'),
    JSON.stringify({
      pages: [
        { url: server.url + '/', clickDepth: 0, status: 200, html: { internalLinks: [] } },
        { url: server.url + '/go', clickDepth: 1, status: 200, html: { internalLinks: [] } },
      ],
    }),
    'utf8'
  );
  try {
    const run = await runNode([
      scriptPath('browser.mjs'),
      server.url + '/',
      '--out',
      out,
      '--tools',
      toolsDir,
      '--max-pages',
      '2',
    ]);
    assert.ok([0, 1].includes(run.code), run.stderr + '\n' + run.stdout);
    for (const blockedPath of ['/delete.php', '/api/submit', '/logout.php']) {
      assert.equal(server.requests.some((r) => r.url === blockedPath), false, `${blockedPath} must not reach the server: ${JSON.stringify(server.requests)}`);
    }
    assert.equal(server.requests.some((r) => r.url === '/go'), true, 'safe redirect source /go may be requested');
    const data = readJson(join(out, 'browser.json'));
    const blocked = data.blockedRequests || [];
    assert.ok(blocked.some((b) => b.url.endsWith('/api/submit') && b.method === 'POST' && b.reason === 'method-not-allowed'), JSON.stringify(blocked));
    assert.ok(blocked.some((b) => b.url.endsWith('/delete.php') && b.reason === 'unsafe-url'), JSON.stringify(blocked));
    assert.ok(blocked.some((b) => b.url.endsWith('/logout.php') && b.reason === 'unsafe-url'), JSON.stringify(blocked));
  } finally {
    await server.close();
  }
});

test('sitemap fetching applies safety, same-host, robots and delay rules', async () => {
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(
        `User-agent: *\nAllow: /\nDisallow: /sitemap-blocked.xml\nSitemap: ${server.url}/sitemap-safe.xml\nSitemap: ${server.url}/sitemap-delete.xml\nSitemap: ${server.url}/sitemap-blocked.xml\nSitemap: http://localhost:9/sitemap-offsite.xml\n`
      );
      return;
    }
    if (pathname === '/sitemap-safe.xml') {
      res.writeHead(200, { 'content-type': 'application/xml' });
      res.end(`<?xml version="1.0"?><urlset><url><loc>${server.url}/</loc></url></urlset>`);
      return;
    }
    if (pathname === '/sitemap.xml') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (pathname === '/' || pathname === '/sitemap-delete.xml' || pathname === '/sitemap-blocked.xml') {
      sendHtml(res, safeHtml('Safe'));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const out = makeTempDir();
  try {
    const run = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0', '--max-pages', '5']);
    assert.ok([0, 1].includes(run.code), run.stderr);
    assert.equal(server.requests.some((r) => r.url === '/sitemap-delete.xml'), false, 'unsafe sitemap was requested');
    assert.equal(server.requests.some((r) => r.url === '/sitemap-blocked.xml'), false, 'robots-blocked sitemap was requested');
    const data = readJson(join(out, 'crawl.json'));
    assert.ok(data.sitemaps.fetched.some((f) => f.url.endsWith('/sitemap-safe.xml')), 'safe sitemap fetched');
    assert.ok(data.sitemaps.errors.some((e) => e.url.endsWith('/sitemap-delete.xml') && /blocked|unsafe/.test(e.error)), JSON.stringify(data.sitemaps.errors));
    assert.ok(data.sitemaps.errors.some((e) => e.url.endsWith('/sitemap-blocked.xml') && /blocked|robots/.test(e.error)), JSON.stringify(data.sitemaps.errors));
    assert.ok(data.sitemaps.errors.some((e) => e.url.includes('localhost:9') && /offsite|blocked/.test(e.error)), JSON.stringify(data.sitemaps.errors));
  } finally {
    await server.close();
  }
});
