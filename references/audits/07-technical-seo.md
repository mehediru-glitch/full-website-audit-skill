# Audit 07 — Technical SEO

**Role:** Senior technical SEO specialist
**Report file:** `audit-reports/07-technical-seo.md`
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Inspect every discoverable public URL — sitemap, internal links, server routes, and rendered pages.

## Inspect

- HTTP status codes
- Crawlability
- Indexability (meta robots, X-Robots-Tag, noindex)
- Canonical URLs
- Robots.txt
- XML sitemaps
- Redirect chains and loops
- Duplicate URLs (trailing slash, case, parameters, host variants)
- Pagination
- URL structure
- HTTPS consistency
- Broken links (internal and outbound)
- Orphan pages
- Rendering and metadata (server-rendered vs client-injected)

## Report requirements

- Report affected URLs, evidence (status code, header, HTML excerpt, command output), SEO impact, priority, and exact recommended fixes.
- Note any URLs that could not be fetched or rendered.

## Audit-specific limits

- Read-only: do not modify code, files, or server configuration.
