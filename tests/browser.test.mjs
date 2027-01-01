import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, startServer, sendHtml, readJson } from './helpers.mjs';
import { withBrowser } from '../scripts/lib/browser-runner.mjs';
import { detectInstalledBrowser, findToolPackage } from '../scripts/lib/tools.mjs';

const toolsDir = process.env.FWA_TOOLS_DIR || '';
const hasPlaywright = !!findToolPackage('playwright', { toolsDir });
const installedBrowser = detectInstalledBrowser();
const browserSkip = !hasPlaywright
  ? 'Playwright is not installed (optional; set FWA_TOOLS_DIR to a tools folder with playwright)'
  : !installedBrowser
    ? 'No installed Chrome or Edge found'
    : false;

const VIEWPORTS = [320, 375, 390, 414, 768, 1024, 1280, 1440, 1920];

async function runBrowserOnPage(html, pathname = '/page', routes = {}) {
  const server = await startServer((req, res, { pathname: p }) => {
    if (p === '/robots.txt') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (p === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (routes[p]) {
      routes[p](req, res);
      return;
    }
    if (p === pathname) {
      sendHtml(res, html);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const out = makeTempDir();
  try {
    const crawl = await runNode([scriptPath('crawl.mjs'), server.url + pathname, '--out', out, '--delay', '0']);
    assert.ok([0, 1].includes(crawl.code), crawl.stderr);
    const browser = await runNode([
      scriptPath('browser.mjs'),
      server.url + pathname,
      '--out',
      out,
      '--tools',
      toolsDir,
      '--max-pages',
      '1',
    ]);
    return { browser, data: readJson(join(out, 'browser.json')), out };
  } finally {
    await server.close();
  }
}

test('browser.mjs missing tool: exits 2 with exact name, install command and --tools instruction', async () => {
  const out = makeTempDir();
  writeFileSync(join(out, 'crawl.json'), JSON.stringify({ pages: [] }), 'utf8');
  const emptyTools = makeTempDir();
  const result = await runNode(
    [scriptPath('browser.mjs'), 'http://127.0.0.1:9/', '--out', out, '--tools', emptyTools],
    { env: { FWA_TOOLS_DIR: '', NODE_PATH: '' } }
  );
  assert.equal(result.code, 2);
  assert.match(result.stderr, /Optional tool "playwright" was not found/);
  assert.match(result.stderr, /npm install playwright/);
  assert.match(result.stderr, /--tools "<tools-folder>"/);
  assert.match(result.stderr, /never into the audited project or this repo/);
});

test('browser.mjs --help works', async () => {
  const help = await runNode([scriptPath('browser.mjs'), '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /browser\.mjs/);
});

test('withBrowser closes the browser after an error and after success', async () => {
  let closedOnError = false;
  const fakePlaywright = {
    chromium: {
      launch: async () => ({
        close: async () => {
          closedOnError = true;
        },
      }),
    },
  };
  await assert.rejects(
    () =>
      withBrowser(fakePlaywright, { headless: true }, async () => {
        throw new Error('page crashed');
      }),
    /page crashed/
  );
  assert.equal(closedOnError, true, 'browser must be closed when the audit throws');

  let closedOnSuccess = false;
  const okPlaywright = {
    chromium: {
      launch: async () => ({
        close: async () => {
          closedOnSuccess = true;
        },
      }),
    },
  };
  const value = await withBrowser(okPlaywright, {}, async () => 42);
  assert.equal(value, 42);
  assert.equal(closedOnSuccess, true);
});

test(
  'browser audit detects horizontal overflow, small targets (review), differences, screenshots and uses all audit-03 viewports',
  { skip: browserSkip },
  async () => {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Overflow page</title></head><body style="margin:0"><h1>Overflow</h1><div id="wide" style="width:800px;height:40px;background:#ccc">wide</div><a href="#top" style="display:inline-block;width:12px;height:12px">tiny</a></body></html>`;
    const { browser, data, out } = await runBrowserOnPage(html, '/overflow');
    assert.equal(browser.code, 1, browser.stderr);
    assert.match(browser.stdout, /screenshots.*may contain private data/i);
    assert.deepEqual(data.settings.viewports, VIEWPORTS);
    assert.equal(data.settings.browser === 'chrome' || data.settings.browser === 'edge', true);
    assert.equal(data.javascriptExecuted, true);
    assert.match(data.screenshotWarning, /private data/i);
    const page = data.pages[0];
    assert.equal(Object.keys(page.viewports).length, 9);
    const vp320 = page.viewports['320'];
    assert.ok(vp320.overflowPx > 0, 'overflow at 320px');
    assert.ok(vp320.overflowCause, 'overflow cause recorded');
    assert.match(vp320.overflowCause.selector, /div/);
    assert.ok(vp320.overflowCause.width >= 700);
    assert.equal(page.viewports['1280'].overflowPx, 0);
    const tiny = vp320.smallTargets.find((t) => t.width < 24 && t.height < 24);
    assert.ok(tiny, 'small target recorded');
    assert.equal(tiny.review, true);
    assert.match(tiny.note, /WCAG 2\.5\.8 has exceptions/);
    assert.ok(Array.isArray(vp320.differences));
    assert.ok(data.summary.overflowViewports > 0);
    assert.ok(vp320.screenshot && existsSync(join(out, 'screenshots', '1-320.png')));
  }
);

test('browser audit records console errors and masks sensitive query values in failed URLs', { skip: browserSkip }, async () => {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Console page</title></head><body><h1>Console</h1><img src="/missing.png?user_id=u12345secret&token=tokensecret99" alt="x"><script>console.error('boom from page');</script></body></html>`;
  const { browser, data } = await runBrowserOnPage(html, '/console');
  assert.equal(browser.code, 1, browser.stderr);
  const page = data.pages[0];
  const messages = Object.values(page.viewports).flatMap((vp) => vp.consoleErrors || []);
  assert.ok(messages.some((m) => m.includes('boom from page')), 'console error captured: ' + JSON.stringify(messages));
  assert.ok(data.summary.consoleErrorViewports > 0);
  const serialized = JSON.stringify(data);
  assert.ok(!serialized.includes('u12345secret'), 'user_id query value must be masked');
  assert.ok(!serialized.includes('tokensecret99'), 'token query value must be masked');
  assert.ok(serialized.includes('user_id=***'));
  assert.ok(serialized.includes('token=***'));
  const httpError = Object.values(page.viewports).flatMap((vp) => vp.httpErrors || [])[0];
  assert.ok(httpError, 'failed request recorded');
  assert.match(httpError.url, /\/missing\.png\?user_id=\*\*\*&token=\*\*\*/);
  assert.equal(httpError.type, 'image');
  assert.equal(httpError.status, 404);
  assert.equal(httpError.firstParty, true);
  assert.equal(httpError.aborted, false);
});

test('browser treats aborted requests and small link-count changes as information only', { skip: browserSkip }, async () => {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Info page</title></head><body><main><h1>Info</h1><a href="#a">one</a></main><script>const c=new AbortController();fetch('/slow',{signal:c.signal}).catch(()=>{});c.abort();const a=document.createElement('a');a.href='#b';a.textContent='two';document.querySelector('main').appendChild(a);</script></body></html>`;
  const { browser, data } = await runBrowserOnPage(html, '/info', {
    '/slow': (req, res) => {
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('slow');
      }, 1500);
    },
  });
  assert.equal(browser.code, 0, browser.stderr + '\n' + JSON.stringify(data.summary));
  const page = data.pages[0];
  assert.equal(page.contentDifferences.length, 0, 'small link-count change is not a content difference');
  const vp = page.viewports['320'];
  const linkDiff = vp.differences.find((d) => d.field === 'linkCount');
  assert.ok(linkDiff, 'link count difference kept as information');
  assert.equal(linkDiff.blocking, false);
  const aborted = Object.values(page.viewports)
    .flatMap((v) => v.failedRequests || [])
    .find((f) => f.aborted === true);
  assert.ok(aborted, 'aborted request recorded: ' + JSON.stringify(Object.values(page.viewports)[0].failedRequests));
  assert.match(aborted.url, /\/slow$/);
  assert.equal(aborted.type, 'fetch');
  assert.equal(aborted.firstParty, true);
  assert.match(aborted.error, /ERR_ABORTED/);
  assert.equal(aborted.status, null);
  assert.equal(data.summary.failedRequestViewports, 0);
  assert.ok(data.summary.infoOnlyFailedRequestViewports > 0);
});

test('browser treats third-party failed requests as information only', { skip: browserSkip }, async () => {
  const other = await startServer((req, res) => {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('nope');
  });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Third party</title></head><body><main><h1>Third party</h1><img src="${other.url}/third-404.png" alt="third"></main></body></html>`;
  try {
    const { browser, data } = await runBrowserOnPage(html, '/third');
    assert.equal(browser.code, 0, browser.stderr + '\n' + JSON.stringify(data.summary));
    const page = data.pages[0];
    const third = Object.values(page.viewports)
      .flatMap((vp) => vp.httpErrors || [])
      .find((e) => e.url.includes('/third-404.png'));
    assert.ok(third, 'third-party 404 recorded: ' + JSON.stringify(Object.values(page.viewports)[0].httpErrors));
    assert.equal(third.status, 404);
    assert.equal(third.firstParty, false);
    assert.equal(third.type, 'image');
    assert.equal(data.summary.failedRequestViewports, 0);
    assert.ok(data.summary.infoOnlyFailedRequestViewports > 0);
    assert.equal(page.contentDifferences.length, 0);
  } finally {
    await other.close();
  }
});

test('browser reports blocking differences once per page (robots, main content, internal links mostly after rendering)', { skip: browserSkip }, async () => {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Diff page</title></head><body><main></main><a href="#raw">raw</a><script>document.querySelector('main').textContent='Injected main content with plenty of words here';const m=document.createElement('meta');m.name='robots';m.content='noindex';document.head.appendChild(m);for(let i=0;i<5;i++){const a=document.createElement('a');a.href='#x'+i;a.textContent='x';document.body.appendChild(a);}</script></body></html>`;
  const { browser, data } = await runBrowserOnPage(html, '/diff');
  assert.equal(browser.code, 1, browser.stderr);
  const page = data.pages[0];
  const fields = page.contentDifferences.map((d) => d.field).sort();
  assert.deepEqual(fields, ['internalLinks', 'mainContent', 'robots'], 'one entry per field, not per viewport');
  assert.equal(data.summary.blockingDiffViewports, 9);
  const vp = page.viewports['320'];
  const robotsDiff = vp.differences.find((d) => d.field === 'robots');
  assert.equal(robotsDiff.raw, null);
  assert.equal(robotsDiff.rendered, 'noindex');
  assert.equal(robotsDiff.blocking, true);
  const internalDiff = vp.differences.find((d) => d.field === 'internalLinks');
  assert.equal(internalDiff.raw, 1);
  assert.equal(internalDiff.rendered, 6);
  assert.equal(internalDiff.blocking, true);
});

test('browser audit compares raw vs rendered title, canonical, h1 and link count', { skip: browserSkip }, async () => {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Raw title</title></head><body><h1>Raw H1</h1><a href="#top">stay</a><script>document.title='Rendered title';const extra=document.createElement('h1');extra.textContent='Injected H1';document.body.appendChild(extra);const a=document.createElement('a');a.href='#x';a.textContent='more';document.body.appendChild(a);</script></body></html>`;
  const { browser, data } = await runBrowserOnPage(html, '/jsdiff');
  assert.equal(browser.code, 1, browser.stderr);
  const vp = data.pages[0].viewports['320'];
  const fields = vp.differences.map((d) => d.field);
  assert.ok(fields.includes('title'));
  assert.ok(fields.includes('h1'));
  assert.ok(fields.includes('linkCount'));
  const titleDiff = vp.differences.find((d) => d.field === 'title');
  assert.equal(titleDiff.raw, 'Raw title');
  assert.equal(titleDiff.rendered, 'Rendered title');
  const h1Diff = vp.differences.find((d) => d.field === 'h1');
  assert.deepEqual(h1Diff.raw, ['Raw H1']);
  assert.deepEqual(h1Diff.rendered, ['Raw H1', 'Injected H1']);
});

test('browser audit clean page exits 0 without false alarms', { skip: browserSkip }, async () => {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Clean</title><link rel="canonical" href="/clean"></head><body><main><h1>Clean</h1><a href="#top" style="display:inline-block;width:30px;height:30px">ok</a></main></body></html>`;
  const { browser, data } = await runBrowserOnPage(html, '/clean');
  assert.equal(browser.code, 0, browser.stderr + '\n' + JSON.stringify(data.summary));
  assert.equal(data.summary.problemPages, 0);
  assert.equal(data.summary.axeViolations, 0);
  assert.equal(data.summary.overflowViewports, 0);
  assert.equal(data.pages[0].viewports['320'].differences.length, 0);
  assert.equal(data.pages[0].viewports['320'].smallTargets.length, 0);
});
