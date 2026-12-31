# Audit 07 — Technical SEO

**Role:** Senior technical SEO specialist
**Report file:** `07-technical-seo.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Run first (optional script, Node.js 20+)

From the skill folder (or prefix the skill path):

```
node scripts/crawl.mjs <url> --out <report folder>/evidence
node scripts/soft404.mjs <url> --out <report folder>/evidence
```

Read `evidence/crawl.json` (statuses, redirect chains, canonical, meta robots, X-Robots-Tag, robots.txt, sitemaps, orphan comparison, JSON-LD parse errors) and `evidence/soft404.json` (R07-SOFT404 probes). Cite the evidence file in each finding. Check a script's `--help` first if options are unclear.

**Fallback without Node:** fetch status codes, redirect chains and headers with your HTTP tool; read `robots.txt` and the sitemap manually; request 2 random missing URLs per path pattern; inspect rendered HTML source. Record the missing script under **Tests not performed**.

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
- `robots.txt` blocking public pages on the owner's own site — report that as a result; crawl blocked paths only if the owner explicitly agrees

## Owned by another audit

- Broken links and orphan pages — owned by **12 Internal links**. Check here **only when audit 12 is not being run**; report the finding and name owner 12. If 12 is run, link to its ID.

## Report requirements

- Report affected URLs, evidence (status code, header, HTML excerpt, command output), SEO impact, priority, and exact recommended fixes.
- Note any URLs that could not be fetched or rendered.

## Audit-specific limits

- Read-only: do not modify code, content files, or server configuration; only write inside the report folder.
