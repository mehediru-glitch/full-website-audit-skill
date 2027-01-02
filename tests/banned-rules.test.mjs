import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, readJson, startServer, sendHtml, repoRoot } from './helpers.mjs';

const LONG_TITLE =
  'A deliberately long and descriptive page title that goes well past any typical title length guidance and still works normally';
const LONG_DESCRIPTION =
  'This description is deliberately longer than two hundred characters so that any fixed description length rule would have to flag it, while a normal page with a descriptive meta description should not trigger a finding at all.';
const PAGE_HTML = `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${LONG_TITLE}</title>
<meta name="description" content="${LONG_DESCRIPTION}">
<meta property="og:title" content="Banned-rule test page">
<meta property="og:description" content="Dummy description for banned-rule fixture.">
<meta property="og:image" content="https://example.com/og.png">
<link rel="canonical" href="/banned">
</head><body><main>
<h1>First heading</h1><h1>Second heading</h1><h1>Third heading</h1>
<p>Cats cats cats cats.</p>
<img src="/deco.png" alt="">
</main></body></html>`;

let cached;
async function evidence() {
  if (cached) return cached;
  const server = await startServer((req, res, { pathname }) => {
    if (pathname === '/banned') {
      sendHtml(res, PAGE_HTML);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const out = makeTempDir();
  try {
    const crawl = await runNode([
      scriptPath('crawl.mjs'),
      server.url + '/banned',
      '--out',
      out,
      '--delay',
      '0',
      '--max-pages',
      '1',
    ]);
    assert.ok([0, 1].includes(crawl.code), crawl.stderr);
    const crawlData = readJson(join(out, 'crawl.json'));
    const a08 = await runNode([scriptPath('analyze.mjs'), out, '--audit', '08', '--out', out]);
    const d08 = readJson(join(out, 'candidates-08.json'));
    const a13 = await runNode([scriptPath('analyze.mjs'), out, '--audit', '13', '--out', out]);
    const d13 = readJson(join(out, 'candidates-13.json'));
    cached = { crawl, out, crawlData, a08, d08, a13, d13 };
    return cached;
  } finally {
    await server.close();
  }
}

const rulesDoc = JSON.parse(readFileSync(join(repoRoot, 'references', 'rules.json'), 'utf8'));
const ruleText = (r) => [r.id, r.title, r.failCondition].join(' ');

test('banned rule: fixed title length limit does not trigger on a very long title', async () => {
  const { crawlData, d08 } = await evidence();
  const page = crawlData.pages[0];
  assert.ok(page.html.title.length > 80, 'long title was parsed');
  assert.equal(page.html.title, LONG_TITLE);
  assert.deepEqual(d08.candidates, []);
  assert.equal(d08.rules.find((r) => r.ruleId === 'R08-TITLE-MISSING').status, 'pass');
  assert.deepEqual(
    rulesDoc.rules.filter((r) => /character\s*(limit|count)|title\s*length|max(imum)?\s*title/i.test(ruleText(r))).map((r) => r.id),
    []
  );
});

test('banned rule: fixed description length limit does not trigger on a very long description', async () => {
  const { crawlData, d08 } = await evidence();
  const page = crawlData.pages[0];
  assert.ok(page.html.description.length > 200, 'long description was parsed');
  assert.equal(page.html.description, LONG_DESCRIPTION);
  assert.deepEqual(d08.candidates, []);
  assert.equal(d08.rules.find((r) => r.ruleId === 'R08-DESCRIPTION-MISSING').status, 'pass');
  assert.deepEqual(
    rulesDoc.rules.filter((r) => /character\s*(limit|count)|description\s*length|max(imum)?\s*description/i.test(ruleText(r))).map((r) => r.id),
    []
  );
});

test('banned rule: several H1 headings do not trigger a finding', async () => {
  const { crawlData, d08 } = await evidence();
  const page = crawlData.pages[0];
  assert.equal(page.html.headings.h1.length, 3, 'three H1 headings were parsed');
  assert.deepEqual(d08.candidates, []);
  assert.deepEqual(
    rulesDoc.rules.filter((r) => /\bh1\b|heading\s*(count|order)|multiple\s*headings/i.test(ruleText(r))).map((r) => r.id),
    []
  );
});

test('banned rule: missing meta keywords do not trigger a finding', async () => {
  const { crawlData, d08 } = await evidence();
  assert.ok(!/name=["']?keywords/i.test(PAGE_HTML), 'the page has no meta keywords');
  assert.equal(crawlData.pages[0].status, 200);
  assert.deepEqual(d08.candidates, []);
  assert.deepEqual(
    rulesDoc.rules.filter((r) => /meta\s*keywords?|\bkeywords\b/i.test(ruleText(r))).map((r) => r.id),
    []
  );
});

test('banned rule: keyword density or word count does not trigger a finding', async () => {
  const { crawlData, d08 } = await evidence();
  const text = 'Cats cats cats cats.';
  assert.ok(text.split(/\s+/).length < 10, 'the page has very few words and high keyword repetition');
  assert.equal(crawlData.pages[0].status, 200);
  assert.deepEqual(d08.candidates, []);
  assert.deepEqual(
    rulesDoc.rules.filter((r) => /keyword\s*density|word\s*count|minimum\s*words/i.test(ruleText(r))).map((r) => r.id),
    []
  );
});

test('banned rule: a page without schema or FAQPage does not trigger a finding', async () => {
  const { crawlData, d13 } = await evidence();
  assert.ok(!/application\/ld\+json/i.test(PAGE_HTML), 'the page has no structured data');
  assert.deepEqual(crawlData.pages[0].html.jsonLdErrors, []);
  assert.deepEqual(d13.candidates, []);
  assert.equal(d13.rules.find((r) => r.ruleId === 'R13-JSONLD-PARSE').status, 'pass');
  assert.deepEqual(
    rulesDoc.rules
      .filter((r) => /missing\s+(schema|faqpage|structured data)|requires?\s+(schema|faqpage|structured data)|faqpage/i.test(ruleText(r)))
      .map((r) => r.id),
    []
  );
});

test('banned rule: missing rel=next/prev links do not trigger a finding', async () => {
  const { crawlData, d08 } = await evidence();
  assert.ok(!/rel=["']?(next|prev)/i.test(PAGE_HTML), 'the page has no rel=next/prev');
  assert.equal(crawlData.pages[0].status, 200);
  assert.deepEqual(d08.candidates, []);
  assert.deepEqual(
    rulesDoc.rules.filter((r) => /rel=["']?(next|prev)|pagination/i.test(ruleText(r))).map((r) => r.id),
    []
  );
});

test('banned rule: decorative alt="" does not trigger a finding', async () => {
  const { crawlData, d08, d13 } = await evidence();
  assert.match(PAGE_HTML, /<img[^>]*alt=""/);
  assert.deepEqual(crawlData.pages[0].html.imagesWithoutAlt, [], 'alt="" is present, not a missing alt attribute');
  assert.deepEqual(d08.candidates, []);
  assert.deepEqual(d13.candidates, []);
  assert.deepEqual(
    rulesDoc.rules.filter((r) => /\balt\b|alt\s*text/i.test(ruleText(r))).map((r) => r.id),
    []
  );
});
