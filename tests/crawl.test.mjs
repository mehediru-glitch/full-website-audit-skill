import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
      await sleep(4000);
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
    const result = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0', '--timeout', '3000']);
    assert.equal(result.code, 1, 'problems found (404/loop/offsite/timeout/JSON-LD) -> exit 1\n' + result.stderr);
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
    const args = [server.url + '/', '--delay', '0', '--timeout', '3000'];
    const r1 = await runNode([scriptPath('crawl.mjs'), ...args, '--out', out1]);
    const r2 = await runNode([scriptPath('crawl.mjs'), ...args, '--out', out2]);
    assert.equal(r1.code, 1, r1.stderr);
    assert.equal(r2.code, 1, r2.stderr);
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

test('start-URL redirect: follows http/https and www/non-www variants, records them, rejects other hosts', async () => {
  const { isSameSiteVariant } = await import('../scripts/lib/site.mjs');
  assert.equal(isSameSiteVariant('http://example.com/a', 'https://example.com/b'), true);
  assert.equal(isSameSiteVariant('https://www.example.com/a', 'https://example.com/b'), true);
  assert.equal(isSameSiteVariant('http://www.example.com/a', 'https://example.com/b'), true);
  assert.equal(isSameSiteVariant('https://example.com/a', 'https://evil.example.net/b'), false);
  assert.equal(isSameSiteVariant('https://example.com/a', 'https://example.com:8443/b'), false);

  const other = await startServer((req, res) => sendHtml(res, '<html><body>other</body></html>'));
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (pathname === '/start') {
      sendRedirect(res, '/home', 302);
      return;
    }
    if (pathname === '/home') {
      sendHtml(res, '<html><body><h1>Home</h1></body></html>');
      return;
    }
    if (pathname === '/offsite-start') {
      sendRedirect(res, other.url + '/landing', 302);
      return;
    }
    sendHtml(res, 'missing', { status: 404 });
  });
  const out = makeTempDir();
  const out2 = makeTempDir();
  try {
    const sameHost = await runNode([scriptPath('crawl.mjs'), server.url + '/start', '--out', out, '--delay', '0']);
    assert.equal(sameHost.code, 0, sameHost.stderr);
    const data = readJson(join(out, 'crawl.json'));
    assert.ok(data.startRedirect, 'start redirect must be recorded');
    assert.ok(data.startRedirect.requestedUrl.endsWith('/start'));
    assert.ok(data.startRedirect.finalUrl.endsWith('/home'));
    assert.equal(data.startRedirect.chain.length, 1);
    assert.equal(data.pages.length, 1);
    assert.equal(data.pages[0].url, data.url);

    const offHost = await runNode([scriptPath('crawl.mjs'), server.url + '/offsite-start', '--out', out2, '--delay', '0']);
    assert.equal(offHost.code, 1, 'off-host start redirect is a problem');
    const data2 = readJson(join(out2, 'crawl.json'));
    assert.equal(other.requests.length, 0, 'off-host start redirect must not be followed');
    assert.equal(data2.pages[0].status, 302);
    assert.ok(data2.pages[0].redirectOffsite.startsWith(other.url));
  } finally {
    await server.close();
    await other.close();
  }
});

test('HTML base href, template content and charset (header or meta)', async () => {
  const latin1 = Buffer.from('<html><head><title>Caf\xe9</title></head><body><h1>Caf\xe9</h1></body></html>', 'latin1');
  const latin1Meta = Buffer.from(
    '<html><head><meta charset="windows-1252"><title>Caf\xe9 meta</title></head><body><h1>Caf\xe9 meta</h1></body></html>',
    'latin1'
  );
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (pathname === '/') {
      sendHtml(
        res,
        '<html lang="en"><head><title>Home</title></head><body><a href="/base">base</a><a href="/tpl">tpl</a><a href="/latin1">latin1</a><a href="/meta-charset">meta</a></body></html>'
      );
      return;
    }
    if (pathname === '/base') {
      sendHtml(
        res,
        '<html><head><base href="/sub/"><title>Base</title></head><body><h1>Base</h1><a href="child">child</a><img src="pic.png"></body></html>'
      );
      return;
    }
    if (pathname === '/sub/child') {
      sendHtml(res, '<html><body><h1>Child</h1></body></html>');
      return;
    }
    if (pathname === '/tpl') {
      sendHtml(
        res,
        '<html><head><title>Template test</title></head><body><template><h1>Hidden heading</h1><a href="/should-not-visit">hidden</a></template><template><template><a href="/also-not">nested</a></template><a href="/nested-hidden">n2</a></template><h1>Shown heading</h1><a href="/sub/child">ok</a></body></html>'
      );
      return;
    }
    if (pathname === '/latin1') {
      res.writeHead(200, { 'content-type': 'text/html; charset=windows-1252' });
      res.end(latin1);
      return;
    }
    if (pathname === '/meta-charset') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(latin1Meta);
      return;
    }
    sendHtml(res, 'missing', { status: 404 });
  });
  const out = makeTempDir();
  try {
    const result = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0']);
    const data = readJson(join(out, 'crawl.json'));
    const page = (suffix) => data.pages.find((p) => p.url.endsWith(suffix));

    const base = page('/base');
    assert.ok(base.html.internalLinks.some((l) => l.endsWith('/sub/child')), 'base href must resolve relative links');
    assert.ok(base.html.imagesWithoutAlt.some((s) => s.endsWith('/sub/pic.png') || s === 'pic.png'), 'base href applies to media');
    assert.ok(page('/sub/child'), 'link resolved via base href was crawled');

    const tpl = page('/tpl');
    assert.deepEqual(tpl.html.headings.h1, ['Shown heading']);
    assert.ok(!tpl.html.internalLinks.some((l) => l.includes('should-not-visit')));
    assert.ok(!tpl.html.internalLinks.some((l) => l.includes('also-not')));
    assert.ok(!tpl.html.internalLinks.some((l) => l.includes('nested-hidden')));
    assert.ok(!server.requests.some((r) => /should-not-visit|also-not|nested-hidden/.test(r.url)));

    assert.equal(page('/latin1').html.title, 'Café');
    assert.equal(page('/latin1').html.charset, 'windows-1252');
    assert.equal(page('/meta-charset').html.title, 'Café meta');
    assert.equal(page('/meta-charset').html.charset, 'windows-1252');
    assert.equal(page('/meta-charset').html.headings.h1[0], 'Café meta');
    assert.equal(result.code, 0, result.stderr);
  } finally {
    await server.close();
  }
});

test('robots.txt: 4xx allows crawling; 5xx or timeout exits 2 before crawling any page', async () => {
  const make = (robotsHandler) =>
    startServer(async (req, res, { pathname }) => {
      if (pathname === '/robots.txt') {
        await robotsHandler(req, res);
        return;
      }
      if (pathname === '/') {
        sendHtml(res, '<html><body><h1>Home</h1></body></html>');
        return;
      }
      res.writeHead(404);
      res.end();
    });

  const notFound = await make((req, res) => {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('no robots');
  });
  const out404 = makeTempDir();
  try {
    const res = await runNode([scriptPath('crawl.mjs'), notFound.url + '/', '--out', out404, '--delay', '0']);
    assert.equal(res.code, 0, res.stderr);
    const data = readJson(join(out404, 'crawl.json'));
    assert.equal(data.robots.exists, false);
    assert.equal(data.pages.length, 1);
  } finally {
    await notFound.close();
  }

  const serverError = await make((req, res) => {
    res.writeHead(503, { 'content-type': 'text/plain' });
    res.end('down');
  });
  const out5xx = makeTempDir();
  try {
    const res = await runNode([scriptPath('crawl.mjs'), serverError.url + '/', '--out', out5xx, '--delay', '0']);
    assert.equal(res.code, 2, '5xx robots.txt must exit 2');
    assert.match(res.stderr, /robots\.txt/i);
    assert.match(res.stderr, /5\d\d|unavailable|refusing|do not crawl/i);
    assert.deepEqual(serverError.requests.map((r) => r.url), ['/robots.txt'], 'must not crawl any page');
    assert.equal(existsSync(join(out5xx, 'crawl.json')), false);
  } finally {
    await serverError.close();
  }

  const slowRobots = await make(async (req, res) => {
    await sleep(2500);
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('User-agent: *\nAllow: /\n');
  });
  const outTimeout = makeTempDir();
  try {
    const res = await runNode([scriptPath('crawl.mjs'), slowRobots.url + '/', '--out', outTimeout, '--delay', '0', '--timeout', '300']);
    assert.equal(res.code, 2, 'robots.txt timeout must exit 2');
    assert.match(res.stderr, /robots\.txt/i);
    assert.deepEqual(slowRobots.requests.map((r) => r.url), ['/robots.txt'], 'must not crawl any page');
  } finally {
    await slowRobots.close();
  }

  const networkFail = await make((req, res) => {
    res.destroy();
  });
  const outNet = makeTempDir();
  try {
    const res = await runNode([scriptPath('crawl.mjs'), networkFail.url + '/', '--out', outNet, '--delay', '0']);
    assert.equal(res.code, 2, 'robots.txt network error must exit 2');
    assert.match(res.stderr, /robots\.txt/i);
    assert.equal(networkFail.requests.some((r) => r.url === '/'), false, 'must not crawl any page');
  } finally {
    await networkFail.close();
  }
});

test('crawl exits 0 on a clean site and 1 for linked 404, redirect loop and invalid JSON-LD', async () => {
  async function runWith(handler) {
    const server = await startServer(handler);
    const out = makeTempDir();
    try {
      const result = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', out, '--delay', '0']);
      return { result, data: readJson(join(out, 'crawl.json')) };
    } finally {
      await server.close();
    }
  }
  const clean = await runWith((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(404);
      res.end();
      return;
    }
    sendHtml(res, '<html><body><h1>Clean</h1></body></html>');
  });
  assert.equal(clean.result.code, 0, clean.result.stderr);

  const only404 = await runWith((req, res, { pathname }) => {
    if (pathname === '/') return sendHtml(res, '<html><body><a href="/gone">x</a></body></html>');
    sendHtml(res, 'missing', { status: 404 });
  });
  assert.equal(only404.result.code, 1);
  assert.equal(only404.data.summary.problemCount >= 1, true);

  const onlyLoop = await runWith((req, res, { pathname }) => {
    if (pathname === '/') return sendHtml(res, '<html><body><a href="/a">x</a></body></html>');
    if (pathname === '/a') return sendRedirect(res, '/b');
    if (pathname === '/b') return sendRedirect(res, '/a');
    res.writeHead(404);
    res.end();
  });
  assert.equal(onlyLoop.result.code, 1);
  assert.equal(onlyLoop.data.pages.some((p) => p.redirectLoop), true);

  const onlyJsonLd = await runWith((req, res, { pathname }) => {
    if (pathname === '/') {
      return sendHtml(res, '<html><head><script type="application/ld+json">{bad json</script></head><body><h1>x</h1></body></html>');
    }
    res.writeHead(404);
    res.end();
  });
  assert.equal(onlyJsonLd.result.code, 1);
  assert.equal(onlyJsonLd.data.pages[0].html.jsonLdErrors.length, 1);
});

test('--urls <file> crawls only the deterministic seed list in order and skips link discovery', async () => {
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/robots.txt') {
      res.writeHead(404);
      res.end();
      return;
    }
    const pages = { '/': 'Home', '/a': 'A', '/b': 'B', '/c': 'C', '/unlisted': 'Unlisted' };
    if (pathname in pages) {
      const links = pathname === '/' ? '<a href="/unlisted">unlisted</a>' : '';
      sendHtml(res, `<html><head><title>${pages[pathname]}</title></head><body><h1>${pages[pathname]}</h1>${links}</body></html>`);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const out = makeTempDir();
  const urlsFile = join(makeTempDir(), 'seed-urls.txt');
  const content = [
    '# repeatable stratified sample',
    server.url + '/',
    server.url + '/b',
    server.url + '/a',
    server.url + '/b',
    '',
  ].join('\n');
  writeFileSync(urlsFile, content, 'utf8');
  try {
    const result = await runNode([
      scriptPath('crawl.mjs'),
      server.url + '/',
      '--out',
      out,
      '--delay',
      '0',
      '--max-pages',
      '10',
      '--urls',
      urlsFile,
    ]);
    assert.equal(result.code, 0, result.stderr + '\n' + result.stdout);
    const data = readJson(join(out, 'crawl.json'));
    assert.deepEqual(
      data.pages.map((p) => new URL(p.url).pathname),
      ['/', '/b', '/a'],
      'start URL first, then seed URLs in file order, duplicates removed, linked /unlisted not discovered'
    );
    assert.deepEqual(data.pages[0].html.internalLinks, [server.url + '/unlisted'], 'internal links are still recorded');
    assert.equal(data.settings.seedOnly, true);
    assert.equal(data.settings.seededUrls, 3);
    assert.equal(data.summary.seededUrls, 3);
    assert.equal(data.orphanComparison.mode, 'possible', 'seeded sample cannot prove orphanhood');

    const out2 = makeTempDir();
    const again = await runNode([
      scriptPath('crawl.mjs'),
      server.url + '/',
      '--out',
      out2,
      '--delay',
      '0',
      '--max-pages',
      '10',
      '--urls',
      urlsFile,
    ]);
    assert.equal(again.code, 0, again.stderr);
    assert.deepEqual(stripTimeFields(data), stripTimeFields(readJson(join(out2, 'crawl.json'))), 'selection is repeatable');
    assert.equal(server.requests.filter((r) => r.url === '/unlisted').length, 0, 'unlisted page is never requested');
  } finally {
    await server.close();
  }

  const badDir = makeTempDir();
  const badFile = join(badDir, 'bad.txt');
  writeFileSync(badFile, 'not a url\n', 'utf8');
  const bad = await runNode([scriptPath('crawl.mjs'), server.url + '/', '--out', makeTempDir(), '--urls', badFile]);
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /invalid URL/i);
});
