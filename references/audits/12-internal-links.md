# Audit 12 — Internal Linking and Sitemap

**Role:** Website information architecture specialist
**Report file:** `12-internal-links.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Run first (optional script, Node.js 20+)

```
node scripts/crawl.mjs <url> --out <report folder>/evidence
```

Reuse `evidence/crawl.json` when 07 already ran it. Use `pages[].html.internalLinks`, `pages[].clickDepth`, `sitemaps.urls` and `orphanComparison` (`mode`: `definite` or `possible` when the crawl hit its page limit) as the link-graph evidence.

**Fallback without Node:** crawl internal links with your HTTP tool, compare against `sitemap.xml`, compute click depth from the homepage, and state the sample size; record the missing script under **Tests not performed**.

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
