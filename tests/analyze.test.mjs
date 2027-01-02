import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, readJson, repoRoot } from './helpers.mjs';

function htmlPage(url, o = {}) {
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
            description: o.description === undefined ? 'Desc ' + url : o.description,
            canonical: o.canonical === undefined ? url : o.canonical,
            metaRobots: o.metaRobots ?? null,
            headings: { h1: o.h1 === undefined ? ['H1'] : o.h1, h2: [], h3: [] },
            jsonLdErrors: o.jsonLdErrors ?? [],
            internalLinks: o.internalLinks ?? [],
            imagesWithoutAlt: o.imagesWithoutAlt ?? [],
          },
    xRobotsTag: o.xRobotsTag ?? null,
  };
}

function richEvidence() {
  const links = [
    'https://example.com/product/1',
    'https://example.com/product/2',
    'https://example.com/product/3',
    'https://example.com/chain/1',
    'https://example.com/chain/2',
    'https://example.com/boom/1',
    'https://example.com/boom/2',
    'https://example.com/about',
  ];
  const pages = [
    htmlPage('https://example.com/', { title: 'Home title', description: 'Home desc', internalLinks: links }),
    htmlPage('https://example.com/product/1', { status: 404, html: null }),
    htmlPage('https://example.com/product/2', { status: 404, html: null }),
    htmlPage('https://example.com/product/3', { status: 404, html: null }),
    htmlPage('https://example.com/chain/1', {
      status: 200,
      redirectChain: [
        { url: 'https://example.com/chain/1', status: 301, location: 'https://example.com/x' },
        { url: 'https://example.com/x', status: 302, location: 'https://example.com/about' },
      ],
    }),
    htmlPage('https://example.com/chain/2', {
      status: 200,
      redirectChain: [
        { url: 'https://example.com/chain/2', status: 301, location: 'https://example.com/x' },
        { url: 'https://example.com/x', status: 302, location: 'https://example.com/about' },
      ],
    }),
    htmlPage('https://example.com/boom/1', { status: 503, html: null }),
    htmlPage('https://example.com/boom/2', { status: 502, html: null }),
    htmlPage('https://example.com/loop', { status: 302, redirectLoop: true, html: null }),
    htmlPage('https://example.com/offsite', { status: 301, redirectOffsite: 'https://other.example/', html: null }),
    htmlPage('https://example.com/about', { title: 'About title', description: 'About desc', internalLinks: ['https://example.com/'] }),
    htmlPage('https://example.com/contact', {
      title: 'Contact title',
      description: 'Contact desc',
      canonical: 'https://other.example/contact',
      h1: ['Contact'],
    }),
    htmlPage('https://example.com/no-meta', { title: null, description: null, canonical: null, h1: [] }),
    htmlPage('https://example.com/blog/post-1', { title: 'Shared title', description: 'Shared description' }),
    htmlPage('https://example.com/blog/post-2', { title: 'Shared title', description: 'Shared description' }),
    htmlPage('https://example.com/jsonld/bad-1', { jsonLdErrors: [{ index: 0, error: 'Unexpected token' }] }),
    htmlPage('https://example.com/jsonld/bad-2', { jsonLdErrors: [{ index: 0, error: 'Unexpected token' }] }),
  ];
  const crawl = {
    pages,
    robots: { url: 'https://example.com/robots.txt', blockedOwnSiteUrls: ['https://example.com/private/'] },
    sitemaps: {
      fetched: [{ url: 'https://example.com/sitemap.xml', type: 'urlset', count: 2 }],
      urls: ['https://example.com/', 'https://example.com/orphan/1', 'https://example.com/orphan/2'],
      errors: [{ url: 'https://example.com/sitemap-old.xml', error: 'HTTP 500' }],
    },
    orphanComparison: {
      mode: 'possible',
      urls: ['https://example.com/orphan/1', 'https://example.com/orphan/2'],
    },
  };
  const soft404 = {
    findings: [
      {
        ruleId: 'R07-SOFT404',
        label: 'likely soft 404',
        fingerprint: 'R07-SOFT404::/library/:slug',
        urlPattern: '/library/:slug',
        reason: 'redirects-to-other-page',
        firstStatus: 301,
        finalUrl: 'https://example.com/library/?type=x',
        probes: [
          { url: 'https://example.com/library/missing-a', status: 200, firstStatus: 301, reason: 'redirects-to-other-page' },
          { url: 'https://example.com/library/missing-b', status: 200, firstStatus: 301, reason: 'redirects-to-other-page' },
        ],
      },
    ],
    patterns: [
      {
        pattern: '/library/:slug',
        probes: [
          { url: 'https://example.com/library/missing-a', status: 200 },
          { url: 'https://example.com/library/missing-b', status: 200 },
        ],
      },
      {
        pattern: '/docs/:slug',
        probes: [
          { url: 'https://example.com/docs/missing-a', status: 404 },
          { url: 'https://example.com/docs/missing-b', status: 404 },
        ],
      },
    ],
  };
  const browser = {
    pages: [
      {
        url: 'https://example.com/about',
        viewports: {
          '320': { differences: [{ field: 'title', raw: 'Raw title', rendered: 'Rendered title', blocking: true }] },
        },
        contentDifferences: [{ field: 'title', raw: 'Raw title', rendered: 'Rendered title' }],
      },
      { url: 'https://example.com/contact', viewports: { '320': { differences: [] } }, contentDifferences: [] },
    ],
  };
  return { crawl, soft404, browser };
}

function writeEvidence(files) {
  const dir = makeTempDir();
  for (const [name, data] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof data === 'string' ? data : JSON.stringify(data), 'utf8');
  }
  return dir;
}

test('analyze applies rules, groups by template, reports fields and statuses from saved evidence', async () => {
  const ev = richEvidence();
  const dir = writeEvidence({ 'crawl.json': ev.crawl, 'soft404.json': ev.soft404, 'browser.json': ev.browser });
  const out = makeTempDir();
  const run = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out]);
  assert.equal(run.code, 1, run.stderr);
  assert.match(run.stdout, /analyze: audit 07/);
  const data = readJson(join(out, 'candidates-07.json'));
  assert.equal(data.schema, 'audit-candidates/1');
  assert.equal(data.audit, '07');
  assert.equal(data.evidenceReadOnly, true);

  const statusOf = (id) => data.rules.find((r) => r.ruleId === id).status;
  assert.equal(statusOf('R07-SOFT404'), 'fail');
  assert.equal(statusOf('R07-REDIRECT-CHAIN'), 'fail');
  assert.equal(statusOf('R07-REDIRECT-LOOP'), 'fail');
  assert.equal(statusOf('R07-REDIRECT-OFFSITE'), 'fail');
  assert.equal(statusOf('R07-STATUS-4XX'), 'fail');
  assert.equal(statusOf('R07-STATUS-5XX'), 'fail');
  assert.equal(statusOf('R07-ROBOTS-BLOCKS-SELF'), 'fail');
  assert.equal(statusOf('R07-SITEMAP-ERROR'), 'fail');
  assert.equal(statusOf('R07-MANUAL-HREFLANG'), 'not tested');
  assert.equal(data.rules.find((r) => r.ruleId === 'R07-MANUAL-HREFLANG').reason, 'manual check required (no scripted evidence)');
  assert.equal(data.rules.length, 9);

  const byFp = new Map(data.candidates.map((c) => [c.fingerprint, c]));
  const status4 = byFp.get('R07-STATUS-4XX::/product/:id');
  assert.ok(status4, '4xx grouped into one template candidate');
  assert.deepEqual(status4.failingUrls, [
    'https://example.com/product/1',
    'https://example.com/product/2',
    'https://example.com/product/3',
  ]);
  assert.ok(status4.checkedUrls.includes('https://example.com/'));
  assert.equal(status4.evidenceFile, 'crawl.json');
  assert.equal(status4.evidenceField, 'pages[].status');
  assert.equal(status4.defaultSeverity, 'P2');
  assert.equal(status4.severity, 'P2');
  assert.equal(status4.confidence, 'Confirmed');
  assert.equal(status4.ruleId, 'R07-STATUS-4XX');

  const chain = byFp.get('R07-REDIRECT-CHAIN::/chain/:id');
  assert.ok(chain, 'redirect chain grouped by template');
  assert.deepEqual(chain.failingUrls, ['https://example.com/chain/1', 'https://example.com/chain/2']);
  const boom = byFp.get('R07-STATUS-5XX::/boom/:id');
  assert.ok(boom);
  assert.equal(boom.defaultSeverity, 'P1');
  const soft = byFp.get('R07-SOFT404::/library/:slug');
  assert.ok(soft);
  assert.equal(soft.note, 'likely soft 404');
  assert.deepEqual(soft.reasons, ['redirects-to-other-page']);
  assert.equal(soft.failingUrls.length, 2);
  assert.ok(soft.checkedUrls.includes('https://example.com/docs/missing-a'));
  assert.ok(soft.checkedUrls.includes('https://example.com/library/missing-a'));
  assert.ok(byFp.has('R07-ROBOTS-BLOCKS-SELF::/private/'));
  assert.ok(byFp.has('R07-SITEMAP-ERROR::/sitemap-old.xml'));
  assert.equal(data.summary.rulesTotal, 9);
  assert.equal(data.summary.fail, 8);
  assert.equal(data.summary.notTested, 1);
  assert.equal(data.summary.rejectedCandidates, 0);
});

test('analyze: missing evidence is not tested (never pass); zero patterns is not applicable; clean evidence passes', async () => {
  const empty = makeTempDir();
  const outEmpty = makeTempDir();
  const missingRun = await runNode([scriptPath('analyze.mjs'), empty, '--audit', '07', '--out', outEmpty]);
  assert.equal(missingRun.code, 0, missingRun.stderr);
  const missingData = readJson(join(outEmpty, 'candidates-07.json'));
  assert.equal(missingData.rules.every((r) => r.status === 'not tested'), true, JSON.stringify(missingData.rules));
  assert.equal(missingData.rules.find((r) => r.ruleId === 'R07-SOFT404').reason, 'missing evidence: soft404.json');
  assert.equal(missingData.rules.find((r) => r.ruleId === 'R07-STATUS-4XX').reason, 'missing evidence: crawl.json');
  assert.equal(missingData.candidates.length, 0);

  const cleanCrawl = {
    pages: [
      {
        url: 'https://clean.example/',
        status: 200,
        error: null,
        redirectChain: [],
        redirectLoop: false,
        redirectOffsite: null,
        html: {
          title: 'Clean',
          description: 'Clean desc',
          canonical: 'https://clean.example/',
          headings: { h1: ['Clean'] },
          jsonLdErrors: [],
          internalLinks: [],
        },
      },
    ],
    robots: { url: 'https://clean.example/robots.txt', blockedOwnSiteUrls: [] },
    sitemaps: { fetched: [{ url: 'https://clean.example/sitemap.xml', type: 'urlset' }], urls: [], errors: [] },
    orphanComparison: { mode: 'definite', urls: [] },
  };
  const dir = writeEvidence({
    'crawl.json': cleanCrawl,
    'soft404.json': { findings: [], patterns: [] },
    'browser.json': { pages: [] },
  });
  const out = makeTempDir();
  const clean = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out]);
  assert.equal(clean.code, 0, clean.stderr);
  const cleanData = readJson(join(out, 'candidates-07.json'));
  const status = (id) => cleanData.rules.find((r) => r.ruleId === id).status;
  assert.equal(status('R07-STATUS-4XX'), 'pass');
  assert.equal(status('R07-REDIRECT-CHAIN'), 'pass');
  assert.equal(status('R07-SOFT404'), 'not applicable');
  assert.equal(status('R07-MANUAL-HREFLANG'), 'not tested');
  assert.equal(status('R07-SITEMAP-ERROR'), 'pass');
  assert.equal(cleanData.candidates.length, 0);

  const clean08 = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '08', '--out', out]);
  assert.equal([0, 1].includes(clean08.code), true, clean08.stderr);
  const clean08Data = readJson(join(out, 'candidates-08.json'));
  assert.equal(clean08Data.rules.find((r) => r.ruleId === 'R08-RENDERED-DIFF').status, 'not applicable');
  assert.equal(clean08Data.rules.find((r) => r.ruleId === 'R08-MANUAL-HEADINGS').status, 'not tested');
});

test('analyze is deterministic and writes byte-identical output for the same evidence', async () => {
  const ev = richEvidence();
  const dir = writeEvidence({ 'crawl.json': ev.crawl, 'soft404.json': ev.soft404, 'browser.json': ev.browser });
  const out1 = makeTempDir();
  const out2 = makeTempDir();
  const r1 = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out1]);
  const r2 = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out2]);
  assert.equal(r1.code, 1);
  assert.equal(r2.code, 1);
  const a = readFileSync(join(out1, 'candidates-07.json'), 'utf8');
  const b = readFileSync(join(out2, 'candidates-07.json'), 'utf8');
  assert.equal(a, b);
  assert.ok(!("generatedAt" in JSON.parse(a)), 'no timestamp in deterministic output');
});

test('analyze audits 08, 12, 13 apply ownership, rendered diff, duplicate rules and JSON-LD rules', async () => {
  const ev = richEvidence();
  const dir = writeEvidence({ 'crawl.json': ev.crawl, 'soft404.json': ev.soft404, 'browser.json': ev.browser });
  const out = makeTempDir();

  const run08 = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '08', '--out', out]);
  assert.equal(run08.code, 1, run08.stderr);
  const d08 = readJson(join(out, 'candidates-08.json'));
  assert.deepEqual(d08.rules.sort((a, b) => a.ruleId.localeCompare(b.ruleId)).map((r) => r.ruleId), [
    'R08-CANONICAL-CROSS-HOST',
    'R08-DESCRIPTION-DUPLICATE',
    'R08-DESCRIPTION-MISSING',
    'R08-MANUAL-CANONICAL-CONFLICT',
    'R08-MANUAL-HEADINGS',
    'R08-MANUAL-MULTILINGUAL',
    'R08-MANUAL-SOCIAL-META',
    'R08-RENDERED-DIFF',
    'R08-TITLE-DUPLICATE',
    'R08-TITLE-MISSING',
  ]);
  const fp08 = new Map(d08.candidates.map((c) => [c.fingerprint, c]));
  assert.deepEqual(fp08.get('R08-TITLE-MISSING::/no-meta').failingUrls, ['https://example.com/no-meta']);
  assert.deepEqual(fp08.get('R08-TITLE-DUPLICATE::dup:shared title').failingUrls, [
    'https://example.com/blog/post-1',
    'https://example.com/blog/post-2',
  ]);
  assert.deepEqual(fp08.get('R08-DESCRIPTION-MISSING::/no-meta').failingUrls, ['https://example.com/no-meta']);
  assert.deepEqual(fp08.get('R08-DESCRIPTION-DUPLICATE::dup:shared description').failingUrls, [
    'https://example.com/blog/post-1',
    'https://example.com/blog/post-2',
  ]);
  assert.deepEqual(fp08.get('R08-CANONICAL-CROSS-HOST::/contact').failingUrls, ['https://example.com/contact']);
  assert.deepEqual(fp08.get('R08-RENDERED-DIFF::/about').failingUrls, ['https://example.com/about']);
  assert.equal(fp08.get('R08-RENDERED-DIFF::/about').evidenceField, 'pages[].contentDifferences');
  assert.ok(!d08.candidates.some((c) => /ALT|R04|R12/i.test(c.ruleId)), 'owner table: no alt/broken-link/orphan rules in audit 08');
  assert.equal(d08.rules.find((r) => r.ruleId === 'R08-MANUAL-HEADINGS').status, 'not tested');

  const run12 = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '12', '--out', out]);
  assert.equal(run12.code, 1, run12.stderr);
  const d12 = readJson(join(out, 'candidates-12.json'));
  const fp12 = new Map(d12.candidates.map((c) => [c.fingerprint, c]));
  assert.deepEqual(fp12.get('R12-BROKEN-INTERNAL::/product/:id').failingUrls, [
    'https://example.com/product/1',
    'https://example.com/product/2',
    'https://example.com/product/3',
  ]);
  assert.ok(fp12.get('R12-BROKEN-INTERNAL::/boom/:id'));
  const orphan = fp12.get('R12-ORPHAN-SITEMAP::/orphan/:id');
  assert.ok(orphan);
  assert.equal(orphan.orphanMode, 'possible');
  assert.match(orphan.note, /possible orphans/i);
  assert.deepEqual(fp12.get('R12-INTERNAL-REDIRECT::/chain/:id').failingUrls, [
    'https://example.com/chain/1',
    'https://example.com/chain/2',
  ]);
  assert.ok(!d12.rules.some((r) => r.ruleId.startsWith('R07-')), 'no audit 07 rules in audit 12 output');
  assert.equal(d12.rules.find((r) => r.ruleId === 'R12-MANUAL-ANCHOR-TEXT').status, 'not tested');

  const run13 = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '13', '--out', out]);
  assert.equal(run13.code, 1, run13.stderr);
  const d13 = readJson(join(out, 'candidates-13.json'));
  const fp13 = new Map(d13.candidates.map((c) => [c.fingerprint, c]));
  const parse = fp13.get('R13-JSONLD-PARSE::/jsonld/:slug');
  assert.ok(parse);
  assert.deepEqual(parse.failingUrls, ['https://example.com/jsonld/bad-1', 'https://example.com/jsonld/bad-2']);
  assert.equal(parse.evidenceField, 'pages[].html.jsonLdErrors');
  assert.equal(d13.rules.find((r) => r.ruleId === 'R13-MANUAL-VALIDATION').status, 'not tested');
});

test('R08 duplicate rules group by shared normalized text across templates and exclude ineligible pages', async () => {
  const pages = [
    htmlPage('https://example.com/a', { title: 'Shared Across', description: 'Same desc', canonical: 'https://example.com/a' }),
    htmlPage('https://example.com/x/y', { title: 'Shared Across', description: 'Same desc', canonical: 'https://example.com/x/y' }),
    htmlPage('https://example.com/noindex', { title: 'Shared Across', description: 'Same desc', metaRobots: 'noindex, follow' }),
    htmlPage('https://example.com/xrobots', { title: 'Shared Across', description: 'Same desc', xRobotsTag: 'noindex' }),
    htmlPage('https://example.com/redirected', {
      title: 'Shared Across',
      description: 'Same desc',
      redirectChain: [{ url: 'https://example.com/redirected', status: 301, location: 'https://example.com/a' }],
    }),
    htmlPage('https://example.com/canon-other', { title: 'Shared Across', description: 'Same desc', canonical: 'https://example.com/a' }),
    htmlPage('https://example.com/gone', { status: 404, title: 'Shared Across', description: 'Same desc', html: null }),
    htmlPage('https://example.com/unique-1', { title: 'Unique One', description: 'Unique desc one' }),
    htmlPage('https://example.com/unique/2', { title: 'Unique Two', description: 'Unique desc two' }),
    htmlPage('https://example.com/excluded-only-noindex', { title: 'Excluded Only', metaRobots: 'noindex' }),
    htmlPage('https://example.com/excluded-only-canon', { title: 'Excluded Only', canonical: 'https://example.com/a' }),
  ];
  const crawl = {
    pages,
    robots: { url: 'https://example.com/robots.txt', blockedOwnSiteUrls: [] },
    sitemaps: { fetched: [], urls: [], errors: [] },
    orphanComparison: { mode: 'definite', urls: [] },
  };
  const dir = writeEvidence({ 'crawl.json': crawl });
  const out = makeTempDir();
  const run = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '08', '--out', out]);
  assert.equal(run.code, 1, run.stderr);
  const data = readJson(join(out, 'candidates-08.json'));
  const byFp = new Map(data.candidates.map((c) => [c.fingerprint, c]));

  const titleDup = byFp.get('R08-TITLE-DUPLICATE::dup:shared across');
  assert.ok(titleDup, 'one candidate per duplicated normalized title: ' + JSON.stringify([...byFp.keys()]));
  assert.deepEqual(titleDup.failingUrls, ['https://example.com/a', 'https://example.com/x/y']);
  assert.equal(titleDup.duplicateCount, 2);
  assert.deepEqual(titleDup.duplicateValues, ['Shared Across']);
  assert.ok(titleDup.checkedUrls.includes('https://example.com/a'));
  assert.ok(titleDup.checkedUrls.includes('https://example.com/x/y'));
  assert.ok(!titleDup.checkedUrls.includes('https://example.com/noindex'));
  assert.ok(!titleDup.checkedUrls.includes('https://example.com/xrobots'));
  assert.ok(!titleDup.checkedUrls.includes('https://example.com/redirected'));
  assert.ok(!titleDup.checkedUrls.includes('https://example.com/canon-other'));
  assert.ok(!titleDup.checkedUrls.includes('https://example.com/gone'));

  const descDup = byFp.get('R08-DESCRIPTION-DUPLICATE::dup:same desc');
  assert.ok(descDup);
  assert.deepEqual(descDup.failingUrls, ['https://example.com/a', 'https://example.com/x/y']);
  assert.ok(!byFp.has('R08-TITLE-DUPLICATE::dup:excluded only'), 'pages excluded by status/noindex/redirect/canonical must not create duplicates');
  assert.equal(data.rules.find((r) => r.ruleId === 'R08-TITLE-DUPLICATE').status, 'fail');
  assert.equal(data.rules.find((r) => r.ruleId === 'R08-TITLE-MISSING').status, 'pass');
});

test('R07-SOFT404 groups sibling templates with the same first status and destination kind; different behaviour stays separate', async () => {
  const patternFinding = (pattern, o = {}) => ({
    label: 'likely soft 404',
    urlPattern: pattern,
    probes: [
      {
        url: `https://example.com${pattern.replace(':slug', o.slug || 'missing-a')}`,
        status: o.status ?? 200,
        firstStatus: o.firstStatus ?? 200,
        reason: o.reason || 'returns-200',
        finalUrl: o.finalUrl || `https://example.com${pattern.replace(':slug', o.slug || 'missing-a')}`,
      },
      {
        url: `https://example.com${pattern.replace(':slug', o.slug || 'missing-b')}`,
        status: o.status ?? 200,
        firstStatus: o.firstStatus ?? 200,
        reason: o.reason || 'returns-200',
        finalUrl: o.finalUrl || `https://example.com${pattern.replace(':slug', o.slug || 'missing-b')}`,
      },
    ],
  });
  const soft404 = {
    findings: [
      patternFinding('/library/agent/:slug', { firstStatus: 301, reason: 'redirects-to-other-page', finalUrl: 'https://example.com/library/?type=agent' }),
      patternFinding('/library/skill/:slug', { firstStatus: 301, reason: 'redirects-to-other-page', finalUrl: 'https://example.com/library/?type=skill' }),
      patternFinding('/library/mcp/:slug', { firstStatus: 301, reason: 'redirects-to-other-page', finalUrl: 'https://example.com/library/?type=mcp' }),
      patternFinding('/docs/:slug', { firstStatus: 302, reason: 'redirects-to-other-page', finalUrl: 'https://example.com/docs/?type=x' }),
      patternFinding('/other/:slug', { firstStatus: 301, reason: 'redirects-to-other-page', finalUrl: 'https://example.com/concepts/' }),
      patternFinding('/blog/:slug', { firstStatus: 200, reason: 'returns-200' }),
    ],
    patterns: [],
  };
  soft404.patterns = soft404.findings.map((f) => ({ pattern: f.urlPattern, probes: f.probes }));
  const dir = writeEvidence({ 'soft404.json': soft404 });
  const out = makeTempDir();
  const run = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out]);
  assert.equal(run.code, 1, run.stderr);
  const data = readJson(join(out, 'candidates-07.json'));
  const library = data.candidates.find((c) => c.fingerprint === 'R07-SOFT404::group:redirects-to-other-page:301:/library/');
  assert.ok(library, 'three sibling /library/<type>/:slug patterns become one candidate: ' + JSON.stringify(data.candidates.map((c) => c.fingerprint)));
  assert.deepEqual(library.patterns, ['/library/agent/:slug', '/library/mcp/:slug', '/library/skill/:slug']);
  assert.equal(library.failingUrls.length, 6);
  assert.equal(library.defaultSeverity, 'P2');
  assert.match(library.note, /likely soft 404/i);
  assert.ok(data.candidates.find((c) => c.fingerprint === 'R07-SOFT404::group:redirects-to-other-page:302:/docs/'), 'different first status stays separate');
  assert.ok(data.candidates.find((c) => c.fingerprint === 'R07-SOFT404::group:redirects-to-other-page:301:/concepts/'), 'different destination kind stays separate');
  assert.ok(data.candidates.find((c) => c.fingerprint === 'R07-SOFT404::group:returns-200:200:returns-200'), 'returns-200 grouped separately');
  assert.equal(data.candidates.length, 4);
});

test('seed-only crawl (--urls) marks link-following rules not tested and never creates orphan or broken-link candidates', async () => {
  const crawl = {
    settings: { seedOnly: true, seededUrls: 4, maxPages: 300 },
    pages: [
      htmlPage('https://example.com/', { internalLinks: ['https://example.com/missing/1', 'https://example.com/old/'] }),
      htmlPage('https://example.com/old/', {
        redirectChain: [{ url: 'https://example.com/old/', status: 301, location: 'https://example.com/new/' }],
      }),
      htmlPage('https://example.com/missing/1', { status: 404, html: null }),
    ],
    robots: { url: 'https://example.com/robots.txt', blockedOwnSiteUrls: ['https://example.com/blocked/'] },
    sitemaps: { fetched: [{ url: 'https://example.com/sitemap.xml', type: 'urlset' }], urls: ['https://example.com/orphan/1'], errors: [] },
    orphanComparison: { mode: 'possible', urls: ['https://example.com/orphan/1'] },
  };
  const dir = writeEvidence({ 'crawl.json': crawl });
  const out = makeTempDir();
  const run12 = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '12', '--out', out]);
  assert.equal(run12.code, 0, run12.stderr);
  const data12 = readJson(join(out, 'candidates-12.json'));
  assert.equal(data12.candidates.length, 0, 'seeded crawl must not produce orphan/broken-link candidates');
  for (const ruleId of ['R12-ORPHAN-SITEMAP', 'R12-BROKEN-INTERNAL', 'R12-INTERNAL-REDIRECT']) {
    const rule = data12.rules.find((r) => r.ruleId === ruleId);
    assert.equal(rule.status, 'not tested', ruleId);
    assert.match(rule.reason, /seed-only crawl/i, ruleId);
  }
  const run07 = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out]);
  const data07 = readJson(join(out, 'candidates-07.json'));
  const robotsRule = data07.rules.find((r) => r.ruleId === 'R07-ROBOTS-BLOCKS-SELF');
  assert.equal(robotsRule.status, 'not tested', 'robots blocks on internal links require link-following crawl');
  assert.match(robotsRule.reason, /seed-only crawl/i);
  assert.equal(data07.rules.find((r) => r.ruleId === 'R07-STATUS-4XX').status, 'fail', 'direct page status rules still work on seeded pages');
});

test('analyze decisions: reject / change-severity require a reason and never silently drop candidates', async () => {
  const ev = richEvidence();
  const dir = writeEvidence({ 'crawl.json': ev.crawl, 'soft404.json': ev.soft404, 'browser.json': ev.browser });
  const outBase = makeTempDir();
  const base = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', outBase]);
  assert.equal(base.code, 1);
  const baseData = readJson(join(outBase, 'candidates-07.json'));
  const totalBefore = baseData.candidates.length;

  const decisionsDir = makeTempDir();
  const decisionsFile = join(decisionsDir, 'decisions.json');
  writeFileSync(
    decisionsFile,
    JSON.stringify({
      decisions: [
        {
          fingerprint: 'R07-STATUS-4XX::/product/:id',
          action: 'reject',
          reason: 'Owner confirmed these product URLs are intentionally removed.',
        },
        {
          fingerprint: 'R07-SOFT404::/library/:slug',
          action: 'change-severity',
          severity: 'P3',
          reason: 'Fallback listing page is an intended user path under review.',
        },
      ],
    }),
    'utf8'
  );
  const out = makeTempDir();
  const run = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out, '--decisions', decisionsFile]);
  assert.equal(run.code, 1, run.stderr);
  const data = readJson(join(out, 'candidates-07.json'));
  assert.equal(data.candidates.length + data.rejectedCandidates.length, totalBefore, 'no candidate silently dropped');
  assert.equal(data.rejectedCandidates.length, 1);
  const rejected = data.rejectedCandidates[0];
  assert.equal(rejected.fingerprint, 'R07-STATUS-4XX::/product/:id');
  assert.equal(rejected.decision, 'rejected');
  assert.match(rejected.rejectionReason, /intentionally removed/);
  assert.equal(rejected.defaultSeverity, 'P2');
  assert.ok(!data.candidates.some((c) => c.fingerprint === rejected.fingerprint));
  const changed = data.candidates.find((c) => c.fingerprint === 'R07-SOFT404::/library/:slug');
  assert.equal(changed.severity, 'P3');
  assert.equal(changed.defaultSeverity, 'P2');
  assert.match(changed.severityChangeReason, /intended user path/);
  assert.equal(data.summary.rejectedCandidates, 1);
  assert.equal(data.summary.totalCandidatesBeforeDecisions, totalBefore);

  const noReason = join(decisionsDir, 'no-reason.json');
  writeFileSync(noReason, JSON.stringify([{ fingerprint: 'R07-SOFT404::/library/:slug', action: 'reject', reason: '   ' }]), 'utf8');
  const noReasonRun = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out, '--decisions', noReason]);
  assert.equal(noReasonRun.code, 2);
  assert.match(noReasonRun.stderr, /must include a non-empty reason/);

  const unknown = join(decisionsDir, 'unknown.json');
  writeFileSync(unknown, JSON.stringify([{ fingerprint: 'R07-NOPE::/x', action: 'reject', reason: 'x' }]), 'utf8');
  const unknownRun = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out, '--decisions', unknown]);
  assert.equal(unknownRun.code, 2);
  assert.match(unknownRun.stderr, /unknown candidate fingerprint/);

  const badAction = join(decisionsDir, 'bad-action.json');
  writeFileSync(badAction, JSON.stringify([{ fingerprint: 'R07-SOFT404::/library/:slug', action: 'delete', reason: 'x' }]), 'utf8');
  const badActionRun = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', out, '--decisions', badAction]);
  assert.equal(badActionRun.code, 2);
  assert.match(badActionRun.stderr, /invalid action/);
});

test('analyze makes no network requests, supports --help, validates arguments and output safety', async () => {
  const source = readFileSync(join(repoRoot, 'scripts', 'analyze.mjs'), 'utf8');
  assert.ok(!/\bfetch\s*\(/.test(source));
  assert.ok(!/node:https?/.test(source));
  assert.ok(!/require\(['"]https?['"]\)/.test(source));
  assert.ok(!/requestOnce/.test(source));

  const help = await runNode([scriptPath('analyze.mjs'), '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /analyze\.mjs/);

  const out = makeTempDir();
  const missingAudit = await runNode([scriptPath('analyze.mjs'), out, '--out', out]);
  assert.equal(missingAudit.code, 2);
  const missingFolder = await runNode([scriptPath('analyze.mjs'), join(out, 'nope'), '--audit', '07', '--out', out]);
  assert.equal(missingFolder.code, 2);

  const ev = richEvidence();
  const dir = writeEvidence({ 'crawl.json': ev.crawl, 'soft404.json': ev.soft404, 'browser.json': ev.browser });
  const publicOut = join(out, 'public_html', 'ev');
  const refused = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '07', '--out', publicOut]);
  assert.equal(refused.code, 2);
  assert.match(refused.stderr, /Refusing to write inside a public web root/);
  assert.equal(existsSync(join(publicOut, 'candidates-07.json')), false);

  const badJson = writeEvidence({ 'crawl.json': '{not json' });
  const badOut = makeTempDir();
  const invalid = await runNode([scriptPath('analyze.mjs'), badJson, '--audit', '07', '--out', badOut]);
  assert.equal(invalid.code, 0, invalid.stderr);
  const invalidData = readJson(join(badOut, 'candidates-07.json'));
  assert.equal(invalidData.rules.every((r) => r.status === 'not tested'), true);
  assert.equal(invalidData.rules.find((r) => r.ruleId === 'R07-STATUS-4XX').reason, 'invalid evidence: crawl.json');
});
