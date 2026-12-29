# Master Rules (applies to every audit)

## Project rules

1. Inspect the complete project before concluding.
2. Audit every relevant page, not just the homepage.
3. Never invent findings or test results.
4. Use actual evidence and measurements.
5. Include exact file paths and line numbers.
6. Do not expose API keys or credentials.
7. Do not modify code during the audit.
8. Do not delete existing files or data.
9. Distinguish confirmed issues from assumptions.
10. Clearly identify anything not tested.

## Required fields for every finding

- Issue ID (for example `A07-001`: audit number + sequential counter)
- Audit category
- Affected page URL
- File path and line number
- Problem description
- Evidence (command output, measurement, quote, screenshot note, source excerpt)
- Severity
- User or business impact
- Recommended fix
- Verification method (how to confirm the fix after it ships)

Use the copyable block in `references/finding-template.md`.

## Severity levels

| Level | Name | Meaning |
|-------|------|---------|
| P0 | Critical | Broken core function, data loss, security exposure, or site-wide failure |
| P1 | High | Major user/business impact or major search/accessibility loss |
| P2 | Medium | Noticeable quality or usability problem with a workaround |
| P3 | Low | Minor polish, consistency, or nice-to-have improvement |

## Confidence and lifecycle status

Every finding carries two separate fields:

- **Confidence:** `Confirmed` | `Assumption` | `Needs verification` — how strong the evidence is.
- **Status:** `Open` | `Fix approved` | `Fixed – unverified` | `Verified` | `Reopened` | `Blocked` | `Deferred / Won't fix`

Lifecycle: an audit creates findings as **Open**. The user approves specific findings (→ **Fix approved**). An approved fix pass (`references/fix-workflow.md`) applies and verifies them, then a re-audit marks them **Verified** (or **Reopened** if still present, **Blocked** if owner/external action is needed). Audits themselves never change code; rule 7 below applies to audit passes — an explicitly approved fix pass follows `references/fix-workflow.md`.

## Output location and naming

Write every report to `audit-reports/` in the audited project:

| Audit | File |
|-------|------|
| 01 UI/UX design | `audit-reports/01-ui-ux.md` |
| 02 Branding | `audit-reports/02-branding.md` |
| 03 Mobile | `audit-reports/03-mobile.md` |
| 04 Accessibility | `audit-reports/04-accessibility.md` |
| 05 User journey | `audit-reports/05-user-journey.md` |
| 06 Conversion | `audit-reports/06-conversion.md` |
| 07 Technical SEO | `audit-reports/07-technical-seo.md` |
| 08 On-page SEO | `audit-reports/08-on-page-seo.md` |
| 09 Content | `audit-reports/09-content.md` |
| 10 AI search | `audit-reports/10-ai-search.md` |
| 11 Search Console | `audit-reports/11-search-console.md` |
| 12 Internal links | `audit-reports/12-internal-links.md` |
| 13 Schema | `audit-reports/13-schema.md` |
| 14 Core Web Vitals | `audit-reports/14-core-web-vitals.md` |
| 15 Performance | `audit-reports/15-performance.md` |
| 16 PHP quality | `audit-reports/16-php-quality.md` |
| 17 MySQL | `audit-reports/17-mysql.md` |
| 18 Architecture | `audit-reports/18-architecture.md` |
| 19 Frontend | `audit-reports/19-frontend.md` |
| 20 Media | `audit-reports/20-media.md` |
| 21 Functionality | `audit-reports/21-functionality.md` |
| 22 Browser | `audit-reports/22-browser.md` |
| 23 Admin | `audit-reports/23-admin.md` |
| 24 Reliability | `audit-reports/24-reliability.md` |
| 25 Competitors | `audit-reports/25-competitors.md` |
| Suite summary | `audit-reports/MASTER-AUDIT-SUMMARY.md` |

## Report structure

Start from the skeleton in `references/report-template.md`. Every audit report contains, in this order:

1. **Executive summary** — scope, headline verdict, finding counts by severity, top 3–5 actions.
2. **Scope & coverage** — URLs/pages/files inspected, pages discovered but skipped, access used.
3. **Complete findings** — grouped by severity (P0 first), each using the finding template.
4. **Tests performed** — concrete checks run (commands, browser renders, queries, tools).
5. **Tests not performed** — what was skipped and why (no access, out of scope, unavailable browser).
6. **Prioritized repair roadmap** — ordered fixes with effort/impact notes.
7. **Fix log** (only after an approved fix pass) — one row per finding: finding ID, status, change (`file:line`), verification evidence, re-audit result.

For a full suite, `MASTER-AUDIT-SUMMARY.md` also aggregates findings across all 25 reports, notes which audits ran, which were skipped/not applicable, and lists the cross-audit top priorities.

## Evidence standard

- Point to real artifacts: URL, file path + line number, command, measurement, DOM/HTML excerpt, or observed browser behavior.
- Use actual browser rendering when browser tooling is available.
- If a check could not be performed, say so explicitly — never substitute a guess for a measurement.
- Label each finding as **Confirmed**, **Assumption**, or **Needs verification** where the distinction matters.
