# Audit 12 — Internal Linking and Sitemap

**Report file:** `12-internal-links.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`, `references/rules.json` (`R12-*` rules)

## Applies when / Not applicable when

Applies when the target has internal links between HTML pages and/or an XML sitemap. Not applicable for single-page apps without crawlable internal links, non-HTML download sets, or unauthorized URLs. Mark **Not applicable** and state why.

## Inputs needed

- `evidence/crawl.json` from `crawl.mjs` (pages[].html.internalLinks, clickDepth, `sitemaps.urls`, `orphanComparison` with `mode` `definite` or `possible`).
- Owner authorization and crawl budget; sitemap URL(s) — discovered from robots.txt and `/sitemap.xml`.
- If the crawl stopped early or hit `--max-pages`, orphan results are **possible** orphans, not confirmed.

## Run

```
node scripts/crawl.mjs <url> --out <report folder>/evidence --max-pages 300
node scripts/analyze.mjs <report folder>/evidence --audit 12 --out <report folder>/evidence
```

Reuse `evidence/crawl.json` if audit 07 or 08 already produced it (same run date). `crawl.mjs --urls` seed-only crawls do not follow links, so link targets, click depth and orphans are **not tested**; run a normal link-following crawl (for example `--max-pages 150`) for audit 12, and orphans stay **possible** when the page limit is reached. `analyze.mjs` writes `candidates-12.json`; every candidate must become a finding or be listed in a Candidate decisions table with a reason (rejected / severity changed). Never silently drop one.

**Manual fallback without Node:** crawl internal links with the owner's HTTP tool, compare sitemap URLs against reachable pages, compute depth from the homepage, check redirects and status codes manually. State the sample size and record skipped scripts under **Tests not performed**.

## Checks

| Rule ID | Check | How to measure | Fails when | Severity | Scripted, Manual or Judgment |
|---|---|---|---|---|---|
| R12-BROKEN-INTERNAL | Internal links reach working pages | `crawl.json` pages[].html.internalLinks matched to `pages[].status` / error | target status ≥400, error set, or redirect loop | P2 | Scripted |
| R12-ORPHAN-SITEMAP | Sitemap URLs are reachable from the crawl | `crawl.json` `orphanComparison` (`mode`, `urls`) | `urls` non-empty; `possible` when the page limit was hit or crawl stopped | P3 | Scripted |
| R12-INTERNAL-REDIRECT | Internal links point at final URLs | `crawl.json` internal link targets matched to `pages[].redirectChain` | target has `redirectChain.length > 0` | P3 | Scripted |
| R12-MANUAL-ANCHOR-TEXT | Anchor text describes the target page | Read link contexts from `internalLinks`/source; screenshot when layout matters | empty, generic or duplicated anchor text | P3 | Judgment |
| R12-MANUAL-IA | Navigation, breadcrumbs and clusters help discovery | Walk main paths with screenshots; check deep-page breadcrumbs and topic grouping | important pages hard to reach or clusters incoherent | P3 | Judgment |

Candidates are grouped by URL template (e.g. one broken template → one finding listing all failing URLs, with checked URLs listed separately). When `orphanComparison.mode` is `possible`, verify before reporting as orphans.

## False positives

Targets blocked by robots.txt, unsafe-URL skip rules, or beyond the page limit are not evaluated by `R12-BROKEN-INTERNAL`; do not count unknown targets as broken. 403 may be intentional protection; 410 may be an intentional removal. A sampled crawl cannot prove orphanhood; sitemap inclusion is a weak discovery hint and does not guarantee crawling or indexing. Redirected internal links can be intentional during a migration; fix only where practical. Readable anchor text is a best practice, not a strict requirement; image links with alt text or accessible names can be fine. Google publishes no fixed click-depth target.

## Owned by another audit

- **This audit owns** broken links and orphan pages (audits 07 and others defer to `R12-*` IDs).
- Missing/poor alt text — owned by **04 Accessibility**.
- Render-blocking — **15 Website speed**; layout shift — **14 Core Web Vitals**.
- If audit 12 is not run, audit 07 reports broken-link/orphan findings and names owner 12.

## Sources

Official documentation opened and checked 2027-01-01:

- https://developers.google.com/search/docs/crawling-indexing/http-network-errors
- https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview
- https://developers.google.com/search/docs/crawling-indexing/301-redirects
- https://developers.google.com/search/docs/crawling-indexing/links-crawlable
