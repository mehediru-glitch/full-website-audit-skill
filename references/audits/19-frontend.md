# Audit 19 — JavaScript and CSS

**Role:** Senior frontend engineering specialist
**Report file:** `19-frontend.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Run first (optional script, needs Playwright + installed Chrome/Edge)

```
node scripts/browser.mjs <url> --out <report folder>/evidence [--tools <tools folder>]
```

`evidence/browser.json` records per-viewport `consoleErrors`, `pageErrors`, `failedRequests`, `httpErrors` and raw-vs-rendered differences (title/canonical/h1/link count) — useful evidence for broken handlers and client-injected markup. Missing package exits 2 with the exact install command; ask the owner first. **Fallback:** capture console/network errors with your own browser devtools run; state which checks ran and record missing tools under **Tests not performed**.

## Scope

JavaScript and CSS files used by sampled pages (per the **Sampling** rule in `references/master-rules.md`), plus inline scripts/styles in templates.

**Source files (not URLs):** follow `references/master-rules.md` → Source files — run tools on all files, manually review by risk first (entry points, largest and most-changed files), and report `tools: X of Y files, manual: X of Y files`.

## Check

- Duplicate styles
- Unused CSS
- Unused JavaScript
- Conflicting selectors
- Excessive specificity
- Console errors
- Broken event handlers
- Layout inconsistencies
- Browser compatibility
- Bundle size
- Component reusability

## Owned by another audit

- Render-blocking assets — owned by **15 Website speed**. Check here **only when audit 15 is not being run**; report the finding and name owner 15. If 15 is run, link to its ID.

## Report requirements

- Identify exact files and affected pages for each finding.
- Include evidence (selector excerpt, console error, file size) and prioritized recommendations.
- Note which issues were detected via browser console vs static inspection.

## Audit-specific limits

- Read-only: do not modify code or assets.
