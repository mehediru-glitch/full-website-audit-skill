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

## Finding fields

Every finding contains all of these fields — each rule is defined here once. Copy the block from `references/finding-template.md`.

| Field | Rule |
|-------|------|
| Issue ID | `<audit number>-<NNN>`, e.g. `A07-001` — sequential per audit with no gaps; IDs are never reused |
| Audit category | Audit number and name |
| Affected page / URL | The concrete URL(s) affected. For a template-wide issue, give one example URL and state the scope ("all 300 product pages") |
| File path / line | `path/file:line` — exact for source-level findings; "None" when the finding has no source location |
| Severity | `P0`–`P3` (table below) |
| Confidence | How strong the evidence is: `Confirmed` \| `Assumption` \| `Needs verification` |
| Status | Lifecycle state — defined below |
| Problem | What is wrong, in 1–3 sentences |
| Evidence | Command output, HTTP status, measurement, quote, screenshot note, or source excerpt |
| Impact | User or business impact |
| Recommended fix | Exact, actionable change |
| Verification method | How to confirm the fix after it ships |

## Severity levels

| Level | Name | Meaning |
|-------|------|---------|
| P0 | Critical | Broken core function, data loss, security exposure, or site-wide failure |
| P1 | High | Major user/business impact or major search/accessibility loss |
| P2 | Medium | Noticeable quality or usability problem with a workaround |
| P3 | Low | Minor polish, consistency, or nice-to-have improvement |

## Status lifecycle

**Status** values: `Open` | `Fix approved` | `Fixed – unverified` | `Verified` | `Reopened` | `Blocked` | `Deferred / Won't fix`

An audit creates findings as **Open**. The user approves specific findings (→ **Fix approved**). An approved fix pass (`references/fix-workflow.md`) applies and verifies them, then a re-audit marks them **Verified** (or **Reopened** if still present, **Blocked** if owner/external action is needed). A finding's **Status** in the findings section and its row in the **Fix log** must agree. Rule 7 above (read-only during audits) applies to audit passes — an explicitly approved fix pass follows `references/fix-workflow.md`.

## Output location and naming

Write every report to `audit-reports/` in the audited project. The exact report file per audit is the **Report file** column of the routing table in `SKILL.md` (each audit reference also declares its own `**Report file:**`). The full-suite summary is `audit-reports/MASTER-AUDIT-SUMMARY.md`.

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
