# Audit 13 — Schema and Structured Data

**Role:** Structured data specialist
**Report file:** `13-schema.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Run first (optional script, Node.js 20+)

```
node scripts/crawl.mjs <url> --out <report folder>/evidence
```

Reuse `evidence/crawl.json` when 07 or 12 already ran it. Each page's `html.jsonLdErrors` lists invalid JSON-LD blocks (R13-JSONLD-PARSE). Validate field rules and visible-content support manually on the parsed JSON-LD.

**Fallback without Node:** copy each `<script type="application/ld+json">` block into a JSON parser and record parse errors yourself; record the missing script under **Tests not performed**.

## Scope

All JSON-LD and other structured-data markup across the site's public pages.

## Check applicable types

- Organization
- WebSite
- WebPage
- BreadcrumbList
- Article
- SoftwareApplication
- Product
- Service
- FAQPage

Use schema types only when appropriate and supported by visible page content.

**FAQPage note:** Google stopped showing FAQ rich results on 7 May 2026. `FAQPage` is still valid schema.org markup, but never report a missing `FAQPage` as a lost Google rich result — check validity only.

## Identify

- Invalid properties
- Missing required/recommended fields
- Duplicate entities (conflicting Organization/WebSite definitions)
- Misleading markup (marks up content the page does not show)
- Parse errors and injection method issues

## Report requirements

- Report exact page URLs, the markup evidence (JSON-LD excerpt), and recommended corrections.
- Note which types were considered but not applicable, with the reason.

## Audit-specific limits

- Read-only: do not modify code or templates.
