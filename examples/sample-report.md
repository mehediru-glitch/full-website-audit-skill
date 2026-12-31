# Audit 07 — Technical SEO (Illustrative Sample)

> **Status:** Partial — see Tests not performed
> **Audited:** 2026-01-15 · **Target:** `./site` · https://example.com
> **Auditor:** Example audit run (illustrative sample)

> **Illustrative example.** All findings below are fictional and refer to a placeholder site (`https://example.com`) to demonstrate the report format. Real audits must cite actual evidence.

## Executive summary

This sample covers 42 defined public URLs on https://example.com plus the local source at `./site`. Core pages are crawlable; soft-404 handling is the main risk, followed by a redirect chain and a missing canonical. Verdict: 0 critical, 2 high, 1 medium, 1 low finding.

| Severity | Count |
|----------|-------|
| P0 Critical | 0 |
| P1 High | 2 |
| P2 Medium | 1 |
| P3 Low | 1 |

**Top actions:**
1. Return 404 for unknown product slugs (A07-001).
2. Collapse the `/services` redirect chain to a single hop (A07-002).
3. Add a parameter-free canonical to `/pricing` (A07-003).

**Findings index**

| ID | Severity | Title | Affected URL / file | Fix effort |
|----|----------|-------|---------------------|------------|
| A07-001 | P1 | Product pages return 200 for missing slugs | `includes/router.php:142` | Low |
| A07-002 | P1 | Redirect chain on /services | `.htaccess:28`, `routes.php:61` | Low |
| A07-003 | P2 | Missing canonical on /pricing | `templates/pricing.php:12` | Low |
| A07-004 | P3 | robots.txt references legacy sitemap | `public/robots.txt:4` | Low |

## Scope & coverage

- **Pages / URLs inspected:** checked 42 of 42 URLs (sitemap + internal links, `robots.txt`, `sitemap.xml`; includes 3 unknown product slugs).
- **Templates / files inspected:** 6 templates, including `includes/router.php`, `templates/pricing.php`, `.htaccess`, `routes.php`, `public/robots.txt`, `sitemap.xml`.
- **Access used:** HTTP requests only (no Search Console or analytics access).
- **Known gaps:** 3 URLs behind login (not public); JavaScript-rendered content on `/app/*` not rendered.

## Complete findings

**P0 — Critical**

None.

**P1 — High**

### A07-001 — Product pages return 200 for missing slugs

- **Audit category:** 07 — Technical SEO
- **Rule ID:** R07-SOFT404
- **Affected page / URL:** https://example.com/product/unknown-slug — confirmed on 3 of 3 sampled unknown product slugs (all within the 42 checked URLs)
- **File path / line:** `includes/router.php:142`
- **Severity:** P1 — High
- **Confidence:** Confirmed
- **Status:** Verified
- **Problem:** Unknown product slugs render the product template with HTTP 200 instead of 404.
- **Evidence:** `curl -I https://example.com/product/unknown-slug` → `HTTP/2 200`; template renders an empty product shell.
- **Impact:** Soft-404 pages may be indexed and dilute crawl budget; users reach empty pages.
- **Recommended fix:** Return HTTP 404 when the product lookup fails and do not render the product template.
- **Verification method:** Re-request the same slugs and confirm 404; confirm they stay out of Search Console's indexed pages.

### A07-002 — Redirect chain on /services

- **Audit category:** 07 — Technical SEO
- **Rule ID:** R07-REDIRECT-CHAIN
- **Affected page / URL:** https://example.com/services
- **File path / line:** `.htaccess:28`, `routes.php:61`
- **Severity:** P1 — High
- **Confidence:** Confirmed
- **Status:** Blocked
- **Problem:** `/services` redirects twice before reaching the final URL.
- **Evidence:** `HTTP/2 301` → `/services/` → `HTTP/2 301` → `/our-services`.
- **Impact:** Extra round trips for users and crawlers; signals migrate poorly.
- **Recommended fix:** Point the first redirect directly at `/our-services` and update internal links.
- **Verification method:** Request `/services` and confirm a single 301 to `/our-services`.

**P2 — Medium**

### A07-003 — Missing canonical on /pricing

- **Audit category:** 07 — Technical SEO
- **Rule ID:** R07-MANUAL-CANONICAL-MISSING
- **Affected page / URL:** https://example.com/pricing?ref=nav (the template serves `/pricing` and its query-parameter variants)
- **File path / line:** `templates/pricing.php:12`
- **Severity:** P2 — Medium
- **Confidence:** Confirmed
- **Status:** Verified
- **Problem:** No canonical tag is emitted, so search engines must choose a canonical URL themselves; query-parameter variants such as `/pricing?ref=nav` can compete with `/pricing`.
- **Evidence:** Rendered HTML for `/pricing` and `/pricing?ref=nav` has no `<link rel="canonical">` tag.
- **Impact:** Duplicate URL variants rely on the search engine's own canonical choice; links and signals can split between variants.
- **Recommended fix:** Emit `<link rel="canonical" href="https://example.com/pricing">` from the pricing template.
- **Verification method:** Confirm the canonical tag is present and points to the parameter-free URL on `/pricing` and on parameter variants.

**P3 — Low**

### A07-004 — robots.txt references legacy sitemap

- **Audit category:** 07 — Technical SEO
- **Rule ID:** R07-MANUAL-ROBOTS-LEGACY-SITEMAP
- **Affected page / URL:** https://example.com/robots.txt
- **File path / line:** `public/robots.txt:4`
- **Severity:** P3 — Low
- **Confidence:** Confirmed
- **Status:** Open
- **Problem:** The `Sitemap:` line points to `/sitemap-old.xml`, which returns 404.
- **Evidence:** `curl https://example.com/robots.txt` shows the old path; `HEAD /sitemap-old.xml` → 404.
- **Impact:** Minor crawler confusion; the current sitemap is still discoverable via Search Console.
- **Recommended fix:** Update the directive to `Sitemap: https://example.com/sitemap.xml`.
- **Verification method:** Re-fetch `robots.txt` and confirm the referenced sitemap URL returns 200.

## Tests performed

- Crawled sitemap + internal links (42 URLs), checked status codes and canonical tags.
- Fetched `robots.txt` and `sitemap.xml`; validated XML.
- Compared rendered HTML vs raw HTML on 6 templates.

## Tests not performed

- Search Console index coverage — no authorized access for this example.
- JavaScript-rendered content on `/app/*` — out of scope for this sample.

## Prioritized repair roadmap

| Order | Finding | Severity | Fix effort | Expected impact | Depends on |
|-------|---------|----------|------------|-----------------|------------|
| 1 | A07-001 | P1 | Low | Stops empty pages being indexed | none |
| 2 | A07-002 | P1 | Low | Cleaner crawling, faster navigation | none |
| 3 | A07-003 | P2 | Low | Removes parameter-variant duplication | none |
| 4 | A07-004 | P3 | Low | Accurate crawler guidance | none |

## Fix log

| Finding | Status | Change (file:line) | Verification evidence | Re-audit result |
|---------|--------|--------------------|-----------------------|-----------------|
| A07-001 | Verified | `includes/router.php:142` — return 404 when product lookup fails | 3 unknown slugs → `HTTP/2 404`; `php -l` pass; product tests pass | 07 re-check: 0 soft-404s |
| A07-002 | Blocked | — | — | Needs `.htaccess` access on production hosting |
| A07-003 | Verified | `templates/pricing.php:12` — emit `<link rel="canonical" href="https://example.com/pricing">` | Rendered HTML now includes canonical without query params | 07 re-check: canonical OK on all pricing variants |
