#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXIT } from './lib/constants.mjs';
import { UsageError, parseArgs, wantsHelp } from './lib/args.mjs';
import { assertSafeOutputDir } from './lib/safety.mjs';
import { stableStringify } from './lib/json.mjs';
import { patternForPathname } from './soft404.mjs';
import { normalizedDomainHost } from './lib/site.mjs';

const HERE = new URL('.', import.meta.url);
const RULES_PATH = new URL('../references/rules.json', HERE);

const HELP = `analyze.mjs — apply rules from references/rules.json to saved evidence (no network requests)

Usage:
  node scripts/analyze.mjs <evidence-folder> --audit <NN> --out <folder> [--decisions <file>]
                            [--allow-public-out]

Options:
  --audit <NN>          Audit number (e.g. 07, 08, 12, 13)
  --out <folder>        Folder to write candidates-<NN>.json
  --decisions <file>    Optional decisions JSON: {decisions:[{fingerprint, action:'reject'|'change-severity', severity?, reason}]}
                        Every decision MUST include a non-empty reason. Rejected candidates are kept in
                        rejectedCandidates with the reason — never silently dropped.
  --allow-public-out    Allow --out inside public_html/www/htdocs/public (owner agreement only)
  --help                Show this help

Behaviour:
  - Reads saved evidence files only (crawl.json, soft404.json, browser.json); makes NO network requests
  - Each rule ends as pass, fail, not applicable or not tested; missing evidence is "not tested", never "pass"
  - Candidates include ruleId, fingerprint, checkedUrls, failingUrls, evidenceFile, evidenceField,
    defaultSeverity, severity and confidence
  - Same failures on one URL template become ONE candidate (grouped by template pattern)
  - Follows the Root-cause ownership table (alt text 04, broken links/orphans 12, render-blocking 15, layout shift 14)
  - Deterministic: same evidence and decisions produce byte-identical output

Exit codes: 0 = no candidates, 1 = candidates written, 2 = could not run
`;

function loadRules() {
  const doc = JSON.parse(readFileSync(RULES_PATH, 'utf8'));
  if (!doc || !Array.isArray(doc.rules)) throw new Error('references/rules.json has no rules[] array');
  return doc.rules;
}

function templateForUrl(url) {
  try {
    const u = new URL(url);
    return patternForPathname(u.pathname) || u.pathname || '/';
  } catch {
    return String(url);
  }
}

function uniqueSorted(list) {
  return [...new Set(list.filter(Boolean))].sort();
}

function groupFailing(failingUrls) {
  const groups = new Map();
  for (const url of uniqueSorted(failingUrls)) {
    const template = templateForUrl(url);
    if (!groups.has(template)) groups.set(template, []);
    groups.get(template).push(url);
  }
  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([template, urls]) => ({ template, urls: urls.sort() }));
}

function makeCandidates(rule, { failingUrls, checkedUrls, evidenceFile, evidenceField, extra = {} }) {
  return groupFailing(failingUrls).map((group) => ({
    ruleId: rule.id,
    fingerprint: `${rule.id}::${group.template}`,
    title: rule.title,
    defaultSeverity: rule.defaultSeverity,
    severity: rule.defaultSeverity,
    confidence: 'Confirmed',
    checkedUrls: uniqueSorted(checkedUrls),
    failingUrls: group.urls,
    evidenceFile,
    evidenceField,
    ...extra,
  }));
}

function htmlPages(crawl) {
  return (crawl.pages || []).filter((p) => p && p.html && typeof p.html === 'object');
}

function normalizeDuplicateText(value) {
  return String(value).trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeUrlForCompare(raw, base) {
  try {
    const u = new URL(raw, base);
    u.hash = '';
    let s = u.href;
    if (u.pathname !== '/' && s.endsWith('/')) s = s.slice(0, -1);
    return s.toLowerCase();
  } catch {
    return String(raw || '').trim().toLowerCase();
  }
}

function hasNoindex(value) {
  return typeof value === 'string' && /\bnoindex\b/i.test(value);
}

function isDuplicateEligiblePage(p) {
  if (!p || !p.html || typeof p.html !== 'object') return false;
  if (p.status !== 200 || p.error) return false;
  if (p.redirectLoop || p.redirectOffsite) return false;
  if (Array.isArray(p.redirectChain) && p.redirectChain.length > 0) return false;
  if (hasNoindex(p.html.metaRobots) || hasNoindex(p.xRobotsTag)) return false;
  const canonical = p.html.canonical;
  if (canonical) {
    const pageNorm = normalizeUrlForCompare(p.url);
    const canonNorm = normalizeUrlForCompare(canonical, p.url);
    if (pageNorm !== canonNorm) return false;
  }
  return true;
}

function isSeedOnlyCrawl(crawl) {
  return !!(crawl && crawl.settings && crawl.settings.seedOnly === true);
}

function seedOnlyReason(what) {
  return `seed-only crawl (--urls) does not follow links; ${what} require a link-following crawl`;
}

function soft404DestinationKind(finalUrl, reason) {
  if (reason === 'returns-200') return 'returns-200';
  if (reason === 'redirects-to-homepage') return 'homepage';
  if (!finalUrl) return 'unknown-destination';
  try {
    const pathname = new URL(finalUrl).pathname || '/';
    return patternForPathname(pathname) || pathname;
  } catch {
    return 'unknown-destination';
  }
}

function failOrPass(rule, checkedUrls, failingUrls, evidenceFile, evidenceField, extra) {
  if (checkedUrls.length === 0) {
    return { status: 'not applicable', reason: 'no relevant pages/URLs in evidence', checkedUrls: [] };
  }
  if (failingUrls.length === 0) {
    return { status: 'pass', checkedUrls: uniqueSorted(checkedUrls) };
  }
  return {
    status: 'fail',
    checkedUrls: uniqueSorted(checkedUrls),
    failingUrls: uniqueSorted(failingUrls),
    candidates: makeCandidates(rule, { failingUrls, checkedUrls, evidenceFile, evidenceField, extra }),
  };
}

function evaluateRule(rule, loadEvidence) {
  if (rule.type === 'manual') {
    return { status: 'not tested', reason: 'manual check required (no scripted evidence)' };
  }
  const needed = rule.evidenceNeeded || [];
  const evidence = {};
  for (const file of needed) {
    const loaded = loadEvidence(file);
    if (loaded.status === 'missing') {
      return { status: 'not tested', reason: `missing evidence: ${file}` };
    }
    if (loaded.status === 'invalid') {
      return { status: 'not tested', reason: `invalid evidence: ${file}` };
    }
    evidence[file] = loaded.data;
  }

  switch (rule.id) {
    case 'R07-SOFT404': {
      const data = evidence['soft404.json'];
      if (!Array.isArray(data.findings) || !Array.isArray(data.patterns)) {
        return { status: 'not tested', reason: 'soft404.json has no findings[]/patterns[] array' };
      }
      if (data.patterns.length === 0) {
        return { status: 'not applicable', reason: 'no URL patterns were probed' };
      }
      const checkedUrls = uniqueSorted(
        data.patterns.flatMap((p) => (p.probes || []).filter((pr) => pr.status !== null && pr.status !== undefined).map((pr) => pr.url))
      );
      if (data.findings.length === 0) return { status: 'pass', checkedUrls };
      const findingsWithBehavior = data.findings.map((f) => {
        const probes = f.probes || [];
        const reasons = uniqueSorted(probes.map((p) => p.reason).filter(Boolean));
        const reason = reasons.length ? reasons.join('+') : f.reason || 'unknown';
        const firstStatuses = uniqueSorted(
          probes.filter((p) => p.firstStatus !== null && p.firstStatus !== undefined).map((p) => String(p.firstStatus))
        );
        const firstStatusKey = firstStatuses.length ? firstStatuses.join('+') : 'none';
        const firstStatus = firstStatuses.length === 1 ? Number(firstStatuses[0]) : firstStatuses[0] || null;
        const destinationKinds = uniqueSorted(
          probes.map((p) => soft404DestinationKind(p.finalUrl || f.finalUrl, p.reason || reason)).filter(Boolean)
        );
        const destinationKind = destinationKinds.length ? destinationKinds.join('+') : 'unknown-destination';
        return { f, probes, reason, firstStatusKey, firstStatus, destinationKind };
      });
      const groups = new Map();
      for (const item of findingsWithBehavior) {
        const key = `${item.reason}:${item.firstStatusKey}:${item.destinationKind}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      }
      const candidates = [...groups.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([groupKey, items]) => {
          const patterns = uniqueSorted(items.map((item) => item.f.urlPattern || 'unknown-pattern'));
          const failingUrls = uniqueSorted(
            items.flatMap((item) => item.probes.map((p) => p.url).filter(Boolean))
          );
          const single = items.length === 1 ? items[0] : null;
          const patternList = patterns.join(', ');
          const fingerprint =
            data.findings.length === 1 && single
              ? single.f.fingerprint || `${rule.id}::${single.f.urlPattern || 'unknown-pattern'}`
              : `${rule.id}::group:${groupKey}`;
          const note = items.find((item) => item.f.label)?.f.label || 'likely soft 404';
          return {
            ruleId: rule.id,
            fingerprint,
            title: rule.title,
            defaultSeverity: rule.defaultSeverity,
            severity: rule.defaultSeverity,
            confidence: 'Confirmed',
            checkedUrls,
            failingUrls,
            patterns,
            urlPattern: patternList,
            reasons: uniqueSorted(items.flatMap((item) => item.probes.map((p) => p.reason))),
            firstStatus: items[0].firstStatus,
            destinationKind: items[0].destinationKind,
            note,
            evidenceFile: 'soft404.json',
            evidenceField: patterns.length === 1 ? `findings[urlPattern=${patterns[0]}]` : `findings[urlPattern in (${patternList})]`,
          };
        });
      return { status: 'fail', checkedUrls, failingUrls: uniqueSorted(candidates.flatMap((c) => c.failingUrls)), candidates };
    }
    case 'R07-REDIRECT-CHAIN':
    case 'R07-REDIRECT-LOOP':
    case 'R07-REDIRECT-OFFSITE':
    case 'R07-STATUS-4XX':
    case 'R07-STATUS-5XX': {
      const crawl = evidence['crawl.json'];
      if (!Array.isArray(crawl.pages)) return { status: 'not tested', reason: 'crawl.json has no pages[] array' };
      const pages = crawl.pages;
      if (pages.length === 0) return { status: 'not applicable', reason: 'no pages crawled' };
      const checkedUrls = pages.map((p) => p.url);
      let failingUrls = [];
      let field = '';
      if (rule.id === 'R07-REDIRECT-CHAIN') {
        failingUrls = pages.filter((p) => Array.isArray(p.redirectChain) && p.redirectChain.length > 1).map((p) => p.url);
        field = 'pages[].redirectChain';
      } else if (rule.id === 'R07-REDIRECT-LOOP') {
        failingUrls = pages.filter((p) => p.redirectLoop === true).map((p) => p.url);
        field = 'pages[].redirectLoop';
      } else if (rule.id === 'R07-REDIRECT-OFFSITE') {
        failingUrls = pages.filter((p) => p.redirectOffsite !== null && p.redirectOffsite !== undefined).map((p) => p.url);
        field = 'pages[].redirectOffsite';
      } else if (rule.id === 'R07-STATUS-4XX') {
        failingUrls = pages.filter((p) => typeof p.status === 'number' && p.status >= 400 && p.status <= 499).map((p) => p.url);
        field = 'pages[].status';
      } else {
        failingUrls = pages.filter((p) => p.error || (typeof p.status === 'number' && p.status >= 500)).map((p) => p.url);
        field = 'pages[].status / pages[].error';
      }
      return failOrPass(rule, checkedUrls, failingUrls, 'crawl.json', field);
    }
    case 'R07-ROBOTS-BLOCKS-SELF': {
      const crawl = evidence['crawl.json'];
      if (!crawl.robots || !Array.isArray(crawl.robots.blockedOwnSiteUrls)) {
        return { status: 'not tested', reason: 'crawl.json has no robots.blockedOwnSiteUrls[] array' };
      }
      if (isSeedOnlyCrawl(crawl)) {
        return { status: 'not tested', reason: seedOnlyReason('robots.txt blocks on public pages') };
      }
      const blocked = crawl.robots.blockedOwnSiteUrls;
      const checkedUrls = crawl.robots.url ? [crawl.robots.url] : [];
      if (blocked.length === 0) return { status: 'pass', checkedUrls };
      return {
        status: 'fail',
        checkedUrls,
        failingUrls: uniqueSorted(blocked),
        candidates: makeCandidates(rule, {
          failingUrls: blocked,
          checkedUrls,
          evidenceFile: 'crawl.json',
          evidenceField: 'robots.blockedOwnSiteUrls',
        }),
      };
    }
    case 'R07-SITEMAP-ERROR': {
      const crawl = evidence['crawl.json'];
      if (!crawl.sitemaps || !Array.isArray(crawl.sitemaps.errors)) {
        return { status: 'not tested', reason: 'crawl.json has no sitemaps.errors[] array' };
      }
      const checkedUrls = uniqueSorted((crawl.sitemaps.fetched || []).map((f) => f.url));
      const failingUrls = uniqueSorted(crawl.sitemaps.errors.map((e) => e.url));
      if (failingUrls.length === 0) return { status: checkedUrls.length ? 'pass' : 'not applicable', checkedUrls };
      return {
        status: 'fail',
        checkedUrls,
        failingUrls,
        candidates: makeCandidates(rule, {
          failingUrls,
          checkedUrls,
          evidenceFile: 'crawl.json',
          evidenceField: 'sitemaps.errors',
        }),
      };
    }
    case 'R08-TITLE-MISSING':
    case 'R08-DESCRIPTION-MISSING': {
      const crawl = evidence['crawl.json'];
      if (!Array.isArray(crawl.pages)) return { status: 'not tested', reason: 'crawl.json has no pages[] array' };
      const pages = htmlPages(crawl);
      if (pages.length === 0) return { status: 'not applicable', reason: 'no HTML pages in crawl.json' };
      const checkedUrls = pages.map((p) => p.url);
      const failingUrls =
        rule.id === 'R08-TITLE-MISSING'
          ? pages.filter((p) => !p.html.title || !String(p.html.title).trim()).map((p) => p.url)
          : pages.filter((p) => !p.html.description || !String(p.html.description).trim()).map((p) => p.url);
      const field = rule.id === 'R08-TITLE-MISSING' ? 'pages[].html.title' : 'pages[].html.description';
      return failOrPass(rule, checkedUrls, failingUrls, 'crawl.json', field);
    }
    case 'R08-TITLE-DUPLICATE':
    case 'R08-DESCRIPTION-DUPLICATE': {
      const crawl = evidence['crawl.json'];
      if (!Array.isArray(crawl.pages)) return { status: 'not tested', reason: 'crawl.json has no pages[] array' };
      const pages = htmlPages(crawl);
      if (pages.length === 0) return { status: 'not applicable', reason: 'no HTML pages in crawl.json' };
      const eligible = pages.filter(isDuplicateEligiblePage);
      if (eligible.length === 0) {
        return { status: 'not applicable', reason: 'no indexable HTML pages (excluded non-200, noindex, redirected or canonicalized-elsewhere pages)' };
      }
      const key = rule.id === 'R08-TITLE-DUPLICATE' ? 'title' : 'description';
      const checkedUrls = uniqueSorted(eligible.map((p) => p.url));
      const map = new Map();
      for (const p of eligible) {
        const raw = p.html[key];
        if (!raw || !String(raw).trim()) continue;
        const norm = normalizeDuplicateText(raw);
        if (!map.has(norm)) map.set(norm, { urls: [], values: new Set() });
        const entry = map.get(norm);
        entry.urls.push(p.url);
        entry.values.add(String(raw).trim().replace(/\s+/g, ' '));
      }
      const duplicates = [...map.entries()]
        .filter(([, entry]) => entry.urls.length > 1)
        .sort((a, b) => a[0].localeCompare(b[0]));
      const field = key === 'title' ? 'pages[].html.title' : 'pages[].html.description';
      if (duplicates.length === 0) return { status: 'pass', checkedUrls };
      const failingUrls = uniqueSorted(duplicates.flatMap(([, entry]) => entry.urls));
      const candidates = duplicates.map(([norm, entry]) => ({
        ruleId: rule.id,
        fingerprint: `${rule.id}::dup:${norm}`,
        title: rule.title,
        defaultSeverity: rule.defaultSeverity,
        severity: rule.defaultSeverity,
        confidence: 'Confirmed',
        checkedUrls,
        failingUrls: uniqueSorted(entry.urls),
        duplicateCount: uniqueSorted(entry.urls).length,
        duplicateValues: [...entry.values].sort(),
        evidenceFile: 'crawl.json',
        evidenceField: field,
      }));
      return { status: 'fail', checkedUrls, failingUrls, candidates };
    }
    case 'R08-CANONICAL-CROSS-HOST': {
      const crawl = evidence['crawl.json'];
      if (!Array.isArray(crawl.pages)) return { status: 'not tested', reason: 'crawl.json has no pages[] array' };
      const pages = htmlPages(crawl).filter((p) => p.html.canonical);
      if (pages.length === 0) return { status: 'not applicable', reason: 'no HTML page has a canonical link' };
      const checkedUrls = pages.map((p) => p.url);
      const failingUrls = [];
      for (const p of pages) {
        try {
          const pageHost = normalizedDomainHost(new URL(p.url).hostname);
          const canonHost = normalizedDomainHost(new URL(p.html.canonical).hostname);
          if (pageHost !== canonHost) failingUrls.push(p.url);
        } catch {
          /* unparsable canonical is not counted here */
        }
      }
      return failOrPass(rule, checkedUrls, failingUrls, 'crawl.json', 'pages[].html.canonical');
    }
    case 'R08-SOCIAL-META': {
      const crawl = evidence['crawl.json'];
      if (!Array.isArray(crawl.pages)) return { status: 'not tested', reason: 'crawl.json has no pages[] array' };
      const pages = htmlPages(crawl);
      if (pages.length === 0) return { status: 'not applicable', reason: 'no HTML pages in crawl.json' };
      const required = ['og:title', 'og:description', 'og:image'];
      const missingByUrl = {};
      const checkedUrls = pages.map((p) => p.url);
      for (const p of pages) {
        const og = p.html.openGraph && typeof p.html.openGraph === 'object' ? p.html.openGraph : {};
        const missing = required.filter((key) => !String(og[key] ?? '').trim());
        if (missing.length) missingByUrl[p.url] = missing;
      }
      const failingUrls = Object.keys(missingByUrl).sort();
      const result = failOrPass(rule, checkedUrls, failingUrls, 'crawl.json', 'pages[].html.openGraph');
      if (result.status === 'fail') {
        for (const candidate of result.candidates) {
          candidate.missingTagsByUrl = Object.fromEntries(
            candidate.failingUrls.filter((url) => missingByUrl[url]).map((url) => [url, missingByUrl[url]])
          );
        }
      }
      return result;
    }
    case 'R08-RENDERED-DIFF': {
      const browser = evidence['browser.json'];
      if (!browser || !Array.isArray(browser.pages)) {
        return { status: 'not tested', reason: 'browser.json has no pages[] array' };
      }
      if (browser.pages.length === 0) return { status: 'not applicable', reason: 'no pages in browser.json' };
      const checkedUrls = browser.pages.map((p) => p.url);
      const failingUrls = browser.pages
        .filter((p) => Array.isArray(p.contentDifferences) && p.contentDifferences.length > 0)
        .map((p) => p.url);
      return failOrPass(rule, checkedUrls, failingUrls, 'browser.json', 'pages[].contentDifferences');
    }
    case 'R12-BROKEN-INTERNAL':
    case 'R12-INTERNAL-REDIRECT': {
      const crawl = evidence['crawl.json'];
      if (!Array.isArray(crawl.pages)) return { status: 'not tested', reason: 'crawl.json has no pages[] array' };
      if (isSeedOnlyCrawl(crawl)) {
        return { status: 'not tested', reason: seedOnlyReason('internal link targets') };
      }
      const byUrl = new Map(crawl.pages.map((p) => [p.url, p]));
      const targets = new Set();
      for (const p of htmlPages(crawl)) {
        for (const link of p.html.internalLinks || []) {
          if (byUrl.has(link)) targets.add(link);
        }
      }
      const checkedUrls = [...targets].sort();
      if (checkedUrls.length === 0) return { status: 'not applicable', reason: 'no internal link targets found in crawl.json' };
      const failingUrls = checkedUrls.filter((url) => {
        const t = byUrl.get(url);
        if (rule.id === 'R12-BROKEN-INTERNAL') {
          return !!t.error || t.redirectLoop === true || (typeof t.status === 'number' && t.status >= 400);
        }
        return Array.isArray(t.redirectChain) && t.redirectChain.length > 0;
      });
      const field =
        rule.id === 'R12-BROKEN-INTERNAL'
          ? 'pages[].html.internalLinks + pages[].status'
          : 'pages[].html.internalLinks + pages[].redirectChain';
      return failOrPass(rule, checkedUrls, failingUrls, 'crawl.json', field);
    }
    case 'R12-ORPHAN-SITEMAP': {
      const crawl = evidence['crawl.json'];
      if (!crawl.orphanComparison || !Array.isArray(crawl.orphanComparison.urls)) {
        return { status: 'not tested', reason: 'crawl.json has no orphanComparison.urls[] array' };
      }
      if (isSeedOnlyCrawl(crawl)) {
        return { status: 'not tested', reason: seedOnlyReason('orphan pages and click depth') };
      }
      const mode = crawl.orphanComparison.mode || 'definite';
      const checkedUrls = uniqueSorted((crawl.sitemaps && crawl.sitemaps.urls) || []);
      const failingUrls = crawl.orphanComparison.urls;
      if (failingUrls.length === 0) return { status: 'pass', checkedUrls };
      const candidates = makeCandidates(rule, {
        failingUrls,
        checkedUrls: checkedUrls.length ? checkedUrls : failingUrls,
        evidenceFile: 'crawl.json',
        evidenceField: 'orphanComparison.urls',
        extra: {
          orphanMode: mode,
          ...(mode === 'possible'
            ? { note: 'possible orphans — crawl hit its page limit or stopped early; verify manually before reporting' }
            : {}),
        },
      });
      return { status: 'fail', checkedUrls: checkedUrls.length ? checkedUrls : uniqueSorted(failingUrls), failingUrls: uniqueSorted(failingUrls), candidates };
    }
    case 'R13-JSONLD-PARSE': {
      const crawl = evidence['crawl.json'];
      if (!Array.isArray(crawl.pages)) return { status: 'not tested', reason: 'crawl.json has no pages[] array' };
      const pages = htmlPages(crawl);
      if (pages.length === 0) return { status: 'not applicable', reason: 'no HTML pages in crawl.json' };
      const checkedUrls = pages.map((p) => p.url);
      const failingUrls = pages.filter((p) => Array.isArray(p.html.jsonLdErrors) && p.html.jsonLdErrors.length > 0).map((p) => p.url);
      return failOrPass(rule, checkedUrls, failingUrls, 'crawl.json', 'pages[].html.jsonLdErrors');
    }
    default:
      return { status: 'not tested', reason: `no evaluator for rule ${rule.id}` };
  }
}

function applyDecisions(candidates, decisionsFile) {
  if (!decisionsFile) return { candidates, rejectedCandidates: [] };
  const raw = JSON.parse(readFileSync(decisionsFile, 'utf8'));
  const list = Array.isArray(raw) ? raw : Array.isArray(raw.decisions) ? raw.decisions : null;
  if (!list) throw new UsageError('decisions file must be an array or {decisions:[...]}');
  const known = new Map(candidates.map((c) => [c.fingerprint, c]));
  const rejected = new Map();
  const changed = new Map();
  for (const d of list) {
    if (!d || typeof d.fingerprint !== 'string') throw new UsageError('decision missing fingerprint');
    if (!known.has(d.fingerprint)) throw new UsageError(`decision references unknown candidate fingerprint: ${d.fingerprint}`);
    const reason = typeof d.reason === 'string' ? d.reason.trim() : '';
    if (!reason) throw new UsageError(`decision for ${d.fingerprint} must include a non-empty reason`);
    if (d.action === 'reject') {
      rejected.set(d.fingerprint, reason);
    } else if (d.action === 'change-severity') {
      if (!/^P[0-3]$/.test(d.severity || '')) throw new UsageError(`decision for ${d.fingerprint} has invalid severity`);
      changed.set(d.fingerprint, { severity: d.severity, reason });
    } else {
      throw new UsageError(`decision for ${d.fingerprint} has invalid action (use reject or change-severity)`);
    }
  }
  const active = [];
  const rejectedCandidates = [];
  for (const candidate of candidates) {
    if (rejected.has(candidate.fingerprint)) {
      rejectedCandidates.push({
        ...candidate,
        decision: 'rejected',
        rejectionReason: rejected.get(candidate.fingerprint),
      });
    } else if (changed.has(candidate.fingerprint)) {
      const ch = changed.get(candidate.fingerprint);
      active.push({
        ...candidate,
        severity: ch.severity,
        severityChangeReason: ch.reason,
      });
    } else {
      active.push(candidate);
    }
  }
  return { candidates: active, rejectedCandidates };
}

function parseAnalyzeArgs(argv) {
  const { positional, options } = parseArgs(argv, {
    value: ['--audit', '--out', '--decisions'],
    flags: ['--allow-public-out'],
  });
  if (positional.length !== 1) throw new UsageError('Expected exactly one evidence folder');
  const audit = options['--audit'];
  if (!audit || !/^\d{2}$/.test(audit)) throw new UsageError('--audit <NN> is required (two digits, e.g. 07)');
  const out = options['--out'];
  if (!out) throw new UsageError('--out <folder> is required');
  return {
    evidenceDir: resolve(positional[0]),
    audit,
    outDir: out,
    decisionsFile: options['--decisions'] ? resolve(options['--decisions']) : null,
    allowPublicOut: !!options['--allow-public-out'],
  };
}

async function main() {
  const argv = process.argv.slice(2);
  if (wantsHelp(argv)) {
    process.stdout.write(HELP);
    return EXIT.OK;
  }
  let args;
  try {
    args = parseAnalyzeArgs(argv);
  } catch (err) {
    process.stderr.write(`analyze: ${err.message}\nRun with --help for usage.\n`);
    return EXIT.ERROR;
  }
  if (!existsSync(args.evidenceDir)) {
    process.stderr.write(`analyze: evidence folder not found: ${args.evidenceDir}\n`);
    return EXIT.ERROR;
  }
  try {
    assertSafeOutputDir(args.outDir, args.allowPublicOut);
  } catch (err) {
    process.stderr.write(`analyze: ${err.message}\n`);
    return EXIT.ERROR;
  }
  if (args.decisionsFile && !existsSync(args.decisionsFile)) {
    process.stderr.write(`analyze: decisions file not found: ${args.decisionsFile}\n`);
    return EXIT.ERROR;
  }

  let rules;
  try {
    rules = loadRules();
  } catch (err) {
    process.stderr.write(`analyze: could not read references/rules.json: ${err.message}\n`);
    return EXIT.ERROR;
  }
  const auditRules = rules.filter((r) => r.audit === args.audit).sort((a, b) => a.id.localeCompare(b.id));
  if (auditRules.length === 0) {
    process.stderr.write(`analyze: no rules defined for audit ${args.audit}\n`);
    return EXIT.ERROR;
  }

  const cache = new Map();
  const loadEvidence = (file) => {
    if (cache.has(file)) return cache.get(file);
    const path = join(args.evidenceDir, file);
    let result;
    if (!existsSync(path)) {
      result = { status: 'missing' };
    } else {
      try {
        result = { status: 'ok', data: JSON.parse(readFileSync(path, 'utf8')) };
      } catch {
        result = { status: 'invalid' };
      }
    }
    cache.set(file, result);
    return result;
  };

  const ruleResults = [];
  let allCandidates = [];
  for (const rule of auditRules) {
    const result = evaluateRule(rule, loadEvidence);
    const entry = {
      ruleId: rule.id,
      audit: rule.audit,
      title: rule.title,
      type: rule.type,
      defaultSeverity: rule.defaultSeverity,
      status: result.status,
      reason: result.reason || null,
    };
    if (result.candidates) {
      entry.candidateFingerprints = result.candidates.map((c) => c.fingerprint).sort();
      allCandidates.push(...result.candidates);
    }
    ruleResults.push(entry);
  }
  allCandidates.sort((a, b) => a.fingerprint.localeCompare(b.fingerprint) || a.ruleId.localeCompare(b.ruleId));

  let decided;
  try {
    decided = applyDecisions(allCandidates, args.decisionsFile);
  } catch (err) {
    process.stderr.write(`analyze: ${err.message}\n`);
    return EXIT.ERROR;
  }

  const counts = { pass: 0, fail: 0, 'not applicable': 0, 'not tested': 0 };
  for (const r of ruleResults) counts[r.status] = (counts[r.status] || 0) + 1;

  const output = {
    schema: 'audit-candidates/1',
    audit: args.audit,
    evidenceReadOnly: true,
    rules: ruleResults,
    candidates: decided.candidates,
    rejectedCandidates: decided.rejectedCandidates,
    summary: {
      rulesTotal: ruleResults.length,
      pass: counts.pass,
      fail: counts.fail,
      notApplicable: counts['not applicable'],
      notTested: counts['not tested'],
      candidates: decided.candidates.length,
      rejectedCandidates: decided.rejectedCandidates.length,
      totalCandidatesBeforeDecisions: allCandidates.length,
    },
  };

  try {
    const { writeEvidence } = await import('./lib/json.mjs');
    const outPath = writeEvidence(args.outDir, `candidates-${args.audit}.json`, output, {
      allowPublicOut: args.allowPublicOut,
    });
    process.stdout.write(
      `analyze: audit ${args.audit} — ${ruleResults.length} rule(s): pass=${counts.pass} fail=${counts.fail} not applicable=${counts['not applicable']} not tested=${counts['not tested']}; candidates=${decided.candidates.length} rejected=${decided.rejectedCandidates.length} -> ${outPath}\n`
    );
  } catch (err) {
    process.stderr.write(`analyze: could not write output: ${err.message}\n`);
    return EXIT.ERROR;
  }
  return allCandidates.length > 0 || decided.rejectedCandidates.length > 0 ? EXIT.PROBLEMS : EXIT.OK;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
