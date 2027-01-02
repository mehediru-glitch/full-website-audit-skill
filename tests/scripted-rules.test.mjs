import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, readJson } from './helpers.mjs';

async function analyzeWith(audit, files) {
  const evidence = makeTempDir();
  for (const [name, data] of Object.entries(files)) {
    writeFileSync(join(evidence, name), typeof data === 'string' ? data : JSON.stringify(data), 'utf8');
  }
  const out = makeTempDir();
  const run = await runNode([scriptPath('analyze.mjs'), evidence, '--audit', audit, '--out', out]);
  const data = readJson(join(out, `candidates-${audit}.json`));
  return { run, data };
}

const statusOf = (data, ruleId) => data.rules.find((r) => r.ruleId === ruleId);

function page(url, o = {}) {
  return {
    url,
    status: o.status ?? 200,
    error: o.error ?? null,
    redirectChain: o.redirectChain ?? [],
    redirectLoop: o.redirectLoop ?? false,
    redirectOffsite: o.redirectOffsite ?? null,
    html:
      o.html === null
        ? null
        : {
            title: o.title === undefined ? 'Title ' + url : o.title,
            description: o.description === undefined ? 'Description ' + url : o.description,
            canonical: o.canonical === undefined ? url : o.canonical,
            metaRobots: o.metaRobots ?? null,
            headings: { h1: ['H1'], h2: [], h3: [] },
            jsonLdErrors: o.jsonLdErrors ?? [],
            internalLinks: o.internalLinks ?? [],
            imagesWithoutAlt: o.imagesWithoutAlt ?? [],
          },
  };
}

function crawl(pages, extra = {}) {
  return {
    pages,
    robots: extra.robots ?? { url: 'https://example.com/robots.txt', blockedOwnSiteUrls: [] },
    sitemaps: extra.sitemaps ?? { fetched: [{ url: 'https://example.com/sitemap.xml', type: 'urlset' }], urls: [], errors: [] },
    orphanComparison: extra.orphanComparison ?? { mode: 'definite', urls: [] },
  };
}

function soft404Fixture(findings) {
  return {
    findings,
    patterns: [{ pattern: '/missing/:slug', probes: [{ url: 'https://example.com/missing/a', status: 404 }] }],
  };
}

const soft404Finding = {
  label: 'likely soft 404',
  fingerprint: 'R07-SOFT404::/missing/:slug',
  urlPattern: '/missing/:slug',
  probes: [
    { url: 'https://example.com/missing/a', status: 200, reason: 'returns-200' },
    { url: 'https://example.com/missing/b', status: 200, reason: 'returns-200' },
  ],
};

test('R07-SOFT404 failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('07', { 'soft404.json': soft404Fixture([soft404Finding]) });
  assert.equal(statusOf(fail.data, 'R07-SOFT404').status, 'fail');
  const pass = await analyzeWith('07', { 'soft404.json': soft404Fixture([]) });
  assert.equal(statusOf(pass.data, 'R07-SOFT404').status, 'pass');
  const missing = await analyzeWith('07', {});
  assert.equal(statusOf(missing.data, 'R07-SOFT404').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R07-SOFT404').reason, 'missing evidence: soft404.json');
});

test('R07-REDIRECT-CHAIN failing / passing / missing evidence', async () => {
  const chain = [
    { url: 'https://example.com/old', status: 301, location: 'https://example.com/mid' },
    { url: 'https://example.com/mid', status: 301, location: 'https://example.com/new' },
  ];
  const fail = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/old', { redirectChain: chain })]) });
  assert.equal(statusOf(fail.data, 'R07-REDIRECT-CHAIN').status, 'fail');
  const pass = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/new')]) });
  assert.equal(statusOf(pass.data, 'R07-REDIRECT-CHAIN').status, 'pass');
  const missing = await analyzeWith('07', {});
  assert.equal(statusOf(missing.data, 'R07-REDIRECT-CHAIN').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R07-REDIRECT-CHAIN').reason, 'missing evidence: crawl.json');
});

test('R07-REDIRECT-LOOP failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/loop', { redirectLoop: true })]) });
  assert.equal(statusOf(fail.data, 'R07-REDIRECT-LOOP').status, 'fail');
  const pass = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/ok')]) });
  assert.equal(statusOf(pass.data, 'R07-REDIRECT-LOOP').status, 'pass');
  const missing = await analyzeWith('07', {});
  assert.equal(statusOf(missing.data, 'R07-REDIRECT-LOOP').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R07-REDIRECT-LOOP').reason, 'missing evidence: crawl.json');
});

test('R07-REDIRECT-OFFSITE failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('07', {
    'crawl.json': crawl([page('https://example.com/out', { redirectOffsite: 'https://other.example/' })]),
  });
  assert.equal(statusOf(fail.data, 'R07-REDIRECT-OFFSITE').status, 'fail');
  const pass = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/ok')]) });
  assert.equal(statusOf(pass.data, 'R07-REDIRECT-OFFSITE').status, 'pass');
  const missing = await analyzeWith('07', {});
  assert.equal(statusOf(missing.data, 'R07-REDIRECT-OFFSITE').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R07-REDIRECT-OFFSITE').reason, 'missing evidence: crawl.json');
});

test('R07-STATUS-4XX failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/gone', { status: 404, html: null })]) });
  assert.equal(statusOf(fail.data, 'R07-STATUS-4XX').status, 'fail');
  const pass = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/ok')]) });
  assert.equal(statusOf(pass.data, 'R07-STATUS-4XX').status, 'pass');
  const missing = await analyzeWith('07', {});
  assert.equal(statusOf(missing.data, 'R07-STATUS-4XX').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R07-STATUS-4XX').reason, 'missing evidence: crawl.json');
});

test('R07-STATUS-5XX failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/boom', { status: 503, html: null })]) });
  assert.equal(statusOf(fail.data, 'R07-STATUS-5XX').status, 'fail');
  const pass = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/ok')]) });
  assert.equal(statusOf(pass.data, 'R07-STATUS-5XX').status, 'pass');
  const missing = await analyzeWith('07', {});
  assert.equal(statusOf(missing.data, 'R07-STATUS-5XX').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R07-STATUS-5XX').reason, 'missing evidence: crawl.json');
});

test('R07-ROBOTS-BLOCKS-SELF failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('07', {
    'crawl.json': crawl([page('https://example.com/')], { robots: { url: 'https://example.com/robots.txt', blockedOwnSiteUrls: ['https://example.com/private/'] } }),
  });
  assert.equal(statusOf(fail.data, 'R07-ROBOTS-BLOCKS-SELF').status, 'fail');
  const pass = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/')]) });
  assert.equal(statusOf(pass.data, 'R07-ROBOTS-BLOCKS-SELF').status, 'pass');
  const missing = await analyzeWith('07', {});
  assert.equal(statusOf(missing.data, 'R07-ROBOTS-BLOCKS-SELF').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R07-ROBOTS-BLOCKS-SELF').reason, 'missing evidence: crawl.json');
});

test('R07-SITEMAP-ERROR failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('07', {
    'crawl.json': crawl([page('https://example.com/')], {
      sitemaps: { fetched: [{ url: 'https://example.com/sitemap.xml', type: 'urlset' }], urls: [], errors: [{ url: 'https://example.com/bad.xml', error: 'HTTP 500' }] },
    }),
  });
  assert.equal(statusOf(fail.data, 'R07-SITEMAP-ERROR').status, 'fail');
  const pass = await analyzeWith('07', { 'crawl.json': crawl([page('https://example.com/')]) });
  assert.equal(statusOf(pass.data, 'R07-SITEMAP-ERROR').status, 'pass');
  const missing = await analyzeWith('07', {});
  assert.equal(statusOf(missing.data, 'R07-SITEMAP-ERROR').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R07-SITEMAP-ERROR').reason, 'missing evidence: crawl.json');
});

test('R08-TITLE-MISSING failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('08', { 'crawl.json': crawl([page('https://example.com/a', { title: null })]) });
  assert.equal(statusOf(fail.data, 'R08-TITLE-MISSING').status, 'fail');
  const pass = await analyzeWith('08', { 'crawl.json': crawl([page('https://example.com/a', { title: 'A page' })]) });
  assert.equal(statusOf(pass.data, 'R08-TITLE-MISSING').status, 'pass');
  const missing = await analyzeWith('08', {});
  assert.equal(statusOf(missing.data, 'R08-TITLE-MISSING').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R08-TITLE-MISSING').reason, 'missing evidence: crawl.json');
});

test('R08-TITLE-DUPLICATE failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('08', {
    'crawl.json': crawl([
      page('https://example.com/a', { title: 'Same title', description: 'One' }),
      page('https://example.com/b', { title: 'Same title', description: 'Two' }),
    ]),
  });
  assert.equal(statusOf(fail.data, 'R08-TITLE-DUPLICATE').status, 'fail');
  const pass = await analyzeWith('08', {
    'crawl.json': crawl([
      page('https://example.com/a', { title: 'Title A', description: 'One' }),
      page('https://example.com/b', { title: 'Title B', description: 'Two' }),
    ]),
  });
  assert.equal(statusOf(pass.data, 'R08-TITLE-DUPLICATE').status, 'pass');
  const missing = await analyzeWith('08', {});
  assert.equal(statusOf(missing.data, 'R08-TITLE-DUPLICATE').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R08-TITLE-DUPLICATE').reason, 'missing evidence: crawl.json');
});

test('R08-DESCRIPTION-MISSING failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('08', { 'crawl.json': crawl([page('https://example.com/a', { description: null })]) });
  assert.equal(statusOf(fail.data, 'R08-DESCRIPTION-MISSING').status, 'fail');
  const pass = await analyzeWith('08', { 'crawl.json': crawl([page('https://example.com/a', { description: 'A description' })]) });
  assert.equal(statusOf(pass.data, 'R08-DESCRIPTION-MISSING').status, 'pass');
  const missing = await analyzeWith('08', {});
  assert.equal(statusOf(missing.data, 'R08-DESCRIPTION-MISSING').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R08-DESCRIPTION-MISSING').reason, 'missing evidence: crawl.json');
});

test('R08-DESCRIPTION-DUPLICATE failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('08', {
    'crawl.json': crawl([
      page('https://example.com/a', { title: 'A', description: 'Same description' }),
      page('https://example.com/b', { title: 'B', description: 'Same description' }),
    ]),
  });
  assert.equal(statusOf(fail.data, 'R08-DESCRIPTION-DUPLICATE').status, 'fail');
  const pass = await analyzeWith('08', {
    'crawl.json': crawl([
      page('https://example.com/a', { title: 'A', description: 'Description A' }),
      page('https://example.com/b', { title: 'B', description: 'Description B' }),
    ]),
  });
  assert.equal(statusOf(pass.data, 'R08-DESCRIPTION-DUPLICATE').status, 'pass');
  const missing = await analyzeWith('08', {});
  assert.equal(statusOf(missing.data, 'R08-DESCRIPTION-DUPLICATE').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R08-DESCRIPTION-DUPLICATE').reason, 'missing evidence: crawl.json');
});

test('R08-CANONICAL-CROSS-HOST failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('08', {
    'crawl.json': crawl([page('https://example.com/a', { canonical: 'https://other.example/a' })]),
  });
  assert.equal(statusOf(fail.data, 'R08-CANONICAL-CROSS-HOST').status, 'fail');
  const pass = await analyzeWith('08', {
    'crawl.json': crawl([page('https://example.com/a', { canonical: 'https://example.com/a' })]),
  });
  assert.equal(statusOf(pass.data, 'R08-CANONICAL-CROSS-HOST').status, 'pass');
  const missing = await analyzeWith('08', {});
  assert.equal(statusOf(missing.data, 'R08-CANONICAL-CROSS-HOST').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R08-CANONICAL-CROSS-HOST').reason, 'missing evidence: crawl.json');
});

test('R08-RENDERED-DIFF failing / passing / missing evidence', async () => {
  const browserWith = (contentDifferences) => ({
    pages: [{ url: 'https://example.com/a', contentDifferences, viewports: { '320': { differences: [] } } }],
  });
  const fail = await analyzeWith('08', {
    'browser.json': browserWith([{ field: 'title', raw: 'Raw', rendered: 'Rendered' }]),
  });
  assert.equal(statusOf(fail.data, 'R08-RENDERED-DIFF').status, 'fail');
  const pass = await analyzeWith('08', { 'browser.json': browserWith([]) });
  assert.equal(statusOf(pass.data, 'R08-RENDERED-DIFF').status, 'pass');
  const missing = await analyzeWith('08', {});
  assert.equal(statusOf(missing.data, 'R08-RENDERED-DIFF').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R08-RENDERED-DIFF').reason, 'missing evidence: browser.json');
});

test('R12-BROKEN-INTERNAL failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('12', {
    'crawl.json': crawl([
      page('https://example.com/', { internalLinks: ['https://example.com/bad'] }),
      page('https://example.com/bad', { status: 404, html: null }),
    ]),
  });
  assert.equal(statusOf(fail.data, 'R12-BROKEN-INTERNAL').status, 'fail');
  const pass = await analyzeWith('12', {
    'crawl.json': crawl([
      page('https://example.com/', { internalLinks: ['https://example.com/ok'] }),
      page('https://example.com/ok'),
    ]),
  });
  assert.equal(statusOf(pass.data, 'R12-BROKEN-INTERNAL').status, 'pass');
  const missing = await analyzeWith('12', {});
  assert.equal(statusOf(missing.data, 'R12-BROKEN-INTERNAL').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R12-BROKEN-INTERNAL').reason, 'missing evidence: crawl.json');
});

test('R12-ORPHAN-SITEMAP failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('12', {
    'crawl.json': crawl([page('https://example.com/')], {
      sitemaps: { fetched: [{ url: 'https://example.com/sitemap.xml', type: 'urlset' }], urls: ['https://example.com/orphan'], errors: [] },
      orphanComparison: { mode: 'definite', urls: ['https://example.com/orphan'] },
    }),
  });
  assert.equal(statusOf(fail.data, 'R12-ORPHAN-SITEMAP').status, 'fail');
  const pass = await analyzeWith('12', {
    'crawl.json': crawl([page('https://example.com/')], {
      sitemaps: { fetched: [{ url: 'https://example.com/sitemap.xml', type: 'urlset' }], urls: ['https://example.com/'], errors: [] },
      orphanComparison: { mode: 'definite', urls: [] },
    }),
  });
  assert.equal(statusOf(pass.data, 'R12-ORPHAN-SITEMAP').status, 'pass');
  const missing = await analyzeWith('12', {});
  assert.equal(statusOf(missing.data, 'R12-ORPHAN-SITEMAP').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R12-ORPHAN-SITEMAP').reason, 'missing evidence: crawl.json');
});

test('R12-INTERNAL-REDIRECT failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('12', {
    'crawl.json': crawl([
      page('https://example.com/', { internalLinks: ['https://example.com/old'] }),
      page('https://example.com/old', { redirectChain: [{ url: 'https://example.com/old', status: 301, location: 'https://example.com/new' }] }),
    ]),
  });
  assert.equal(statusOf(fail.data, 'R12-INTERNAL-REDIRECT').status, 'fail');
  const pass = await analyzeWith('12', {
    'crawl.json': crawl([
      page('https://example.com/', { internalLinks: ['https://example.com/new'] }),
      page('https://example.com/new'),
    ]),
  });
  assert.equal(statusOf(pass.data, 'R12-INTERNAL-REDIRECT').status, 'pass');
  const missing = await analyzeWith('12', {});
  assert.equal(statusOf(missing.data, 'R12-INTERNAL-REDIRECT').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R12-INTERNAL-REDIRECT').reason, 'missing evidence: crawl.json');
});

test('R13-JSONLD-PARSE failing / passing / missing evidence', async () => {
  const fail = await analyzeWith('13', {
    'crawl.json': crawl([page('https://example.com/a', { jsonLdErrors: [{ index: 0, error: 'Unexpected token' }] })]),
  });
  assert.equal(statusOf(fail.data, 'R13-JSONLD-PARSE').status, 'fail');
  const pass = await analyzeWith('13', { 'crawl.json': crawl([page('https://example.com/a', { jsonLdErrors: [] })]) });
  assert.equal(statusOf(pass.data, 'R13-JSONLD-PARSE').status, 'pass');
  const missing = await analyzeWith('13', {});
  assert.equal(statusOf(missing.data, 'R13-JSONLD-PARSE').status, 'not tested');
  assert.equal(statusOf(missing.data, 'R13-JSONLD-PARSE').reason, 'missing evidence: crawl.json');
});
