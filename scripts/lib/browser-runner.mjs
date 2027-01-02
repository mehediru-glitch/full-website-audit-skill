import { maskUrl } from './safety.mjs';
import { isSameSiteVariant } from './site.mjs';

function isFirstPartyUrl(urlString, pageUrl) {
  return isSameSiteVariant(urlString, pageUrl);
}

function wordSet(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .split(/[^\p{L}\p{N}']+/u)
      .filter(Boolean)
  );
}

function compareMainContent(rawText, renderedText) {
  const rawWords = wordSet(rawText);
  const renderedWords = wordSet(renderedText);
  const rawEmpty = rawWords.size === 0;
  const renderedEmpty = renderedWords.size === 0;
  if (rawEmpty && renderedEmpty) return null;
  if ((rawEmpty && renderedWords.size >= 5) || (renderedEmpty && rawWords.size >= 5)) {
    return { raw: String(rawText || '').slice(0, 500), rendered: String(renderedText || '').slice(0, 500), blocking: true };
  }
  const union = new Set([...rawWords, ...renderedWords]);
  if (union.size < 5) return null;
  let shared = 0;
  for (const word of rawWords) if (renderedWords.has(word)) shared++;
  const similarity = shared / union.size;
  if (similarity < 0.6) {
    return {
      raw: String(rawText || '').slice(0, 500),
      rendered: String(renderedText || '').slice(0, 500),
      similarity: Math.round(similarity * 100) / 100,
      blocking: true,
    };
  }
  return null;
}

async function safeNavigationDecision(url, method, policy) {
  let current = url;
  for (let hop = 0; hop <= 10; hop++) {
    const decision = policy.check(current, { method, kind: 'navigation' });
    if (!decision.allowed) {
      return { allowed: false, blockedUrl: current, reason: decision.reason };
    }
    const res = await policy.request(current, { method, kind: 'navigation' });
    if (res.blocked) {
      return { allowed: false, blockedUrl: current, reason: res.reason };
    }
    if (res.error) return { allowed: true };
    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
      let next;
      try {
        next = new URL(res.headers.location, current).href;
      } catch {
        return { allowed: true };
      }
      current = next;
      continue;
    }
    return { allowed: true };
  }
  return { allowed: true };
}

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
    const robotsEl = document.querySelector('meta[name="robots"]');
    const mainEl = document.querySelector('main') || document.body;
    const mainText = ((mainEl && mainEl.innerText) || '').replace(/\s+/g, ' ').trim();
    const anchorEls = Array.from(document.querySelectorAll('a[href]'));
    return {
      overflowPx,
      cause,
      smallTargets,
      mainText,
      rendered: {
        title: document.title,
        canonical: canonicalEl ? canonicalEl.href || canonicalEl.getAttribute('href') || null : null,
        robots: robotsEl ? robotsEl.getAttribute('content') || null : null,
        h1: Array.from(document.querySelectorAll('h1')).map((h) => (h.textContent || '').replace(/\s+/g, ' ').trim()),
        linkCount: anchorEls.length,
        internalLinkCount: anchorEls.filter((a) => {
          try {
            return new URL(a.href).hostname.replace(/^www\./i, '') === location.hostname.replace(/^www\./i, '');
          } catch {
            return false;
          }
        }).length,
      },
    };
  });
}

function collectErrors(page, pageUrl) {
  const state = { consoleErrors: [], infoOnlyConsoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [] };
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const isNetworkFailure = /^Failed to load resource/i.test(text);
    const location = typeof msg.location === 'function' ? msg.location() : null;
    const locUrl = location && location.url;
    if (isNetworkFailure && (/\bnet::ERR_ABORTED\b/.test(text) || (locUrl && !isFirstPartyUrl(locUrl, pageUrl)))) {
      state.infoOnlyConsoleErrors.push({ text, url: locUrl ? maskUrl(locUrl) : null });
      return;
    }
    state.consoleErrors.push(text);
  });
  page.on('pageerror', (err) => {
    state.pageErrors.push(String((err && err.message) || err));
  });
  page.on('requestfailed', (req) => {
    const failure = req.failure();
    const url = req.url();
    const error = (failure && failure.errorText) || 'requestfailed';
    state.failedRequests.push({
      url: maskUrl(url),
      type: req.resourceType ? req.resourceType() : null,
      firstParty: isFirstPartyUrl(url, pageUrl),
      status: null,
      error,
      aborted: error === 'net::ERR_ABORTED',
    });
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      const url = res.url();
      state.httpErrors.push({
        url: maskUrl(url),
        type: res.request && typeof res.request === 'function' ? res.request().resourceType() : null,
        firstParty: isFirstPartyUrl(url, pageUrl),
        status: res.status(),
        error: null,
        aborted: false,
      });
    }
  });
  return state;
}

export async function auditPages({
  browser,
  targets,
  viewports,
  axeSource,
  axeVersion,
  screenshotDir,
  screenshotRelPrefix = 'screenshots',
  rawFor,
  policy,
  blockedRequests = [],
}) {
  const results = [];
  for (const target of targets) {
    const pageResult = {
      url: target.url,
      raw: target.raw || null,
      contentDifferences: [],
      viewports: {},
      issues: [],
    };
    const contentDiffKeys = new Set();
    const context = await browser.newContext({ viewport: { width: viewports[0], height: 800 } });
    try {
      if (policy) {
        const navDecisionCache = new Map();
        await context.route('**/*', async (route, request) => {
          const url = request.url();
          const method = request.method();
          const isNav = request.isNavigationRequest();
          const resourceType = request.resourceType();
          if (!/^https?:/i.test(url)) {
            try {
              await route.continue();
            } catch {
              /* page/context closed */
            }
            return;
          }
          const decision = policy.check(url, {
            method,
            kind: isNav ? 'navigation' : 'subresource',
            allowOffsite: !isNav,
            skipRobots: !isNav,
          });
          if (!decision.allowed) {
            blockedRequests.push({
              url: maskUrl(url),
              method,
              reason: decision.reason,
              resourceType,
              navigation: isNav,
            });
            try {
              await route.abort();
            } catch {
              /* page/context closed */
            }
            return;
          }
          if (isNav) {
            // Playwright route interception does not reliably see redirect hops; safely resolve the
            // navigation chain first so an unsafe/off-site redirect hop is blocked before any request.
            const cacheKey = `${method} ${url}`;
            let navDecision = navDecisionCache.get(cacheKey);
            if (!navDecision) {
              navDecision = await safeNavigationDecision(url, method, policy);
              navDecisionCache.set(cacheKey, navDecision);
            }
            if (!navDecision.allowed) {
              blockedRequests.push({
                url: maskUrl(navDecision.blockedUrl),
                method,
                reason: navDecision.reason,
                resourceType,
                navigation: true,
              });
              try {
                await route.abort();
              } catch {
                /* page/context closed */
              }
              return;
            }
          }
          try {
            await route.continue();
          } catch {
            /* page/context closed */
          }
        });
      }
      const page = await context.newPage();
      const collected = collectErrors(page, target.url);
      let axeDone = false;
      for (const width of viewports) {
        collected.consoleErrors.length = 0;
        collected.infoOnlyConsoleErrors.length = 0;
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
          for (const field of ['title', 'canonical', 'robots', 'h1']) {
            const a = JSON.stringify(raw[field] ?? null);
            const b = JSON.stringify(info.rendered[field] ?? null);
            if (a !== b) {
              differences.push({ field, raw: raw[field] ?? null, rendered: info.rendered[field] ?? null, blocking: true });
            }
          }
          const mainDiff = compareMainContent(raw.mainText, info.mainText);
          if (mainDiff) differences.push({ field: 'mainContent', ...mainDiff });
          const rawInternal = typeof raw.internalLinkCount === 'number' ? raw.internalLinkCount : 0;
          const renderedInternal = info.rendered.internalLinkCount;
          if (
            renderedInternal > rawInternal &&
            renderedInternal - rawInternal > renderedInternal / 2
          ) {
            differences.push({
              field: 'internalLinks',
              raw: rawInternal,
              rendered: renderedInternal,
              blocking: true,
            });
          }
          const rawLinks = raw.linkCount;
          const renderedLinks = info.rendered.linkCount;
          if (rawLinks !== renderedLinks) {
            differences.push({
              field: 'linkCount',
              raw: rawLinks,
              rendered: renderedLinks,
              blocking: false,
              note: 'informational only — a small link-count change is not a finding',
            });
          }
        }
        const blockingDifferences = differences.filter((d) => d.blocking);
        for (const diff of blockingDifferences) {
          const key = JSON.stringify([diff.field, diff.raw, diff.rendered]);
          if (!contentDiffKeys.has(key)) {
            contentDiffKeys.add(key);
            pageResult.contentDifferences.push({
              field: diff.field,
              raw: diff.raw,
              rendered: diff.rendered,
              ...(diff.similarity !== undefined ? { similarity: diff.similarity } : {}),
            });
          }
        }
        const viewportResult = {
          width,
          overflowPx: info.overflowPx,
          overflowCause: info.cause,
          smallTargets: info.smallTargets,
          consoleErrors: [...collected.consoleErrors],
          infoOnlyConsoleErrors: [...collected.infoOnlyConsoleErrors],
          pageErrors: [...collected.pageErrors],
          failedRequests: [...collected.failedRequests],
          httpErrors: [...collected.httpErrors],
          rendered: info.rendered,
          differences,
          screenshot,
        };
        const blockingFailedRequests =
          collected.failedRequests.filter((f) => f.firstParty && !f.aborted).length +
          collected.httpErrors.filter((f) => f.firstParty).length;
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
          blockingFailedRequests > 0 ||
          blockingDifferences.length > 0 ||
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
