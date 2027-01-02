# Finding Template

Copy this block for every finding. Keep every field — write "None" only when a field truly does not apply.

```markdown
### A07-001 — <short, specific finding title>

- **Audit category:** 07 — Technical SEO
- **Rule ID:** R07-SOFT404 (permanent ID from `references/rule-ids.md`; a judgment finding without a scripted rule uses `R<NN>-MANUAL-<SHORT-NAME>`)
- **Affected page / URL:** https://example.com/path (affected on: all pages | listed URLs)
- **File path / line:** `path/to/file.php:123`
- **Severity:** P1 — High
- **Confidence:** Confirmed | Assumption | Needs verification
- **Status:** Open
- **Problem:** <what is wrong, in 1–3 sentences>
- **Evidence:** <observed measurement, HTTP status, DOM/HTML excerpt, command output or query result>
- **Impact:** <user or business impact>
- **Recommended fix:** <exact, actionable change>
- **Verification method:** <how to confirm the fix after it ships>
```

**Status values:** `Open` · `Fix approved` · `Fixed – unverified` · `Verified` · `Reopened` · `Blocked` · `Deferred / Won't fix`

**Sampling and confirmation:** `Affected page / URL` lists only URLs that were actually checked, and `Confirmed` applies to that sample. For a template-wide defect write the confirmed sample and label the wider reach as an estimate — e.g. `confirmed on 3 of 3 sampled URLs; template serves about 12,000`. Never list unchecked URLs as affected.

**Evidence:** when a script produced the evidence, include its path in the report folder (e.g. `evidence/crawl.json`).

## Summary table row (for Executive summary / roadmap)

| ID | Severity | Title | Affected URL / file | Fix effort |
|----|----------|-------|---------------------|------------|
| A07-001 | P1 | <title> | `file.php:123` | Low |

## Fix log block (append after an approved fix pass)

| Finding | Status | Change (file:line) | Verification evidence | Re-audit result |
|---------|--------|--------------------|-----------------------|-----------------|
| A07-001 | Verified | `includes/router.php:142` — return 404 when lookup fails | 3 unknown slugs → HTTP 404; `php -l` pass | 07 re-check: 0 soft-404s |
