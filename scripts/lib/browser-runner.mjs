import { maskUrl } from './safety.mjs';

export async function withBrowser(playwright, launchOptions, fn) {
  const browser = await playwright.chromium.launch(launchOptions);
  try {
    return await fn(browser);
  } finally {
    try {
      await browser.close();
    } catch {
      /* browser may already be closed after a crash */
    }
  }
}

async function pageInfo(page) {
  return page.evaluate(() => {
    const describe = (el) => {
      let selector = el.tagName.toLowerCase();
      if (el.id) selector += '#' + el.id;
      const classes = (el.getAttribute('class') || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2);
      if (classes.length) selector += '.' + classes.join('.');
      return selector;
    };
    const innerWidth = window.innerWidth;
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - innerWidth);
    let cause = null;
    if (overflowPx > 0) {
      let worst = 0;
      for (const el of document.querySelectorAll('body *')) {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const over = Math.max(rect.right - innerWidth, -rect.left);
        if (over > worst) {
          worst = over;
          cause = {
            selector: describe(el),
            overhangPx: Math.round(over * 10) / 10,
            width: Math.round(rect.width * 10) / 10,
            height: Math.round(rect.height * 10) / 10,
          };
        }
      }
    }
    const smallTargets = [];
    const candidates = document.querySelectorAll(
      'a[href],button,input:not([type="hidden"]),select,textarea,[role="button"],[onclick]'
    );
    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (rect.width < 24 || rect.height < 24) {
        smallTargets.push({
          selector: describe(el),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
          text: ((el.innerText || el.textContent || '').trim() || '').slice(0, 40),
          review: true,
          note: 'review — WCAG 2.5.8 has exceptions',
        });
      }
    }
    const canonicalEl = document.querySelector('link[rel="canonical"]');
    return {
      overflowPx,
      cause,
      smallTargets,
      rendered: {
        title: document.title,
        canonical: canonicalEl ? canonicalEl.href || canonicalEl.getAttribute('href') || null : null,
        h1: Array.from(document.querySelectorAll('h1')).map((h) => (h.textContent || '').replace(/\s+/g, ' ').trim()),
        linkCount: document.querySelectorAll('a[href]').length,
      },
    };
  });
}

function collectErrors(page) {
  const state = { consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [] };
  page.on('console', (msg) => {
    if (msg.type() === 'error') state.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    state.pageErrors.push(String((err && err.message) || err));
  });
  page.on('requestfailed', (req) => {
    const failure = req.failure();
    state.failedRequests.push({ url: maskUrl(req.url()), error: (failure && failure.errorText) || 'requestfailed' });
  });
  page.on('response', (res) => {
    if (res.status() >= 400) state.httpErrors.push({ url: maskUrl(res.url()), status: res.status() });
  });
  return state;
}

export async function auditPages({ browser, targets, viewports, axeSource, axeVersion, screenshotDir, screenshotRelPrefix = 'screenshots', rawFor }) {
  const results = [];
  for (const target of targets) {
    const pageResult = {
      url: target.url,
      raw: target.raw || null,
      viewports: {},
      issues: [],
    };
    const context = await browser.newContext({ viewport: { width: viewports[0], height: 800 } });
    try {
      const page = await context.newPage();
      const collected = collectErrors(page);
      let axeDone = false;
      for (const width of viewports) {
        collected.consoleErrors.length = 0;
        collected.pageErrors.length = 0;
        collected.failedRequests.length = 0;
        collected.httpErrors.length = 0;
        await page.setViewportSize({ width, height: 800 });
        let navError = null;
        try {
          await page.goto(target.url, { waitUntil: 'load', timeout: 30000 });
        } catch (err) {
          navError = String((err && err.message) || err);
        }
        if (navError) {
          pageResult.viewports[String(width)] = { width, error: navError };
          pageResult.issues.push(`navigation error at ${width}px`);
          continue;
        }
        const info = await pageInfo(page);
        let screenshot = null;
        if (screenshotDir) {
          screenshot = `${screenshotRelPrefix}/${target.index + 1}-${width}.png`;
          try {
            await page.screenshot({ path: `${screenshotDir}/${target.index + 1}-${width}.png`, fullPage: false });
          } catch {
            screenshot = null;
          }
        }
        const differences = [];
        if (target.raw) {
          const raw = target.raw;
          for (const field of ['title', 'canonical', 'h1', 'linkCount']) {
            const a = JSON.stringify(raw[field] ?? null);
            const b = JSON.stringify(info.rendered[field] ?? null);
            if (a !== b) differences.push({ field, raw: raw[field] ?? null, rendered: info.rendered[field] ?? null });
          }
        }
        const viewportResult = {
          width,
          overflowPx: info.overflowPx,
          overflowCause: info.cause,
          smallTargets: info.smallTargets,
          consoleErrors: [...collected.consoleErrors],
          pageErrors: [...collected.pageErrors],
          failedRequests: [...collected.failedRequests],
          httpErrors: [...collected.httpErrors],
          rendered: info.rendered,
          differences,
          screenshot,
        };
        if (axeSource && !axeDone && (width === 1280 || viewports[viewports.length - 1] === width)) {
          axeDone = true;
          try {
            await page.addScriptTag({ content: axeSource });
            const axeResult = await page.evaluate(async () => {
              const result = await window.axe.run(document, { resultTypes: ['violations', 'incomplete'] });
              const reduce = (list) =>
                (list || []).map((item) => ({
                  id: item.id,
                  impact: item.impact || null,
                  help: item.help || '',
                  helpUrl: item.helpUrl || null,
                  nodes: (item.nodes || []).length,
                  targets: (item.nodes || []).slice(0, 5).map((n) => (n.target || []).join(' ')),
                }));
              return { violations: reduce(result.violations), incomplete: reduce(result.incomplete) };
            });
            viewportResult.axe = {
              available: true,
              version: axeVersion || null,
              violations: axeResult.violations.map((v) => ({ ...v, status: 'confirmed' })),
              incomplete: axeResult.incomplete.map((v) => ({ ...v, status: 'Needs verification' })),
            };
          } catch (err) {
            viewportResult.axe = { available: true, version: axeVersion || null, error: String((err && err.message) || err) };
          }
        }
        if (
          viewportResult.overflowPx > 0 ||
          viewportResult.consoleErrors.length > 0 ||
          viewportResult.pageErrors.length > 0 ||
          viewportResult.failedRequests.length > 0 ||
          viewportResult.differences.length > 0 ||
          (viewportResult.axe && viewportResult.axe.violations && viewportResult.axe.violations.length > 0)
        ) {
          pageResult.issues.push(`problems at ${width}px`);
        }
        pageResult.viewports[String(width)] = viewportResult;
      }
    } finally {
      await context.close().catch(() => {});
    }
    results.push(pageResult);
  }
  return results;
}
