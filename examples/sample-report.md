# Audit 07 — Technical SEO (Illustrative Sample)

> **Illustrative example.** All findings below are fictional and refer to a placeholder site (`https://example.com`) to demonstrate the report format. Real audits must cite actual evidence.

## Executive summary

- **Scope:** 42 discoverable public URLs on https://example.com (sitemap + internal crawl), source at `./site`.
- **Verdict:** 1 critical, 2 high, 1 medium finding. Core pages are crawlable; soft-404 handling is the main risk.
- **Top actions:** fix soft-404 responses (A07-001), break the redirect chain on `/services` (A07-002), add missing canonical to `/pricing` (A07-004).

| Severity | Count |
|----------|-------|
| P0 Critical | 0 |
| P1 High | 2 |
| P2 Medium | 1 |
| P3 Low | 1 |

## Scope & coverage

- **Inspected:** 42 URLs (sitemap, internal links, `robots.txt`, `sitemap.xml`), 6 templates.
- **Skipped:** 3 URLs behind login (not public).

## Complete findings

### A07-001 — Product pages return 200 for missing slugs

- **Audit category:** 07 — Technical SEO
- **Affected page / URL:** https://example.com/product/unknown-slug (and all unknown slugs)
- **File path / line:** `includes/router.php:142`
- **Severity:** P1 — High
- **Confidence:** Confirmed
- **Status:** Open
- **Problem:** Unknown product slugs render the product template with HTTP 200 instead of 404.
- **Evidence:** `curl -I https://example.com/product/unknown-slug` → `HTTP/2 200`; template renders an empty product shell.
- **Impact:** Soft-404 pages may be indexed and dilute crawl budget; users reach empty pages.
- **Recommended fix:** Return HTTP 404 when the product lookup fails and do not render the product template.
- **Verification method:** Re-request the same slugs and confirm 404; confirm they stay out of Search Console's indexed pages.

### A07-002 — Redirect chain on /services

- **Audit category:** 07 — Technical SEO
- **Affected page / URL:** https://example.com/services
- **File path / line:** `.htaccess:28`, `routes.php:61`
- **Severity:** P1 — High
- **Confidence:** Confirmed
- **Status:** Open
- **Problem:** `/services` redirects twice before reaching the final URL.
- **Evidence:** `HTTP/2 301` → `/services/` → `HTTP/2 301` → `/our-services`.
- **Impact:** Extra round trips for users and crawlers; signals migrate poorly.
- **Recommended fix:** Point the first redirect directly at `/our-services` and update internal links.
- **Verification method:** Request `/services` and confirm a single 301 to `/our-services`.

### A07-004 — Missing canonical on /pricing

- **Audit category:** 07 — Technical SEO
- **Affected page / URL:** https://example.com/pricing?ref=nav
- **File path / line:** `templates/pricing.php:12`
- **Severity:** P2 — Medium
- **Confidence:** Confirmed
- **Status:** Open
- **Problem:** Canonical tag is omitted, so query-parameter variants self-canonicalize.
- **Evidence:** Rendered HTML has no `<link rel="canonical">` on the page.
- **Impact:** Duplicate URL variants can compete with the canonical page.
- **Recommended fix:** Emit `<link rel="canonical" href="https://example.com/pricing">` on the pricing template.
- **Verification method:** Confirm the canonical tag is present and ignores query parameters.

### A07-007 — robots.txt references legacy sitemap

- **Audit category:** 07 — Technical SEO
- **Affected page / URL:** https://example.com/robots.txt
- **File path / line:** `public/robots.txt:4`
- **Severity:** P3 — Low
- **Confidence:** Confirmed
- **Status:** Open
- **Problem:** `Sitemap:` line points to `/sitemap-old.xml` (returns 404).
- **Evidence:** `curl https://example.com/robots.txt` shows the old path; `HEAD /sitemap-old.xml` → 404.
- **Impact:** Minor crawler confusion; current sitemap is still discoverable via Search Console.
- **Recommended fix:** Update the directive to `Sitemap: https://example.com/sitemap.xml`.
- **Verification method:** Re-fetch `robots.txt` and confirm the URL returns 200.

## Tests performed

- Crawled sitemap + internal links (42 URLs), checked status codes and canonical tags.
- Fetched `robots.txt` and `sitemap.xml`; validated XML.
- Compared rendered HTML vs raw HTML on 6 templates.

## Tests not performed

- Search Console index coverage — no authorized access for this example.
- JavaScript-rendered content on `/app/*` — out of scope for this sample.

## Prioritized repair roadmap

| Order | Finding | Severity | Fix effort | Expected impact |
|-------|---------|----------|------------|-----------------|
| 1 | A07-001 soft-404 | P1 | Low | Stops empty pages being indexed |
| 2 | A07-002 redirect chain | P1 | Low | Cleaner crawling, faster navigation |
| 3 | A07-004 canonical | P2 | Low | Removes parameter duplicates |
| 4 | A07-007 robots sitemap | P3 | Low | Accurate crawler guidance |

## Fix log (illustrative, after the user approved findings)

| Finding | Status | Change (file:line) | Verification evidence | Re-audit result |
|---------|--------|--------------------|-----------------------|-----------------|
| A07-001 | Verified | `includes/router.php:142` — return 404 when product lookup fails | 3 unknown slugs → `HTTP/2 404`; `php -l` pass; product tests pass | 07 re-check: 0 soft-404s |
| A07-004 | Verified | `templates/pricing.php:12` — emit `<link rel="canonical" href="https://example.com/pricing">` | Rendered HTML now includes canonical without query params | 07 re-check: canonical OK on all pricing variants |
| A07-002 | Blocked | — | — | Needs `.htaccess` access on production hosting |
| A07-007 | Open | — | — | Not yet approved for fixing |
