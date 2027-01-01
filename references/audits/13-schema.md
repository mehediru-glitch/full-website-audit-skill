# Audit 13 — Schema and Structured Data

**Report file:** `13-schema.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`, `references/rules.json` (`R13-*` rules)

## Applies when / Not applicable when

Applies when public HTML pages contain JSON-LD or other structured-data markup, or the owner wants structured data reviewed. Not applicable when there is no structured data and enrichment is out of scope — mark **Not applicable** instead of forcing markup onto pages. FAQPage still parses as valid schema.org, but Google has not shown FAQ rich results since **7 May 2026**; never report missing `FAQPage` as a lost Google rich result.

## Inputs needed

- `evidence/crawl.json` from `crawl.mjs` (`pages[].html.jsonLdErrors` lists JSON-LD blocks that failed parsing).
- Source templates for markup quality; rendered page/structured data view; optional owner access to Rich Results Test / schema validator results.
- Read-only target; no live mutation.

## Run

```
node scripts/crawl.mjs <url> --out <report folder>/evidence --max-pages 300
node scripts/analyze.mjs <report folder>/evidence --audit 13 --out <report folder>/evidence
```

Reuse `evidence/crawl.json` from audit 07/08/12 when already collected. `analyze.mjs` writes `candidates-13.json`; every candidate must become a finding or be listed in a Candidate decisions table with a reason (rejected / severity changed). Never silently drop one.

**Manual fallback without Node:** copy every `<script type="application/ld+json">` block from the raw HTML into a JSON parser to find parse errors; validate fields with the Rich Results Test or a schema validator; compare markup to visible content. Record skipped scripts under **Tests not performed**.

## Checks

| Rule ID | Check | How to measure | Fails when | Severity | Scripted, Manual or Judgment |
|---|---|---|---|---|---|
| R13-JSONLD-PARSE | Every JSON-LD block parses | `crawl.json` pages[].html.jsonLdErrors | any error recorded | P2 | Scripted |
| R13-MANUAL-VISIBLE | Markup describes visible content only | Compare each JSON-LD entity with what users see on the page; check for blank pages made only for markup | markup for hidden content or empty pages | P3 | Judgment |
| R13-MANUAL-VALIDATION | Required/recommended properties for chosen types | Validate each block with Rich Results Test or schema validator; check required properties and duplicate entities | missing/invalid required properties or conflicting duplicates | P3 | Manual |
| R13-MANUAL-CURRENT-TYPES | Markup targets current rich-result types | Compare types/features against current Search Central updates and rich result gallery; never count FAQ rich results | targets a retired/unsupported feature or over-marks content | P3 | Judgment |

Applicable types include Organization, WebSite, WebPage, BreadcrumbList, Article, SoftwareApplication, Product, Service and other current supported types. Use a type only when visible page content supports it. Identify invalid properties, missing required fields, duplicate entities and misleading markup.

## False positives

Only `<script type="application/ld+json">` blocks are parsed by `crawl.mjs`; other script blocks are not structured-data failures. Minified or line-broken JSON-LD errors are real parse failures. Development templates sometimes emit placeholder JSON that never reaches production — verify on the live/staging page. Some schema properties have no visible counterpart (for example `sameAs`), but the main entity facts must be visible. Not every schema.org type has a Google rich result; other search engines and consumers may still use markup Google ignores. FAQ rich results have not appeared in Google Search since 7 May 2026 — missing FAQPage is never a lost Google rich result. Search Console reporting for FAQ was retired after May 2026.

## Owned by another audit

- Structured data is owned by this audit (`R13-*`).
- Missing or poor alt text — **04 Accessibility**; broken links/orphans — **12 Internal links**; render-blocking — **15 Website speed**; layout shift — **14 Core Web Vitals**.

## Sources

Official documentation opened and checked 2027-01-01:

- https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data
- https://developers.google.com/search/updates
