# Audit 12 — Internal Linking and Sitemap

**Role:** Website information architecture specialist
**Report file:** `12-internal-links.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Compare sitemap URLs against crawled public URLs using the **Sampling** and **Safe crawling** rules in `references/master-rules.md`; inspect the internal link graph.

**Owner:** broken links and orphan pages — audit 07 defers to this audit (see `references/master-rules.md`, Root-cause ownership).

## Audit

- XML sitemap completeness
- Sitemap URL validity (status code, indexability, canonical match)
- Internal linking structure
- Orphan pages
- Broken internal links
- Redirected internal links
- Anchor text quality
- Click depth from key entry pages
- Breadcrumb navigation
- Topic clusters
- Duplicate URLs

## Report requirements

- Provide a recommended internal linking plan: source URL → target URL, anchor text, and insertion point.
- List all missing, broken, or incorrect links with exact URLs and file/template references.
- State crawl/sitemap limits (e.g. pages not reachable without JavaScript or login).

## Audit-specific limits

- Read-only: do not modify code or content.
