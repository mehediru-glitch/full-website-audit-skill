import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, startServer, sendHtml, sendRedirect, runNode, makeTempDir, readJson, stripTimeFields } from './helpers.mjs';
import { hasPublicRootSegment } from '../scripts/lib/safety.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startMainSite() {
  const other = await startServer((req, res) => {
    sendHtml(res, '<html><body>other host</body></html>');
  });
  const server = await startServer(async (req, res, { pathname, rawUrl }) => {
    const origin = `http://${req.headers.host}`;
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(`User-agent: *\nDisallow: /private/\nSitemap: ${origin}/sitemap_index.xml\n`);
      return;
    }
    if (pathname === '/sitemap_index.xml') {
      res.writeHead(200, { 'content-type': 'application/xml' });
      res.end(
        `<sitemapindex><sitemap><loc>${origin}/sitemap-a.xml</loc></sitemap><sitemap><loc>${origin}/sitemap-b.xml.gz</loc></sitemap></sitemapindex>`
      );
      return;
    }
    if (pathname === '/sitemap-a.xml') {
      res.writeHead(200, { 'content-type': 'application/xml' });
      res.end(
        `<urlset><url><loc>${origin}/</loc></url><url><loc>${origin}/about</loc></url><url><loc>${origin}/product/123</loc></url><url><loc>${origin}/ghost-from-sitemap</loc></url></urlset>`
      );
      return;
    }
    if (pathname === '/sitemap-b.xml.gz') {
      const xml =
        `<urlset><url><loc>${encodeURI(origin + '/bn/পণ্য')}</loc></url><url><loc>${encodeURI(origin + '/ar/منتج')}</loc></url></urlset>`;
      res.writeHead(200, { 'content-type': 'application/gzip' });
      res.end(zlib.gzipSync(Buffer.from(xml, 'utf8')));
      return;
    }
    if (pathname === '/') {
      sendHtml(
        res,
        `<!doctype html><html lang="en"><head>
<title>Home &amp; Test</title>
<meta name=description content="Home description">
<link rel="canonical" href="/">
<meta property="og:title" content="Home OG">
<script type="application/ld+json">{"@type":"WebSite"}</script>
<link rel="alternate" hreflang="bn" href="/bn/পণ্য">
</head><body>
<!-- <h1>Hidden comment heading</h1> -->
<script>const s = "<h1>Not a heading</h1>";</script>
<h1>Welcome <span>Home</span></h1><h2>Sub</h2><h3>Third</h3>
<img src="/ok.png" alt="ok"><img src="/no-alt.png"><img src="/empty-alt.png" alt="">
<a href="/about">About</a><a href="/product/123">Product</a>
<a href="/private/secret">Private</a><a href="/logout">Logout</a>
<a href="/cart/add?id=5">Cart</a><a href="/redir-chain">Chain</a>
<a href="/redir-loop-a">Loop</a><a href="/offsite">Offsite</a>
<a href="/missing-page">Missing</a><a href="/file.pdf">PDF</a>
<a href="/big">Big</a><a href="/slow">Slow</a>
<a href="/jsonld-bad">Bad JSON-LD</a><a href="/redir-secret">Secret redirect</a>
<a href="/bn/%E0%A6%AA%E0%A6%A3%E0%A7%8D%E0%A6%AF">Bangla</a>
<a href="/ar/%D9%85%D9%86%D8%AA%D8%AC">Arabic</a>
<a href="mailto:test@example.com">Mail</a><a href="#section">Frag</a>
</body></html>`,
        { headers: { 'set-cookie': 'session=cookiesecret123; Path=/; HttpOnly' } }
      );
      return;
    }
    if (pathname === '/about') {
      sendHtml(
        res,
        `<html lang=en><head><title>About &amp; Team</title><meta name=description content="About page"><link rel=canonical href="/about"></head><body><h1>About</h1><div class=broken <p>unclosed<span>text</div><a href="/">Home</a></body></html>`
      );
      return;
    }
    if (pathname === '/product/123') {
      sendHtml(
        res,
        `<html lang="en"><head><title>Product 123</title><link rel="canonical" href="/product/123"></head><body><h1>Product</h1><a href="/">Home</a></body></html>`
      );
      return;
    }
    if (pathname === '/private/secret' || pathname === '/logout' || pathname === '/cart/add') {
      sendHtml(res, '<html><body>should never be requested</body></html>');
      return;
    }
    if (pathname === '/redir-chain') return sendRedirect(res, '/hop1', 301);
    if (pathname === '/hop1') return sendRedirect(res, '/about', 302);
    if (pathname === '/redir-loop-a') return sendRedirect(res, '/redir-loop-b', 302);
    if (pathname === '/redir-loop-b') return sendRedirect(res, '/redir-loop-a', 302);
    if (pathname === '/offsite') return sendRedirect(res, `${other.url}/landing`, 302);
    if (pathname === '/redir-secret') return sendRedirect(res, '/?token=locationsecret123&x=1', 302);
    if (pathname === '/missing-page') {
      sendHtml(res, '<html><body>not found</body></html>', { status: 404 });
      return;
    }
    if (pathname === '/file.pdf') {
      res.writeHead(200, { 'content-type': 'application/pdf' });
      res.end('%PDF-1.4 fake');
      return;
    }
    if (pathname === '/big') {
      sendHtml(res, '<html><body>' + 'A'.repeat(5 * 1024 * 1024 + 64) + '</body></html>');
      return;
    }
    if (pathname === '/slow') {
      await sleep(1500);
      sendHtml(res, '<html><body>slow</body></html>');
      return;
    }
    if (pathname === '/jsonld-bad') {
      sendHtml(
        res,
        `<html lang="en"><head><title>Bad JSON-LD</title>
<script type="application/ld+json">{"@type":"Thing"}</script>
<script type="application/ld+json">{"@type": broken}</script>
<script>var x = 1 < 2;</script>
</head><body><h1>Bad JSON-LD</h1></body></html>`
      );
      return;
    }
    if (pathname === '/bn/পণ্য') {
      sendHtml(
        res,
        `<html lang="bn"><head><title>পণ্য তালিকা</title></head><body><h1>পণ্য</h1><a href="/">হোম</a></body></html>`
      );
      return;
    }
    if (pathname === '/ar/منتج') {
      sendHtml(
        res,
        `<html lang="ar" dir="rtl"><head><title>منتج تجريبي</title></head><body><h1>منتج</h1></body></html>`
      );
      return;
    }
    if (pathname === '/ghost-from-sitemap') {
      sendHtml(res, '<html lang="en"><head><title>Ghost</title></head><body><h1>Ghost</h1></body></html>');
      return;
    }
    if (pathname === '/e1' || pathname === '/e2' || pathname === '/e3' || pathname === '/e4' || pathname === '/e5') {
      res.writeHead(429, { 'content-type': 'text/plain' });
      res.end('Too Many Requests');
      return;
    }
    sendHtml(res, '<html><body>404</body></html>', { status: 404 });
  });
  return { server, other };
}

test('crawl records pages, redirects, robots, sitemaps, parsed HTML and skips unsafe URLs', async () => {
  const { server, other } = await startMainSite();
  const out = makeTempDir();
  try {
    const result = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0', '--timeout', '300']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /crawl:/);
    const file = join(out, 'crawl.json');
    assert.ok(existsSync(file));
    const raw = readFileSync(file, 'utf8');
    const data = JSON.parse(raw);

    assert.equal(data.script, 'crawl');
    assert.equal(data.version, '2.0.0');
    assert.equal(data.javascriptExecuted, false);
    assert.equal(data.summary.javascriptExecuted, false);
    assert.ok(data.generatedAt.endsWith('Z'));

    const page = (suffix) => data.pages.find((p) => p.url.endsWith(suffix));

    const home = page('/');
    assert.equal(home.status, 200);
    assert.equal(home.clickDepth, 0);
    assert.equal(home.html.title, 'Home & Test');
    assert.equal(home.html.description, 'Home description');
    assert.ok(home.html.canonical.endsWith('/'));
    assert.equal(home.html.lang, 'en');
    assert.deepEqual(home.html.headings.h1, ['Welcome Home']);
    assert.deepEqual(home.html.headings.h2, ['Sub']);
    assert.deepEqual(home.html.headings.h3, ['Third']);
    assert.equal(home.html.openGraph['og:title'], 'Home OG');
    assert.deepEqual(home.html.imagesWithoutAlt, ['/no-alt.png']);
    assert.ok(home.html.hreflang.some((h) => h.lang === 'bn'));
    assert.ok(home.html.internalLinks.some((l) => l.endsWith('/about')));
    assert.ok(home.html.internalLinks.some((l) => l.endsWith('/product/123')));

    const about = page('/about');
    assert.equal(about.html.title, 'About & Team');
    assert.equal(about.html.description, 'About page');
    assert.deepEqual(about.html.headings.h1, ['About']);

    const chain = page('/redir-chain');
    assert.equal(chain.status, 200);
    assert.ok(chain.finalUrl.endsWith('/about'));
    assert.equal(chain.redirectChain.length, 2);
    assert.equal(chain.redirectChain[0].status, 301);
    assert.equal(chain.redirectChain[1].status, 302);

    const loop = page('/redir-loop-a');
    assert.equal(loop.redirectLoop, true);
    assert.ok(loop.redirectChain.length >= 2);

    const offsite = page('/offsite');
    assert.ok(offsite.redirectOffsite.startsWith(other.url));
    assert.ok(offsite.redirectChain[0].location.startsWith(other.url));
    assert.equal(other.requests.length, 0, 'redirect to another host must not be followed');

    assert.equal(page('/missing-page').status, 404);
    const pdf = page('/file.pdf');
    assert.equal(pdf.html, null);
    assert.match(pdf.contentType, /application\/pdf/);
    assert.equal(page('/big').tooLarge, true);
    assert.equal(page('/big').html, null);
    const slow = page('/slow');
    assert.equal(slow.error, 'timeout');
    assert.equal(slow.status, null);

    const badJsonLd = page('/jsonld-bad');
    assert.equal(badJsonLd.html.jsonLdErrors.length, 1);
    assert.match(badJsonLd.html.jsonLdErrors[0].error, /JSON|Unexpected|Expected/i);

    const bn = page('/bn/%E0%A6%AA%E0%A6%A3%E0%A7%8D%E0%A6%AF');
    assert.ok(bn, 'Bangla URL should be crawled');
    assert.equal(bn.html.lang, 'bn');
    assert.equal(bn.html.title, 'পণ্য তালিকা');
    assert.deepEqual(bn.html.headings.h1, ['পণ্য']);
    const ar = page('/ar/%D9%85%D9%86%D8%AA%D8%AC');
    assert.ok(ar, 'Arabic URL should be crawled');
    assert.equal(ar.html.lang, 'ar');
    assert.equal(ar.html.title, 'منتج تجريبي');
    assert.deepEqual(ar.html.headings.h1, ['منتج']);

    // robots.txt
    assert.equal(data.robots.exists, true);
    assert.ok(data.robots.blockedOwnSiteUrls.some((u) => u.endsWith('/private/secret')));
    assert.ok(data.skipped.some((s) => s.reason === 'robots.txt' && s.url.endsWith('/private/secret')));
    assert.ok(!server.requests.some((r) => r.url.startsWith('/private/')));

    // unsafe URLs are listed as skipped and never requested
    assert.ok(data.skipped.some((s) => s.reason === 'unsafe-url' && s.url.endsWith('/logout')));
    assert.ok(data.skipped.some((s) => s.reason === 'unsafe-url' && s.url.includes('/cart/add?id=5')));
    assert.ok(!server.requests.some((r) => r.url.startsWith('/logout')));
    assert.ok(!server.requests.some((r) => r.url.startsWith('/cart/add')));

    // sitemaps (index + .gz) and orphan comparison
    assert.equal(data.sitemaps.fetched.length, 3);
    assert.ok(data.sitemaps.fetched.some((f) => f.type === 'sitemapindex'));
    assert.ok(data.sitemaps.fetched.some((f) => f.url.endsWith('/sitemap-b.xml.gz') && f.type === 'urlset'));
    assert.ok(data.sitemaps.urls.some((u) => u.endsWith('/ghost-from-sitemap')));
    assert.equal(data.orphanComparison.mode, 'definite');
    assert.ok(data.orphanComparison.urls.some((u) => u.endsWith('/ghost-from-sitemap')));

    // secrets: no cookies, masked query values
    assert.match(home.headers['content-type'], /text\/html/);
    assert.equal(home.headers['set-cookie'], undefined);
    assert.ok(!raw.includes('cookiesecret123'));
    assert.ok(!raw.includes('locationsecret123'));
    assert.ok(raw.includes('token=***'));
    const secretRedirect = page('/redir-secret');
    assert.ok(secretRedirect.redirectChain[0].location.includes('token=***'));
    assert.ok(secretRedirect.finalUrl.includes('token=***'));
  } finally {
    await server.close();
    await other.close();
  }
});

test('repeated 429 responses stop the crawl after three consecutive errors', async () => {
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/') {
      sendHtml(
        res,
        '<html><body>' +
          [1, 2, 3, 4, 5].map((n) => `<a href="/e${n}">e${n}</a>`).join('') +
          '</body></html>'
      );
      return;
    }
    if (/^\/e[1-5]$/.test(pathname)) {
      res.writeHead(429, { 'content-type': 'text/plain' });
      res.end('Too Many Requests');
      return;
    }
    sendHtml(res, 'nope', { status: 404 });
  });
  const out = makeTempDir();
  try {
    const result = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0']);
    assert.equal(result.code, 1, result.stderr);
    const data = readJson(join(out, 'crawl.json'));
    assert.equal(data.summary.stoppedReason, 'repeated-429-or-5xx');
    assert.equal(data.pages.length, 4, 'home + 3 page responses before stopping');
    assert.ok(!server.requests.some((r) => r.url === '/e4'));
    assert.ok(data.summary.limitReached === false);
  } finally {
    await server.close();
  }
});

test('two crawls of the same unchanged site are identical apart from time fields', async () => {
  const { server, other } = await startMainSite();
  const out1 = makeTempDir();
  const out2 = makeTempDir();
  try {
    const args = [server.url + '/', '--delay', '0', '--timeout', '300'];
    const r1 = await runNode([scriptPath('crawl.mjs'), ...args, '--out', out1]);
    const r2 = await runNode([scriptPath('crawl.mjs'), ...args, '--out', out2]);
    assert.equal(r1.code, 0, r1.stderr);
    assert.equal(r2.code, 0, r2.stderr);
    const d1 = stripTimeFields(readJson(join(out1, 'crawl.json')));
    const d2 = stripTimeFields(readJson(join(out2, 'crawl.json')));
    assert.deepStrictEqual(d1, d2);
  } finally {
    await server.close();
    await other.close();
  }
});

test('page limit marks sitemap-only pages as possible orphans', async () => {
  const { server, other } = await startMainSite();
  const out = makeTempDir();
  try {
    const result = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0', '--max-pages', '1']);
    assert.equal(result.code, 0, result.stderr);
    const data = readJson(join(out, 'crawl.json'));
    assert.equal(data.summary.limitReached, true);
    assert.equal(data.pages.length, 1);
    assert.equal(data.orphanComparison.mode, 'possible');
    assert.ok(data.orphanComparison.urls.some((u) => u.endsWith('/ghost-from-sitemap')));
  } finally {
    await server.close();
    await other.close();
  }
});

test('output folder safety: refuses public roots, allows with flag, supports spaces and Windows-style paths', async () => {
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (pathname === '/') {
      sendHtml(res, '<html><body><h1>Hi</h1></body></html>');
      return;
    }
    sendHtml(res, 'missing', { status: 404 });
  });
  const tmp = makeTempDir();
  try {
    const refusedDir = join(tmp, 'public_html', 'audit-out');
    const refused = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', refusedDir, '--delay', '0']);
    assert.equal(refused.code, 2);
    assert.match(refused.stderr, /Refusing to write inside a public web root/);
    assert.ok(!existsSync(join(refusedDir, 'crawl.json')));

    const allowed = await runNode([
      scriptPath('crawl.mjs'),
      server.url + '/',
      '--out',
      refusedDir,
      '--delay',
      '0',
      '--allow-public-out',
    ]);
    assert.equal(allowed.code, 0, allowed.stderr);
    assert.ok(existsSync(join(refusedDir, 'crawl.json')));

    const spaced = join(tmp, 'out folder with spaces');
    const spacedRun = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', spaced, '--delay', '0']);
    assert.equal(spacedRun.code, 0, spacedRun.stderr);
    assert.ok(existsSync(join(spaced, 'crawl.json')));

    assert.equal(hasPublicRootSegment('C:\\inetpub\\public_html\\audit'), true);
    assert.equal(hasPublicRootSegment('C:\\sites\\www\\audit'), true);
    assert.equal(hasPublicRootSegment('D:\\projects\\htdocs\\out'), true);
    assert.equal(hasPublicRootSegment('C:\\Users\\me\\audit reports'), false);

    const delayZero = await runNode([scriptPath('crawl.mjs'), 'https://example.com/', '--out', tmp, '--delay', '0']);
    assert.equal(delayZero.code, 2);
    assert.match(delayZero.stderr, /--delay 0 is allowed only for localhost/);
  } finally {
    await server.close();
  }
});
