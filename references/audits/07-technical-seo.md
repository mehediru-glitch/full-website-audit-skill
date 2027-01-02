# Audit 07 — Technical SEO

**Report file:** `07-technical-seo.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`, `references/rules.json` (`R07-*` rules)

## Applies when / Not applicable when

Applies with at least one authorized public/staging HTTP(S) URL and a crawlable HTML/HTTP surface. Not applicable without an HTTP endpoint (offline docs, mobile-only package, unauthorized internal system) or owner authorization. Mark **Not applicable** and state why.

## Inputs needed

- Authorized URL (owner-owned or test-authorized) and the source path when templates or routing are relevant.
- Crawl budget: default 500 pages; for large sites use a smaller cap (for example `--max-pages 50` or the owner's limit).
- Robots.txt and sitemap URLs (discovered automatically; no credentials needed).
- Evidence folder (`audit-reports/evidence/`), read-only after collection.

## Run

From the skill folder, with the report folder chosen outside any public web root:

```
node scripts/crawl.mjs <url> --out <report folder>/evidence --max-pages 300
node scripts/soft404.mjs <url> --out <report folder>/evidence --max-pages 300
node scripts/analyze.mjs <report folder>/evidence --audit 07 --out <report folder>/evidence
```

`crawl.mjs` checks robots.txt first: 4xx = no restrictions; 5xx, timeout or network error exits 2 and **does not crawl**. `soft404.mjs` probes 2 missing URLs per path pattern and records **likely soft 404** reasons (`returns-200`, `redirects-to-homepage`, `redirects-to-other-page`) with first status and final URL; sibling patterns with the same first status and destination kind become one finding. `analyze.mjs` writes `candidates-07.json`; every candidate becomes a finding or a Candidate decisions row with a reason (rejected/severity changed).

**Manual fallback (Node missing):** request sampled URLs with your HTTP client; record status, redirects, headers, robots.txt and sitemap; probe two missing URLs per pattern; inspect `X-Robots-Tag`, meta robots and canonical in raw HTML. Record skipped scripts under **Tests not performed**.

## Checks

| Rule ID | Check | How to measure | Fails when | Severity | Scripted, Manual or Judgment |
|---|---|---|---|---|---|
| R07-SOFT404 | Missing URLs return 200/redirect (likely soft 404) | `soft404.mjs` probes per pattern; read `soft404.json` findings (reason, firstStatus, finalUrl) | `findings[]` non-empty | P2 | Scripted |
| R07-REDIRECT-CHAIN | Redirect chain longer than one hop | `crawl.json` pages[].redirectChain | length > 1 | P2 | Scripted |
| R07-REDIRECT-LOOP | Redirect loop or over redirect limit | `crawl.json` pages[].redirectLoop | `true` | P1 | Scripted |
| R07-REDIRECT-OFFSITE | Redirect to another host | `crawl.json` pages[].redirectOffsite | recorded non-null | P2 | Scripted |
| R07-STATUS-4XX | Crawled URL returns 4xx | `crawl.json` pages[].status | 400–499 | P2 | Scripted |
| R07-STATUS-5XX | Crawled URL returns 5xx or request fails | `crawl.json` pages[].status / error | ≥500 or error set | P1 | Scripted |
| R07-ROBOTS-BLOCKS-SELF | robots.txt blocks pages on the owner's site | `crawl.json` robots.blockedOwnSiteUrls | non-empty | P2 | Scripted |
| R07-SITEMAP-ERROR | Sitemap fetch/parse error | `crawl.json` sitemaps.errors | non-empty | P2 | Scripted |
| R07-MANUAL-HREFLANG | Language versions have indexable URLs and valid hreflang | Compare `pages[].html.hreflang` and raw HTML/scripts; list checked URLs and evidence per URL | broken annotation, or languages only behind a shared-URL client-side switcher with no indexable URL | P2 | Manual |

Also inspect raw HTML for canonical/robots/hreflang conflicts and rendered-content coverage (see audit 08 `R08-RENDERED-DIFF`).

## False positives

Catch-all routes can be intentional (redirect to a listing may be a deliberate fallback); the search engine makes the final soft-404 decision. Multi-hop redirects can be intentional http/https/www canonicalisation; offsite redirects may be planned migrations. 4xx may be intentional removal (410) or login protection; 5xx may be transient. robots.txt may target admin/cart/search paths and does not reliably keep pages out of Search. Sitemap 404 is ignored. Hreflang is unnecessary on single-language sites; Google ignores non-reciprocal tags. A sampled crawl cannot prove site-wide absence.

## Owned by another audit

- Broken links and orphan pages — owned by **12 Internal links** (`R12-*`).
- Missing/poor alt text — owned by **04 Accessibility**.
- Render-blocking resources — owned by **15 Website speed**; layout shift — owned by **14 Core Web Vitals**.
- If an owner audit is not run, check its item manually and name the owner; do not duplicate findings across audits.

## Sources

Official documentation opened and checked 2027-01-01:

- https://developers.google.com/search/docs/crawling-indexing/http-network-errors
- https://developers.google.com/search/docs/crawling-indexing/301-redirects
- https://developers.google.com/search/docs/crawling-indexing/robots/intro
- https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview
- https://developers.google.com/search/docs/specialty/international/localized-versions
