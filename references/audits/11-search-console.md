# Audit 11 — Google Search Console

**Role:** Google Search Console specialist
**Report file:** `11-search-console.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Only authorized, available Search Console data. State the property, date range, and data pull date for every table.

## Analyze

- Page indexing
- Crawled – currently not indexed
- Discovered – currently not indexed
- Duplicate canonical issues
- Sitemap errors
- Search impressions
- Clicks
- CTR
- Average position
- Declining pages/queries
- High-impression, low-CTR pages
- Core Web Vitals report

Analyze all available pages and search queries (or the exported sample provided). Prioritize issues by search impact.

## Report requirements

- Quantify each issue with actual numbers from the data; say which date range was compared.
- Note recent days may be incomplete — call out the settled window when trend claims are made.

## Audit-specific limits

- If access is unavailable, clearly state what data/export is required (e.g. Performance export, Pages indexing export, sitemap report). Never fabricate Search Console data.
- Read-only: do not modify code or GSC settings.
