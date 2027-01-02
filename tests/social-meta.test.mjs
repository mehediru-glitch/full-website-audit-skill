import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, readJson } from './helpers.mjs';

function page(url, openGraph) {
  return {
    url,
    status: 200,
    error: null,
    redirectChain: [],
    redirectLoop: false,
    redirectOffsite: null,
    html: {
      title: 'Title ' + url,
      description: 'Description ' + url,
      canonical: url,
      metaRobots: null,
      headings: { h1: ['H1'], h2: [], h3: [] },
      jsonLdErrors: [],
      internalLinks: [],
      imagesWithoutAlt: [],
      openGraph: openGraph || {},
    },
  };
}

const complete = { 'og:title': 'Title', 'og:description': 'Desc', 'og:image': 'https://example.com/i.png' };

async function analyzeCrawl(crawl) {
  const dir = makeTempDir();
  if (crawl) writeFileSync(join(dir, 'crawl.json'), JSON.stringify(crawl), 'utf8');
  const out = makeTempDir();
  const run = await runNode([scriptPath('analyze.mjs'), dir, '--audit', '08', '--out', out]);
  return { run, data: readJson(join(out, 'candidates-08.json')) };
}

test('R08-SOCIAL-META failing: lists checked pages missing og:title, og:description or og:image', async () => {
  const crawl = {
    pages: [
      page('https://example.com/', complete),
      page('https://example.com/about', {}),
      page('https://example.com/blog/a', { 'og:title': 'A', 'og:description': 'D' }),
      page('https://example.com/blog/b', { 'og:description': 'D', 'og:image': 'https://example.com/i.png' }),
      page('https://example.com/good', complete),
    ],
    robots: { url: 'https://example.com/robots.txt', blockedOwnSiteUrls: [] },
    sitemaps: { fetched: [], urls: [], errors: [] },
    orphanComparison: { mode: 'definite', urls: [] },
  };
  const { run, data } = await analyzeCrawl(crawl);
  assert.equal(run.code, 1, run.stderr);
  const rule = data.rules.find((r) => r.ruleId === 'R08-SOCIAL-META');
  assert.ok(rule, 'R08-SOCIAL-META rule is evaluated');
  assert.equal(rule.status, 'fail');
  assert.equal(rule.type, 'scripted');
  const byFp = new Map(data.candidates.map((c) => [c.fingerprint, c]));
  const about = byFp.get('R08-SOCIAL-META::/about');
  assert.ok(about, JSON.stringify([...byFp.keys()]));
  assert.equal(about.defaultSeverity, 'P3');
  assert.deepEqual(about.failingUrls, ['https://example.com/about']);
  assert.deepEqual(about.missingTagsByUrl['https://example.com/about'], ['og:title', 'og:description', 'og:image']);
  const blog = byFp.get('R08-SOCIAL-META::/blog/:slug');
  assert.ok(blog);
  assert.deepEqual(blog.failingUrls, ['https://example.com/blog/a', 'https://example.com/blog/b']);
  assert.deepEqual(blog.missingTagsByUrl['https://example.com/blog/a'], ['og:image']);
  assert.deepEqual(blog.missingTagsByUrl['https://example.com/blog/b'], ['og:title']);
  assert.ok(about.checkedUrls.includes('https://example.com/good'));
  assert.ok(!about.failingUrls.includes('https://example.com/good'));
});

test('R08-SOCIAL-META passing and missing evidence', async () => {
  const crawl = {
    pages: [page('https://example.com/', complete), page('https://example.com/about', complete)],
    robots: { url: 'https://example.com/robots.txt', blockedOwnSiteUrls: [] },
    sitemaps: { fetched: [], urls: [], errors: [] },
    orphanComparison: { mode: 'definite', urls: [] },
  };
  const pass = await analyzeCrawl(crawl);
  const passRule = pass.data.rules.find((r) => r.ruleId === 'R08-SOCIAL-META');
  assert.equal(passRule.status, 'pass');
  assert.equal(pass.data.candidates.length, 0);

  const missing = await analyzeCrawl(null);
  const missRule = missing.data.rules.find((r) => r.ruleId === 'R08-SOCIAL-META');
  assert.equal(missRule.status, 'not tested');
  assert.equal(missRule.reason, 'missing evidence: crawl.json');
});
