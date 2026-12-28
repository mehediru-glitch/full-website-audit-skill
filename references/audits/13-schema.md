# Audit 13 — Schema and Structured Data

**Role:** Structured data specialist
**Report file:** `audit-reports/13-schema.md`
**Read first:** `references/master-rules.md`, `references/finding-template.md`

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
