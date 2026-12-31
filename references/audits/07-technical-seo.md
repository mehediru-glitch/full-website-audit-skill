# Audit 07 — Technical SEO

**Role:** Senior technical SEO specialist
**Report file:** `07-technical-seo.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Inspect sampled public URLs (per the **Sampling** and **Safe crawling** rules in `references/master-rules.md`) — sitemap, internal links, server routes, and rendered pages — plus robots.txt, sitemaps, and redirect chains discovered there.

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
- Rendering and metadata (server-rendered vs client-injected)

## Owned by another audit

- Broken links and orphan pages — owned by **12 Internal links**. If 12 is not being run, report the finding here and name the owner.

## Report requirements

- Report affected URLs, evidence (status code, header, HTML excerpt, command output), SEO impact, priority, and exact recommended fixes.
- Note any URLs that could not be fetched or rendered.

## Audit-specific limits

- Read-only: do not modify code, content files, or server configuration; only write inside the report folder.
