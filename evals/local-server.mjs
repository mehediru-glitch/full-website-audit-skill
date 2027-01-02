import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const PAGE_FILES = {
  '/index': 'index.html',
  '/about': 'about.html',
  '/products': 'products.html',
  '/products/item-a': 'product-a.html',
  '/products/item-b': 'product-b.html',
  '/blog': 'blog.html',
  '/blog/post-1': 'post-1.html',
  '/blog/post-2': 'post-2.html',
  '/contact': 'contact.html',
  '/docs': 'docs.html',
  '/gallery': 'gallery.html',
  '/bn': 'bn.html',
  '/ar': 'ar.html',
  '/table': 'table.html',
  '/no-schema': 'no-schema.html',
  '/orphan': 'orphan.html',
};

const SITEMAP_PAGES = [
  '/index',
  '/about',
  '/products',
  '/products/item-a',
  '/products/item-b',
  '/blog',
  '/blog/post-1',
  '/blog/post-2',
  '/contact',
  '/docs',
  '/gallery',
  '/bn',
  '/ar',
  '/table',
  '/chain',
  '/loop',
  '/offsite',
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function syntheticPage(path, label) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${label} Eval Site</title>
<meta name="description" content="${label} page for the eval fixture.">
<meta property="og:title" content="${label} Eval Site"><meta property="og:description" content="${label} page for the eval fixture."><meta property="og:image" content="/pixel.png">
<link rel="canonical" href="${path}">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"${label}","url":"${path}"}</script>
<link rel="stylesheet" href="/styles.css">
</head>
<body>
<header class="site-header"><a class="logo" href="/index">Eval Site</a><button class="menu-toggle" type="button" aria-controls="primary-nav" aria-expanded="false">Menu</button><nav id="primary-nav" class="nav-links" aria-label="Main"><a href="/index">Home</a><a href="/about">About</a><a href="/docs">Docs</a></nav></header>
<main id="main"><h1>${label}</h1><p>${label} page.</p></main>
<footer><p><a href="/about">About this eval site</a></p></footer>
<script src="/app.js"></script>
</body>
</html>
`;
}

function notFoundPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found - Eval Site</title></head><body><main><h1>Page not found</h1><p>Return to <a href="/index">home</a>.</p></main></body></html>`;
}

function soft404Page() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not found - Eval Site</title></head><body><main><h1>Not found</h1><p>This missing product page returns 200.</p></main></body></html>`;
}

export async function startFixtureServer(site = 'clean') {
  if (site !== 'clean' && site !== 'broken') throw new Error('site must be clean or broken');
  const root = resolve(HERE, 'fixtures', `${site}-site`);
  const broken = site === 'broken';
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      pathname = '/';
    }
    const origin = `http://${req.headers.host || '127.0.0.1'}`;
    const send = (status, type, body, headers = {}) => {
      res.writeHead(status, { 'content-type': type, ...headers });
      res.end(body);
    };
    if (pathname === '/robots.txt') {
      const robots = `User-agent: *\nAllow: /\n${broken ? 'Disallow: /no-schema\n' : ''}Sitemap: ${origin}/sitemap.xml\n`;
      return send(200, 'text/plain; charset=utf-8', robots);
    }
    if (pathname === '/sitemap.xml') {
      if (!broken) {
        const urls = SITEMAP_PAGES.map((p) => `  <url><loc>${origin}${p}</loc></url>`).join('\n');
        return send(200, MIME['.xml'], `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
      }
      const index = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>${origin}/sitemap-pages.xml</loc></sitemap>
  <sitemap><loc>${origin}/sitemap-broken.xml</loc></sitemap>
</sitemapindex>
`;
      return send(200, MIME['.xml'], index);
    }
    if (pathname === '/sitemap-pages.xml') {
      const list = broken ? [...SITEMAP_PAGES.filter((p) => p !== '/no-schema'), '/orphan'] : SITEMAP_PAGES;
      const urls = list.map((p) => `  <url><loc>${origin}${p}</loc></url>`).join('\n');
      return send(200, MIME['.xml'], `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
    }
    if (pathname === '/sitemap-broken.xml') {
      return send(500, 'text/plain; charset=utf-8', 'sitemap error');
    }
    if (pathname === '/') {
      return send(301, 'text/plain; charset=utf-8', 'moved', { location: '/index' });
    }
    if (pathname === '/old-docs') {
      return send(301, 'text/plain; charset=utf-8', 'moved', { location: '/docs' });
    }
    if (pathname === '/chain') {
      if (!broken) return send(200, MIME['.html'], syntheticPage('/chain', 'Chain'));
      return send(301, 'text/plain; charset=utf-8', 'moved', { location: '/chain-mid' });
    }
    if (pathname === '/chain-mid') {
      return send(302, 'text/plain; charset=utf-8', 'moved', { location: '/chain-end' });
    }
    if (pathname === '/chain-end') {
      return send(200, MIME['.html'], syntheticPage('/chain-end', 'Chain End'));
    }
    if (pathname === '/loop') {
      if (!broken) return send(200, MIME['.html'], syntheticPage('/loop', 'Loop'));
      return send(302, 'text/plain; charset=utf-8', 'moved', { location: '/loop' });
    }
    if (pathname === '/offsite') {
      if (!broken) return send(200, MIME['.html'], syntheticPage('/offsite', 'Offsite'));
      return send(302, 'text/plain; charset=utf-8', 'moved', { location: 'https://example.org/away' });
    }
    if (broken && pathname === '/products/item-b') {
      return send(500, 'text/html; charset=utf-8', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Server error - Eval Site</title></head><body><main><h1>Server error</h1></main></body></html>');
    }
    if (broken && pathname.startsWith('/products/') && pathname !== '/products/item-a' && pathname !== '/products/item-b' && pathname !== '/products') {
      return send(200, 'text/html; charset=utf-8', soft404Page());
    }
    if (Object.prototype.hasOwnProperty.call(PAGE_FILES, pathname)) {
      const file = join(root, PAGE_FILES[pathname]);
      if (existsSync(file)) {
        return send(200, MIME['.html'], readFileSync(file, 'utf8'));
      }
    }
    if (['/styles.css', '/app.js', '/pixel.png'].includes(pathname)) {
      const file = join(root, pathname.slice(1));
      const ext = pathname.slice(pathname.lastIndexOf('.'));
      return send(200, MIME[ext] || 'application/octet-stream', readFileSync(file));
    }
    return send(404, 'text/html; charset=utf-8', notFoundPage());
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    site,
    close: () => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); }),
  };
}
